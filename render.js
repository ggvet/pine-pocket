// Draws Pine output on Lightweight Charts: one custom series per plot, one layer per script for shapes and drawings.
const DASH = {dashed: [6, 4], dotted: [2, 3], style_dashed: [6, 4], style_dotted: [2, 3]};
const tidy = s => String(s || '').toLowerCase().replace(/^(style|shape|location)_/, '').replace(/_/g, '');
const css = c => c === undefined || c === null || c === '' ? null : c;

class PlotView {
  constructor(st) { this.st = st; this.pv = this; this.data = null; }
  renderer() { return {draw: (t, conv) => t.useMediaCoordinateSpace(s => this.paint(s.context, conv))}; }
  update(d) { this.data = d; }
  priceValueBuilder(d) {
    const v = d.v;
    if (Array.isArray(v)) return [v[1], v[2], v[3]];
    return ['histogram', 'columns', 'area', 'areabr'].includes(this.st.style) && this.st.base !== null ? [this.st.base, v] : [v];
  }
  isWhitespace(d) { return d.v === undefined || d.v === null; }
  defaultOptions() { return {priceLineVisible: false, lastValueVisible: true, color: '#2962ff'}; }
  destroy() {}
  paint(g, conv) {
    const D = this.data; if (!D || !D.visibleRange) return;
    const st = this.st, w = st.width || 1, sp = D.barSpacing;
    const from = Math.max(0, D.visibleRange.from - 1), to = Math.min(D.bars.length, D.visibleRange.to + 1);
    const pts = [];
    for (let i = from; i < to; i++) { const b = D.bars[i], d = b.originalData; if (d.v === null || d.v === undefined) continue; pts.push({x: b.x, d, t: b.time, y: Array.isArray(d.v) ? d.v.map(conv) : conv(d.v)}); }
    g.save(); g.lineWidth = w; g.lineJoin = 'round'; g.setLineDash(DASH[st.dash] || []);
    const s = st.style, bw = Math.max(1, sp * .7);
    if (s === 'candle' || s === 'bar') {
      for (const p of pts) {
        const [o, h, l, c] = p.y, k = p.d.c || (c <= o ? '#1a9e86' : '#e0455a');
        g.strokeStyle = p.d.wick || k; g.lineWidth = 1; g.beginPath(); g.moveTo(p.x, h); g.lineTo(p.x, l); g.stroke();
        if (s === 'candle') { g.fillStyle = k; g.fillRect(p.x - bw / 2, Math.min(o, c), bw, Math.max(1, Math.abs(c - o))); if (p.d.border && bw > 3) { g.strokeStyle = p.d.border; g.strokeRect(p.x - bw / 2, Math.min(o, c), bw, Math.max(1, Math.abs(c - o))); } }
        else { g.beginPath(); g.moveTo(p.x - bw / 2, o); g.lineTo(p.x, o); g.moveTo(p.x, c); g.lineTo(p.x + bw / 2, c); g.stroke(); }
      }
    } else if (s === 'histogram' || s === 'columns') {
      const y0 = conv(st.base || 0) ?? 0, ww = s === 'columns' ? bw : w;
      for (const p of pts) { if (!p.d.c) continue; g.fillStyle = p.d.c; g.fillRect(p.x - ww / 2, Math.min(y0, p.y), ww, Math.max(1, Math.abs(p.y - y0))); }
    } else if (s === 'circles' || s === 'cross') {
      for (const p of pts) { if (!p.d.c) continue; g.fillStyle = g.strokeStyle = p.d.c; g.beginPath(); if (s === 'circles') { g.arc(p.x, p.y, w + .5, 0, 7); g.fill(); } else { const r = w + 2; g.moveTo(p.x - r, p.y); g.lineTo(p.x + r, p.y); g.moveTo(p.x, p.y - r); g.lineTo(p.x, p.y + r); g.stroke(); } }
    } else {
      const area = s.startsWith('area'), step = s.startsWith('stepline'), y0 = area ? conv(st.base || 0) : 0;
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1], b = pts[i];
        if (!b.d.c || (s.endsWith('br') && b.d.i - a.d.i > 1)) continue;
        if (area) { g.globalAlpha = .3; g.fillStyle = b.d.c; g.beginPath(); g.moveTo(a.x, y0); g.lineTo(a.x, a.y); g.lineTo(b.x, b.y); g.lineTo(b.x, y0); g.fill(); g.globalAlpha = 1; }
        g.strokeStyle = b.d.c; g.beginPath(); g.moveTo(a.x, a.y); if (step) g.lineTo(b.x, a.y); g.lineTo(b.x, b.y);
        // Join segments of one colour into a single path so dashes and corners stay clean.
        while (i + 1 < pts.length && pts[i + 1].d.c === b.d.c && !area && !(s.endsWith('br') && pts[i + 1].d.i - pts[i].d.i > 1)) { i++; if (step) g.lineTo(pts[i].x, pts[i - 1].y); g.lineTo(pts[i].x, pts[i].y); }
        g.stroke();
      }
    }
    g.restore();
  }
}

