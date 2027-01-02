{
const $ = id => document.getElementById(id), LC = LightweightCharts;
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter(k => k !== null && k !== undefined)); return e; };
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const TFS = [['1','1m'],['5','5m'],['15','15m'],['30','30m'],['60','1h'],['240','4h'],['D','1D'],['W','1W'],['M','1M']];
const tfMs = t => ({D: 864e5, W: 6048e5, M: 2592e6})[t] || t * 6e4;
let toastT; const toast = (m, ms = 3200) => { $('toast').textContent = m; $('toast').hidden = false; clearTimeout(toastT); toastT = setTimeout(() => $('toast').hidden = true, ms); };

/* ---------- storage: IndexedDB, falling back to memory ---------- */
let db = null, storeOK = true;
const openDb = () => new Promise(res => { try { const r = indexedDB.open('pine-pocket', 1); r.onupgradeneeded = () => { for (const s of ['scripts', 'data']) r.result.createObjectStore(s, {keyPath: 'id'}); r.result.createObjectStore('kv'); }; r.onsuccess = () => res(r.result); r.onerror = () => res(null); } catch { res(null); } });
const tx = (s, mode, f) => new Promise((res, rej) => { if (!db) return res(undefined); const t = db.transaction(s, mode), q = f(t.objectStore(s)); t.oncomplete = () => res(q.result); t.onerror = t.onabort = () => rej(t.error); });
const put = (s, v, k) => tx(s, 'readwrite', o => k ? o.put(v, k) : o.put(v)).catch(() => toast('Could not save. Phone storage may be full.'));

/* ---------- state ---------- */
let scripts = [], sets = [], S = {symbol: 'BTCUSDT', tf: '60', layers: [], open: null, scale: {}, fav: ['BTCUSDT', 'ETHUSDT', 'xyz:SP500', 'xyz:XYZ100', 'xyz:GOLD', 'xyz:EUR', 'xyz:NVDA', 'xyz:TSLA'], layout: null}, layouts = [], symbols = [], tdKey = '';
let bars = [], info = {tick: .01, quote: 'USDT'}, live = true, ws = null, loadNo = 0, baseTf = '60';
const saveS = () => put('kv', S, 'state');
const byId = id => scripts.find(s => s.id === id);

/* ---------- engine ---------- */
let mineRaw = null, wk = null, wurl = null, jobs = new Map(), jn = 0, chain = Promise.resolve();
async function worker() {
  if (wk) return wk;
  if (!wurl) { const t = await Promise.all(['vendor/pinets.js', 'data.js', 'worker.js'].map(async u => { const r = await fetch(u); if (!r.ok) throw new Error('The Pine engine did not load. Check your connection and reopen the app.'); return r.text(); })); wurl = URL.createObjectURL(new Blob(['var window=self;\n', t[0], '\n', t[1], '\n', t[2]], {type: 'text/javascript'})); }
  wk = new Worker(wurl); if (mineRaw) wk.postMessage({op: 'mine', data: mineRaw});
  wk.onmessage = ({data}) => { const j = jobs.get(data.id); if (!j) return; jobs.delete(data.id); clearTimeout(j.t); data.err ? j.no(new Error(data.err)) : j.ok(data.ok); };
  wk.onerror = e => { const x = [...jobs.values()]; jobs.clear(); wk = null; x.forEach(j => { clearTimeout(j.t); j.no(new Error(e.message || 'The Pine engine stopped.')); }); };
  return wk;
}
const call = m => { const p = chain.then(async () => { const w = await worker(); return new Promise((ok, no) => { const id = ++jn, t = setTimeout(() => { jobs.delete(id); w.terminate(); wk = null; no(new Error('Stopped after 30 seconds. The script may be too heavy or stuck in a loop.')); }, 30000); jobs.set(id, {ok, no, t, at: Date.now()}); w.postMessage({...m, id}); }); }); chain = p.catch(() => {}); return p; };

// Leaving a chart stops a long calculation for it, so the next chart does not wait.
const stopOld = () => { const x = [...jobs.values()]; if (!wk || !x.some(j => Date.now() - j.at > 800)) return; jobs.clear(); wk.terminate(); wk = null; x.forEach(j => { clearTimeout(j.t); j.no(new Error('Stopped')); }); };

