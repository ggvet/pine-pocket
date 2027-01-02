// The price chart and what scripts draw on it.
/* ---------- chart ---------- */
const col = v => { const e = el('i'); e.style.color = `var(${v})`; document.body.append(e); const c = getComputedStyle(e).color; e.remove(); const m = document.createElement('canvas').getContext('2d'); m.fillStyle = c; m.fillRect(0, 0, 1, 1); const d = m.getImageData(0, 0, 1, 1).data; return `rgb(${d[0]},${d[1]},${d[2]})`; };
const hex = v => '#' + col(v).match(/\d+/g).slice(0, 3).map(x => (+x).toString(16).padStart(2, '0')).join('');
let C = {}, TONE = {};
const theme = () => { C = {bg: col('--bg'), ink: col('--ink'), soft: col('--soft'), line: col('--line'), up: col('--rise'), dn: col('--fall'), heat: [1, 2, 3].map(i => col('--heat' + i))}; TONE = Object.fromEntries(['calm', 'cool', 'warm', 'rise', 'fall'].map(k => [k, hex('--' + k)])); document.querySelector('meta[name=theme-color]').content = hex('--bg'); };
// The look is kept apart from everything else, so that it is there before the first paint: theme dark, light or system, candles green or blue, heat on or off.
let look = {theme: 'dark', candles: 'green', heat: true}; try { look = {...look, ...JSON.parse(localStorage.getItem('pine-pocket-look') || '{}')}; } catch {}
const wear = () => { const d = document.documentElement.dataset; d.theme = ['light', 'system'].includes(look.theme) ? look.theme : 'dark'; d.candles = look.candles === 'blue' ? 'blue' : 'green'; try { localStorage.setItem('pine-pocket-look', JSON.stringify(look)); } catch {} };
wear(); theme();
const dt = (s, o) => new Date(s * 1000).toLocaleString(undefined, o);
const chart = LC.createChart($('chart'), {autoSize: true, rightPriceScale: {borderVisible: false}, timeScale: {borderVisible: false, timeVisible: true, rightOffset: 6, barSpacing: 7,
  tickMarkFormatter: (t, k) => k === 0 ? dt(t, {year: 'numeric'}) : k === 1 ? dt(t, {month: 'short'}) : k === 2 ? dt(t, {day: 'numeric', month: 'short'}) : dt(t, {hour: '2-digit', minute: '2-digit'})},
  localization: {timeFormatter: t => dt(t, tfMs(S.tf) >= 864e5 ? {dateStyle: 'medium'} : {day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'})}, crosshair: {mode: 0}, trackingMode: {exitMode: 0}});
const candles = chart.addSeries(LC.CandlestickSeries, {});
const faint = () => { const a = C.line.match(/\d+/g); return `rgba(${a.slice(0, 3)},.6)`; };
const heat = new Heat(); candles.attachPrimitive(heat);
const paintChart = () => { heat.look(C.heat, look.heat !== false); $('heatkey').hidden = look.heat === false; chart.applyOptions({layout: {background: {color: C.bg}, textColor: C.soft, fontFamily: 'Archivo, system-ui, sans-serif', panes: {separatorColor: C.line}, attributionLogo: true}, grid: {vertLines: {visible: false}, horzLines: {color: faint()}}}); candles.applyOptions({upColor: C.up, downColor: C.dn, wickUpColor: C.up, wickDownColor: C.dn, borderVisible: false}); };
paintChart();
document.fonts?.load('12px Archivo').then(() => chart.applyOptions({layout: {fontFamily: 'Archivo, system-ui, sans-serif'}})).catch(() => {}); // the chart draws text on a canvas, which does not wait for the font
const retheme = () => { theme(); paintChart(); ovDraw(); Object.values(V).forEach(v => { for (const d of v.draws) d.ink = C.ink; }); };
matchMedia('(prefers-color-scheme:dark)').addEventListener('change', retheme);
new MutationObserver(retheme).observe(document.documentElement, {attributes: true, attributeFilter: ['data-theme', 'data-candles']});

const V = {}; // what is on screen, by layer id
const shown = l => l.on !== false && l.vis?.[S.tf] !== false;
const hexa = c => { c = String(c || ''); return /^#[0-9a-f]{8}$/i.test(c) ? c.toUpperCase() : /^#[0-9a-f]{6}$/i.test(c) ? c.toUpperCase() + 'FF' : null; };
const kindOf = p => String(p.o.style || 'style_line').replace('style_', '');
// The person's own look for a script is applied on top of what the script returns.
function styled(l, R) {
  const st = l.style || {}; if (!Object.keys(st).length) return R;
  return {...R, plots: R.plots.map(p => { const s = st[p.key]; if (!s) return p; const map = s.map || {}, re = c => map[hexa(c)] || c, fix = o => { if (!o) return o; const n = {...o}; for (const k of ['color', 'textcolor', 'wickcolor', 'bordercolor', 'top_color', 'bottom_color']) if (n[k]) n[k] = re(n[k]); return n; };
    const o = fix(p.o); if (s.hide) o.display = 'none'; if (s.w) o.linewidth = s.w; if (s.style) kindOf(p) === 'hline' ? o.linestyle = s.style : o.style = 'style_' + s.style; if (kindOf(p) === 'hline' && !o.color && map['#787B86FF']) o.color = map['#787B86FF'];
    let po = p.same ? fix(p.po) : p.po.map(fix); if (kindOf(p) === 'hline' && p.same && !po.color && o.color) po = {...po, color: o.color}; return {...p, o, po}; }), draw: st._draw?.hide ? {} : st._table?.hide ? {...R.draw, tables: []} : R.draw};
}
const decimals = t => Math.max(0, Math.min(8, Math.round(-Math.log10(t))));
const fmt = v => typeof v !== 'number' ? '' : Math.abs(v) >= 1e6 ? Intl.NumberFormat(undefined, {notation: 'compact', maximumFractionDigits: 2}).format(v) : v.toLocaleString(undefined, {maximumFractionDigits: Math.abs(v) < 1 ? 6 : Math.abs(v) < 100 ? 3 : 2});

function drawCandles() {
  let over = null; for (const l of S.layers) if (shown(l) && V[l.id]?.bar) over = V[l.id].bar;
  heat.data(bars); candles.setData(bars.map((b, i) => { const o = {time: b.openTime / 1000, open: b.open, high: b.high, low: b.low, close: b.close}, c = over && over(i); if (c) o.color = o.wickColor = c; return o; }));
}
function drop(id) { const v = V[id]; if (!v) return; for (const [s, d] of v.att) try { s.detachPrimitive(d); } catch {} for (const s of v.series) try { chart.removeSeries(s); } catch {} v.tables.forEach(t => t.remove()); delete V[id]; }

function show(layer, raw) {
  const R = styled(layer, raw);
  const styleOf = p => { const s = String(p.o.style || 'style_line').replace('style_', ''); return s; };
  const isPlot = p => !['shape', 'char', 'fill', 'background', 'barcolor'].includes(styleOf(p));
  const po = p => i => p.same ? p.po : p.po[i] || {};
  const vis = p => p.o.display !== 'none' && p.o.display !== 0;
  const over = p => R.overlay || !!p.o.force_overlay;
  const lines = R.plots.filter(p => isPlot(p) && vis(p) && !(styleOf(p) === 'hline' && over(p)));
  const sig = [R.overlay, ...lines.map(p => p.key + styleOf(p) + p.o.linewidth + over(p))].join('|') + lines.length;
  let v = V[layer.id];
  if (!v || v.sig !== sig) {
    drop(layer.id);
    v = V[layer.id] = {sig, series: [], att: [], draws: [], tables: []};
    const pane = R.overlay ? 0 : chart.panes().length;
    for (const p of lines) {
      const st = {style: styleOf(p), width: p.o.linewidth || 1, base: p.o.histbase ?? 0, dash: p.o.linestyle};
      const s = chart.addCustomSeries(new PlotView(st), {priceLineVisible: false, lastValueVisible: false, ...(over(p) ? {autoscaleInfoProvider: () => null} : {}), priceFormat: over(p) ? {type: 'price', precision: decimals(info.tick), minMove: info.tick} : {type: 'custom', minMove: 1e-8, formatter: fmt}}, over(p) ? 0 : pane);
      v.series.push(s);
    }
    // A pane needs one series even when a script only draws shapes or tables.
    if (!R.overlay && !lines.some(p => !over(p))) { const s = chart.addCustomSeries(new PlotView({style: 'line'}), {lastValueVisible: false, priceLineVisible: false}, pane); v.series.push(s); v.dummy = s; }
    const own = R.overlay ? candles : v.dummy || v.series[lines.findIndex(p => !over(p))];
    v.own = own;
    for (const s of R.overlay ? [candles] : [own, candles]) { const d = new DrawLayer(); d.ink = C.ink; s.attachPrimitive(d); v.att.push([s, d]); v.draws.push(d); }
    if (!R.overlay) try { chart.panes()[0].setStretchFactor(3); own.getPane().setStretchFactor(1); } catch {}
  }
  v.R = R; v.raw = raw;
  const n = bars.length, T = bars.map(b => b.openTime / 1000);
  const tagged = new Set(); // plots of one script with the same last value and colour share one price-scale label
  lines.forEach((p, k) => {
    const off = p.o.offset || 0, f = po(p), hl = styleOf(p) === 'hline';
    v.series[k].setData(T.map((time, i) => { const j = i - off, x = j >= 0 && j < n ? p.v[j] : null; if (x === null || x === undefined || Array.isArray(x) && x.some(q => q === null)) return {time}; const o = f(j); return {time, v: x, i, c: o.color || (hl ? '#787b86' : null), wick: o.wickcolor, border: o.bordercolor}; }));
    const last = f(n - 1); if (last.color) v.series[k].applyOptions({color: last.color.slice(0, 7)});
    let lv = null; for (let i = n - 1; i >= 0 && lv === null; i--) lv = typeof p.v[i] === 'number' ? p.v[i] : null; const id = [over(p), hexa(last.color), lv === null ? '' : over(p) ? lv.toFixed(decimals(info.tick)) : fmt(lv)].join(), twin = lv !== null && tagged.has(id); if (!hl) tagged.add(id);
    v.series[k].applyOptions({visible: shown(layer), lastValueVisible: !hl && layer.tags !== false && !twin});
  });
  if (!R.overlay && v.off !== !shown(layer)) { v.off = !shown(layer); try { v.own.getPane().setStretchFactor(v.off ? .1 : 1); } catch {} }
  if (v.dummy) v.dummy.setData(T.map(time => ({time, v: 0, c: null})));
  const D = R.draw, blank = {bg: [], fills: [], linefills: [], boxes: [], lines: [], polys: [], shapes: [], labels: [], marks: []}, val = k => R.plots.find(p => p.key === k)?.v || [];
  const bg = R.plots.filter(p => styleOf(p) === 'background' && vis(p)), sh = R.plots.filter(p => ['shape', 'char'].includes(styleOf(p)) && vis(p));
  const hOver = R.plots.filter(p => styleOf(p) === 'hline' && over(p) && vis(p));
  const pick = main => ({...blank,
    bg: bg.filter(p => over(p) === main).map(p => ({c: i => po(p)(i).color, off: p.o.offset})),
    fills: R.plots.filter(p => styleOf(p) === 'fill' && vis(p) && R.overlay === main).map(p => ({p: val(p.o.plot1), q: val(p.o.plot2), o: po(p)})),
    shapes: sh.filter(p => over(p) === main).map(p => ({v: p.v, o: p.o, po: po(p), arrow: p.v.some(x => typeof x === 'number' && x < 0) && /arrow/.test(JSON.stringify(p.po))})),
    lines: [...(D.lines || []).filter(x => (R.overlay || !!x.force_overlay) === main), ...(main ? hOver.map(p => ({x1: 0, x2: 1, y1: p.v[n - 1], y2: p.v[n - 1], extend: 'both', color: p.o.color || '#787b86', width: p.o.linewidth, style: p.o.linestyle})) : [])],
    linefills: (D.linefills || []).filter(x => (R.overlay || !!x.force_overlay) === main), boxes: (D.boxes || []).filter(x => (R.overlay || !!x.force_overlay) === main),
    polys: (D.polylines || []).filter(x => (R.overlay || !!x.force_overlay) === main), labels: (D.labels || []).filter(x => (R.overlay || !!x.force_overlay) === main),
    marks: main && R.strat ? [...R.strat.closed, ...R.strat.opened].flatMap(t => [{i: t.ei, up: t.side === 'Long', t: t.id, c: t.side === 'Long' ? C.up : C.dn}, ...(t.xi !== undefined && t.xi !== null ? [{i: t.xi, up: t.side !== 'Long', t: 'Exit', c: C.soft}] : [])]) : []});
  const off = !shown(layer);
  if (R.overlay) v.draws[0].set(off ? null : pick(true), bars, tfMs(S.tf)); else { v.draws[0].set(off ? null : pick(false), bars, tfMs(S.tf)); v.draws[1].set(off ? null : pick(true), bars, tfMs(S.tf)); }
  const bc = R.plots.find(p => styleOf(p) === 'barcolor'); v.bar = bc ? i => po(bc)(i).color : null;
  v.tables.forEach(t => t.remove()); v.tables = off ? [] : (D.tables || []).filter(t => t.cells && t.cells.some(r => (r || []).some(Boolean))).map(t => table(t, v));
}
function table(t, v) {
  const e = el('table', {className: 'tb'}), P = String(t.position || 'top_right').replace('position_', '').split('_');
  if (t.bgcolor) e.style.background = t.bgcolor; if (t.frame_width) e.style.border = `${t.frame_width}px solid ${t.frame_color || C.line}`;
  const used = t.cells.map(r => (r || []).some(Boolean)), cols = t.cells.reduce((m, r) => { (r || []).forEach((c, i) => c && m.add(i)); return m; }, new Set()), R = t.cells.filter((r, i) => used[i]).map(r => (r || []).filter((c, i) => cols.has(i))); // rows and columns never written to are not drawn
  if (R.length > 8) e.classList.add('big');
  for (const row of R) { const tr = el('tr'); for (const c of row || []) { if (c && c._merged && !(c._merge_parent === null)) continue; const td = el('td', {textContent: c?.text ?? ''}); if (c?.bgcolor) td.style.background = c.bgcolor; td.style.color = c?.text_color || C.ink; td.style.textAlign = c?.text_halign || 'center'; if (t.border_width) td.style.border = `${t.border_width}px solid ${t.border_color || C.line}`; tr.append(td); } e.append(tr); }
  e._pos = P; e._v = v; $('wrap').append(e); return e;
}

/* legends and tables follow the panes */
let legs = [], hover = null;
function layout() {
  const ps = chart.panes(), tops = []; let y = 0; for (const p of ps) { tops.push(y); y += p.getHeight() + 1; }
  const rw = chart.priceScale('right').width(); $('scale').style.right = $('latest').style.right = rw + 6 + 'px'; $('latest').style.top = (ps[0]?.getHeight() || 0) - 86 + 'px'; $('scale').style.top = (ps[0]?.getHeight() || 0) - 40 + 'px'; $('heatkey').style.top = (ps[0]?.getHeight() || 0) - 32 + 'px';
  for (const [e, own] of legs) { let k = 0; try { k = own ? own.getPane().paneIndex() : 0; } catch {} e.style.top = (tops[k] || 0) + 4 + 'px'; }
  for (const v of Object.values(V)) for (const e of v.tables) { let k = 0; try { k = v.R.overlay ? 0 : v.own.getPane().paneIndex(); } catch {} const h = ps[k]?.getHeight() || 0, [a, b] = e._pos; const under = a === 'top' ? Math.max(0, ...legs.filter(([, own]) => { try { return (own ? own.getPane().paneIndex() : 0) === k; } catch { return false; } }).map(([q]) => q.offsetHeight)) : 0; e.style.top = (tops[k] || 0) + (a === 'top' ? 8 + under : a === 'bottom' ? h - e.offsetHeight - (k === 0 && b !== 'left' ? 46 : 6) : (h - e.offsetHeight) / 2) + 'px'; if (b === 'left') e.style.left = '6px'; else if (b === 'center') { e.style.left = '50%'; e.style.transform = 'translateX(-50%)'; } else e.style.right = rw + 6 + 'px'; }
}
function legend() {
  $('testb').hidden = !S.layers.some(l => V[l.id]?.R?.strat);
  legs.forEach(l => l[0].remove()); legs = []; for (const v of Object.values(V)) v.leg = null;
  const main = el('div', {className: 'leg'}); $('wrap').append(main); legs.push([main, null]);
  const folded = S.names === false;
  for (const l of folded ? [] : S.layers) {
    const v = V[l.id], s = byId(l.sid); if (!s) continue;
    const b = el('button', {textContent: v?.R?.title || s.name, className: shown(l) ? '' : 'off'}); if (l.err) { b.classList.add('dn'); b.textContent += ': error'; } else if (l.busy && !v) b.textContent += ' …';
    if (v && !l.err && shown(l) && l.vals !== false) { const box = el('span'); b.append(box); v.leg = box; }
    b.onclick = () => layerSheet(l);
    if (v && !v.R.overlay && !l.err) { const d = el('div', {className: 'leg'}, b); $('wrap').append(d); legs.push([d, v.own]); } else main.append(b);
  }
  // Arrow under the names: hides or shows them on every pane. Red while a hidden script has an error.
  if (S.layers.length) { const f = el('button', {className: 'fold' + (folded && S.layers.some(l => l.err) ? ' dn' : ''), ariaLabel: folded ? 'Show script names' : 'Hide script names'}); f.innerHTML = `<svg viewBox="0 0 24 24"><path d="${folded ? 'M6 9l6 6 6-6' : 'M6 15l6-6 6 6'}"/></svg>`; if (folded) f.append(String(S.layers.length)); f.setAttribute('aria-expanded', !folded); f.onclick = () => { S.names = folded; saveS(); legend(); uncross(); }; main.append(f); }
  values(); layout();
}
// Tapping a button over the chart must not leave the crosshair, and the old bar's price, behind it.
const uncross = () => { for (const t of [0, 60, 350]) setTimeout(() => { chart.clearCrosshairPosition(); hover = null; values(); }, t); };
// Appears when the newest bar is off screen, and goes back to it.
function latest() { const r = chart.timeScale().getVisibleLogicalRange(); $('latest').hidden = !r || !bars.length || r.to >= bars.length - 1 && r.from <= bars.length - 1; }
$('latest').onclick = () => {
  const p = chart.priceScale('right'), r = p.getVisibleRange?.(), px = bars[bars.length - 1].close; chart.timeScale().scrollToRealTime(); uncross();
  if (S.scale.auto === false && r && (px > r.to || px < r.from) && !S.scale.log) { const h = (r.to - r.from) / 2; p.setVisibleRange({from: px - h, to: px + h}); } // with a manual scale, bring the price back into view too
};
function values() {
  const i = hover ?? bars.length - 1;
  for (const l of S.layers) { const v = V[l.id]; if (!v?.leg) continue; const k0 = i - (v.draws[0]?.off || 0); /* older bars may have been added since this script last ran */ v.leg.replaceChildren(...v.R.plots.filter(p => p.o.display !== 'none' && !/shape|char|fill|background|barcolor|hline|candle|bar$/.test(p.o.style || '') && typeof p.v[k0] === 'number').filter((p, k, A) => { const key = q => fmt(q.v[k0]) + (((q.same ? q.po : q.po[k0]) || {}).color || ''); return A.findIndex(q => key(q) === key(p)) === k; }).slice(0, 4).map(p => { const e = el('i', {textContent: fmt(p.v[k0])}); e.style.color = ((p.same ? p.po : p.po[k0]) || {}).color || ''; return e; })); }
  const b = bars[i], p = bars[i - 1]; if (!b) return; const ch = p ? (b.close / p.close - 1) * 100 : 0, d = decimals(info.tick);
  $('px').replaceChildren(b.close.toLocaleString(undefined, {minimumFractionDigits: d, maximumFractionDigits: d}), el('small', {className: ch >= 0 ? 'up' : 'dn', textContent: (ch >= 0 ? '+' : '') + ch.toFixed(2) + '% this bar'}));
}
chart.timeScale().subscribeVisibleLogicalRangeChange(() => { latest(); clearTimeout(edgeT); edgeT = setTimeout(edge, 150); }); let edgeT;
chart.subscribeCrosshairMove(m => { const i = m.time !== undefined && m.logical !== undefined ? Math.round(m.logical) : null; hover = i !== null && i >= 0 && i < bars.length ? i : null; hoverX = m.point ? m.point.x : 0; values(); ohlc(); });
/* bar details: shown while a finger presses the chart (or a mouse is over it), on the side away from the finger */
let hoverX = 0, finger = false, touched = 0;
$('chart').addEventListener('touchstart', () => { finger = true; touched = Date.now(); }, {capture: true, passive: true});
for (const t of ['touchend', 'touchcancel']) addEventListener(t, e => { if (e.touches.length) return; const was = finger; finger = false; touched = Date.now(); if (was) uncross(); ohlc(); }, {capture: true, passive: true});
function ohlc() {
  const e = $('ohlc'), b = hover === null ? null : bars[hover]; e.hidden = !b || !finger && Date.now() - touched < 1000 || !!D.tool || !!D.grab; if (e.hidden) return;
  const d = decimals(info.tick), n = v => v.toLocaleString(undefined, {minimumFractionDigits: d, maximumFractionDigits: d}), p = bars[hover - 1], ch = b.close - (p ? p.close : b.open), pc = ch / (p ? p.close : b.open) * 100, c = b.close >= b.open ? 'up' : 'dn', sg = ch >= 0 ? '+' : '-';
  const x = symbols.find(k => k.id === S.symbol), unit = x?.c === 'Crypto' && x.n.includes(' / ') ? ' ' + x.n.split(' / ')[0] : '', vol = b.volume ? (b.volume >= 1e4 ? Intl.NumberFormat(undefined, {notation: 'compact', maximumFractionDigits: 2}).format(b.volume) : b.volume.toLocaleString(undefined, {maximumFractionDigits: 2})) + unit : 'No data';
  const day = tfMs(S.tf) >= 864e5, when = new Date(b.openTime).toLocaleString(undefined, day ? {weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC'} : {weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'});
  const row = (k, v, s = '') => el('div', {}, el('span', {textContent: k}), el('span', {textContent: v, className: s}));
  e.replaceChildren(el('b', {textContent: when}), row('Open', n(b.open), c), row('High', n(b.high), c), row('Low', n(b.low), c), row('Close', n(b.close), c), row('Change', sg + n(Math.abs(ch)) + ' (' + sg + Math.abs(pc).toFixed(2) + '%)', ch >= 0 ? 'up' : 'dn'), row('Volume', vol));
  const w = chart.timeScale().width(), left = hoverX > w / 2; e.style.left = left ? '8px' : ''; e.style.right = left ? '' : chart.priceScale('right').width() + 8 + 'px';
}
setInterval(() => { if (!$('v-chart').hidden && !document.hidden) layout(); }, 400);