class DrawLayer {
  constructor() { this.r = null; const self = this;
    const view = z => ({zOrder: () => z, renderer: () => ({draw: t => t.useMediaCoordinateSpace(s => self.paint(s.context, s.mediaSize, z))})});
    this.views = [view('bottom'), view('top')]; }
  attached({chart, series, requestUpdate}) { this.chart = chart; this.series = series; this.req = requestUpdate; }
  detached() { this.chart = null; }
  updateAllViews() {}
  paneViews() { return this.views; }
  set(r, bars, step, main) { this.off = 0; this.r = r; this.bars = bars; this.step = step; this.main = main; this.req && this.req(); }
  idx(t) { const B = this.bars, n = B.length; if (t >= B[n - 1].openTime) return n - 1 + (t - B[n - 1].openTime) / this.step; if (t <= B[0].openTime) return (t - B[0].openTime) / this.step; let a = 0, b = n - 1; while (b - a > 1) { const m = (a + b) >> 1; B[m].openTime <= t ? a = m : b = m; } return a; }
  x(v, loc) { const T = this.chart.timeScale(), i = (loc === 'bt' ? this.idx(v) : v) + (this.off || 0), f = Math.floor(i), a = T.logicalToCoordinate(f); return a === null ? null : a + (i - f) * this.sp(); }
  sp() { const T = this.chart.timeScale(); return (T.logicalToCoordinate(1000) - T.logicalToCoordinate(0)) / 1000; }
  y(p) { return this.series.priceToCoordinate(p); }
  paint(g, size, z) {
    if (!this.r || !this.chart || !this.bars) return;
    const {width: W, height: H} = size, R = this.r, B = this.bars, sp = this.sp();
    const vr = this.chart.timeScale().getVisibleLogicalRange(); if (!vr) return;
    const k = this.off || 0, a = Math.max(0, Math.floor(vr.from) - 1 - k), b = Math.min(B.length - 1, Math.ceil(vr.to) + 1 - k); // off: older bars added since this was computed
    g.save();
    if (z === 'bottom') {
      for (const p of R.bg) for (let i = a; i <= b; i++) { const c = p.c(i); if (!c) continue; let j = i; while (j < b && p.c(j + 1) === c) j++; g.fillStyle = c; g.fillRect(this.x(i + (p.off || 0)) - sp / 2, 0, (j - i + 1) * sp, H); i = j; }
      for (const f of R.fills) this.fill(g, f, a, b);
      for (const x of R.linefills) this.linefill(g, x, W);
      for (const x of R.boxes) this.box(g, x, W);
    } else {
      for (const x of R.lines) this.line(g, x, W);
      for (const x of R.polys) this.poly(g, x);
      for (const s of R.shapes) for (let i = a; i <= b; i++) this.shape(g, s, i, H, sp);
      for (const x of R.labels) this.label(g, x);
      for (const m of R.marks) if (m.i >= a && m.i <= b) this.mark(g, m, sp);
      // Names of zones, left out where they would overlap
      if (R.zoneText && sp > 2.5) { let end = -1e9, was = 0; g.font = '11px Archivo,system-ui,sans-serif'; for (const z of R.zoneText) { if (z.i < a - 60 || z.i > b) continue; const x = this.x(z.i), y = this.y(z.y), w = g.measureText(z.t).width; if (x === null || y === null || x < end && Math.abs(y - was) < 14) continue; g.fillStyle = z.c; g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillText(z.t, x, y + (z.up ? -8 : 9)); end = x + w + 4; was = y; } }
    }
    g.restore();
  }
  // Neighbouring bars with one colour are painted as a single shape, so no seams show between them.
  fill(g, f, a, b) {
    let top = [], bot = [], key = null, paint = null;
    const flush = () => { if (top.length > 1 && paint) { g.fillStyle = paint; g.beginPath(); top.forEach((q, i) => i ? g.lineTo(...q) : g.moveTo(...q)); for (let i = bot.length - 1; i >= 0; i--) g.lineTo(...bot[i]); g.fill(); } top = []; bot = []; key = null; };
    for (let i = a; i < b; i++) {
      const v = [f.p[i], f.p[i + 1], f.q[i], f.q[i + 1]]; if (v.some(x => x === null || x === undefined)) { flush(); continue; }
      const o = f.o(i + 1), y = v.map(k => this.y(k)); if (y.some(k => k === null)) { flush(); continue; }
      const k = [o.color, o.top_color, o.bottom_color, o.top_value, o.bottom_value].join(); if (k !== key) { flush(); key = k; paint = o.color || null;
        if (o.top_color || o.bottom_color) { const t = this.y(o.top_value), u = this.y(o.bottom_value); if (t === null || u === null) paint = null; else { paint = g.createLinearGradient(0, t, 0, u); paint.addColorStop(0, o.top_color || 'transparent'); paint.addColorStop(1, o.bottom_color || 'transparent'); } }
        top.push([this.x(i), y[0]]); bot.push([this.x(i), y[2]]); }
      top.push([this.x(i + 1), y[1]]); bot.push([this.x(i + 1), y[3]]);
    }
    flush();
  }
  ends(l, W) {
    let x1 = this.x(l.x1, l.xloc), x2 = this.x(l.x2, l.xloc), y1 = this.y(l.y1), y2 = this.y(l.y2);
    if ([x1, x2, y1, y2].some(k => k === null || Number.isNaN(k))) return null;
    const e = tidy(l.extend), k = x2 === x1 ? null : (y2 - y1) / (x2 - x1), R = 'r,right,b,both'.split(',').includes(e), L = 'l,left,b,both'.split(',').includes(e);
    if (k !== null) { const go = (x, y, to) => [to, y + (to - x) * k], fwd = x2 > x1; if (R) { const m = fwd ? [x2, y2] : [x1, y1]; if (m[0] < W) { const n = go(...m, W); fwd ? [x2, y2] = n : [x1, y1] = n; } } if (L) { const m = fwd ? [x1, y1] : [x2, y2]; if (m[0] > 0) { const n = go(...m, 0); fwd ? [x1, y1] = n : [x2, y2] = n; } } }
    return [x1, y1, x2, y2];
  }
  line(g, l, W) {
    const e = this.ends(l, W); if (!e) return; const [x1, y1, x2, y2] = e;
    g.strokeStyle = g.fillStyle = css(l.color) || '#2962ff'; g.lineWidth = l.width || 1; g.setLineDash(DASH[l.style] || []);
    g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke(); g.setLineDash([]);
    const s = tidy(l.style), tip = (x, y, a) => { g.beginPath(); g.moveTo(x, y); g.lineTo(x - 9 * Math.cos(a - .4), y - 9 * Math.sin(a - .4)); g.lineTo(x - 9 * Math.cos(a + .4), y - 9 * Math.sin(a + .4)); g.fill(); }, an = Math.atan2(y2 - y1, x2 - x1);
    if (s === 'arrowright' || s === 'arrowboth') tip(x2, y2, an); if (s === 'arrowleft' || s === 'arrowboth') tip(x1, y1, an + Math.PI);
  }
  linefill(g, f, W) { const a = this.ends(f.line1, W), b = this.ends(f.line2, W); if (!a || !b || !f.color) return; g.fillStyle = f.color; g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(a[2], a[3]); g.lineTo(b[2], b[3]); g.lineTo(b[0], b[1]); g.fill(); }
  box(g, k, W) {
    let l = this.x(k.left, k.xloc), r = this.x(k.right, k.xloc), t = this.y(k.top), b = this.y(k.bottom); if ([l, r, t, b].some(v => v === null || Number.isNaN(v))) return;
    const e = tidy(k.extend); if (/^(r|right|b|both)$/.test(e)) r = W; if (/^(l|left|b|both)$/.test(e)) l = 0;
    if (css(k.bgcolor)) { g.fillStyle = k.bgcolor; g.fillRect(l, t, r - l, b - t); }
    if (css(k.border_color) && k.border_width) { g.strokeStyle = k.border_color; g.lineWidth = k.border_width; g.setLineDash(DASH[k.border_style] || []); g.strokeRect(l, t, r - l, b - t); g.setLineDash([]); }
    if (k.text) { const h = tidy(k.text_halign), v = tidy(k.text_valign); this.text(g, k.text, h === 'left' ? l + 4 : h === 'right' ? r - 4 : (l + r) / 2, v === 'top' ? Math.min(t, b) + 9 : v === 'bottom' ? Math.max(t, b) - 9 : (t + b) / 2, k.text_color, k.text_size, h === 'left' || h === 'right' ? h : 'center'); }
  }
  poly(g, p) {
    const q = (p.points || []).map(c => [this.x(p.xloc === 'bt' ? c.time : c.index, p.xloc), this.y(c.price)]).filter(c => c[0] !== null && c[1] !== null); if (q.length < 2) return;
    g.beginPath(); g.moveTo(...q[0]);
    if (p.curved) { for (let i = 1; i < q.length - 1; i++) g.quadraticCurveTo(q[i][0], q[i][1], (q[i][0] + q[i + 1][0]) / 2, (q[i][1] + q[i + 1][1]) / 2); g.lineTo(...q[q.length - 1]); } else for (const c of q.slice(1)) g.lineTo(...c);
    if (p.closed) g.closePath(); if (css(p.fill_color)) { g.fillStyle = p.fill_color; g.fill(); }
    g.strokeStyle = css(p.line_color) || '#2962ff'; g.lineWidth = p.line_width || 1; g.setLineDash(DASH[p.line_style] || []); g.stroke(); g.setLineDash([]);
  }
  px(s) { return typeof s === 'number' ? s || 12 : ({tiny: 9, small: 10, normal: 12, large: 16, huge: 22})[tidy(s).replace('size', '')] || 11; }
  text(g, s, x, y, c, size, align = 'center') { const f = this.px(size); g.font = f + 'px system-ui,sans-serif'; g.textAlign = align; g.textBaseline = 'middle'; g.fillStyle = c || this.ink; const L = String(s).split('\n'); L.forEach((t, i) => g.fillText(t, x, y + (i - (L.length - 1) / 2) * f * 1.2)); }
  glyph(g, s, x, y, r) {
    g.beginPath();
    const up = s.endsWith('up'), d = up ? -1 : 1;
    if (s.startsWith('triangle')) { g.moveTo(x, y + d * r); g.lineTo(x - r, y - d * r); g.lineTo(x + r, y - d * r); g.fill(); }
    else if (s.startsWith('arrow')) { g.moveTo(x, y + d * r * 1.3); g.lineTo(x - r, y); g.lineTo(x - r / 3, y); g.lineTo(x - r / 3, y - d * r * 1.3); g.lineTo(x + r / 3, y - d * r * 1.3); g.lineTo(x + r / 3, y); g.lineTo(x + r, y); g.fill(); }
    else if (s === 'circle') { g.arc(x, y, r, 0, 7); g.fill(); }
    else if (s === 'square') g.fillRect(x - r, y - r, 2 * r, 2 * r);
    else if (s === 'diamond') { g.moveTo(x, y - r); g.lineTo(x + r, y); g.lineTo(x, y + r); g.lineTo(x - r, y); g.fill(); }
    else if (s === 'flag') { g.fillRect(x - r, y - r, 1.5, 2 * r); g.fillRect(x - r, y - r, 1.8 * r, r); }
    else { g.lineWidth = 1.8; if (s === 'cross') { g.moveTo(x - r, y); g.lineTo(x + r, y); g.moveTo(x, y - r); g.lineTo(x, y + r); } else { g.moveTo(x - r, y - r); g.lineTo(x + r, y + r); g.moveTo(x + r, y - r); g.lineTo(x - r, y + r); } g.stroke(); }
  }
  bubble(g, s, x, y, text, c, tc, size, up) {
    const f = this.px(size), L = String(text || '').split('\n'); g.font = f + 'px system-ui,sans-serif';
    const w = Math.max(10, ...L.map(t => g.measureText(t).width)) + 10, h = L.length * f * 1.2 + 6, cy = up ? y + 6 + h / 2 : y - 6 - h / 2;
    g.fillStyle = c; g.beginPath(); g.roundRect ? g.roundRect(x - w / 2, cy - h / 2, w, h, 4) : g.rect(x - w / 2, cy - h / 2, w, h); g.fill();
    g.beginPath(); g.moveTo(x, y); g.lineTo(x - 5, y + (up ? 7 : -7)); g.lineTo(x + 5, y + (up ? 7 : -7)); g.fill();
    if (text) this.text(g, text, x, cy, tc || '#fff', size);
  }
  shape(g, s, i, H, sp) {
    const v = s.v[i]; if (v === null || v === undefined || v === false || v === 0 && s.arrow) return;
    const o = {...s.o, ...s.po(i)}, B = this.bars[i], x = this.x(i + (s.o.offset || 0)), loc = tidy(o.location) || 'abovebar', c = css(o.color) || (s.arrow ? (v > 0 ? '#1a9e86' : '#e0455a') : '#2962ff');
    let y = loc === 'top' ? 34 : loc === 'bottom' ? H - 12 : loc === 'absolute' ? this.y(typeof v === 'number' ? v : B.close) : this.y((loc === 'belowbar') === true ? B.low : B.high);
    if (y === null || x === null) return; const r = Math.min(7, Math.max(3.5, sp * .5)) * ({tiny: .8, large: 1.5, huge: 2})[tidy(o.size)] || Math.min(7, Math.max(3.5, sp * .5)), below = loc === 'belowbar' ? 1 : -1;
    const k = tidy(o.shape); g.fillStyle = g.strokeStyle = c;
    if (k.startsWith('label')) return this.bubble(g, k, x, y + (loc === 'absolute' ? 0 : below * 3), o.text, c, o.textcolor, o.size, k.endsWith('up'));
    if (loc.endsWith('bar')) y += below * (r + 5);
    if (o.style === 'char') this.text(g, o.char || '•', x, y, c, Math.max(11, r * 2.2)); else this.glyph(g, k || 'xcross', x, y, r);
    if (o.text) this.text(g, o.text, x, y + below * (r + 7), css(o.textcolor) || c, 10);
  }
  label(g, l) {
    const x = this.x(l.x, l.xloc), B = this.bars[Math.min(this.bars.length - 1, Math.max(0, Math.round(l.xloc === 'bt' ? this.idx(l.x) : l.x)))], yl = tidy(l.yloc);
    const y = this.y(yl === 'ab' || yl === 'abovebar' ? B.high : yl === 'bl' || yl === 'belowbar' ? B.low : l.y); if (x === null || y === null || Number.isNaN(y)) return;
    const s = tidy(l.style), c = css(l.color) || '#2962ff', tc = css(l.textcolor);
    if (s === 'none') return this.text(g, l.text, x, y, tc, l.size);
    if (s.startsWith('label')) { if (s === 'labelcenter' || s === 'labelleft' || s === 'labelright') { const f = this.px(l.size); g.font = f + 'px system-ui,sans-serif'; const w = g.measureText(l.text || '').width + 10, h = f + 8, cx = s === 'labelleft' ? x + w / 2 + 4 : s === 'labelright' ? x - w / 2 - 4 : x; g.fillStyle = c; g.fillRect(cx - w / 2, y - h / 2, w, h); return this.text(g, l.text, cx, y, tc || '#fff', l.size); } return this.bubble(g, s, x, y, l.text, c, tc, l.size, s.includes('up') || s.includes('lowerleft') && false); }
    g.fillStyle = g.strokeStyle = c; this.glyph(g, s, x, y, 5); if (l.text) this.text(g, l.text, x, y - 13, tc, l.size);
  }
  mark(g, m, sp) {
    const B = this.bars[m.i]; if (!B) return; const x = this.x(m.i), y = this.y(m.up ? B.low : B.high); if (y === null) return;
    const r = Math.min(6, Math.max(4, sp * .5)); g.fillStyle = m.c; this.glyph(g, m.up ? 'arrowup' : 'arrowdown', x, y + (m.up ? r + 6 : -r - 6), r);
    if (sp > 5) this.text(g, m.t, x, y + (m.up ? r + 22 : -r - 22), m.c, 10);
  }
}

