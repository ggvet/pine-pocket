// Hand drawings on the chart: drawing, selecting, moving, and undo. Points are kept as time and price, so they fit any timeframe.
const TOOLS = [
  ['trend', 'Trend line', 'M4 19L20 5'], ['ray', 'Ray', 'M4 17L21 6M4 17h.01'], ['ext', 'Extended line', 'M2 20L22 4M8 15h.01M16 9h.01'], ['arrow', 'Arrow', 'M4 19L19 6M12 5l7 1-1 7'],
  ['hline', 'Horizontal line', 'M2 12h20'], ['hray', 'Horizontal ray', 'M5 12h17M5 9v6'], ['vline', 'Vertical line', 'M12 2v20'], ['channel', 'Parallel channel', 'M3 15L17 5M7 20L21 10'],
  ['rect', 'Rectangle', 'M4 6h16v12H4z'], ['fib', 'Fib retracement', 'M3 4h18M3 10h18M3 14h18M3 20h18'], ['long', 'Long position', 'M4 4h16v9H4zM4 13h16v6H4zM12 11V6M10 8l2-2 2 2'], ['short', 'Short position', 'M4 5h16v6H4zM4 11h16v9H4zM12 13v5M10 16l2 2 2-2'],
  ['measure', 'Measure', 'M4 20V4h16M8 16l8-8M12 8h4v4'], ['brush', 'Brush', 'M3 17c4-10 6 4 9-3s5-8 9-5'], ['text', 'Text', 'M5 6V4h14v2M12 4v16M9 20h6']];