/* ---------- chart ---------- */
const col = v => { const e = el('i'); e.style.color = `var(${v})`; document.body.append(e); const c = getComputedStyle(e).color; e.remove(); const m = document.createElement('canvas').getContext('2d'); m.fillStyle = c; m.fillRect(0, 0, 1, 1); const d = m.getImageData(0, 0, 1, 1).data; return `rgb(${d[0]},${d[1]},${d[2]})`; };
let C = {};
const theme = () => { C = {bg: col('--bg'), ink: col('--ink'), soft: col('--soft'), line: col('--line'), up: col('--rise'), dn: col('--fall')}; };
theme();
const dt = (s, o) => new Date(s * 1000).toLocaleString(undefined, o);
const chart = LC.createChart($('chart'), {autoSize: true, rightPriceScale: {borderVisible: false}, timeScale: {borderVisible: false, timeVisible: true, rightOffset: 6, barSpacing: 7,
  tickMarkFormatter: (t, k) => k === 0 ? dt(t, {year: 'numeric'}) : k === 1 ? dt(t, {month: 'short'}) : k === 2 ? dt(t, {day: 'numeric', month: 'short'}) : dt(t, {hour: '2-digit', minute: '2-digit'})},
  localization: {timeFormatter: t => dt(t, tfMs(S.tf) >= 864e5 ? {dateStyle: 'medium'} : {day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'})}, crosshair: {mode: 0}, trackingMode: {exitMode: 0}});
const candles = chart.addSeries(LC.CandlestickSeries, {});
const paintChart = () => { chart.applyOptions({layout: {background: {color: C.bg}, textColor: C.soft, panes: {separatorColor: C.line}, attributionLogo: true}, grid: {vertLines: {color: C.line + ''}, horzLines: {color: C.line}}}); candles.applyOptions({upColor: C.up, downColor: C.dn, wickUpColor: C.up, wickDownColor: C.dn, borderVisible: false}); };
paintChart();
const retheme = () => { theme(); paintChart(); Object.values(V).forEach(v => { for (const d of v.draws) d.ink = C.ink; }); };
matchMedia('(prefers-color-scheme:dark)').addEventListener('change', retheme);
new MutationObserver(retheme).observe(document.documentElement, {attributes: true, attributeFilter: ['data-theme']});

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
  candles.setData(bars.map((b, i) => { const o = {time: b.openTime / 1000, open: b.open, high: b.high, low: b.low, close: b.close}, c = over && over(i); if (c) o.color = o.wickColor = c; return o; }));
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
  const rw = chart.priceScale('right').width(); $('scale').style.right = $('latest').style.right = rw + 6 + 'px'; $('latest').style.top = (ps[0]?.getHeight() || 0) - 86 + 'px'; $('scale').style.top = (ps[0]?.getHeight() || 0) - 40 + 'px';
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

/* ---------- running scripts ---------- */
async function runLayer(l) {
  const s = byId(l.sid); if (!s || !bars.length) return;
  const no = loadNo, B = bars; l.busy = true;
  try {
    const R = await call({op: 'run', code: s.code, inputs: l.inputs, props: l.props, symbol: Src.label(S.symbol).replace(/[^A-Za-z0-9._-]/g, '').toUpperCase(), coin: S.symbol, src: live ? Src.kind(S.symbol) : 'file', kind: catOf(S.symbol), key: tdKey, tf: S.tf, bars: B, tick: info.tick, quote: info.quote, live});
    if (no !== loadNo || !S.layers.includes(l) || B[0].openTime !== bars[0].openTime) return; l.err = null; l.ms = R.ms;
    while (R.plots[0] && R.plots[0].v.length < bars.length) for (const p of R.plots) { p.v.push(null); if (!p.same) p.po.push(null); }
    show(l, R);
  } catch (e) { if (no !== loadNo) return; l.err = e.message; drop(l.id); }
  finally { l.busy = false; }
}
async function runAll() { const no = loadNo; for (const l of [...S.layers]) { if (no !== loadNo) return; await runLayer(l); } if (no !== loadNo) return; drawCandles(); legend(); }
let tickT = null;
const tickRun = () => { if (tickT || !S.layers.length) return; const heavy = S.layers.reduce((a, l) => a + (l.ms || 0), 0); tickT = setTimeout(async () => { if (!document.hidden && !$('v-chart').hidden) await runAll(); tickT = null; }, Math.max(3000, heavy * 6)); };

/* ---------- market data ---------- */
const catOf = id => { const c = (symbols.find(x => x.id === id) || {}).c || (id.startsWith('my:') ? 'Macro' : id.startsWith('td:') ? id.includes('/') ? 'Forex' : 'Stocks' : id.startsWith('kr:') ? 'Crypto' : id.includes(':') ? 'Stocks' : 'Crypto'); return ({Crypto: 'crypto', Forex: 'forex', Indices: 'index', Commodities: 'commodity', Macro: 'index'})[c] || 'stock'; };
let lastGood = null, pollT = null, retry = 5000;
/* older bars load as the chart is scrolled back, up to MAX_BARS so that scripts stay quick on a phone */
const MAX_BARS = 20000, PAGE = {binance: 2000, okx: 1500, hl: 2000, td: 5000};
let oldBusy = false, atStart = false, oldWait = 0, told = false;
const pause = t => new Promise(r => setTimeout(r, t));
async function older(want = 1, quiet = false) { // want: number of pages, or with quiet the total number of bars to reach
  const k = Src.kind(S.symbol); if (oldBusy || atStart || !live || !PAGE[k] || bars.length >= MAX_BARS || !quiet && Date.now() < oldWait) return 0;
  const no = loadNo; let buf = [], end = bars[0].openTime; oldBusy = true;
  try {
    for (let i = 0; quiet ? bars.length + buf.length < want : i < want && bars.length + buf.length < MAX_BARS; i++) {
      let rows = []; try { rows = (await Src.bars(S.symbol, S.tf, {end: end - 1, limit: PAGE[k], key: tdKey})).filter(b => b.openTime < end); } catch (e) { if (e.status !== 400) { oldWait = Date.now() + 15000; if (no === loadNo && !quiet) toast(e.message); break; } }
      if (no !== loadNo) return 0; if (!rows.length) { atStart = true; break; } buf = rows.concat(buf); end = buf[0].openTime;
    }
    while ((D.grab || D.live) && no === loadNo) await pause(300); // never shift the bars under a finger that is drawing
    if (no !== loadNo || !buf.length) return 0;
    const n = buf.length, view = chart.timeScale().getVisibleLogicalRange(); bars = buf.concat(bars); hover = null;
    for (const v of Object.values(V)) { const f = v.bar; if (f) v.bar = i => i < n ? null : f(i - n); for (const d of v.draws) d.off = (d.off || 0) + n; }
    OV.off = (OV.off || 0) + n; drawCandles(); D.data(bars, tfMs(S.tf)); ovAsk(); if (view) chart.timeScale().setVisibleLogicalRange({from: view.from + n, to: view.to + n});
    await runAll(); return n;
  } finally { oldBusy = false; if (no === loadNo) edge(); }
}
// After a chart opens, its history is filled in on its own, in steps. It stops early when the scripts on the chart become slow on this device.
async function fillHistory(no) {
  for (const goal of [5000, 10000, MAX_BARS]) {
    if (no !== loadNo || atStart || !live) return; if (bars.length >= goal) continue;
    if (S.layers.reduce((t, l) => t + (l.ms || 0), 0) > 4000) return;
    while (oldBusy || document.hidden) { await pause(500); if (no !== loadNo) return; }
    if (!await older(goal, true) && !atStart) return;
  }
}
// Charts already filled in are remembered while the app is open, so going back to one is quick and costs fewer requests.
const kept = new Map(); let loadedKey = null;
const keep = () => { if (!loadedKey || !live || bars.length < 2100) return; kept.delete(loadedKey); kept.set(loadedKey, {bars, atStart}); if (kept.size > 6) kept.delete(kept.keys().next().value); };
const contract = () => live && ((/^(okx|hl|krx)$/.test(Src.kind(S.symbol)) && catOf(S.symbol) === 'stock') || Src.kind(S.symbol) === 'kr' && catOf(S.symbol) === 'forex');
function edge() { // what to do when the left edge of the data is on screen
  const r = chart.timeScale().getVisibleLogicalRange(); if (!r || !bars.length) return; $('full').hidden = !(contract() && r.from < 5);
  if (r.from < 40) { if (!atStart && PAGE[Src.kind(S.symbol)] && live && bars.length < MAX_BARS) older(); else if (r.from < 0 && live && !told) { told = true; toast(bars.length >= MAX_BARS ? `${MAX_BARS.toLocaleString()} bars loaded, the most this app keeps. Use a higher timeframe to go further back.` : 'First bar available here: ' + new Date(bars[0].openTime).toLocaleDateString(undefined, {dateStyle: 'medium'})); } }
}
async function tickFor(id, B) {
  const k = Src.kind(id), px = B[B.length - 1].close;
  if (k === 'binance') try { const r = await (await fetch('https://data-api.binance.vision/api/v3/exchangeInfo?symbol=' + id)).json(), q = r.symbols[0]; return {tick: +q.filters.find(f => f.filterType === 'PRICE_FILTER').tickSize, quote: q.quoteAsset}; } catch {}
  const tk = (symbols.find(x => x.id === id) || {}).tk; if (tk) return {tick: tk, quote: k === 'okx' ? 'USDT' : id.slice(-3)};
  if (k !== 'hl') { let d = 2; for (const b of B.slice(-60)) d = Math.max(d, (String(b.close).split('.')[1] || '').length); return {tick: px > 20 && !id.includes('/') ? .01 : +(10 ** -Math.min(6, d)).toFixed(6), quote: B.quote || 'USD'}; }
  const sz = (symbols.find(x => x.id === id) || {}).sz ?? 2; return {tick: +Math.max(10 ** (sz - 6), 10 ** (Math.floor(Math.log10(px)) - 4)).toFixed(8), quote: 'USD'};
}
const start = (t, tf) => { if (tf === 'M') { const d = new Date(t); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1); } if (tf === 'W') return Math.floor((t - 3456e5) / 6048e5) * 6048e5 + 3456e5; return Math.floor(t / tfMs(tf)) * tfMs(tf); };
const group = (B, tf) => { const o = []; for (const b of B) { const t = start(b.openTime, tf), p = o[o.length - 1]; if (p && p.openTime === t) { p.high = Math.max(p.high, b.high); p.low = Math.min(p.low, b.low); p.close = b.close; p.volume += b.volume; } else o.push({...b, openTime: t, closeTime: t + tfMs(tf)}); } return o; };
const note = m => { $('note').textContent = m || ''; $('note').hidden = !m; };
const fromSet = d => { baseTf = d.tf; if (tfMs(S.tf) < tfMs(d.tf)) S.tf = d.tf; const raw = d.bars.map(k => ({openTime: k[0], open: k[1], high: k[2], low: k[3], close: k[4], volume: k[5] || 0, closeTime: k[0] + tfMs(d.tf)})); const mn = Math.min(...raw.slice(-200).map(b => b.close)); info = {tick: d.tick || (mn > 10 ? .01 : mn > .1 ? .0001 : 1e-6), quote: ''}; return S.tf === d.tf ? raw : group(raw, S.tf); };
async function load(keepView) {
  if (Src.kind(S.symbol) === 'my' && tfMs(S.tf) < 864e5) S.tf = 'D'; // daily data
  keep(); loadedKey = null; const no = ++loadNo; oldBusy = false; stopOld(); clearInterval(pollT); if (ws) { ws.onclose = null; ws.close(); ws = null; } hover = null; if (keepView !== true) { D.cancel(); D.tool = null; D.host.state(); retry = 5000; }
  const own = sets.find(d => d.id === S.symbol); let B, liveNow = !own, sample = false; const {symbol, tf} = S, view = keepView === true && bars.length ? chart.timeScale().getVisibleLogicalRange() : null, had = bars.length;
  $('symn').textContent = Src.label(symbol); $('syms').textContent = Src.from(symbol, own); note('');
  if (own) B = fromSet(own);
  else try { B = await Src.bars(symbol, tf, {limit: /^(td|my)$/.test(Src.kind(symbol)) ? 5000 : 2000, key: tdKey}); if (no !== loadNo) return; if (!B.length) throw Object.assign(new Error('No price history for ' + Src.label(symbol) + '.'), {status: 400}); info = await tickFor(symbol, B); }
  catch (e) {
    if (no !== loadNo) return;
    if (e.status && lastGood && lastGood !== symbol + '|' + tf) { toast(e.message); [S.symbol, S.tf] = lastGood.split('|'); return load(); }
    if (symbol !== 'BTCUSDT') { toast(e.message); S.symbol = 'BTCUSDT'; return load(); }
    liveNow = false; sample = true; const d = await (await fetch('data/sample.json')).json(); if (tfMs(S.tf) < 36e5) S.tf = '60';
    B = fromSet({tf: '60', bars: d, tick: .01}); note('Live prices are not reachable here. This is a saved BTCUSDT sample ending ' + new Date(d[d.length - 1][0]).toLocaleString(undefined, {dateStyle: 'medium', timeStyle: 'short'}) + '.');
  }
  if (no !== loadNo) return; const same = D.symbol === S.symbol; live = liveNow; atStart = false; const old = liveNow && kept.get(S.symbol + '|' + S.tf); if (old && old.bars[old.bars.length - 1].openTime >= B[0].openTime) { B = old.bars.filter(b => b.openTime < B[0].openTime).concat(B); atStart = old.atStart; } bars = B; loadedKey = sample ? null : S.symbol + '|' + S.tf; told = false; oldWait = Date.now() + 1500; if (!sample) lastGood = S.symbol + '|' + S.tf; Object.keys(V).forEach(drop);
  candles.applyOptions({priceFormat: {type: 'price', precision: decimals(info.tick), minMove: info.tick}});
  drawCandles();
  if (same) D.data(bars, tfMs(S.tf)); else { const mine = await kvGet('draw:' + S.symbol); if (no !== loadNo) return; D.symbol = S.symbol; D.load(mine || [], bars, tfMs(S.tf)); if (S.layout && lay()?.symbol !== S.symbol) S.layout = null; }
  chart.timeScale().setVisibleLogicalRange(view ? {from: view.from + bars.length - had, to: view.to + bars.length - had} : {from: bars.length - 70, to: bars.length + 5}); if (!view) { S.scale.auto = true; applyScale(); } tfbar(); legend(); if (!sample) saveS();
  ovSet(null); ovAsk(true); if (live) stream(no); await runAll(); fillHistory(no);
}
function onBar(b) {
  const last = bars[bars.length - 1]; if (b.openTime < last.openTime) return;
  bars = b.openTime === last.openTime ? [...bars.slice(0, -1), b] : [...bars, b]; candles.update({time: b.openTime / 1000, open: b.open, high: b.high, low: b.low, close: b.close}); D.data(bars, tfMs(S.tf)); OV.bars = bars; if (b.openTime !== last.openTime) ovAsk(); if (hover === null) values(); else ohlc(); tickRun();
}
function stream(no) {
  clearInterval(pollT); if (Src.kind(S.symbol) === 'my') return; const k = Src.kind(S.symbol), gap = t => t > bars[bars.length - 1].openTime + tfMs(S.tf) * 1.9 && S.tf !== 'M' && k === 'binance'; let heard = 0, misses = 0;
  const poll = async () => { if (document.hidden || $('v-chart').hidden || misses > 4) return; try { const n = await Src.bars(S.symbol, S.tf, {limit: 3, key: tdKey}); if (no === loadNo) n.forEach(onBar); misses = 0; } catch (e) { if (no === loadNo && ++misses > 4) note('Live updates stopped: ' + e.message); } };
  // Sources without a live feed here are asked for the last bars every few seconds; Twelve Data once a minute because of its daily limit.
  const every = {td: 60000, okx: 5000, kr: 10000, krx: 10000}[k]; if (every) { pollT = setInterval(poll, every); return; }
  let w; try { w = ws = new WebSocket(k === 'hl' ? 'wss://api.hyperliquid.xyz/ws' : `wss://data-stream.binance.vision/ws/${S.symbol.toLowerCase()}@kline_${Src.BI[S.tf]}`); } catch {}
  let beat = 0; pollT = setInterval(() => { if (k === 'hl' && w?.readyState === 1 && ++beat % 3 === 0) w.send('{"method":"ping"}'); if (Date.now() - heard > 20000) poll(); }, 15000); // falls back to asking when the feed is silent
  if (!w) return;
  if (k === 'hl') w.onopen = () => w.send(JSON.stringify({method: 'subscribe', subscription: {type: 'candle', coin: S.symbol, interval: Src.BI[S.tf]}}));
  w.onmessage = e => { if (no !== loadNo) return; const m = JSON.parse(e.data), c = k === 'hl' ? m.channel === 'candle' && m.data : m.k; if (!c) return; heard = Date.now(); retry = 5000; if (gap(c.t)) return void load(true); onBar({openTime: c.t, open: +c.o, high: +c.h, low: +c.l, close: +c.c, volume: +c.v, closeTime: c.T + 1}); };
  w.onclose = () => { if (no === loadNo) setTimeout(() => { if (no === loadNo && !document.hidden) stream(no); }, retry); retry = Math.min(retry * 2, 120000); };
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && live && bars.length && /^(hl|binance)$/.test(Src.kind(S.symbol)) && (!ws || ws.readyState > 1)) load(true); });
function tfbar() { $('tfs').replaceChildren(...TFS.map(([t, n]) => { const b = el('button', {textContent: n}); b.setAttribute('aria-pressed', t === S.tf); b.disabled = !live && tfMs(t) < tfMs(baseTf); if (b.disabled) b.style.opacity = .35; b.onclick = () => { S.tf = t; load(); }; return b; })); const c = $('tfs').querySelector('[aria-pressed=true]'); if (c) $('tfs').scrollLeft = c.offsetLeft - ($('tfs').clientWidth - c.offsetWidth) / 2; }

/* ---------- sheets ---------- */
const sheet = (title, ...kids) => { delete $('sheet').dataset.kind; $('st').textContent = title; $('sb').replaceChildren(...kids); $('sb').scrollTop = 0; if (!$('sheet').open) $('sheet').showModal(); };
const shut = () => $('sheet').open && $('sheet').close();
$('sx').onclick = shut; $('sheet').onclick = e => { if (e.target === $('sheet')) shut(); };
const btn = (t, f, c = '') => { const b = el('button', {textContent: t, className: c}); b.onclick = f; return b; };
let symCat = 'Favourites', symT, symMax = 80;
$('full').onclick = () => { const x = symbols.find(k => k.id === S.symbol), t = Src.label(S.symbol).replace(/x$/, ''); symCat = 'Real shares'; symSheet(Src.kind(S.symbol) === 'kr' ? t.slice(0, 3) + '/' + t.slice(3) : (x?.n || t).split(',')[0]); };
$('sym').onclick = () => { if (symCat === 'Real shares') symCat = 'Favourites'; symSheet(); };
function symSheet(q0 = '') {
  const i = el('input', {id: 'q', type: 'search', placeholder: 'Search: gold, tesla, S&P, SOL…', autocomplete: 'off', value: q0}), chips = el('div', {className: 'chips'}), box = el('div'), CATS = ['Favourites', 'All', 'Crypto', 'Stocks', 'Indices', 'Commodities', 'Forex', 'Macro', 'Real shares', 'Your files'];
  const go = id => { if (id.startsWith('td:') && !tdKey) { symCat = 'Real shares'; fill(); return; } S.symbol = id; shut(); load(); };
  const row = x => { const on = S.fav.includes(x.id), a = el('button', {}, el('b', {textContent: Src.label(x.id)}), el('small', {textContent: [x.n !== Src.label(x.id) && x.n, x.from || Src.from(x.id)].filter(Boolean).join(', ')})), f = el('button', {className: 'x' + (on ? ' on' : ''), textContent: on ? '★' : '☆', ariaLabel: (on ? 'Remove from' : 'Add to') + ' favourites'}); a.onclick = () => go(x.id); f.onclick = () => { S.fav = on ? S.fav.filter(k => k !== x.id) : [...S.fav, x.id]; saveS(); fill(); }; return el('div', {className: 'li'}, a, f); };
  const known = id => symbols.find(s => s.id === id) || {id, n: sets.some(d => d.id === id) ? 'Your file' : Src.label(id)};
  const say = t => el('p', {className: 's', textContent: t, style: 'padding:10px 0'});
  const real = async () => {
    const k = el('input', {id: 'tdk', placeholder: 'Paste your Twelve Data key', value: tdKey, autocomplete: 'off', spellcheck: false}), form = [say('Real US shares, ETFs and forex come from Twelve Data. The free plan needs a key and allows 800 requests a day. Other countries, Italy included, need one of their paid plans. The key stays on this phone and is not included in backups.'), el('a', {href: 'https://twelvedata.com/pricing', target: '_blank', rel: 'noopener', textContent: 'Get a free key at twelvedata.com', style: 'color:var(--act)'}), el('div', {className: 'row', style: 'padding:8px 0'}, k, btn('Save key', () => { tdKey = k.value.trim(); put('kv', tdKey, 'tdkey'); toast(tdKey ? 'Key saved' : 'Key removed'); fill(); }, 'go'))];
    if (!tdKey) return box.replaceChildren(...form); const q = i.value.trim(), foot = btn('Change key', () => box.replaceChildren(...form)); if (q.length < 1) return box.replaceChildren(say('Type a company, ticker or currency pair, such as Apple or EUR/USD.'), foot);
    box.replaceChildren(say('Searching…')); try { const r = await Src.search(q); if (i.value.trim() !== q || symCat !== 'Real shares') return; box.replaceChildren(...(r.length ? r.sort((a, b) => b.us - a.us).map(x => row({...x, from: x.c + (x.us ? '' : ', paid plan')})) : [say('Nothing found for "' + q + '".')]), foot); } catch (e) { box.replaceChildren(say(e.message)); }
  };
  const fill = () => {
    chips.replaceChildren(...CATS.map(c => { const b = btn(c, () => { symCat = c; symMax = 80; fill(); }); b.setAttribute('aria-pressed', c === symCat); return b; })); const q = i.value.trim().toLowerCase();
    if (symCat === 'Real shares') { clearTimeout(symT); symT = setTimeout(real, q ? 350 : 0); return; }
    if (symCat === 'Macro' && !Src.mineList().length) return box.replaceChildren(say('Volatility, yields, credit spreads and economic data come from your private repository. Connect it to see them here.'), btn('Connect a private repository', ghSheet, 'go'));
    if (symCat === 'Your files') return box.replaceChildren(say('Import a CSV with time, open, high, low and close columns.'), btn('Import price CSV', () => pick('.csv,text/csv', csv), 'go'), ...sets.map(d => { const a = el('button', {}, el('b', {textContent: d.id}), el('small', {textContent: d.bars.length + ' bars'})), x = btn('Delete', () => { sets = sets.filter(z => z !== d); tx('data', 'readwrite', o => o.delete(d.id)); if (S.symbol === d.id) { S.symbol = 'BTCUSDT'; load(); } fill(); }, 'bad'); a.onclick = () => go(d.id); return el('div', {className: 'li'}, a, x); }));
    let L = symCat === 'Favourites' && !q ? S.fav.map(known) : symbols.filter(x => (symCat === 'All' || symCat === 'Favourites' || x.c === symCat) && (x.id + ' ' + x.n).toLowerCase().replace(/ \/ /g, '').includes(q.replace(/[\s/]+/g, m => m.includes('/') ? '' : ' ')));
    if (q) { const rank = x => { const k = Src.label(x.id).toLowerCase(); return k === q || k === q + 'usdt' ? 0 : k.startsWith(q) ? (k.endsWith('usdt') || x.id.includes(':') ? 1 : 2) : x.n.toLowerCase().startsWith(q) ? 1 : 3; }; L = [...L].sort((a, b) => rank(a) - rank(b)); } else if (symCat === 'Crypto' || symCat === 'All') L = [...L].sort((a, b) => /USDT$/.test(b.id) - /USDT$/.test(a.id));
    const more = el('div'); clearTimeout(symT); if (q.length > 1 && symCat !== 'Crypto') symT = setTimeout(async () => { try { const r = (await Src.search(q)).sort((a, b) => b.us - a.us).slice(0, 12); if (r.length && more.isConnected) more.replaceChildren(el('b', {textContent: 'Exchange listings, Twelve Data' + (tdKey ? '' : ' (needs a key)'), style: 'display:block;margin-top:14px'}), ...r.map(x => row({...x, from: x.c + (x.us ? '' : ', paid plan')}))); } catch {} }, 400);
    const n = L.length; box.replaceChildren(...L.slice(0, symMax).map(row), ...(n > symMax ? [btn(`Show more (${n - symMax} left)`, () => { symMax += 200; fill(); })] : []), more, ...(n ? [] : [say(symbols.length ? 'Nothing found here. For US shares and ETFs, try Real shares.' : 'The symbol list could not be loaded. Check your connection.')]), ...(symCat === 'Macro' ? [say('Collected ' + new Date(mineRaw.updated).toLocaleString(undefined, {dateStyle: 'medium', timeStyle: 'short'}) + '. Each value is placed on the day it was published, so tests cannot see it early.' + (mineRaw.failed?.length ? ' Not refreshed last time: ' + mineRaw.failed.map(x => x.split(':')[0]).join(', ') + '.' : ''))] : []), ...(['Stocks', 'Indices', 'Commodities', 'Forex'].includes(symCat) ? [say(symCat === 'Forex' ? 'Kraken pairs trade every day, weekends included.' : 'Perpetual contracts and tokenized shares follow the real price closely but are not the exchange listing. They also trade when the exchange is closed.')] : []));
  };
  i.oninput = () => { symMax = 80; fill(); }; fill(); sheet('Symbols', i, chips, box); if (!symbols.length) loadSymbols().then(() => $('sheet').open && $('st').textContent === 'Symbols' && fill());
}
const withMine = l => l.filter(x => !x.id.startsWith('my:')).concat(Src.mineList());
async function loadSymbols() { try { const l = await Src.list(); if (l.length) { symbols = withMine(l); put('kv', {at: Date.now(), l}, 'symbols2'); } } catch {} }
function csv(files) { for (const f of files) f.text().then(t => {
  const L = t.trim().split(/\r?\n/), sep = [';', '\t', ','].find(c => L[0].includes(c)) || ',', H = L[0].toLowerCase().split(sep).map(s => s.replace(/["<>\s]/g, '')), at = (...n) => H.findIndex(h => n.some(k => h === k || h.startsWith(k)));
  const c = [at('time', 'date', 'open_time', 'timestamp'), H.indexOf('open'), at('high'), at('low'), at('close'), at('vol')], tcol = H[c[0]] === 'date' ? H.indexOf('time') : -1; if (c.slice(0, 5).some(x => x < 0)) return toast('This file needs time, open, high, low and close columns.');
  const num = s => { s = (s || '').replace(/["\s]/g, ''); return sep !== ',' && s.includes(',') ? +s.replace(/\./g, '').replace(',', '.') : +s; };
  const T = s => { s = s.replace(/"/g, '').trim(); if (/^\d{9,10}$/.test(s)) return s * 1000; if (/^\d{13}$/.test(s)) return +s; if (/^\d{8}$/.test(s)) s = s.replace(/(....)(..)(..)/, '$1-$2-$3'); s = s.replace(/^(\d{4})[./](\d\d)[./](\d\d)/, '$1-$2-$3').replace(' ', 'T'); if (!/^\d{4}-\d\d-\d\d/.test(s)) return NaN; return Date.parse(/T/.test(s) && !/Z|[+-]\d\d:?\d\d$/.test(s) ? s + 'Z' : s); };
  const m = new Map(); let bad = 0; for (const l of L.slice(1)) { const x = l.split(sep), k = [T(x[c[0]] + (tcol > 0 ? ' ' + x[tcol] : '')), ...c.slice(1, 5).map(i => num(x[i])), c[5] < 0 ? 0 : num(x[c[5]]) || 0]; k.every(Number.isFinite) ? m.set(k[0], k) : bad++; }
  const R = [...m.values()].sort((a, b) => a[0] - b[0]).slice(-5000); if (R.length < 20) return toast('Only ' + R.length + ' usable rows found. Dates must start with the year, such as 2026-12-24.');
  const g = R.slice(1).map((k, i) => k[0] - R[i][0]).sort((a, b) => a - b), d = g[g.length >> 1], tf = TFS.map(x => x[0]).reduce((a, b) => Math.abs(tfMs(b) - d) < Math.abs(tfMs(a) - d) ? b : a);
  const id = 'FILE-' + f.name.replace(/\.[^.]+$/, '').toUpperCase().replace(/[^A-Z0-9._-]/g, '').slice(0, 24) || 'DATA', rec = {id, tf, bars: R}; sets = sets.filter(x => x.id !== id).concat(rec); put('data', rec); S.symbol = id; S.tf = tf; shut(); toast(`${R.length} bars loaded` + (bad ? `, ${bad} rows skipped` : '')); load(); }); }
let onpick; const pick = (accept, f) => { $('file').accept = accept; $('file').value = ''; onpick = f; $('file').click(); }; $('file').onchange = e => { if (e.target.files.length) onpick([...e.target.files]); };

const addLayer = s => { S.layers.push({id: uid(), sid: s.id, inputs: {}, on: true}); saveS(); return S.layers[S.layers.length - 1]; };
const removeLayer = l => { S.layers = S.layers.filter(x => x !== l); drop(l.id); saveS(); drawCandles(); legend(); };
const colorField = (name, v, f) => { let c = hexa(v) || '#2962FFFF'; const i = el('input', {type: 'color', value: c.slice(0, 7).toLowerCase(), ariaLabel: name + ' colour'}), r = el('input', {type: 'range', min: 0, max: 100, value: Math.round(parseInt(c.slice(7), 16) / 2.55), ariaLabel: name + ' opacity'}), o = el('span', {textContent: r.value + '%'}); const go = () => { c = i.value.toUpperCase() + Math.round(r.value * 2.55).toString(16).padStart(2, '0').toUpperCase(); o.textContent = r.value + '%'; f(c); }; i.oninput = r.oninput = go; return el('div', {className: 'cf'}, i, r, o); };
const choice = (id, opts, v, f) => { const e = el('select', {id}, ...opts.map(([k, t]) => el('option', {value: k, textContent: t}))); if (![...e.options].some(o => o.value === String(v))) e.append(el('option', {value: v, textContent: v})); e.value = String(v); e.onchange = () => f(e.value); return e; };
const lab = (t, e, ck) => el('label', {className: ck ? 'ck' : ''}, el('span', {textContent: t}), e);
const tick = (id, v, f) => { const e = el('input', {type: 'checkbox', id, checked: v}); e.onchange = () => f(e.checked); return e; };
let tabWas = 'Inputs', rerunT;
async function layerSheet(l, tab = tabWas) {
  const s = byId(l.sid), v = V[l.id], pane = el('div', {className: 'pane'}), tabs = el('div', {className: 'tabs', role: 'tablist'});
  const redraw = () => { if (V[l.id]) show(l, V[l.id].raw); drawCandles(); legend(); saveS(); }, rerun = () => { saveS(); clearTimeout(rerunT); rerunT = setTimeout(async () => { await runLayer(l); drawCandles(); legend(); if (l.err) toast(l.err); }, 120); };
  sheet(s.name, ...(l.err ? [el('p', {className: 'dn', textContent: l.err})] : []), ...(v?.R.warnings || []).map(w => el('p', {className: 's', textContent: w})), tabs, pane, el('div', {className: 'g'}, btn(l.on === false ? 'Show' : 'Hide', () => { l.on = l.on === false; redraw(); shut(); }), btn('Edit code', () => { shut(); openScript(s.id); }), btn('Duplicate', () => { const n = JSON.parse(JSON.stringify(l)); n.id = uid(); S.layers.push(n); saveS(); shut(); runLayer(n).then(() => { drawCandles(); legend(); }); }), btn('Remove', () => { shut(); removeLayer(l); }, 'bad')));
  let m = null; try { m = await call({op: 'meta', code: s.code}); } catch {} if (!$('sheet').open || $('st').textContent !== s.name) return;
  const T = {Inputs: inputs, ...(m?.props ? {Properties: props} : {}), Style: style, Visibility: visible}; if (!T[tab]) tab = 'Inputs';
  const open = t => { tabWas = t; tabs.replaceChildren(...Object.keys(T).map(k => { const b = btn(k, () => open(k)); b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', k === t); return b; })); pane.replaceChildren(...T[t]()); }; open(tab);
  function inputs() {
    if (!m) return [el('p', {textContent: 'Fix the script error to change its inputs.'})]; if (!m.inputs.length) return [el('p', {className: 's', textContent: 'This script has no inputs.'})]; const out = []; let grp;
    for (const i of m.inputs) {
      if (i.group && i.group !== grp) out.push(el('b', {textContent: grp = i.group})); const val = l.inputs[i.varId] ?? i.defval, num = ['int', 'float', 'price'].includes(i.type), id = 'in-' + i.varId, set = x => { l.inputs[i.varId] = x; rerun(); }; let e;
      if (i.type === 'color') { out.push(el('div', {style: 'display:grid;gap:4px;font-size:14px'}, el('span', {textContent: i.title || i.varId}), colorField(i.title || i.varId, val, set))); continue; }
      if (i.type === 'bool') e = tick(id, !!val, set);
      else if (i.options?.length) e = choice(id, i.options.map(o => [String(o), String(o)]), val, x => set(typeof i.defval === 'number' ? +x : x));
      else if (i.type === 'timeframe') e = choice(id, [['', 'Same as chart'], ...TFS], val, set);
      else if (i.type === 'time') { const d = new Date(+val - new Date(+val).getTimezoneOffset() * 6e4); e = el('input', {id, type: 'datetime-local', value: Number.isFinite(+d) ? d.toISOString().slice(0, 16) : ''}); e.onchange = () => e.value && set(+new Date(e.value)); }
      else if (i.type === 'text_area' || i.type === 'textarea') { e = el('textarea', {id, className: 'ta', value: val ?? ''}); e.onchange = () => set(e.value); }
      else { e = el('input', {id, type: num ? 'number' : 'text', inputMode: num ? 'decimal' : 'text', step: i.type === 'int' ? 1 : i.step || 'any', value: val ?? ''}); e.onchange = () => { let x = e.value; if (num) { x = +x; if (e.value === '' || !Number.isFinite(x)) x = i.defval; if (i.minval !== undefined) x = Math.max(i.minval, x); if (i.maxval !== undefined) x = Math.min(i.maxval, x); if (i.type === 'int') x = Math.round(x); e.value = x; } set(x); }; }
      out.push(lab(i.title || i.varId, e, i.type === 'bool')); if (i.tooltip) out.push(el('small', {textContent: i.tooltip}));
    }
    return [...out, btn('Reset inputs', () => { l.inputs = {}; rerun(); open('Inputs'); })];
  }
  function props() {
    const P = {...m.props, ...l.props}, set = (k, x) => { (l.props ||= {})[k] = x; rerun(); }, n = (k, t, min = 0) => { const e = el('input', {id: 'pr-' + k, type: 'number', inputMode: 'decimal', step: 'any', min, value: P[k] ?? 0}); e.onchange = () => { const x = Math.max(min, +e.value || 0); e.value = x; set(k, x); }; return lab(t, e); };
    return [n('initial_capital', 'Initial capital', 1), lab('Order size type', choice('pr-qt', [['fixed', 'Contracts or units'], ['cash', 'Cash amount'], ['percent_of_equity', 'Percent of equity']], P.default_qty_type, x => set('default_qty_type', x))), n('default_qty_value', 'Order size'), n('pyramiding', 'Extra entries in the same direction'), lab('Commission type', choice('pr-ct', [['percent', 'Percent'], ['cash_per_order', 'Cash per order'], ['cash_per_contract', 'Cash per contract']], P.commission_type, x => set('commission_type', x))), n('commission_value', 'Commission'), n('slippage', 'Slippage in ticks'), n('margin_long', 'Margin for longs, %'), n('margin_short', 'Margin for shorts, %'), lab('Fill orders on bar close', tick('pr-cl', !!P.process_orders_on_close, x => set('process_orders_on_close', x)), true), el('small', {textContent: 'A size set inside the code with qty overrides the order size here.'}), btn('Reset properties', () => { l.props = {}; rerun(); open('Properties'); })];
  }
  function style() {
    const raw = V[l.id]?.raw; if (!raw) return [el('p', {textContent: 'Style appears once the script runs without errors.'})]; const out = [], D0 = raw.draw || {}, names = {hline: 'Level', background: 'Background', fill: 'Fill', barcolor: 'Bar colour', shape: 'Shape', char: 'Character'}; let k = 0;
    for (const p of raw.plots) {
      const kind = kindOf(p); if (p.o.display === 'none') continue; k++; const st = () => (l.style ||= {})[p.key] ||= {}, cur = l.style?.[p.key] || {}, up = (a, x) => { st()[a] = x; redraw(); }, id = 'st' + k;
      const seen = new Set(), add = o => { for (const q of ['color', 'textcolor', 'wickcolor', 'bordercolor', 'top_color', 'bottom_color']) { const c = o && hexa(o[q]); if (c) seen.add(c); } }; if (p.same) add(p.po); else for (const o of p.po) { add(o); if (seen.size > 12) break; } if (!seen.size) add(p.o); if (!seen.size && kind === 'hline') seen.add('#787B86FF');
      const nm = p.title && !/^#?\d+$/.test(p.title) ? p.title : (names[kind] || 'Plot') + ' ' + k, it = el('div', {className: 'item'}, el('label', {className: 'ck'}, el('b', {textContent: nm}), tick(id, !cur.hide, x => up('hide', !x))));
      if (seen.size > 12) it.append(el('small', {textContent: 'The script sets too many colours here to edit one by one.'})); else for (const c of seen) it.append(colorField(nm, cur.map?.[c] || c, x => { (st().map ||= {})[c] = x; redraw(); }));
      const ln = ['line', 'linebr', 'stepline', 'stepline_diamond', 'histogram', 'columns', 'area', 'areabr', 'circles', 'cross'];
      if (ln.includes(kind) || kind === 'hline') it.append(el('div', {className: 'g'}, lab('Thickness', choice(id + 'w', [1, 2, 3, 4, 5, 6].map(x => [x, x + ' px']), cur.w || p.o.linewidth || 1, x => up('w', +x))), kind === 'hline' ? lab('Line', choice(id + 's', [['solid', 'Solid'], ['dashed', 'Dashed'], ['dotted', 'Dotted']], cur.style || p.o.linestyle || 'solid', x => up('style', x))) : lab('Type', choice(id + 's', [['line', 'Line'], ['linebr', 'Line with breaks'], ['stepline', 'Step line'], ['histogram', 'Histogram'], ['columns', 'Columns'], ['area', 'Area'], ['circles', 'Circles'], ['cross', 'Crosses']], cur.style || kind, x => up('style', x)))));
      out.push(it);
    }
    if (['lines', 'boxes', 'labels', 'polylines', 'linefills'].some(q => D0[q]?.length)) out.push(lab('Lines, boxes and labels', tick('stdraw', !l.style?._draw?.hide, x => { (l.style ||= {})._draw = {hide: !x}; redraw(); }), true));
    if (D0.tables?.length) out.push(lab('Tables', tick('sttab', !l.style?._table?.hide, x => { (l.style ||= {})._table = {hide: !x}; redraw(); }), true));
    out.push(lab('Values next to the name', tick('stval', l.vals !== false, x => { l.vals = x; redraw(); }), true), lab('Labels on the price scale', tick('sttag', l.tags !== false, x => { l.tags = x; redraw(); }), true), btn('Reset style', () => { l.style = {}; delete l.vals; delete l.tags; redraw(); open('Style'); })); return out;
  }
  function visible() { const set = f => { l.vis = {}; for (const [t] of TFS) if (!f(t)) l.vis[t] = false; redraw(); open('Visibility'); }; return [el('p', {className: 's', textContent: 'Choose the timeframes this script appears on.'}), el('div', {className: 'g'}, ...TFS.map(([t, n]) => lab(n, tick('vi' + t, l.vis?.[t] !== false, x => { (l.vis ||= {})[t] = x; redraw(); }), true))), el('div', {className: 'g'}, btn('All timeframes', () => set(() => true)), btn('Only this one', () => set(t => t === S.tf)))]; }
}

/* ---------- price scale: automatic, locked ratio, logarithmic ---------- */
const PS = () => chart.priceScale('right'); let ratio = null, lastBs = 0;
function applyScale() { PS().applyOptions({mode: S.scale.log ? 1 : 0}); PS().setAutoScale ? PS().setAutoScale(S.scale.auto !== false) : PS().applyOptions({autoScale: S.scale.auto !== false}); scaleBar(); }
function scaleBar() { const s = S.scale; $('sauto').textContent = s.auto !== false ? 'Auto' : 'Manual'; $('sauto').setAttribute('aria-pressed', s.auto !== false); $('slock').setAttribute('aria-pressed', !!s.lock); $('slog').setAttribute('aria-pressed', !!s.log); }
const readRatio = () => { const r = PS().getVisibleRange?.(); lastBs = D.sp(); ratio = r ? (r.to - r.from) / D.H() * lastBs : null; };
$('scale').addEventListener('click', () => uncross());
/* full screen: only the chart, and without the browser's own bars where the browser allows it */
const isFull = () => document.body.classList.contains('full'), fsEl = () => document.fullscreenElement || document.webkitFullscreenElement;
function setFull(on) {
  document.body.classList.toggle('full', on); const b = $('fulls'); b.setAttribute('aria-pressed', on); b.ariaLabel = on ? 'Exit full screen' : 'Full screen'; b.querySelector('path').setAttribute('d', on ? 'M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5' : 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5');
  const h = document.documentElement; try { const r = on ? !fsEl() && (h.requestFullscreen ? h.requestFullscreen({navigationUI: 'hide'}) : h.webkitRequestFullscreen?.()) : fsEl() && (document.exitFullscreen || document.webkitExitFullscreen).call(document); r?.catch?.(() => {}); } catch {}
  setTimeout(layout, 80);
}
$('fulls').onclick = () => setFull(!isFull());
for (const t of ['fullscreenchange', 'webkitfullscreenchange']) document.addEventListener(t, () => { if (!fsEl() && isFull()) setFull(false); }); // leaving with the phone's Back gesture
addEventListener('keydown', e => { if (e.key === 'Escape' && isFull() && !$('sheet').open) setFull(false); });
setFull(false);
$('sauto').onclick = () => { S.scale.auto = S.scale.auto === false; if (S.scale.auto) S.scale.lock = false; applyScale(); saveS(); toast(S.scale.auto ? 'Automatic: the price scale fits the visible bars, not the indicators' : 'Manual: drag the chart freely, or drag the price scale to stretch the bars'); };
$('slog').onclick = () => { S.scale.log = !S.scale.log; if (S.scale.log) S.scale.lock = false; applyScale(); saveS(); };
$('slock').onclick = () => { const s = S.scale; s.lock = !s.lock; if (s.lock) { s.auto = false; s.log = false; applyScale(); setTimeout(readRatio, 60); toast('Locked: zooming keeps the shape of the bars'); } else scaleBar(); saveS(); };
chart.timeScale().subscribeVisibleLogicalRangeChange(() => { if (!S.scale.lock || !ratio) return; const bs = D.sp(); if (Math.abs(bs / lastBs - 1) < .002) return; const r = PS().getVisibleRange(); if (!r) return; const mid = (r.from + r.to) / 2, half = ratio * D.H() / bs / 2; lastBs = bs; PS().setVisibleRange({from: mid - half, to: mid + half}); });
setInterval(() => { if ($('v-chart').hidden || !bars.length) return; const a = PS().options().autoScale; if (a !== (S.scale.auto !== false)) { S.scale.auto = a; scaleBar(); saveS(); } if (S.scale.lock && Math.abs(D.sp() / lastBs - 1) < .002) readRatio(); }, 400);

/* ---------- drawings ---------- */
const kvGet = k => tx('kv', 'readonly', o => o.get(k)).catch(() => undefined);
const D = new Drawings({price: v => { const d = decimals(info.tick); return v.toLocaleString(undefined, {minimumFractionDigits: d, maximumFractionDigits: d}); }, changed: () => put('kv', D.list, 'draw:' + D.symbol), state: () => drawBar(), edit: d => drawSheet(d)});
candles.attachPrimitive(D); D.bind($('chart'));
const nameOfTool = t => TOOLS.find(x => x[0] === t)[1], svg = p => { const e = el('span'); e.innerHTML = `<svg viewBox="0 0 24 24"><path d="${p}"/></svg>`; return e.firstChild; };
function drawBar() {
  try { chart.clearCrosshairPosition(); hover = null; if (bars.length) values(); } catch {}
  const b = $('dbar'), d = D.sel; b.hidden = !(D.tool || d);
  if (D.tool) b.replaceChildren(el('span', {textContent: D.live ? 'Tap or drag to the second point' : ONE.includes(D.tool) ? 'Tap the chart: ' + nameOfTool(D.tool).toLowerCase() : D.tool === 'brush' ? 'Draw with your finger' : 'Drag on the chart: ' + nameOfTool(D.tool).toLowerCase()}), btn(D.keep ? 'Done' : 'Cancel', () => D.setTool(null)));
  else if (d) b.replaceChildren(btn('Settings', () => drawSheet(d), 'go'), btn('Done', () => D.pick(null)), btn('Delete', () => D.remove(d), 'bad'), btn('Undo', () => D.back()), btn(d.lock ? 'Unlock' : 'Lock', () => { D.snap(); d.lock = !d.lock; D.saved(); }), btn('Copy', () => D.copy(d)));
}
$('drawb').onclick = () => {
  const n = D.list.length, tog = (t, k, f) => lab(t, tick('dr-' + k, D[k], x => { D[k] = x; f?.(); }), true);
  sheet('Draw', el('div', {className: 'tools'}, ...TOOLS.map(([t, name, p]) => { const b = el('button', {}, svg(p), name); b.onclick = () => { shut(); D.setTool(t); }; return b; })),
    el('div', {className: 'g'}, btn('Undo', () => D.back()), btn('Redo', () => D.again())), tog('Magnet: snap to open, high, low and close', 'magnet'), tog('Keep the tool active after drawing', 'keep'), tog('Hide all drawings', 'hidden', () => D.req()),
    ...(n ? [btn(`List of drawings (${n})`, objects), btn('Delete all drawings', () => { D.snap(); D.list = []; D.sel = null; D.saved(); shut(); toast('Deleted. Draw > Undo brings them back.'); }, 'bad')] : []), el('small', {textContent: 'Drawings save by themselves for each symbol. To move or change one, tap it on the chart.'}));
};
function objects() { sheet('Drawings on ' + Src.label(S.symbol), ...D.list.map(d => { const a = el('button', {}, el('b', {textContent: nameOfTool(d.type) + (d.text ? ': ' + d.text.slice(0, 30) : '')}), el('small', {textContent: D.host.price(d.pts[0].p) + ', ' + new Date(d.pts[0].t).toLocaleDateString()})); a.onclick = () => { shut(); D.pick(d); const i = D.idx(d.pts[0].t); chart.timeScale().setVisibleLogicalRange({from: i - 25, to: i + 45}); }; return el('div', {className: 'li'}, a, btn(d.hide ? 'Show' : 'Hide', () => { d.hide = !d.hide; D.saved(); objects(); }), btn('Delete', () => { D.remove(d); D.list.length ? objects() : shut(); }, 'bad')); })); }
function drawSheet(d) {
  D.snap(); const set = (k, v) => { d[k] = v; if (['color', 'w', 'dash', 'op'].includes(k)) D.last[k] = v; D.req(); D.host.changed(); }, k = d.type, out = [], pos = k === 'long' || k === 'short';
  if (k === 'text') { const t = el('textarea', {id: 'dt', className: 'ta', value: d.text}); t.oninput = () => set('text', t.value); out.push(lab('Text', t), lab('Size', choice('dz', [12, 14, 16, 20, 26, 34].map(x => [x, x + ' px']), d.size || 16, x => set('size', +x)))); setTimeout(() => { t.focus(); t.select(); }, 60); }
  if (!pos && k !== 'measure') { const c = el('input', {type: 'color', id: 'dc', value: d.color.slice(0, 7)}); c.oninput = () => set('color', c.value); out.push(lab('Colour', c)); }
  if (!pos && !['text', 'measure'].includes(k)) out.push(el('div', {className: 'g'}, lab('Thickness', choice('dw', [1, 2, 3, 4, 6].map(x => [x, x + ' px']), d.w, x => set('w', +x))), lab('Line', choice('dd', [['solid', 'Solid'], ['dashed', 'Dashed'], ['dotted', 'Dotted']], d.dash, x => set('dash', x)))));
  if (['rect', 'channel', 'fib'].includes(k)) { const r = el('input', {type: 'range', id: 'do', min: 0, max: 60, value: d.op}); r.oninput = () => set('op', +r.value); out.push(lab('Fill strength', r)); }
  if (['trend', 'ray', 'ext', 'arrow', 'hline', 'hray', 'vline', 'rect', 'channel', 'fib'].includes(k)) { const t = el('input', {id: 'dn', value: d.text || '', placeholder: 'Optional'}); t.oninput = () => set('text', t.value); out.push(lab('Label', t)); }
  if (k !== 'brush' && k !== 'vline') d.pts.forEach((q, i) => { const e = el('input', {type: 'number', id: 'dp' + i, inputMode: 'decimal', step: 'any', value: +q.p.toFixed(decimals(info.tick))}); e.onchange = () => { if (e.value !== '' && Number.isFinite(+e.value)) { q.p = +e.value; set('pts', d.pts); } }; out.push(lab(pos ? ['Entry price', 'Target price', 'Stop price'][i] : d.pts.length > 1 ? `Price at point ${i + 1}` : 'Price', e)); });
  sheet(nameOfTool(k), ...out, el('div', {className: 'g'}, btn('Delete', () => { shut(); D.remove(d); }, 'bad'), btn('Done', shut, 'go')));
}

/* ---------- layouts ---------- */
const lay = () => layouts.find(x => x.id === S.layout), saveL = () => put('kv', layouts, 'layouts'), clone = x => JSON.parse(JSON.stringify(x ?? null));
const now = () => ({symbol: S.symbol, tf: S.tf, draws: clone(D.list), layers: S.layers.map(({sid, inputs, props, style, vis, on, vals, tags}) => clone({sid, inputs, props, style, vis, on, vals, tags})), scale: clone(S.scale)});
const core = x => JSON.stringify([x.draws, x.layers]);
const unsaved = () => { const c = lay(), n = now(); return c ? core(c) !== core(n) : n.draws.length > 0 && !layouts.some(x => x.symbol === n.symbol && core(x) === core(n)); };
const saveNew = (name, then) => { const L = {id: uid(), name, at: Date.now(), ...now()}; layouts.unshift(L); S.layout = L.id; saveL(); saveS(); toast('Layout saved'); then?.(); };
const update = () => { Object.assign(lay(), now(), {at: Date.now()}); saveL(); toast('Layout updated'); };
async function openLayout(L) {
  const miss = L.layers.filter(x => !byId(x.sid)).length; shut(); Object.keys(V).forEach(drop); S.layers = clone(L.layers).filter(x => byId(x.sid)).map(x => ({...x, id: uid()})); S.symbol = L.symbol; S.tf = L.tf; S.scale = {...L.scale}; S.layout = L.id; await put('kv', clone(L.draws), 'draw:' + L.symbol); D.symbol = null; saveS(); await load(); if (miss) toast(`${miss} script${miss === 1 ? '' : 's'} in this layout no longer exist${miss === 1 ? 's' : ''}`);
}
const nameSheet = (title, val, f) => { const i = el('input', {id: 'ln', value: val, autocomplete: 'off'}), go = () => { const n = i.value.trim(); if (n) { shut(); f(n); } }; i.onkeydown = e => { if (e.key === 'Enter') go(); }; sheet(title, lab('Name', i), btn('Save', go, 'go')); setTimeout(() => { i.focus(); i.select(); }, 60); };
const freshName = () => { const b = Src.label(S.symbol) + ' ' + (TFS.find(t => t[0] === S.tf) || ['', S.tf])[1]; let n = b, i = 2; while (layouts.some(x => x.name === n)) n = b + ' ' + i++; return n; };
$('layb').onclick = () => {
  const c = lay(), dirty = unsaved(), f = el('input', {id: 'lq', type: 'search', placeholder: 'Search layouts'}), box = el('div');
  const ask = L => { if (!unsaved() || c?.id === L.id && !dirty) return openLayout(L); sheet('Save your changes first?', el('p', {textContent: c ? `"${c.name}" has changes that are not saved.` : `Your drawings on ${Src.label(S.symbol)} are not in a layout yet.` + (L.symbol === S.symbol ? ' Opening this layout replaces them.' : '')}), btn('Save, then open', () => { if (c) { update(); openLayout(L); } else saveNew(freshName(), () => openLayout(L)); }, 'go'), btn('Open without saving', () => openLayout(L)), btn('Cancel', shut)); };
  const row = L => { const n = L.draws.length, k = L.layers.length, a = el('button', {}, el('b', {textContent: L.name + (L.id === S.layout ? ' (open)' : '')}), el('small', {textContent: `${Src.label(L.symbol)} ${(TFS.find(t => t[0] === L.tf) || [])[1] || L.tf}, ${n} drawing${n === 1 ? '' : 's'}, ${k} script${k === 1 ? '' : 's'}, ${new Date(L.at).toLocaleDateString(undefined, {day: 'numeric', month: 'short'})}`})), m = el('button', {className: 'x', textContent: '⋮', ariaLabel: 'More for ' + L.name}); a.onclick = () => ask(L); m.onclick = () => sheet(L.name, btn('Rename', () => nameSheet('Rename layout', L.name, x => { L.name = x; saveL(); })), btn('Duplicate', () => { layouts.unshift({...clone(L), id: uid(), name: L.name + ' copy', at: Date.now()}); saveL(); $('layb').onclick(); }), btn('Delete', () => { layouts = layouts.filter(x => x !== L); if (S.layout === L.id) S.layout = null; saveL(); saveS(); $('layb').onclick(); }, 'bad'), btn('Back', () => $('layb').onclick())); return el('div', {className: 'li'}, a, m); };
  const fill = () => { const q = f.value.toLowerCase(), M = layouts.filter(L => (L.name + ' ' + Src.label(L.symbol)).toLowerCase().includes(q)), A = M.filter(L => L.symbol === S.symbol), B = M.filter(L => L.symbol !== S.symbol); box.replaceChildren(...(A.length ? [el('b', {textContent: Src.label(S.symbol)}), ...A.map(row)] : []), ...(B.length ? [el('b', {textContent: 'Other symbols', style: 'display:block;margin-top:14px'}), ...B.map(row)] : []), ...(M.length ? [] : [el('p', {className: 's', textContent: layouts.length ? 'No layout matches.' : 'No layouts yet. A layout keeps the symbol, timeframe, drawings, and scripts with their settings.'})])); }; f.oninput = fill; fill();
  sheet('Layouts', el('p', {className: 's', textContent: c ? `Open: ${c.name}${dirty ? ', with unsaved changes' : ', saved'}` : `Not saved as a layout: ${Src.label(S.symbol)}, ${D.list.length} drawing${D.list.length === 1 ? '' : 's'}`}), el('div', {className: 'g'}, ...(c ? [btn('Save changes', () => { update(); shut(); }, dirty ? 'go' : '')] : []), btn('Save as new', () => nameSheet('Save layout', freshName(), n => saveNew(n)), c ? '' : 'go')), ...(layouts.length > 6 ? [f] : []), box);
};
$('testb').onclick = () => results(); $('eback').onclick = () => go('lib');
function results(pickId) {
  const all = S.layers.filter(x => V[x.id]?.R.strat), l = all.find(x => x.id === pickId) || all[0];
  if (!l) return sheet('Strategy results', el('p', {textContent: S.layers.some(x => x.busy) ? 'The strategy is still running. Try again in a moment.' : 'No strategy is on the chart. Add one from your scripts to see how it would have performed.'}), btn('Choose a script', () => { shut(); go('lib'); }, 'go'));
  const R = V[l.id].R, s = R.strat, n = s.closed.length, m = v => fmt(v) + ' ' + (s.currency && s.currency !== 'NONE' ? s.currency : info.quote);
  const from0 = bars[0].openTime, more = btn('Test on more history', async () => { more.disabled = true; more.textContent = 'Loading older bars…'; oldWait = 0; await older(3); if ($('sheet').open && $('st').textContent === 'Strategy results') results(l.id); if (bars[0].openTime === from0) toast('No older bars are available for this symbol and timeframe.'); }); more.hidden = !live || atStart || !PAGE[Src.kind(S.symbol)] || bars.length >= MAX_BARS;
  const card = (k, v, c = '') => el('div', {}, el('small', {textContent: k}), el('b', {textContent: v, className: c})); let e = s.capital; const eq = [e, ...s.closed.map(t => e += t.profit)], lo = Math.min(...eq), hi = Math.max(...eq);
  const svg = `<svg id="eq" viewBox="0 0 300 100" preserveAspectRatio="none" role="img" aria-label="Equity after each closed trade"><polyline fill="none" stroke="var(--act)" stroke-width="2" vector-effect="non-scaling-stroke" points="${eq.map((v, i) => (eq.length > 1 ? i / (eq.length - 1) * 300 : 0).toFixed(1) + ',' + (95 - (v - lo) / (hi - lo || 1) * 90).toFixed(1)).join(' ')}"/></svg>`, g = el('div'); g.innerHTML = svg;
  const tb = el('table', {}, el('tr', {}, ...['Trade', 'In', 'Out', 'Profit'].map(t => el('th', {textContent: t}))), ...s.closed.slice(-50).reverse().map(t => el('tr', {}, el('td', {textContent: t.side + ' ' + new Date(t.et).toLocaleDateString(undefined, {day: 'numeric', month: 'short'})}), el('td', {textContent: fmt(t.ep)}), el('td', {textContent: fmt(t.xp)}), el('td', {textContent: fmt(t.profit), className: t.profit >= 0 ? 'up' : 'dn'}))));
  sheet('Strategy results', ...(all.length > 1 ? [el('div', {className: 'chips'}, ...all.map(x => { const b = btn(V[x.id].R.title || byId(x.sid).name, () => results(x.id)); b.setAttribute('aria-pressed', x === l); return b; }))] : []), el('p', {className: 's', textContent: `${R.title || byId(l.sid).name}, ${Src.label(S.symbol)}, ${bars.length} bars from ${new Date(bars[0].openTime).toLocaleDateString()}`}), more, el('div', {className: 'g st'}, card('Net profit', m(s.net), s.net >= 0 ? 'up' : 'dn'), card('Return', (s.net / s.capital * 100).toFixed(2) + '%', s.net >= 0 ? 'up' : 'dn'), card('Closed trades', n), card('Winning trades', n ? (s.wins / n * 100).toFixed(1) + '%' : 'None yet'), card('Profit factor', s.loss ? Math.abs(s.gross / s.loss).toFixed(2) : 'No losses'), card('Max drawdown', m(Math.abs(s.dd)))), ...(n ? [el('small', {textContent: 'Equity after each closed trade'}), g, tb] : [el('p', {textContent: 'No trades closed. If you expected some, check that the initial capital can buy the order size.'})]), ...(n > 50 ? [el('small', {textContent: 'Showing the latest 50 trades.'})] : []));
}

/* ---------- library ---------- */
const nameOf = c => (c.match(/\b(?:indicator|strategy|library|study)\s*\(\s*(?:title\s*=\s*)?(["'])(.*?)\1/) || [])[2];
const unique = n => { let k = n, i = 2; while (scripts.some(s => s.name === k)) k = `${n} (${i++})`; return k; };
const make = (name, code) => { const s = {id: uid(), name: unique(name || nameOf(code) || 'Untitled'), code, at: Date.now(), hist: []}; scripts.unshift(s); put('scripts', s); return s; };
function lib() {
  const q = $('find').value.toLowerCase(), L = scripts.filter(s => (s.name + s.code).toLowerCase().includes(q)).sort((a, b) => b.at - a.at); $('count').textContent = q ? `${L.length} of ${scripts.length} scripts` : `${scripts.length} script${scripts.length === 1 ? '' : 's'}, no limit (app version 15)`;
  $('list').replaceChildren(...L.map(s => { const on = S.layers.find(l => l.sid === s.id), type = /\bstrategy\s*\(/.test(s.code) ? 'Strategy' : /\blibrary\s*\(/.test(s.code) ? 'Library' : 'Indicator';
    const o = el('button', {className: 'o'}, el('b', {textContent: s.name}), el('small', {textContent: `${type}, edited ${new Date(s.at).toLocaleDateString(undefined, {day: 'numeric', month: 'short', year: 'numeric'})}`})); o.onclick = () => openScript(s.id);
    const a = el('button', {className: 'a' + (on ? ' on' : ''), textContent: on ? 'On chart' : 'Add to chart'}); a.onclick = async () => { if (on) return void go('chart'); const l = addLayer(s); go('chart'); await runLayer(l); drawCandles(); legend(); if (l.err) toast('This script has an error. Tap its name to see it.'); };
    const m = el('button', {className: 'm', textContent: '⋮', ariaLabel: 'More for ' + s.name}); m.onclick = () => sheet(s.name, btn('Duplicate', () => { make(s.name + ' copy', s.code); shut(); lib(); }), btn('Copy code', () => copy(s.code)), btn('Save as .pine file', () => save(s.name.replace(/[^\p{L}\p{N} ._-]/gu, '') + '.pine', s.code)), btn('Delete', () => sheet('Delete this script?', el('p', {textContent: `"${s.name}" and its history will be gone from this phone.`}), btn('Delete', () => { scripts = scripts.filter(x => x !== s); tx('scripts', 'readwrite', d => d.delete(s.id)); S.layers.filter(l => l.sid === s.id).forEach(removeLayer); if (S.open === s.id) { S.open = null; } saveS(); shut(); lib(); }, 'bad'), btn('Keep it', shut)), 'bad'));
    return el('li', {}, o, a, m); }));
}
$('find').oninput = lib;
const newSheet = () => sheet('New script', ...[['Indicator', '//@version=6\nindicator("My indicator", overlay = true)\n\nplot(ta.ema(close, 20), "EMA", color = color.blue)\n'], ['Strategy', '//@version=6\nstrategy("My strategy", overlay = true, initial_capital = 10000, default_qty_type = strategy.percent_of_equity, default_qty_value = 50)\n\nif ta.crossover(ta.sma(close, 10), ta.sma(close, 30))\n    strategy.entry("Long", strategy.long)\nif ta.crossunder(ta.sma(close, 10), ta.sma(close, 30))\n    strategy.close("Long")\n'], ['Blank, to paste code', '']].map(([n, c]) => btn(n, () => { shut(); openScript(make(c ? '' : 'Untitled', c).id); })));
$('newb').onclick = $('enew').onclick = newSheet;
$('eopen').onclick = () => { flush(); const f = el('input', {id: 'oq', type: 'search', placeholder: 'Search your scripts'}), box = el('div', {style: 'display:grid;gap:6px'}), fill = () => box.replaceChildren(...[...scripts].sort((a, b) => b.at - a.at).filter(s => s.name.toLowerCase().includes(f.value.toLowerCase())).map(s => btn(s.name + (s === cur ? ' (open)' : ''), () => { shut(); openScript(s.id); }))); f.oninput = fill; fill(); sheet('Open script', f, box); };
$('ecopy').onclick = () => { if (!cur) return; flush(); openScript(make(cur.name + ' copy', cur.code).id); toast('Copy saved'); };
const copy = t => navigator.clipboard.writeText(t).then(() => toast('Copied'), () => { const o = el('textarea', {id: 'out', value: t, readOnly: true}); sheet('Copy this text', o); o.select(); });
async function save(name, text) { try { if (window.claude?.use) { const d = await window.claude.use('downloads'); if (d) { await d.save({filename: name.replace(/\.pine$/, '.txt'), data: text}); return; } } const a = el('a', {href: URL.createObjectURL(new Blob([text], {type: 'text/plain'})), download: name}); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 6e4); } catch { copy(text); } }
$('expb').onclick = async () => { const draws = {}; if (db) for (const k of await tx('kv', 'readonly', o => o.getAllKeys())) if (String(k).startsWith('draw:')) draws[k.slice(5)] = await kvGet(k); if (D.symbol) draws[D.symbol] = D.list; const t = JSON.stringify({app: 'pine-pocket', saved: new Date().toISOString(), scripts: scripts.map(({id, name, code, at}) => ({id, name, code, at})), layouts, drawings: draws}, null, 1); sheet('Back up everything', el('p', {textContent: `One file with all ${scripts.length} scripts, ${layouts.length} layouts and your drawings. Keep a copy off this phone, because clearing browser data deletes the library.`}), btn('Save file', () => save('pine-pocket-backup.json', t), 'go'), btn('Copy as text', () => copy(t))); };
// One tap after copying code elsewhere: names it from its title, skips what is already here, and splits several scripts pasted together.
function addPasted(raw) {
  const t = raw.replace(/\r\n?/g, '\n').replace(/\u00a0/g, ' ').replace(/[\u200b\ufeff]/g, '').trim(), decl = /\b(indicator|strategy|library|study)\s*\(/;
  if (!decl.test(t)) return pasteSheet(raw, 'This does not look like a complete Pine script. It needs an indicator(), strategy() or library() line.');
  let parts = t.split(/^(?=\/\/\s*@version\s*=)/m); if (parts.length > 1 && !decl.test(parts[0])) parts.splice(0, 2, parts[0] + parts[1]); if (!parts.every(p => decl.test(p))) parts = [t];
  let n = 0, same = 0, old = 0, last = ''; for (const p of parts) { const code = p.trim() + '\n'; if (scripts.some(s => s.code.trim() === code.trim())) { same++; continue; } last = make('', code).name; n++; if (+(code.match(/@version\s*=\s*(\d+)/) || [0, 1])[1] < 5) old++; }
  shut(); lib(); toast(!n ? 'Already in your library' : (n === 1 ? `Added "${last}"` : `${n} scripts added`) + (same ? `, ${same} already here` : '') + (old ? `. Pine v4 or older, to convert before running: ${old}.` : ''));
}
function pasteSheet(val = '', msg = '') { const i = el('textarea', {id: 'pin', className: 'ta', value: val, style: 'min-height:220px', placeholder: 'Paste the script here'}); sheet('Paste a script', ...(msg ? [el('p', {className: 'dn', textContent: msg})] : []), i, btn('Add to library', () => addPasted(i.value), 'go')); }
$('pasteb').onclick = async () => { let t = ''; try { t = await navigator.clipboard.readText(); } catch {} t.trim() ? addPasted(t) : pasteSheet(); };
// Scripts kept on GitHub: in the person's private repository when one is connected, otherwise in the app's own public one, folder "scripts".
// The key is stored on this device only, sent to api.github.com only, and left out of backups.
const repoName = f => f.replace(/\.pine$/i, '').split('/').pop();
let gh = null;
const ghGet = async (path, raw) => {
  let r; try { r = await fetch(`https://api.github.com/repos/${gh.repo}${path}`, {cache: 'no-store', headers: {Authorization: 'Bearer ' + gh.key, Accept: raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json'}}); } catch { throw new Error('No connection to GitHub.'); }
  if (r.ok) return r; throw Object.assign(new Error(r.status === 401 ? 'GitHub did not accept the key. It may have expired: create a new one.' : r.status === 404 ? `The key cannot read ${gh.repo}. Check the name, and that the key covers this repository with Contents: Read-only.` : r.status === 403 || r.status === 429 ? 'GitHub refused the request. Check the key\'s permissions, or try again in a few minutes.' : 'GitHub did not answer (' + r.status + ').'), {status: r.status});
};
async function repoFiles() {
  if (gh) { let t; try { t = await (await ghGet('/git/trees/HEAD?recursive=1')).json(); } catch (e) { if (e.status === 409) return []; throw e; } return t.tree.filter(f => f.type === 'blob' && /\.pine$/i.test(f.path)).map(f => ({name: f.path.split('/').pop(), path: f.path})); }
  const own = location.hostname.match(/^([\w-]+)\.github\.io$/), repo = location.pathname.split('/')[1];
  if (own && repo) try { const r = await fetch(`https://api.github.com/repos/${own[1]}/${repo}/contents/scripts`, {cache: 'no-store'}); if (r.status === 404) return []; if (r.ok) return (await r.json()).filter(f => f.type === 'file' && /\.pine$/i.test(f.name)).map(f => ({name: f.name, url: f.download_url})); } catch {}
  const r = await fetch('scripts/index.json', {cache: 'no-store'}); if (!r.ok) return []; return (await r.json()).map(name => ({name, url: 'scripts/' + encodeURIComponent(name)}));
}
// Market data collected daily in the connected repository. The last copy is kept on the device and refreshed at most once an hour.
const useMine = b => { mineRaw = b; Src.setMine(b); symbols = withMine(symbols); wk?.postMessage({op: 'mine', data: b}); if (asked && asked === aw) awSend({op: 'mine', data: b}); };
let mineAt = 0;
async function loadMine(force) {
  if (!gh || !force && Date.now() - mineAt < 36e5) return; const repo = gh.repo; mineAt = Date.now();
  try { const b = await (await ghGet('/contents/market-data/market.json', true)).json(); if (gh?.repo !== repo || b.v !== 1) return; const news = b.updated !== mineRaw?.updated; if (news) { useMine(b); put('kv', {repo, at: mineAt, b}, 'mine'); if (S.layers.length && bars.length) runAll(); } }
  catch (e) { if (e.status !== 404) mineAt = Date.now() - 33e5; }
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) loadMine(); });
function ghSheet() {
  const own = (location.hostname.match(/^([\w-]+)\.github\.io$/) || [])[1] || '', r = el('input', {id: 'ghrepo', value: gh?.repo || (own ? own + '/pine-scripts' : ''), placeholder: 'owner/repository', autocapitalize: 'off', autocomplete: 'off', spellcheck: false}), k = el('input', {id: 'ghkey', type: 'password', placeholder: gh ? 'Saved. Paste a new one to replace it' : 'github_pat_…', autocomplete: 'off'}), msg = el('p', {className: 's'});
  const go = btn('Connect', async () => {
    const repo = r.value.trim().replace(/^https?:\/\/github\.com\//, '').replace(/(\.git)?\/?$/, ''), key = k.value.trim() || gh?.key || ''; if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) return void (msg.textContent = 'Write the repository as owner/name.'); if (!key) return void (msg.textContent = 'Paste the key first.');
    const was = gh; gh = {repo, key}; go.disabled = true; msg.className = 's'; msg.textContent = 'Checking…';
    try { const info = await (await ghGet('')).json(); await repoFiles(); gh = {repo: info.full_name, key}; put('kv', gh, 'github'); if (was?.repo !== gh.repo) { useMine(null); tx('kv', 'readwrite', o => o.delete('mine')); dropAddon(); } loadMine(true); loadAddon(); toast(info.private ? 'Private repository connected' : 'Connected, but this repository is public'); $('repob').onclick(); } catch (e) { gh = was; go.disabled = false; msg.className = 'dn'; msg.textContent = e.message; }
  }, 'go');
  sheet('Private repository', el('p', {className: 's', textContent: 'Reads your scripts from a private GitHub repository with a read-only key. The key stays in this browser and is not included in backups.'}), lab('Repository', r), lab('Key', k),
    el('a', {href: `https://github.com/settings/personal-access-tokens/new?name=Pine+Pocket&description=Read+my+Pine+scripts&expires_in=365&contents=read${own ? '&target_name=' + own : ''}`, target: '_blank', rel: 'noopener', textContent: 'Create the key on GitHub', style: 'color:var(--act);padding:8px 0'}), msg, go,
    ...(gh ? [btn('Disconnect and delete the key', () => { gh = null; useMine(null); dropAddon(); tx('kv', 'readwrite', o => { o.delete('mine'); return o.delete('github'); }); toast('Key deleted from this browser'); $('repob').onclick(); }, 'bad')] : []));
}
async function repoGet(f) { // adds the script, or updates the copy that came from the same file; the previous code stays in History
  const r = f.path ? await ghGet('/contents/' + f.path.split('/').map(encodeURIComponent).join('/'), true) : await fetch(f.url, {cache: 'no-store'}); if (!r.ok) throw new Error('The script could not be downloaded.'); const code = await r.text(), old = scripts.find(s => s.repo === f.name) || scripts.find(s => s.code.trim() === code.trim());
  if (!old) { const s = make(repoName(f.name), code); s.repo = f.name; put('scripts', s); return [s, 'added']; }
  old.repo = f.name; const same = old.code.trim() === code.trim(); if (!same) { old.hist = [{at: Date.now(), code: old.code}, ...old.hist].slice(0, 30); old.code = code; old.at = Date.now(); if (cur === old) { $('code').value = code; paint(); } } put('scripts', old); return [old, same ? 'already up to date' : 'updated'];
}
async function onChart(s) { let l = S.layers.find(x => x.sid === s.id); if (!l) l = addLayer(s); l.on = true; saveS(); go('chart'); legend(); await runLayer(l); drawCandles(); legend(); if (l.err) toast('This script has an error. Tap its name to see it.'); }
$('repob').onclick = async () => {
  sheet('Scripts on GitHub', el('p', {className: 's', textContent: 'Loading…'})); let L; try { L = await repoFiles(); } catch (e) { return sheet('Scripts on GitHub', el('p', {textContent: e.message}), btn('Repository settings', ghSheet)); }
  sheet('Scripts on GitHub', ...L.map(f => { const have = scripts.some(s => s.repo === f.name), a = el('button', {}, el('b', {textContent: repoName(f.name)}), el('small', {textContent: have ? 'In your library' : 'Not in your library'})), b = btn(have ? 'Update' : 'Add', async () => { b.disabled = true; try { const [s, what] = await repoGet(f); shut(); lib(); await onChart(s); if (!S.layers.find(x => x.sid === s.id)?.err) toast(`${s.name}: ${what}`); } catch (e) { b.disabled = false; toast(e.message); } }); a.onclick = () => b.onclick(); return el('div', {className: 'li'}, a, b); }),
    ...(L.length ? [] : [el('p', {textContent: 'No scripts there yet.'})]), el('p', {className: 's', textContent: gh ? `From ${gh.repo}. Every .pine file there is listed.` : 'From the public repository of this app, folder "scripts". Anyone can read these files.'}), btn(gh ? 'Repository settings' : 'Connect a private repository', ghSheet, gh ? '' : 'go'));
};
// A link ending in #add-NAME installs that repository script and puts it on the chart.
async function fromLink() { const m = location.hash.match(/^#add-([\w.-]+)$/); if (!m) return; history.replaceState(null, '', location.pathname); try { const f = (await repoFiles()).find(x => repoName(x.name) === m[1]); if (!f) return toast('That script is not in the repository.'); const [s, what] = await repoGet(f); await onChart(s); if (!S.layers.find(x => x.sid === s.id)?.err) toast(`${s.name}: ${what}`); } catch (e) { toast(e.message); } }
addEventListener('hashchange', fromLink);
$('impb').onclick = () => pick('', async fs => { let n = 0, bad = 0; for (const f of fs) { const t = await f.text(); if (/\.json$/i.test(f.name)) { try { const J = JSON.parse(t), ids = {}; for (const s of J.scripts) if (typeof s.code === 'string') { const o = scripts.find(x => x.name === s.name && x.code === s.code); if (o) { ids[s.id] = o.id; continue; } ids[s.id] = make(String(s.name || ''), s.code).id; n++; } for (const L of J.layouts || []) if (L.id && Array.isArray(L.draws) && Array.isArray(L.layers) && !layouts.some(x => x.id === L.id)) layouts.push({...L, layers: L.layers.map(x => ({...x, sid: ids[x.sid] || x.sid}))}); saveL(); for (const k in J.drawings || {}) { const had = k === D.symbol ? D.list : await kvGet('draw:' + k); if (had?.length || !Array.isArray(J.drawings[k])) continue; await put('kv', J.drawings[k], 'draw:' + k); if (k === D.symbol) { D.list = J.drawings[k]; D.req(); } } } catch { bad++; } } else { make(f.name.replace(/\.[^.]+$/, ''), t); n++; } } lib(); toast(`${n} script${n === 1 ? '' : 's'} imported` + (bad ? `, ${bad} file${bad === 1 ? '' : 's'} not readable` : '')); });

/* ---------- editor ---------- */
let cur = null, badLine = 0, saveT; const code = $('code');
const esc = s => s.replace(/[&<>]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;'})[c]);
const RX = /(\/\/[^\n]*)|("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*')|(#[0-9a-fA-F]{6,8}\b|\b\d+\.?\d*(?:e[+-]?\d+)?\b)|\b(if|else|for|to|by|in|while|switch|var|varip|import|export|method|type|enum|and|or|not|true|false|na|int|float|bool|string|color|line|label|box|table|array|map|matrix|series|simple|const|indicator|strategy|library|plot\w*|fill|hline|bgcolor|barcolor|input|ta|math|str|request)\b/g;
const paint = () => { const t = code.value; let h = t.length > 60000 ? esc(t) : '', k = 0; if (!h) { t.replace(RX, (m, c, q, n, w, i) => { h += esc(t.slice(k, i)) + `<span class="${c ? 'c' : q ? 'q' : n ? 'n' : 'k'}">${esc(m)}</span>`; k = i + m.length; }); h += esc(t.slice(k)); } const L = h.split('\n'); if (badLine && L[badLine - 1] !== undefined) L[badLine - 1] = `<span class="bl">${L[badLine - 1] || ' '}</span>`; $('hl').innerHTML = L.join('\n') + '\n'; $('nums').textContent = L.map((_, i) => i + 1).join('\n'); };
const flush = () => { clearTimeout(saveT); if (!cur) return; const name = $('ename').value.trim() || 'Untitled'; if (cur.code === code.value && cur.name === name) return; cur.code = code.value; cur.name = name; cur.at = Date.now(); put('scripts', cur); };
const edited = () => { badLine = 0; paint(); clearTimeout(saveT); saveT = setTimeout(() => { flush(); if (!$('msg').textContent.startsWith('Running')) say('Saved'); }, 600); };
const say = (t, c = 's') => { $('msg').textContent = t; $('msg').className = c; };
code.oninput = edited; $('ename').oninput = edited;
const type = (a, b = '') => { code.focus(); const s = code.selectionStart, e = code.selectionEnd, t = code.value.slice(s, e); if (!document.execCommand('insertText', false, a + t + b)) { code.setRangeText(a + t + b, s, e, 'end'); edited(); } if (b && !t) code.selectionStart = code.selectionEnd = s + a.length; };
code.onkeydown = e => { if (e.key === 'Tab') { e.preventDefault(); type('    '); } };
code.addEventListener('beforeinput', e => { if (e.inputType !== 'insertLineBreak' && e.inputType !== 'insertParagraph') return; const p = code.value.slice(0, code.selectionStart), l = p.slice(p.lastIndexOf('\n') + 1), ind = l.match(/^\s*/)[0] + (/^\s*(if|else|for|while|switch|type|enum|method|export)\b|=>\s*$/.test(l) && !/=>\s*\S/.test(l) ? '    ' : ''); if (!ind) return; e.preventDefault(); type('\n' + ind); });
$('keys').replaceChildren(...[['Undo', () => { code.focus(); document.execCommand('undo'); }], ['Redo', () => { code.focus(); document.execCommand('redo'); }], ['⇥', () => type('    ')], ['( )', () => type('(', ')')], ['[ ]', () => type('[', ']')], ['" "', () => type('"', '"')], ...['=', ':=', '=>', ',', '.', '?', ':', '//', '<', '>', '_', '+', '-', '*', '/'].map(k => [k, () => type(k)])].map(([t, f]) => { const b = btn(t, f); b.onpointerdown = e => e.preventDefault(); return b; }));
function openScript(id) { flush(); cur = byId(id); if (!cur) return; S.open = id; saveS(); $('ename').value = cur.name; code.value = cur.code; badLine = 0; paint(); say(''); $('ed').scrollTo(0, 0); go('edit'); }
$('runb').onclick = async () => {
  if (!cur) return; flush(); if (!cur.code.trim()) return say('Paste or write a script first.'); const v = +(cur.code.match(/\/\/\s*@version\s*=\s*(\d+)/) || [])[1];
  if (v && v < 5) return say(`This script is Pine version ${v}. Only versions 5 and 6 run here. Convert it in TradingView's editor first.`, 'dn');
  if (cur.hist[0]?.code !== cur.code) { cur.hist = [{at: Date.now(), code: cur.code}, ...cur.hist].slice(0, 30); put('scripts', cur); }
  say('Running…'); const was = S.layers.find(l => l.sid === cur.id), l = was || addLayer(cur), me = cur; await runLayer(l); for (const o of S.layers) if (o !== l && o.sid === me.id) await runLayer(o); drawCandles(); legend();
  if (l.err) { badLine = +((l.err.match(/at (\d+):\d+/) || l.err.match(/line (\d+)/i) || [])[1] || 0); if (badLine) { while (badLine > 1 && !code.value.split('\n')[badLine - 1]?.trim()) badLine--; } else { const id = (l.err.match(/identifier "([^"]+)"/) || [])[1]; if (id) badLine = code.value.split('\n').findIndex(x => new RegExp('\\b' + id.replace(/\W/g, '\\$&') + '\\b').test(x)) + 1; } const e = l.err; if (!was) removeLayer(l); paint(); say((badLine ? `Line ${badLine}: ` : '') + e, 'dn'); if (badLine) $('ed').scrollTo(0, Math.max(0, badLine * 21 - 100)); return; }
  say('Saved'); go('chart');
};
$('hist').onclick = () => { if (!cur) return; flush(); sheet('History', el('p', {className: 's', textContent: 'A version is kept each time you tap Run, up to 30.'}), ...(cur.hist.length ? cur.hist.map(h => btn(new Date(h.at).toLocaleString(undefined, {dateStyle: 'medium', timeStyle: 'short'}) + `, ${h.code.split('\n').length} lines`, () => { if (cur.hist[0].code !== cur.code) cur.hist = [{at: Date.now(), code: cur.code}, ...cur.hist].slice(0, 30); code.value = h.code; edited(); flush(); shut(); toast('Version restored'); })) : [el('p', {textContent: 'No versions yet.'})])); };
addEventListener('pagehide', flush); document.addEventListener('visibilitychange', () => document.hidden && flush());

/* ---------- add-on: a tab that lives in the connected private repository ---------- */
// pocket/addon.json there names a script and its files. The script runs in its own worker, after data.js, and sends a table to show: the app itself knows nothing about what it calculates.
let addon = null, aw = null, aview = null, apage = null, apanel = '', atab = 'scan', apanels = {}, afil = {}, aset = null;
const awSend = m => aw?.postMessage(m);
let starts = 0;
async function addonStart() {
  const me = ++starts; aw?.terminate(); aw = null; aview = null; apage = null; asked = null; ovSet(null); const tabs = addon?.tabs || (addon ? [{key: 'scan', title: addon.title}] : []); for (const k of ['scan', 'market']) { const t = tabs.find(x => x.key === k); $(k + 'b').hidden = !t; if (t) $(k + 'b').querySelector('span').textContent = String(t.title).slice(0, 12); } if (!addon) { if (!$('v-scan').hidden) go('chart'); return; }
  const src = await (await fetch('data.js')).text(); if (me !== starts) return; // a newer start is on its way
  aw = new Worker(URL.createObjectURL(new Blob([src, '\n', addon.code], {type: 'text/javascript'})));
  aw.onmessage = ({data: m}) => { if (m.op === 'chart') return ovSet(m); if (m.op === 'detail') return drawDetail(m); if (m.op === 'flash') { if (!document.hidden && !(apanel === 'news' && !$('v-scan').hidden)) toast(m.text, 8000); return; } if (m.op === 'page') { if (m.key === apanel) { if (m.page.live && apage?.page.live && apage.page.top !== m.page.top && $('sgrid').scrollTop > 60 && !$('v-scan').hidden) { aNext = m; $('snew').hidden = false; return; } aNext = null; $('snew').hidden = true; apage = m; if (!$('v-scan').hidden) drawScan(); } return; } if (m.op !== 'view') return; const v = m.view; for (const f of v.filters) afil[f.key] ??= f.first; aview = v; if (!$('v-scan').hidden) drawScan(); };
  aw.onerror = e => { aview = {head: [], rows: [], filters: [], fields: [], status: 'The add-on stopped: ' + e.message}; if (!$('v-scan').hidden) drawScan(); };
  awStart(); ovAsk(true); if (!$('v-scan').hidden) addonAsk();
}
const awStart = () => { if (asked !== aw) { asked = aw; awSend({op: 'start', assets: addon.assets, set: aset, mine: mineRaw}); } };
// Starts working the first time the tab is opened, then looks for newly closed candles once a minute while it is on screen.
let asked = null; function addonAsk() { if (!aw) return; awStart(); if (atab === 'scan') awSend({op: 'run'}); if (apanel) awSend({op: 'panel', key: apanel}); }
setInterval(() => { if (!document.hidden && !$('v-scan').hidden) addonAsk(); }, 6e4);
// Git names a file by the SHA-1 of its content, so a download that arrived incomplete or changed is noticed.
const gitSha = async buf => { const head = new TextEncoder().encode('blob ' + buf.byteLength + '\0'), all = new Uint8Array(head.length + buf.byteLength); all.set(head); all.set(new Uint8Array(buf), head.length); return [...new Uint8Array(await crypto.subtle.digest('SHA-1', all))].map(x => x.toString(16).padStart(2, '0')).join(''); };
let addonBusy = false;
async function loadAddon() {
  if (!gh || addonBusy) return; addonBusy = true; const repo = gh.repo;
  try { const t = (await (await ghGet('/git/trees/HEAD?recursive=1')).json()).tree, sha = p => t.find(f => f.path === p)?.sha, raw = async p => (await ghGet('/contents/' + p.split('/').map(encodeURIComponent).join('/'), true));
    if (!sha('pocket/addon.json')) { if (addon) { addon = null; tx('kv', 'readwrite', o => o.delete('addon')); addonStart(); } return; }
    const man = await (await raw('pocket/addon.json')).json(); if (man.v !== 1) return; const ver = [man.script, ...man.assets].map(sha).join() + man.title + JSON.stringify(man.tabs || ''); if (addon?.repo === repo && addon.ver === ver) return;
    const file = async p => { const b = await (await raw(p)).arrayBuffer(); if (await gitSha(b) !== sha(p)) throw new Error('damaged download'); return b; };
    const code = new TextDecoder().decode(await file(man.script)), assets = {}; for (const p of man.assets) assets[p] = await file(p); if (gh?.repo !== repo) return;
    addon = {repo, ver, title: String(man.title).slice(0, 12), tabs: Array.isArray(man.tabs) ? man.tabs : null, code, assets}; put('kv', addon, 'addon'); await addonStart(); } catch {} finally { addonBusy = false; } // on any failure the working copy stays
}
const dropAddon = () => { addon = null; tx('kv', 'readwrite', o => o.delete('addon')); addonStart(); };
// Panels: the add-on names them and sends each one as sections of text, cards and tables. The first panel is the grid of charts.
const openAt = (id, tf) => { S.symbol = id; if (tf) S.tf = tf; go('chart'); load(); };
const svgEl = (t, o) => { const e = document.createElementNS('http://www.w3.org/2000/svg', t); for (const k in o) e.setAttribute(k, o[k]); return e; }, isNum = x => typeof x === 'number' && Number.isFinite(x);
const openPanel = (k, back) => { if (apanel) aScroll[apanel] = $('sgrid').scrollTop; aWant = back ? aScroll[k] || 0 : 0; aNext = null; $('snew').hidden = true; apanel = k; apage = null; $('sgrid').scrollTop = 0; drawScan(); awSend({op: 'panel', key: k}); };
// Past cases on one scale: a thin line for the middle 80%, a thick one for the middle half, a mark at the middle case; or one dot per case when there are few. The dashed line is "no change".
function spread(d) {
  const all = d.rows.flatMap(r => [...r.q, ...(r.dots || [])]), lo = Math.min(0, ...all), hi = Math.max(0, ...all), x = v => 3 + (v - lo) / (hi - lo || 1) * 294, f = v => (v > 0 ? '+' : '') + (Math.abs(v) >= 10 ? v.toFixed(0) : v.toFixed(1)) + '%';
  return el('div', {className: 'ds'}, el('b', {textContent: d.title}), ...d.rows.map(r => { const s = svgEl('svg', {viewBox: '0 0 300 26', preserveAspectRatio: 'none', role: 'img', 'aria-label': `${r.name}: middle half from ${f(r.q[1])} to ${f(r.q[3])}, middle case ${f(r.q[2])}, ${r.right}`}), c = r.usual ? 'var(--soft)' : 'var(--act)', L = (a, b, w, o = {}) => s.append(svgEl('line', {x1: a, x2: b, y1: 13, y2: 13, stroke: c, 'stroke-width': w, ...o}));
    s.append(svgEl('line', {x1: x(0), x2: x(0), y1: 0, y2: 26, stroke: 'var(--soft)', 'stroke-dasharray': '2 3', 'vector-effect': 'non-scaling-stroke'}));
    if (r.dots) { const used = []; for (const v of [...r.dots].sort((a, b) => a - b)) { const X = x(v); let k = 0; while (used.some(u => u[1] === k && Math.abs(u[0] - X) < 7)) k++; used.push([X, k]); s.append(svgEl('ellipse', {cx: X, cy: 20 - k * 7, rx: 2.6, ry: 3, fill: c})); } }
    else { L(x(r.q[0]), x(r.q[4]), 2); L(x(r.q[1]), x(r.q[3]), 9, {opacity: .55}); s.append(svgEl('line', {x1: x(r.q[2]), x2: x(r.q[2]), y1: 5, y2: 21, stroke: 'var(--ink)', 'stroke-width': 2})); }
    return el('div', {className: 'dr' + (r.usual ? ' u' : '')}, el('span', {textContent: r.name}), el('span', {textContent: r.right}), s); }), el('div', {className: 'ax'}, el('span', {textContent: f(lo)}), el('span', {textContent: 'middle case ' + f(d.rows[0].q[2])}), el('span', {textContent: f(hi)})), d.text ? el('small', {textContent: d.text}) : null, limits(d.lim));
}
// Limits of a number, as small signs with words: short history, rough data, says little about what comes next
const LIMW = {time: ['Short history', '<circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3.5 2"/>'], quality: ['Rough data', '<path d="M4 10c3-4 5 2 8 0s5-4 8 0M4 16c3-4 5 2 8 0s5-4 8 0"/>'], power: ['Little foresight', '<path d="M3 12s3.5-6 9-6 9 6 9 6-3.5 6-9 6-9-6-9-6zM5 20L19 4"/>']};
const limits = (L, cls = '') => { const a = (L || []).filter(x => LIMW[x?.[0]]); return a.length ? el('span', {className: 'lim ' + cls}, ...a.map(([k, t]) => { const e = el('span'); e.innerHTML = `<svg viewBox="0 0 24 24" role="img" aria-label="${LIMW[k][0]}">${LIMW[k][1]}</svg>`; e.append(t); return e; })) : null; };
const HUES = ['var(--act)', '#d07a10', '#8a78b0', '#0fa086', '#e0455c'];
// Several lines on one scale, or each on its own (own), with their names above and a few marks below
function graph(g) {
  const P = g.series.filter(a => a.p.length > 1 && a.p.every(q => isNum(q[0]) && isNum(q[1]))); if (!P.length) return null; const ext = L => [Math.min(...L), Math.max(...L)], [x0, x1] = ext(P.flatMap(a => a.p.map(q => q[0]))), all = ext([...P.flatMap(a => a.p.map(q => q[1])), ...(g.zero ? [0] : [])]), X = v => (v - x0) / (x1 - x0 || 1) * (g.own ? 300 : 262), s = svgEl('svg', {viewBox: '0 0 300 120', preserveAspectRatio: 'none', role: 'img', 'aria-label': P.map(a => a.name).join(', ')});
  if (g.zero) { const y = 115 - (0 - all[0]) / (all[1] - all[0] || 1) * 110; s.append(svgEl('line', {x1: 0, x2: 300, y1: y, y2: y, stroke: 'var(--soft)', 'stroke-dasharray': '2 3', 'vector-effect': 'non-scaling-stroke'})); }
  [...P].reverse().forEach(a => { const i = P.indexOf(a), [lo, hi] = g.own ? ext(a.p.map(q => q[1])) : all; s.append(svgEl('polyline', {points: a.p.map(q => X(q[0]).toFixed(1) + ',' + (115 - (q[1] - lo) / (hi - lo || 1) * 110).toFixed(1)).join(' '), fill: 'none', stroke: HUES[i % 5], 'stroke-width': i && !g.zero ? 1.5 : g.zero ? 2 : 2.5, 'vector-effect': 'non-scaling-stroke', ...(i > 1 && !g.zero ? {'stroke-dasharray': '4 3'} : {})})); });
  return el('div', {className: 'gr'}, el('div', {className: 'lgd'}, ...P.map((a, i) => el('span', {}, el('i', {style: 'background:' + HUES[i % 5]}), a.name))), el('div', {className: 'gb'}, s, ...(g.own ? [] : [el('span', {className: 'hi', textContent: all[1].toFixed(2) + (g.unit || '')}), el('span', {className: 'lo', textContent: all[0].toFixed(2) + (g.unit || '')})])), el('div', {className: 'gx'}, ...(g.x || []).map(([v, t]) => { const q = X(v) / 3; return el('span', {textContent: t, style: q > 92 ? 'right:0' : `left:${q}%;` + (q > 4 ? 'transform:translateX(-50%)' : '')}); })));
}
// Areas by size, filled by rows that stay as square as possible (squarified treemap). Green for rises, red for falls, stronger the more unusual the move.
function tiles(T) {
  const W = 360, H = Math.max(64, Math.min(330, Math.ceil(T.length / 3.2) * 62)), sum = T.reduce((a, t) => a + t.size, 0) || 1, L = [...T].sort((a, b) => b.size - a.size).map(t => ({t, a: Math.max(t.size / sum, .004) * W * H})), box = el('div', {className: 'tm', style: `height:${H}px`}); { const k = W * H / L.reduce((a, x) => a + x.a, 0); L.forEach(x => x.a *= k); }
  let x = 0, y = 0, w = W, h = H, i = 0; while (i < L.length) { const side = Math.min(w, h), bad = R => { const s = R.reduce((a, q) => a + q.a, 0); return Math.max(...R.map(q => Math.max(side * side * q.a / (s * s), s * s / (side * side * q.a)))); }; let R = [L[i]], j = i + 1; while (j < L.length && bad([...R, L[j]]) <= bad(R)) R.push(L[j++]);
    const s = R.reduce((a, q) => a + q.a, 0), t = s / side; let o = 0; for (const q of R) { const l = q.a / t, [cx, cy, cw, ch] = w >= h ? [x, y + o, t, l] : [x + o, y, l, t], z = isNum(q.t.z) ? Math.max(-4, Math.min(4, q.t.z)) : 0, b = el('button', {style: `left:${cx / W * 100}%;top:${cy / H * 100}%;width:${cw / W * 100}%;height:${ch / H * 100}%;background:${Math.abs(z) < .25 ? 'var(--card)' : `color-mix(in srgb, var(--${z > 0 ? 'rise' : 'fall'}) ${Math.round(Math.min(1, .12 + Math.abs(z) / 4 * .88) * 100)}%, var(--card))`};color:${Math.abs(z) >= 2 ? '#fff' : 'var(--ink)'}`}); o += l;
      if (ch >= 15 && cw >= Math.max(20, q.t.name.length * 6.2)) b.append(el('b', {textContent: q.t.name, style: `font-size:${Math.max(9, Math.min(15, cw / (q.t.name.length * .78), ch / 2.1))}px`}), ...(ch >= 30 && cw >= 34 ? [q.t.v] : [])); b.setAttribute('aria-label', `${q.t.name} ${q.t.v}`); b.onclick = () => openAt(q.t.id, 'D'); box.append(b); }
    if (w >= h) { x += t; w -= t; } else { y += t; h -= t; } i = j; } return box;
}
const grid = g => { const t = el('table', {className: 'gm'}, el('thead', {}, el('tr', {}, el('th'), ...g.names.map(n => el('th', {textContent: n})))), el('tbody', {}, ...g.v.map((R, i) => el('tr', {}, el('th', {textContent: g.names[i]}), ...R.map((v, j) => el('td', {textContent: i === j ? '' : isNum(v) ? v.toFixed(2) : '-', style: i === j || !isNum(v) ? '' : `background:color-mix(in srgb, ${v >= 0 ? 'var(--act)' : 'var(--fall)'} ${Math.round(Math.abs(v) * 75)}%, transparent);color:${Math.abs(v) > .6 ? 'var(--on)' : 'inherit'}`})))))); return el('div', {className: 'wide'}, t); };
let aNext = null; const aScroll = {}, aSide = {}; let aWant = 0;
function drawPage(p, inSheet) {
  const lgd = (L, lim) => L?.length || lim?.length ? el('div', {className: 'lgd top'}, ...(L || []).map(([c, t]) => el('span', {}, el('i', {className: c ? 't-' + c : ''}), t)), ...(lim || []).filter(k => LIMW[k]).map(k => { const e = el('span', {className: 'lk'}); e.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${LIMW[k][1]}</svg>`; e.append(LIMW[k][0]); return e; })) : null;
  const line = a => { const lo = Math.min(...a), hi = Math.max(...a), h = hi - lo || 1, s = svgEl('svg', {viewBox: '0 0 100 30', preserveAspectRatio: 'none', 'aria-hidden': 'true'}); s.append(svgEl('polyline', {points: a.map((y, i) => (i / (a.length - 1) * 100).toFixed(2) + ',' + (28 - (y - lo) / h * 26).toFixed(2)).join(' '), fill: 'none', stroke: 'currentColor', 'stroke-width': 1.5, 'vector-effect': 'non-scaling-stroke'})); return s; };
  const goTo = k => { if (inSheet) { shut(); atab = 'market'; apanel = k; apage = null; go('market'); } else openPanel(k); }, TONES = ['t-cool', '', 't-warm', 't-fall'];
  const card = c => { const tap = c.go ? () => goTo(c.go) : c.id && !c.more ? () => { if (inSheet) shut(); openAt(c.id, c.tf || 'D'); } : null, link = !tap && /^https:\/\//.test(c.url || ''), e = el(tap ? 'button' : link ? 'a' : 'div', {className: 'cd' + (c.big ? ' big' : ''), ...(link ? {href: c.url, target: '_blank', rel: 'noopener noreferrer'} : {})}, el('span', {}, el('b', {textContent: c.name}), ...(c.tag ? [el('span', {className: 'tg' + (c.tone ? ' t-' + c.tone : ''), textContent: c.tag})] : [])), el('span', {className: 'v'}, c.chip || c.strip && !c.big ? el('span', {className: 'tg' + (c.tone ? ' t-' + c.tone : ''), textContent: c.chip || c.value, style: 'font-size:12.5px;padding:2px 8px'}) : c.value ?? ''),
      c.strip ? el('span', {className: 'strip', ariaHidden: 'true'}, ...c.strip.map(h => el('i', {className: h === null ? 't-none' : TONES[h] || ''}))) : null, c.line?.length > 2 && c.line.every(isNum) ? line(c.line) : null, isNum(c.pos) ? el('span', {className: 'ps'}, isNum(c.was) ? el('u', {style: 'left:' + Math.max(1, Math.min(99, c.was * 100)) + '%'}) : null, el('i', {style: 'left:' + Math.max(1, Math.min(99, c.pos * 100)) + '%'})) : null, c.text ? el('span', {className: 'x', textContent: c.text}) : null, c.why ? el('span', {className: 'x why', textContent: c.why}) : null, limits(c.lim),
      c.more ? el('details', {}, el('summary', {textContent: 'How to read it'}), c.more, c.id ? Object.assign(el('button', {className: 'lnk', textContent: 'Open its chart'}), {onclick: () => { if (inSheet) shut(); openAt(c.id, 'D'); }}) : null) : null); if (tap) e.onclick = tap; return e; };
  const table = s => el('div', {className: 'wide'}, el('table', {}, el('thead', {}, el('tr', {}, ...s.head.map((h, i) => el('th', {textContent: h, className: s.num?.includes(i) ? 'n' : s.date === i ? 'd' : ''})))), el('tbody', {}, ...s.rows.map(r => el('tr', {}, ...r.cells.map((c, i) => { const t = el('td', {className: s.num?.includes(i) ? 'n' : s.date === i ? 'd' : ''}); if (r.url && i === s.link && /^https:\/\//.test(r.url)) t.append(el('a', {href: r.url, target: '_blank', rel: 'noopener noreferrer', textContent: c})); else if (r.id && i === s.link) { const b = el('button', {textContent: c}); b.onclick = () => openAt(r.id, r.tf || 'D'); t.append(b); const l = limits(r.lim); if (l) t.append(l); } else t.textContent = c; return t; }))))));
  const bar = b => el('div', {className: 'br'}, el('span', {textContent: b.name}), el('span', {className: 'r', textContent: b.right}), el('div', {className: 'tr'}, el('i', {className: b.tone ? 't-' + b.tone : '', style: `width:${Math.max(0, Math.min(1, b.v)) * 100}%`}), isNum(b.base) ? el('u', {style: `left:${b.base * 100}%`}) : null), b.text ? el('small', {textContent: b.text}) : null);
  const step = s => el('div', {className: 'sp' + (s.on ? ' on' : s.was ? ' was' : '')}, el('i', {ariaLabel: s.on ? 'present' : s.was ? 'recent' : 'not present'}), el('b', {textContent: s.name}), el('span', {className: 'r', textContent: s.right}), el('small', {textContent: s.text}));
  // Long against short on one line, zero in the middle. The ring is an earlier value.
  const side = b => { const m = b.max || 100, w = Math.min(50, Math.abs(b.v) / m * 50); return el('div', {className: 'br'}, el('span', {textContent: b.name}), el('span', {className: 'r', textContent: b.right}), el('div', {className: 'tr mid'}, el('i', {className: b.v < 0 ? 't-fall' : 't-rise', style: `width:${w}%;left:${b.v < 0 ? 50 - w : 50}%`}), isNum(b.was) ? el('em', {style: `left:${50 + Math.max(-50, Math.min(50, b.was / m * 50))}%`}) : null), b.text ? el('small', {textContent: b.text}) : null); };
  const pickTf = r => { const b = el('button', {className: r.tone ? 't-' + r.tone : ''}, el('b', {textContent: r.name}), r.text, r.sub ? el('small', {textContent: r.sub}) : null); b.setAttribute('aria-pressed', r.tf === S.tf); b.onclick = () => { if (r.tf === S.tf) return; S.tf = r.tf; ovOpen = true; load(); }; return b; };
  return el('div', {className: 'pg'}, ...(p.back ? [el('div', {className: 'hd'}, Object.assign(el('button', {className: 'back', textContent: '‹', ariaLabel: 'Back'}), {onclick: () => openPanel(p.back, true)}), el('h2', {textContent: p.title || ''}))] : p.title ? [el('h2', {textContent: p.title})] : []), p.scale ? el('div', {className: 'sc'}, el('span', {textContent: p.scale.left}), el('i'), el('span', {textContent: p.scale.right})) : '', ...[lgd(p.legend, p.lims)].filter(Boolean), ...(p.lead ? [el('p', {className: 'lead', textContent: p.lead})] : []), ...(p.hint ? [el('p', {textContent: p.hint})] : []), ...(p.sections || []).flatMap(s => [s.title ? el('h3', {textContent: s.title}) : null, s.lead ? el('p', {className: 'lead', textContent: s.lead}) : null, s.marks ? el('div', {className: 'lgd top'}, ...s.marks.map(([c, t]) => el('span', {className: 'sp ' + c}, el('i'), t))) : null, s.legend ? lgd(s.legend) : null, ...[].concat(s.text || []).map(t => el('p', {textContent: t})), s.pick ? el('div', {className: 'pk'}, ...s.pick.map(pickTf)) : null,
    ...(s.dist || []).map(spread), s.graph ? graph(s.graph) : null, s.tiles ? tiles(s.tiles) : null, s.grid ? grid(s.grid) : null, ...(s.bars || []).map(bar), ...(s.sides || []).map(side), ...(s.line || []).map(([a, b]) => el('div', {className: 'tl'}, el('b', {textContent: a}), el('span', {textContent: b}))), ...(s.steps || []).map(step), ...(s.flow || []).map(f => el('div', {className: 'fl'}, el('span', {textContent: f.name}), el('span', {textContent: f.right}))), s.cards ? el('div', {className: 'cds'}, ...s.cards.map(card)) : null, s.rows ? table(s) : null, s.note ? el('p', {textContent: s.note}) : null, limits(s.lim, 'sec')].filter(Boolean)));
}
function drawTabs(v) {
  const T = (v.panels || []).filter(t => (t.tab || 'scan') === atab), box = $('stabs'), top = apage?.key === apanel && apage.page.back || apanel; box.hidden = T.length < 2;
  const now = T.map(t => t.key + t.title).join() + top; if (box.dataset.now === now) return; box.dataset.now = now;
  box.replaceChildren(...T.map(t => { const b = el('button', {textContent: t.title}); b.setAttribute('aria-pressed', t.key === top); b.onclick = () => { if (t.key) openPanel(t.key); else { apanel = ''; apage = null; $('sgrid').scrollTop = 0; drawScan(); awSend({op: 'panel', key: ''}); awSend({op: 'run'}); } }; return b; }));
}
function drawScan() {
  const v = aview || {panels: [], head: [], rows: [], filters: [], fields: [], status: 'Starting…', busy: true}; if (atab === 'market' && !apanel) { apanel = 'now'; awSend({op: 'panel', key: 'now'}); }
  drawTabs(v); $('sset').hidden = !!apanel;
  if (apanel) {
    const p = apage?.key === apanel ? apage.page : null; $('sstat').textContent = p?.status || 'Loading…'; $('sbar').hidden = !p?.busy; $('sbar').firstElementChild.style.width = (p?.progress || 0) * 100 + '%';
    $('sfil').replaceChildren(...[].concat(p?.choice || []).map(c => { const box = el('div', {className: 'fg one'}, ...c.opts.map(([k, t]) => { const b = el('button', {textContent: t}); b.setAttribute('aria-pressed', [].concat(c.value).includes(k)); b.onclick = () => awSend({op: 'panel', key: apanel, choice: k}); return b; })); return box; }));
    document.querySelectorAll('#sfil .one').forEach((b, i) => { b.scrollLeft = aSide[apanel + i] || 0; b.onscroll = () => { aSide[apanel + i] = b.scrollLeft; }; });
    const y = $('sgrid').scrollTop; $('sgrid').replaceChildren(...(p ? [drawPage(p)] : [])); $('sgrid').scrollTop = p && aWant ? aWant : y; if (p) aWant = 0; return;
  }
  $('sstat').textContent = v.status || ''; $('sbar').hidden = !v.busy; $('sbar').firstElementChild.style.width = (v.progress || 0) * 100 + '%';
  const pass = c => c.tags && v.filters.every(f => !afil[f.key]?.length || [].concat(c.tags[f.key]).some(x => afil[f.key].includes(x))), any = v.filters.some(f => afil[f.key]?.length);
  // One group of buttons per filter. The dots show the colours that a choice has in the table.
  $('sfil').replaceChildren(...v.filters.map(f => el('div', {className: 'fg'}, ...f.opts.map(([k, t, tones]) => { const on = afil[f.key].includes(k), b = el('button', {}, ...(tones || []).map(x => el('i', {className: 't-' + x})), t); b.onclick = () => { afil[f.key] = on ? afil[f.key].filter(x => x !== k) : [...afil[f.key], k]; drawScan(); }; b.setAttribute('aria-pressed', on); return b; }))));
  const rows = v.rows.map(r => ({...r, top: Math.max(0, ...r.cells.filter(pass).map(c => c.rank))})).filter(r => !any || r.top > 0).sort((a, b) => b.top - a.top);
  // A chart that does not match the filters leaves its place empty, so that everything shown is a match.
  const cell = (r, c) => { const hide = any && c.tags && !pass(c), b = el('button', {className: !hide && c.tone ? 't-' + c.tone : 'off', title: c.note || ''}, hide ? '·' : c.a, ...(hide ? [] : [c.b, c.c].filter(Boolean).map(t => el('small', {textContent: t})))); b.setAttribute('aria-label', [r.name, c.tf, hide ? 'does not match the filters' : c.a, hide ? '' : c.b || '', hide ? '' : c.c || ''].filter(Boolean).join(', ')); b.onclick = () => openAt(r.id, c.tf); return el('td', {}, b); };
  const ticker = r => { const b = el('button', {}, r.name, r.price ? el('small', {textContent: fmt(r.price)}) : null, isNum(r.chg) ? el('small', {className: r.chg >= 0 ? 'up' : 'dn', textContent: (r.chg >= 0 ? '+' : '') + (r.chg * 100).toFixed(1) + '%'}) : null); b.onclick = () => { ovOpen = true; openAt(r.id); }; return b; };
  const y = $('sgrid').scrollTop; $('sgrid').replaceChildren(...(v.help ? [el('p', {className: 's', textContent: v.help})] : []), rows.length ? el('table', {}, el('thead', {}, el('tr', {}, el('th', {textContent: ''}), ...v.head.map(h => el('th', {textContent: h})))), el('tbody', {}, ...rows.map(r => el('tr', {}, el('th', {}, ticker(r)), ...r.cells.map(c => cell(r, c)))))) : el('p', {className: 's', textContent: v.busy ? 'Nothing matches yet.' : 'Nothing matches these filters now.'})); $('sgrid').scrollTop = y;
}
$('srun').onclick = () => addonAsk();
/* ---------- add-on on the chart: zones and marks it finds, a line of context, and a page for the ticker ---------- */
const OV = new DrawLayer(); let ovNo = 0, ovM = null, ovOpen = false, ovT = null; candles.attachPrimitive(OV);
const TONE = {calm: '#8a78b0', cool: '#4a7be0', warm: '#d07a10', rise: '#0fa086', fall: '#e0455c'}, ovKey = () => S.symbol + '|' + S.tf;
function ovAsk(now) { clearTimeout(ovT); ovT = setTimeout(() => { if (!aw || !bars.length || !live && Src.kind(S.symbol) !== 'my') return ovSet(null); const B = live && Src.kind(S.symbol) !== 'my' ? bars.slice(0, -1) : bars, a = new Float64Array(B.length * 6); B.forEach((b, i) => { a[i * 6] = b.openTime; a[i * 6 + 1] = b.open; a[i * 6 + 2] = b.high; a[i * 6 + 3] = b.low; a[i * 6 + 4] = b.close; a[i * 6 + 5] = b.volume || 0; }); awSend({op: 'chart', no: ++ovNo, id: S.symbol, tf: S.tf, cat: catOf(S.symbol), a}); }, now ? 0 : 400); }
function ovSet(m) {
  if (m && (m.no !== ovNo || m.id + '|' + m.tf !== ovKey())) return; ovM = m; $('rib').hidden = !m?.ribbon?.length;
  if (m) { $('rib').replaceChildren(el('b', {textContent: 'Details'}), ...m.ribbon.map(r => el('span', {className: r.tone ? 't-' + r.tone : '', textContent: r.text}))); $('rib').insertAdjacentHTML('beforeend', '<svg viewBox="0 0 24 24"><path d="M6 15l6-6 6 6"/></svg>'); } ovDraw();
  if (m && ovOpen) { ovOpen = false; detailSheet(); }
}
function ovDraw() {
  const m = ovM, none = {bg: [], fills: [], linefills: [], boxes: [], lines: [], polys: [], shapes: [], labels: [], marks: []}; if (!m || S.ov === false || !bars.length) return OV.set(null, bars, tfMs(S.tf));
  OV.bars = bars; OV.step = tfMs(S.tf); const at = t => Math.round(OV.idx(t)), w = Math.max(1, S.tf === 'D' ? 1 : 1);
  OV.set({...none, boxes: m.zones.map(z => ({left: at(z.from) - .5, right: at(z.to) + .5 * w, top: z.top, bottom: z.bottom, bgcolor: TONE[z.tone] + (z.tone === 'warm' ? '33' : '1f'), border_color: TONE[z.tone] + (z.tone === 'warm' ? 'cc' : '00'), border_width: z.tone === 'warm' ? 1 : 0})), marks: m.marks.map(k => ({i: at(k.t), up: k.up, t: k.text, c: TONE[k.tone]})), zoneText: m.zones.map(z => ({i: at(z.from), y: z.above ? z.top : z.bottom, up: z.above, t: z.text, c: TONE[z.tone]}))}, bars, tfMs(S.tf));
}
function detailSheet() { if (!aw) return; sheet(Src.label(S.symbol) + ' ' + (TFS.find(t => t[0] === S.tf) || ['', S.tf])[1], el('p', {className: 's', textContent: 'Loading…'})); $('sheet').dataset.kind = 'detail'; awSend({op: 'detail', id: S.symbol, tf: S.tf, cat: catOf(S.symbol)}); }
function drawDetail(m) { if (!$('sheet').open || $('sheet').dataset.kind !== 'detail' || m.id + '|' + m.tf !== ovKey()) return; const y = $('sb').scrollTop, t = btn(S.ov === false ? 'Show patterns on the chart' : 'Hide patterns on the chart', () => { S.ov = S.ov === false; saveS(); ovDraw(); drawDetail(m); }); $('sb').replaceChildren(drawPage(m.page, true), t); $('sb').scrollTop = y; }
$('rib').onclick = detailSheet; $('snew').onclick = () => { if (aNext) apage = aNext; aNext = null; $('snew').hidden = true; $('sgrid').scrollTop = 0; drawScan(); };
$('sset').onclick = () => { if (!aview?.fields.length) return; const got = {}, box = el('div', {className: 'pane'}, ...aview.fields.map(f => { let val = f.value; got[f.key] = () => val; const w = el('div', {className: 'item'}, el('label', {textContent: f.label, htmlFor: 'af-' + f.key}));
    if (f.type === 'many') { const c = el('div', {className: 'chips', id: 'af-' + f.key}), fill = () => c.replaceChildren(...f.opts.map(([k, t]) => { const on = val.includes(k), b = btn(t, () => { val = on ? val.filter(x => x !== k) : [...val, k]; fill(); }); b.setAttribute('aria-pressed', on); return b; })); fill(); w.append(c); }
    else { const i = f.type === 'lines' ? el('textarea', {id: 'af-' + f.key, className: 'ta', value: val.join('\n'), style: 'min-height:170px'}) : el('input', {id: 'af-' + f.key, type: 'number', value: val, min: f.min, max: f.max}); got[f.key] = () => f.type === 'lines' ? i.value.split('\n') : +i.value; w.append(i); } return w; }));
  const save = s => { aset = s; s ? put('kv', s, 'addonset') : tx('kv', 'readwrite', o => o.delete('addonset')); awSend({op: 'set', set: s}); shut(); };
  sheet(addon.title + ' settings', box, el('div', {className: 'row'}, btn('Save', () => save(Object.fromEntries(Object.entries(got).map(([k, g]) => [k, g()]))), 'go'), btn('Use defaults', () => save(null)))); };
/* ---------- tabs and start ---------- */
function go(v) { if (v !== 'chart' && isFull()) setFull(false); if (v !== 'edit') flush(); if (v === 'edit' && !cur) { const s = byId(S.open) || scripts[0]; if (s) return openScript(s.id); v = 'lib'; toast('Create a script first.'); } if (v === 'scan' || v === 'market') { if (atab !== v || (apanel ? (aview?.panels || []).find(t => t.key === apanel)?.tab : 'scan') !== v && !apanel.includes(':')) { apanels[atab] = apanel; if (atab !== v) { apanel = apanels[v] ?? (v === 'market' ? 'now' : ''); apage = null; } atab = v; } } const sec = v === 'market' ? 'scan' : v; for (const k of ['chart', 'scan', 'lib', 'edit']) $('v-' + k).hidden = k !== sec; for (const b of document.querySelectorAll('nav [data-v]')) b.setAttribute('aria-selected', b.dataset.v === (v === 'edit' ? 'lib' : v)); if (sec === 'scan') { drawScan(); addonAsk(); } if (v === 'lib') { if (cur && !byId(cur.id)) cur = null; lib(); } }
for (const b of document.querySelectorAll('nav [data-v]')) b.onclick = () => { if (cur && !byId(cur.id)) cur = null; go(b.dataset.v); };
(async () => {
  tfbar(); go('chart'); db = await openDb(); storeOK = !!db;
  if (db) { scripts = await tx('scripts', 'readonly', o => o.getAll()) || []; sets = await tx('data', 'readonly', o => o.getAll()) || []; const s = await kvGet('state'); if (s) S = {...S, ...s}; layouts = await kvGet('layouts') || []; tdKey = await kvGet('tdkey') || ''; gh = await kvGet('github') || null; const y = await kvGet('symbols2'); symbols = y?.l || []; const mk = gh && await kvGet('mine'); if (mk?.repo === gh?.repo && mk?.b) { useMine(mk.b); mineAt = mk.at; } else symbols = withMine(symbols); if (!y || Date.now() - y.at > 432e5) setTimeout(loadSymbols, symbols.length ? 4000 : 0); navigator.storage?.persist?.().catch(() => {}); }
  const first = !scripts.length && !(db && await tx('kv', 'readonly', o => o.get('seeded')));
  if (first) { [...STARTERS].reverse().forEach(s => make(s.name, s.code)); S.layers = scripts.slice(0, 2).map(s => ({id: uid(), sid: s.id, inputs: {}, on: true})); put('kv', 1, 'seeded'); }
  S.layers = S.layers.filter(l => byId(l.sid)).map(l => ({...l, busy: false, err: null})); if (!storeOK) toast('This browser blocks storage, so scripts will not be kept. Back them up before closing.');
  if (!db) loadSymbols(); S.scale ||= {}; if (!mineRaw) await Promise.race([loadMine(true), pause(6000)]); else setTimeout(loadMine, 1500); aset = await kvGet('addonset') || null; const ad = gh && await kvGet('addon'); if (ad?.repo === gh?.repo && ad?.code) { addon = ad; addonStart(); } setTimeout(loadAddon, 2500); await load(); fromLink();
})();
if ('serviceWorker' in navigator && location.protocol === 'https:' && !window.claude) { const had = navigator.serviceWorker.controller; navigator.serviceWorker.register('sw.js', {updateViaCache: 'none'}).then(r => document.addEventListener('visibilitychange', () => document.hidden || r.update().catch(() => {}))).catch(() => {});
  // A new version starts by itself, but never while something is being typed, drawn or read in a panel.
  let ready = false; const swap = () => { if (ready && !D.tool && !D.grab && !$('sheet').open && !isFull() && $('v-edit').hidden) { ready = false; flush(); setTimeout(() => location.reload(), 300); } };
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (had) { ready = true; swap(); setInterval(swap, 3000); } }); }
}