// Heat behind the candles: how large each candle is against the middle range of the 100 candles before it.
class Heat {
  constructor() { this.B = []; this.lv = []; this.on = true; this.colors = []; const self = this; this.views = [{zOrder: () => 'bottom', renderer: () => ({draw: t => t.useMediaCoordinateSpace(s => self.paint(s.context, s.mediaSize))})}]; }
  attached({chart, requestUpdate}) { this.chart = chart; this.req = requestUpdate; }
  detached() { this.chart = null; }
  updateAllViews() {}
  paneViews() { return this.views; }
  look(colors, on) { this.colors = colors; this.on = on; this.req && this.req(); }
  data(B) { // everything again when candles were added or replaced, otherwise only the last one
    const n = B.length, z = this.B.length; if (n !== z || !n || B[0].openTime !== this.B[0]?.openTime || B[n - 1].openTime !== this.B[z - 1]?.openTime) this.lv = Heat.levels(B); else this.lv[n - 1] = Heat.level(Heat.range(B, n - 1), this.mid = Heat.middle(B, n - 1));
    this.B = B; this.req && this.req();
  }
  static range(B, i) { const b = B[i], c = i ? B[i - 1].close : b.open; return Math.max(b.high, c) - Math.min(b.low, c); }
  static level(r, m) { return !(m > 0) ? 0 : r >= 4 * m ? 3 : r >= 2.5 * m ? 2 : r >= 1.5 * m ? 1 : 0; }
  static middle(B, i) { const a = []; for (let k = Math.max(0, i - 100); k < i; k++) a.push(Heat.range(B, k)); return a.length < 30 ? 0 : a.sort((x, y) => x - y)[a.length >> 1]; }
  static levels(B) { // a sorted window that moves along, so that long histories stay fast
    const W = [], R = [], out = new Uint8Array(B.length), at = v => { let a = 0, b = W.length; while (a < b) { const m = (a + b) >> 1; W[m] < v ? a = m + 1 : b = m; } return a; };
    for (let i = 0; i < B.length; i++) { const r = Heat.range(B, i); out[i] = W.length < 30 ? 0 : Heat.level(r, W[W.length >> 1]); W.splice(at(r), 0, r); R.push(r); if (R.length > 100) W.splice(at(R[R.length - 101]), 1); } return out;
  }
  paint(g, {height: H}) {
    if (!this.on || !this.chart || !this.B.length) return; const T = this.chart.timeScale(), v = T.getVisibleLogicalRange(); if (!v) return; const x0 = T.logicalToCoordinate(0), sp = (T.logicalToCoordinate(1000) - x0) / 1000, b = Math.min(this.lv.length - 1, Math.ceil(v.to));
    for (let i = Math.max(0, Math.floor(v.from)); i <= b; i++) { const k = this.lv[i]; if (!k) continue; let j = i; while (j < b && this.lv[j + 1] === k) j++; g.fillStyle = this.colors[k - 1]; g.fillRect(x0 + (i - .5) * sp, 0, (j - i + 1) * sp, H); i = j; }
  }
}