const ONE = ['hline', 'hray', 'vline', 'text', 'long', 'short'], FIB = [[0, '#787b86'], [.236, '#f23645'], [.382, '#ff9800'], [.5, '#4caf50'], [.618, '#089981'], [.786, '#00bcd4'], [1, '#787b86'], [1.618, '#2962ff']];
class Drawings {
  constructor(host) {
    this.host = host; this.list = []; this.sel = null; this.tool = null; this.magnet = false; this.hidden = false; this.keep = false; this.undo = []; this.redo = []; this.box = new Map(); this.last = {color: '#3d78ff', w: 2, dash: 'solid', op: 15};
    this.views = [{zOrder: () => 'top', renderer: () => ({draw: t => t.useMediaCoordinateSpace(s => this.paint(s.context, s.mediaSize))})}];
  }
  attached({chart, series, requestUpdate}) { this.chart = chart; this.series = series; this.req = requestUpdate; }
  detached() {} updateAllViews() {} paneViews() { return this.views; }
  load(list, bars, step) { this.list = list; this.sel = null; this.tool = null; this.live = null; this.undo = []; this.redo = []; this.data(bars, step); this.host.state(); }
  data(bars, step) { this.bars = bars; this.step = step; this.req?.(); }
  // --- coordinates
  sp() { const T = this.chart.timeScale(); return (T.logicalToCoordinate(1000) - T.logicalToCoordinate(0)) / 1000; }
  lx(i) { const T = this.chart.timeScale(), f = Math.floor(i); return T.logicalToCoordinate(f) + (i - f) * this.sp(); }
  idx(t) { const B = this.bars, n = B.length; if (t >= B[n - 1].openTime) return n - 1 + (t - B[n - 1].openTime) / this.step; if (t <= B[0].openTime) return (t - B[0].openTime) / this.step; let a = 0, b = n - 1; while (b - a > 1) { const m = (a + b) >> 1; B[m].openTime <= t ? a = m : b = m; } return a; }
  tm(i) { const B = this.bars, n = B.length; i = Math.round(i); return i < 0 ? B[0].openTime + i * this.step : i >= n ? B[n - 1].openTime + (i - n + 1) * this.step : B[i].openTime; }
  y(p) { return this.series.priceToCoordinate(p) ?? NaN; }
  price(y) { return this.series.coordinateToPrice(y); }
  pt(x, y) { const i = Math.round((x - this.lx(0)) / this.sp()), b = this.bars[i]; let p = this.price(y); if (this.magnet && b) { let best = 26; for (const k of [b.open, b.high, b.low, b.close]) { const d = Math.abs(this.y(k) - y); if (d < best) { best = d; p = k; } } } return {t: this.tm(i), p}; }
  xy(d) { return d.pts.map(q => [this.lx(this.idx(q.t)), this.y(q.p)]); }
  H() { return this.chart.panes()[0].getHeight(); } W() { return this.chart.timeScale().width(); }
  // --- edits
  snap() { this.undo.push(JSON.stringify(this.list)); if (this.undo.length > 60) this.undo.shift(); this.redo = []; }
  saved() { this.req?.(); this.host.changed(); this.host.state(); }
  step_(a, b) { if (!a.length) return; b.push(JSON.stringify(this.list)); this.list = JSON.parse(a.pop()); this.sel = null; this.saved(); }
  back() { this.step_(this.undo, this.redo); } again() { this.step_(this.redo, this.undo); }
  pick(d) { this.sel = d; this.req?.(); this.host.state(); }
  setTool(t) { this.cancel(); this.tool = t; this.sel = null; if (t) this.hidden = false; this.req?.(); this.host.state(); }
  cancel() { if (this.live) { this.list = this.list.filter(d => d !== this.live); this.undo.pop(); this.live = null; } this.grab = null; }
  remove(d) { this.snap(); this.list = this.list.filter(x => x !== d); this.sel = null; this.saved(); }
  copy(d) { this.snap(); const c = JSON.parse(JSON.stringify(d)); c.id = this.id(); for (const q of c.pts) { q.t = this.tm(this.idx(q.t) + 4); q.p = this.price(this.y(q.p) + 18) ?? q.p; } this.list.push(c); this.sel = c; this.saved(); }
  id() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
  begin(x, y) {
    this.snap(); const a = this.pt(x, y), k = this.tool, d = {id: this.id(), type: k, pts: [a], ...this.last};
    if (k === 'long' || k === 'short') { const s = k === 'long' ? 1 : -1, h = this.H(), e = this.tm(this.idx(a.t) + Math.max(6, 90 / this.sp())); d.pts.push({t: e, p: this.price(y - s * h * .16)}, {t: e, p: this.price(y + s * h * .08)}); }
    else if (k === 'text') d.text = 'Text'; else if (!ONE.includes(k)) d.pts.push({...a});
    this.live = d; this.list.push(d);
  }
  finish() {
    const d = this.live, k = d.type; this.live = null;
    if (k === 'channel') { const P = this.xy(d); d.pts.push({t: this.tm((this.idx(d.pts[0].t) + this.idx(d.pts[1].t)) / 2), p: this.price((P[0][1] + P[1][1]) / 2 + 50)}); }
    if (!this.keep) this.tool = null; if (!this.keep) this.sel = d; this.saved(); if (k === 'text') this.host.edit(d);
  }
  // --- touch and mouse
  bind(e) {
    let touchAt = 0, tap = null; const at = ev => { const r = e.getBoundingClientRect(), q = ev.touches?.[0] || ev.changedTouches?.[0] || ev; return [q.clientX - r.left, q.clientY - r.top]; };
    const stop = ev => { ev.stopImmediatePropagation(); if (ev.cancelable) ev.preventDefault(); };
    const down = ev => {
      if (ev.type === 'touchstart') touchAt = Date.now(); else if (Date.now() - touchAt < 900) return;
      if (!this.bars?.length) return; const [x, y] = at(ev); tap = null;
      if (ev.touches?.length > 1) { if (this.grab) { this.cancel(); this.req(); } return; }
      if (x > this.W() || y > this.H()) return;
      if (this.tool) { stop(ev); if (this.live) this.grab = {kind: 'second', x, y}; else { this.begin(x, y); this.grab = {kind: this.live.type === 'brush' ? 'brush' : ONE.includes(this.live.type) ? 'one' : 'first', x, y}; } this.moveTo(x, y); return; }
      const d = this.sel; if (d && !d.lock && !this.hidden) {
        const P = this.handles(d); let h = -1, best = 24; P.forEach((q, i) => { const r = Math.hypot(q[0] - x, q[1] - y); if (r < best) { best = r; h = i; } });
        if (h >= 0 && d.type !== 'brush' || this.hit(d, x, y)) { stop(ev); this.grab = {kind: h >= 0 && d.type !== 'brush' ? 'handle' : 'body', h, x, y, P: this.xy(d), I: d.pts.map(q => this.idx(q.t)), was: JSON.stringify(this.list)}; return; }
      }
      tap = {x, y, at: Date.now()};
    };
    const move = ev => { if (ev.type === 'mousemove' && Date.now() - touchAt < 900) return; const [x, y] = at(ev); if (this.grab) { stop(ev); this.moveTo(x, y); } else if (tap && Math.hypot(x - tap.x, y - tap.y) > 9) tap = null; };
    const up = ev => {
      if (ev.type === 'mouseup' && Date.now() - touchAt < 900) return; const [x, y] = at(ev);
      if (this.grab) { stop(ev); const g = this.grab; this.grab = null; const far = Math.hypot(x - g.x, y - g.y) > 10;
        if (g.kind === 'handle' || g.kind === 'body') { if (g.moved) { this.undo.push(g.was); this.redo = []; this.saved(); } else if (!far) this.pick(this.find(x, y)); }
        else if (this.live && (g.kind !== 'first' || far)) this.finish(); else this.host.state();
      } else if (tap && Date.now() - tap.at < 450) { const d = this.find(tap.x, tap.y); if (d || this.sel) this.pick(d); }
      tap = null;
    };
    e.addEventListener('touchstart', down, {capture: true, passive: false}); e.addEventListener('mousedown', down, true);
    e.addEventListener('touchmove', move, {capture: true, passive: false}); addEventListener('mousemove', move, true);
    e.addEventListener('touchend', up, {capture: true, passive: false}); addEventListener('mouseup', up, true); e.addEventListener('touchcancel', () => { if (this.grab && this.live) this.cancel(); this.grab = null; }, true);
  }
  moveTo(x, y) {
    const g = this.grab; if (!g) return; const d = this.live || this.sel, x1 = Math.max(0, Math.min(this.W(), x)), y1 = Math.max(0, Math.min(this.H(), y));
    if (g.kind === 'one') { const q = this.pt(x1, y1); if (d.pts.length > 1) { const dp = this.idx(q.t) - this.idx(d.pts[0].t), dy = this.y(q.p) - this.y(d.pts[0].p); for (const k of d.pts.slice(1)) { k.t = this.tm(this.idx(k.t) + dp); k.p = this.price(this.y(k.p) + dy); } } d.pts[0] = q; }
    else if (g.kind === 'first' || g.kind === 'second') d.pts[1] = this.pt(x1, y1);
    else if (g.kind === 'brush') { const l = this.xy(d).pop(); if (Math.hypot(l[0] - x1, l[1] - y1) > 4) d.pts.push({t: this.tm((x1 - this.lx(0)) / this.sp()), p: this.price(y1)}); }
    else { if (!g.moved && Math.hypot(x - g.x, y - g.y) < 4) return; g.moved = true;
      if (g.kind === 'handle') { const q = this.pt(x1, y1); d.pts[g.h] = q; if (d.type === 'long' || d.type === 'short') { if (g.h) d.pts[1].t = d.pts[2].t = q.t; } }
      else { const di = Math.round((x - g.x) / this.sp()), dy = y - g.y; d.pts.forEach((q, i) => { q.t = this.tm(g.I[i] + di); q.p = this.price(g.P[i][1] + dy) ?? q.p; }); } }
    this.req();
  }
  // --- finding what was tapped
  find(x, y) { if (this.hidden) return null; for (let i = this.list.length - 1; i >= 0; i--) if (!this.list[i].hide && this.hit(this.list[i], x, y)) return this.list[i]; return null; }
  seg(x, y, a, b) { const dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy, t = l ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / l)) : 0; return Math.hypot(x - a[0] - t * dx, y - a[1] - t * dy); }
  stretch(a, b, L, R) { const W = this.W(), H = this.H(), far = (p, q) => { const dx = q[0] - p[0], dy = q[1] - p[1], l = Math.hypot(dx, dy); if (l < .5) return q; const k = (W + H) * 3 / l; return [q[0] + dx * k, q[1] + dy * k]; }; return [L ? far(b, a) : a, R ? far(a, b) : b]; }
  off(P) { const [a, b, c] = P; if (!c) return 0; const t = b[0] === a[0] ? 0 : (c[0] - a[0]) / (b[0] - a[0]); return c[1] - (a[1] + t * (b[1] - a[1])); }
  hit(d, x, y) {
    const P = this.xy(d), T = 14, k = d.type, [a, b] = P; if (P.some(q => q.some(Number.isNaN))) return false;
    if (k === 'hline') return Math.abs(y - a[1]) < T; if (k === 'hray') return Math.abs(y - a[1]) < T && x > a[0] - T; if (k === 'vline') return Math.abs(x - a[0]) < T;
    if (k === 'trend' || k === 'arrow') return this.seg(x, y, a, b) < T; if (k === 'ray' || k === 'ext') { const s = this.stretch(a, b, k === 'ext', true); return this.seg(x, y, ...s) < T; }
    if (k === 'brush') return P.some((q, i) => i && this.seg(x, y, P[i - 1], q) < T);
    if (k === 'text') { const r = this.box.get(d.id); return !!r && x > r[0] - 8 && x < r[2] + 8 && y > r[1] - 8 && y < r[3] + 8; }
    if (k === 'channel') { const o = this.off(P); return this.seg(x, y, a, b) < T || this.seg(x, y, [a[0], a[1] + o], [b[0], b[1] + o]) < T; }
    const X = P.map(q => q[0]), Y = P.map(q => q[1]); return x > Math.min(...X) - T && x < Math.max(...X) + T && y > Math.min(...Y) - T && y < Math.max(...Y) + T;
  }
  handles(d) { return this.xy(d); }
  // --- painting
  alpha(c, op) { return c.slice(0, 7) + Math.round(op * 2.55).toString(16).padStart(2, '0'); }
  tag(g, s, x, y, bg, align = 'left', size = 11) { g.font = size + 'px system-ui,sans-serif'; const w = Math.max(...s.map(t => g.measureText(t).width)) + 10, h = s.length * (size + 3) + 5; let l = align === 'center' ? x - w / 2 : align === 'right' ? x - w : x; l = Math.max(2, Math.min(this.W() - w - 2, l)); g.fillStyle = bg; g.fillRect(l, y - h / 2, w, h); g.fillStyle = '#fff'; g.textAlign = 'left'; g.textBaseline = 'middle'; s.forEach((t, i) => g.fillText(t, l + 5, y + (i - (s.length - 1) / 2) * (size + 3))); }
  paint(g, {width: W, height: H}) { if (!this.bars?.length || this.hidden) return; g.save(); for (const d of this.list) if (!d.hide) { g.save(); try { this.one(g, d, W, H); } catch {} g.restore(); } g.restore(); }
  one(g, d, W, H) {
    const P = this.xy(d), k = d.type, [a, b, c] = P, f = this.host.price; if (P.some(q => q.some(v => !Number.isFinite(v)))) return;
    g.strokeStyle = g.fillStyle = d.color; g.lineWidth = d.w; g.lineJoin = g.lineCap = 'round'; g.setLineDash(d.dash === 'dashed' ? [7, 5] : d.dash === 'dotted' ? [1, d.w + 4] : []);
    const line = (p, q) => { g.beginPath(); g.moveTo(...p); g.lineTo(...q); g.stroke(); }, sel = this.sel === d || this.live === d, pct = (p, q) => { const v = (q / p - 1) * 100; return (v >= 0 ? '+' : '') + v.toFixed(2) + '%'; };
    if (k === 'trend') line(a, b);
    else if (k === 'arrow') { line(a, b); const n = Math.atan2(b[1] - a[1], b[0] - a[0]), r = 8 + d.w * 2; g.setLineDash([]); line(b, [b[0] - r * Math.cos(n - .5), b[1] - r * Math.sin(n - .5)]); line(b, [b[0] - r * Math.cos(n + .5), b[1] - r * Math.sin(n + .5)]); }
    else if (k === 'ray' || k === 'ext') line(...this.stretch(a, b, k === 'ext', true));
    else if (k === 'hline') { line([0, a[1]], [W, a[1]]); this.tag(g, [f(d.pts[0].p)], W, a[1], d.color, 'right'); }
    else if (k === 'hray') { line(a, [W, a[1]]); this.tag(g, [f(d.pts[0].p)], W, a[1], d.color, 'right'); }
    else if (k === 'vline') line([a[0], 0], [a[0], H]);
    else if (k === 'rect') { const r = [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1])]; g.fillStyle = this.alpha(d.color, d.op); g.fillRect(...r); g.strokeRect(...r); }
    else if (k === 'channel') { const o = this.off(P); if (c) { g.fillStyle = this.alpha(d.color, d.op); g.beginPath(); g.moveTo(...a); g.lineTo(...b); g.lineTo(b[0], b[1] + o); g.lineTo(a[0], a[1] + o); g.fill(); line([a[0], a[1] + o], [b[0], b[1] + o]); g.setLineDash([4, 5]); g.globalAlpha = .6; line([a[0], a[1] + o / 2], [b[0], b[1] + o / 2]); g.globalAlpha = 1; g.setLineDash([]); } line(a, b); }
    else if (k === 'fib') { const p0 = d.pts[1].p, p1 = d.pts[0].p, l = Math.min(a[0], b[0]), r = Math.max(a[0], b[0], l + 60); let prev = null; for (const [n, col] of FIB) { const p = p0 + (p1 - p0) * n, y = this.y(p); if (!Number.isFinite(y)) continue; if (prev !== null && d.op) { g.fillStyle = this.alpha(col, d.op * .7); g.fillRect(l, Math.min(prev, y), r - l, Math.abs(y - prev)); } prev = y; g.strokeStyle = col; g.lineWidth = d.w > 1 ? d.w - .5 : 1; line([l, y], [r, y]); g.fillStyle = col; g.font = '11px system-ui,sans-serif'; g.textAlign = 'left'; g.textBaseline = 'bottom'; g.fillText(n + '  ' + f(p), l + 3, y - 2); } g.setLineDash([3, 5]); g.strokeStyle = d.color; g.lineWidth = 1; line(a, b); }
    else if (k === 'long' || k === 'short') { const x = Math.min(a[0], b[0]), w = Math.abs(b[0] - a[0]); g.setLineDash([]); g.fillStyle = '#1fa88a33'; g.fillRect(x, Math.min(a[1], b[1]), w, Math.abs(b[1] - a[1])); g.fillStyle = '#e0455a33'; g.fillRect(x, Math.min(a[1], c[1]), w, Math.abs(c[1] - a[1])); g.strokeStyle = '#787b86'; g.lineWidth = 1.5; line([x, a[1]], [x + w, a[1]]); const e = d.pts[0].p, t = d.pts[1].p, s = d.pts[2].p, m = x + w / 2, o = v => Math.sign(v - a[1]) || 1; if (sel || w > 90) { this.tag(g, ['Target ' + f(t) + ' (' + pct(e, t) + ')'], m, b[1] + o(b[1]) * 12, '#178f75', 'center'); this.tag(g, ['Stop ' + f(s) + ' (' + pct(e, s) + ')'], m, c[1] + o(c[1]) * 12, '#c93a4f', 'center'); this.tag(g, ['Risk/reward ' + (Math.abs(t - e) / (Math.abs(e - s) || 1e-12)).toFixed(2)], m, a[1], '#5b606b', 'center'); } }
    else if (k === 'measure') { const p = d.pts[0].p, q = d.pts[1].p, up = q >= p, col = up ? '#2f6bff' : '#e0455a', n = Math.round(this.idx(d.pts[1].t) - this.idx(d.pts[0].t)); g.setLineDash([]); g.fillStyle = this.alpha(col, 18); g.fillRect(Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1])); g.strokeStyle = col; g.lineWidth = 1; const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2; line([mx, a[1]], [mx, b[1]]); line([a[0], my], [b[0], my]); this.tag(g, [(up ? '+' : '-') + f(Math.abs(q - p)) + ' (' + pct(p, q) + ')', n + ' bars'], mx, up ? Math.max(20, b[1] - 24) : Math.min(H - 20, b[1] + 24), col, 'center'); }
    else if (k === 'brush') { g.beginPath(); P.forEach((q, i) => i ? g.lineTo(...q) : g.moveTo(...q)); g.stroke(); }
    else if (k === 'text') { const z = d.size || 16, L = String(d.text || '').split('\n'); g.font = '600 ' + z + 'px system-ui,sans-serif'; g.textAlign = 'left'; g.textBaseline = 'top'; const w = Math.max(...L.map(t => g.measureText(t).width)); L.forEach((t, i) => g.fillText(t, a[0], a[1] + i * z * 1.25)); this.box.set(d.id, [a[0], a[1], a[0] + w, a[1] + L.length * z * 1.25]); }
    if (d.text && k !== 'text' && !['long', 'short', 'measure', 'brush'].includes(k)) { g.font = '13px system-ui,sans-serif'; g.fillStyle = d.color; g.textAlign = 'left'; g.textBaseline = 'bottom'; const e = b || a; g.fillText(d.text, k === 'hline' ? 8 : k === 'vline' ? a[0] + 5 : Math.min(a[0], e[0]) + 4, k === 'vline' ? H - 8 : k === 'hline' || k === 'hray' ? a[1] - 4 : Math.min(a[1], e[1]) - 5); }
    if (sel && k !== 'brush') { g.setLineDash([]); for (const q of P) { g.beginPath(); g.arc(q[0], q[1], 6, 0, 7); g.fillStyle = d.lock ? '#888' : '#fff'; g.fill(); g.strokeStyle = d.color; g.lineWidth = 2; g.stroke(); } }
    else if (sel) { g.setLineDash([]); g.beginPath(); g.arc(...P[0], 5, 0, 7); g.fillStyle = '#fff'; g.fill(); }
  }
}
