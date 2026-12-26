{
const $ = id => document.getElementById(id), LC = LightweightCharts;
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter(k => k !== null && k !== undefined)); return e; };
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const API = 'https://data-api.binance.vision/api/v3/';
const TFS = [['1','1m'],['5','5m'],['15','15m'],['30','30m'],['60','1h'],['240','4h'],['D','1D'],['W','1W'],['M','1M']];
const BIN = {1:'1m',5:'5m',15:'15m',30:'30m',60:'1h',240:'4h',D:'1d',W:'1w',M:'1M'};
const tfMs = t => ({D: 864e5, W: 6048e5, M: 2592e6})[t] || t * 6e4;
let toastT; const toast = m => { $('toast').textContent = m; $('toast').hidden = false; clearTimeout(toastT); toastT = setTimeout(() => $('toast').hidden = true, 3200); };

/* ---------- storage: IndexedDB, falling back to memory ---------- */
let db = null, storeOK = true;
const openDb = () => new Promise(res => { try { const r = indexedDB.open('pine-pocket', 1); r.onupgradeneeded = () => { for (const s of ['scripts', 'data']) r.result.createObjectStore(s, {keyPath: 'id'}); r.result.createObjectStore('kv'); }; r.onsuccess = () => res(r.result); r.onerror = () => res(null); } catch { res(null); } });
const tx = (s, mode, f) => new Promise((res, rej) => { if (!db) return res(undefined); const t = db.transaction(s, mode), q = f(t.objectStore(s)); t.oncomplete = () => res(q.result); t.onerror = t.onabort = () => rej(t.error); });
const put = (s, v, k) => tx(s, 'readwrite', o => k ? o.put(v, k) : o.put(v)).catch(() => toast('Could not save. Phone storage may be full.'));

/* ---------- state ---------- */
let scripts = [], sets = [], S = {symbol: 'BTCUSDT', tf: '60', layers: [], open: null};
let bars = [], info = {tick: .01, quote: 'USDT'}, live = true, ws = null, loadNo = 0, baseTf = '60';
const saveS = () => put('kv', S, 'state');
const byId = id => scripts.find(s => s.id === id);

/* ---------- engine ---------- */
let wk = null, wurl = null, jobs = new Map(), jn = 0, chain = Promise.resolve();
async function worker() {
  if (wk) return wk;
  if (!wurl) { const t = await Promise.all(['vendor/pinets.js', 'worker.js'].map(async u => { const r = await fetch(u); if (!r.ok) throw new Error('The Pine engine did not load. Check your connection and reopen the app.'); return r.text(); })); wurl = URL.createObjectURL(new Blob(['var window=self;\n', t[0], '\n', t[1]], {type: 'text/javascript'})); }
  wk = new Worker(wurl);
  wk.onmessage = ({data}) => { const j = jobs.get(data.id); if (!j) return; jobs.delete(data.id); clearTimeout(j.t); data.err ? j.no(new Error(data.err)) : j.ok(data.ok); };
  wk.onerror = e => { const x = [...jobs.values()]; jobs.clear(); wk = null; x.forEach(j => { clearTimeout(j.t); j.no(new Error(e.message || 'The Pine engine stopped.')); }); };
  return wk;
}
const call = m => { const p = chain.then(async () => { const w = await worker(); return new Promise((ok, no) => { const id = ++jn, t = setTimeout(() => { jobs.delete(id); w.terminate(); wk = null; no(new Error('Stopped after 30 seconds. The script may be too heavy or stuck in a loop.')); }, 30000); jobs.set(id, {ok, no, t}); w.postMessage({...m, id}); }); }); chain = p.catch(() => {}); return p; };

/* ---------- chart ---------- */
const col = v => { const e = el('i'); e.style.color = `var(${v})`; document.body.append(e); const c = getComputedStyle(e).color; e.remove(); const m = document.createElement('canvas').getContext('2d'); m.fillStyle = c; m.fillRect(0, 0, 1, 1); const d = m.getImageData(0, 0, 1, 1).data; return `rgb(${d[0]},${d[1]},${d[2]})`; };
let C = {};
const theme = () => { C = {bg: col('--bg'), ink: col('--ink'), soft: col('--soft'), line: col('--line'), up: col('--rise'), dn: col('--fall')}; };
theme();
const dt = (s, o) => new Date(s * 1000).toLocaleString(undefined, o);
const chart = LC.createChart($('chart'), {autoSize: true, rightPriceScale: {borderVisible: false}, timeScale: {borderVisible: false, timeVisible: true, rightOffset: 6, barSpacing: 7,
  tickMarkFormatter: (t, k) => k === 0 ? dt(t, {year: 'numeric'}) : k === 1 ? dt(t, {month: 'short'}) : k === 2 ? dt(t, {day: 'numeric', month: 'short'}) : dt(t, {hour: '2-digit', minute: '2-digit'})},
  localization: {timeFormatter: t => dt(t, tfMs(S.tf) >= 864e5 ? {dateStyle: 'medium'} : {day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'})}, crosshair: {mode: 0}});
const candles = chart.addSeries(LC.CandlestickSeries, {});
const paintChart = () => { chart.applyOptions({layout: {background: {color: C.bg}, textColor: C.soft, panes: {separatorColor: C.line}, attributionLogo: true}, grid: {vertLines: {color: C.line + ''}, horzLines: {color: C.line}}}); candles.applyOptions({upColor: C.up, downColor: C.dn, wickUpColor: C.up, wickDownColor: C.dn, borderVisible: false}); };
paintChart();
const retheme = () => { theme(); paintChart(); Object.values(V).forEach(v => { for (const d of v.draws) d.ink = C.ink; }); };
matchMedia('(prefers-color-scheme:dark)').addEventListener('change', retheme);
new MutationObserver(retheme).observe(document.documentElement, {attributes: true, attributeFilter: ['data-theme']});

const V = {}; // what is on screen, by layer id
const decimals = t => Math.max(0, Math.min(8, Math.round(-Math.log10(t))));
const fmt = v => typeof v !== 'number' ? '' : Math.abs(v) >= 1e6 ? Intl.NumberFormat(undefined, {notation: 'compact', maximumFractionDigits: 2}).format(v) : v.toLocaleString(undefined, {maximumFractionDigits: Math.abs(v) < 1 ? 6 : Math.abs(v) < 100 ? 3 : 2});

function drawCandles() {
  let over = null; for (const l of S.layers) if (l.on !== false && V[l.id]?.bar) over = V[l.id].bar;
  candles.setData(bars.map((b, i) => { const o = {time: b.openTime / 1000, open: b.open, high: b.high, low: b.low, close: b.close}, c = over && over(i); if (c) o.color = o.wickColor = c; return o; }));
}
function drop(id) { const v = V[id]; if (!v) return; for (const [s, d] of v.att) try { s.detachPrimitive(d); } catch {} for (const s of v.series) try { chart.removeSeries(s); } catch {} v.tables.forEach(t => t.remove()); delete V[id]; }

function show(layer, R) {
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
      const s = chart.addCustomSeries(new PlotView(st), {priceLineVisible: false, lastValueVisible: st.style !== 'hline', priceFormat: over(p) ? {type: 'price', precision: decimals(info.tick), minMove: info.tick} : {type: 'custom', minMove: 1e-8, formatter: fmt}}, over(p) ? 0 : pane);
      v.series.push(s);
    }
    // A pane needs one series even when a script only draws shapes or tables.
    if (!R.overlay && !lines.some(p => !over(p))) { const s = chart.addCustomSeries(new PlotView({style: 'line'}), {lastValueVisible: false, priceLineVisible: false}, pane); v.series.push(s); v.dummy = s; }
    const own = R.overlay ? candles : v.dummy || v.series[lines.findIndex(p => !over(p))];
    v.own = own;
    for (const s of R.overlay ? [candles] : [own, candles]) { const d = new DrawLayer(); d.ink = C.ink; s.attachPrimitive(d); v.att.push([s, d]); v.draws.push(d); }
    if (!R.overlay) try { chart.panes()[0].setStretchFactor(3); own.getPane().setStretchFactor(1); } catch {}
  }
  v.R = R;
  const n = bars.length, T = bars.map(b => b.openTime / 1000);
  lines.forEach((p, k) => {
    const off = p.o.offset || 0, f = po(p), hl = styleOf(p) === 'hline';
    v.series[k].setData(T.map((time, i) => { const j = i - off, x = j >= 0 && j < n ? p.v[j] : null; if (x === null || x === undefined || Array.isArray(x) && x.some(q => q === null)) return {time}; const o = f(j); return {time, v: x, i, c: o.color || (hl ? '#787b86' : null), wick: o.wickcolor, border: o.bordercolor}; }));
    const last = f(n - 1); if (last.color) v.series[k].applyOptions({color: last.color.slice(0, 7)});
    v.series[k].applyOptions({visible: layer.on !== false});
  });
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
  const off = layer.on === false;
  if (R.overlay) v.draws[0].set(off ? null : pick(true), bars, tfMs(S.tf)); else { v.draws[0].set(off ? null : pick(false), bars, tfMs(S.tf)); v.draws[1].set(off ? null : pick(true), bars, tfMs(S.tf)); }
  const bc = R.plots.find(p => styleOf(p) === 'barcolor'); v.bar = bc ? i => po(bc)(i).color : null;
  v.tables.forEach(t => t.remove()); v.tables = off ? [] : (D.tables || []).filter(t => t.cells).map(t => table(t, v));
}
function table(t, v) {
  const e = el('table', {className: 'tb'}), P = String(t.position || 'top_right').replace('position_', '').split('_');
  if (t.bgcolor) e.style.background = t.bgcolor; if (t.frame_width) e.style.border = `${t.frame_width}px solid ${t.frame_color || C.line}`;
  const R = t.cells; // rows of cells
  for (const row of R) { const tr = el('tr'); for (const c of row || []) { if (c && c._merged && !(c._merge_parent === null)) continue; const td = el('td', {textContent: c?.text ?? ''}); if (c?.bgcolor) td.style.background = c.bgcolor; td.style.color = c?.text_color || C.ink; td.style.textAlign = c?.text_halign || 'center'; if (t.border_width) td.style.border = `${t.border_width}px solid ${t.border_color || C.line}`; tr.append(td); } e.append(tr); }
  e._pos = P; e._v = v; $('wrap').append(e); return e;
}

/* legends and tables follow the panes */
let legs = [], hover = null;
function layout() {
  const ps = chart.panes(), tops = []; let y = 0; for (const p of ps) { tops.push(y); y += p.getHeight() + 1; }
  const rw = chart.priceScale('right').width();
  for (const [e, own] of legs) { let k = 0; try { k = own ? own.getPane().paneIndex() : 0; } catch {} e.style.top = (tops[k] || 0) + 4 + 'px'; }
  for (const v of Object.values(V)) for (const e of v.tables) { let k = 0; try { k = v.R.overlay ? 0 : v.own.getPane().paneIndex(); } catch {} const h = ps[k]?.getHeight() || 0, [a, b] = e._pos; e.style.top = (tops[k] || 0) + (a === 'top' ? 6 : a === 'bottom' ? h - e.offsetHeight - 6 : (h - e.offsetHeight) / 2) + 'px'; if (b === 'left') e.style.left = '6px'; else if (b === 'center') { e.style.left = '50%'; e.style.transform = 'translateX(-50%)'; } else e.style.right = rw + 6 + 'px'; }
}
function legend() {
  legs.forEach(l => l[0].remove()); legs = [];
  const main = el('div', {className: 'leg'}); $('wrap').append(main); legs.push([main, null]);
  for (const l of S.layers) {
    const v = V[l.id], s = byId(l.sid); if (!s) continue;
    const b = el('button', {textContent: v?.R?.title || s.name, className: l.on === false ? 'off' : ''}); if (l.err) { b.classList.add('dn'); b.textContent += ': error'; } else if (l.busy && !v) b.textContent += ' …';
    if (v && !l.err && l.on !== false) { const box = el('span'); b.append(box); v.leg = box; }
    b.onclick = () => layerSheet(l);
    if (v && !v.R.overlay && !l.err) { const d = el('div', {className: 'leg'}, b); $('wrap').append(d); legs.push([d, v.own]); } else main.append(b);
  }
  $('testb').hidden = !S.layers.some(l => V[l.id]?.R.strat); values(); layout();
}
function values() {
  const i = hover ?? bars.length - 1;
  for (const l of S.layers) { const v = V[l.id]; if (!v?.leg) continue; v.leg.replaceChildren(...v.R.plots.filter(p => p.o.display !== 'none' && !/shape|char|fill|background|barcolor|hline|candle|bar$/.test(p.o.style || '') && typeof p.v[i] === 'number').slice(0, 4).map(p => { const e = el('i', {textContent: fmt(p.v[i])}); e.style.color = ((p.same ? p.po : p.po[i]) || {}).color || ''; return e; })); }
  const b = bars[i], p = bars[i - 1]; if (!b) return; const ch = p ? (b.close / p.close - 1) * 100 : 0, d = decimals(info.tick);
  $('px').replaceChildren(b.close.toLocaleString(undefined, {minimumFractionDigits: d, maximumFractionDigits: d}), el('small', {className: ch >= 0 ? 'up' : 'dn', textContent: (ch >= 0 ? '+' : '') + ch.toFixed(2) + '% this bar'}));
}
chart.subscribeCrosshairMove(m => { const i = m.time !== undefined && m.logical !== undefined ? Math.round(m.logical) : null; hover = i !== null && i >= 0 && i < bars.length ? i : null; values(); });
setInterval(() => { if (!$('v-chart').hidden && !document.hidden) layout(); }, 400);

/* ---------- running scripts ---------- */
async function runLayer(l) {
  const s = byId(l.sid); if (!s || !bars.length) return;
  const no = loadNo, B = bars; l.busy = true;
  try {
    const R = await call({op: 'run', code: s.code, inputs: l.inputs, symbol: S.symbol, tf: S.tf, bars: B, tick: info.tick, quote: info.quote, live});
    if (no !== loadNo || !S.layers.includes(l)) return; l.err = null; l.ms = R.ms;
    while (R.plots[0] && R.plots[0].v.length < bars.length) for (const p of R.plots) { p.v.push(null); if (!p.same) p.po.push(null); }
    show(l, R);
  } catch (e) { if (no !== loadNo) return; l.err = e.message; drop(l.id); }
  finally { l.busy = false; }
}
async function runAll() { for (const l of [...S.layers]) await runLayer(l); drawCandles(); legend(); }
let tickT = null;
const tickRun = () => { if (tickT || !S.layers.length) return; const heavy = S.layers.reduce((a, l) => a + (l.ms || 0), 0); tickT = setTimeout(async () => { if (!document.hidden && !$('v-chart').hidden) await runAll(); tickT = null; }, Math.max(3000, heavy * 6)); };

/* ---------- market data ---------- */
const toBar = k => ({openTime: k[0], open: +k[1], high: +k[2], low: +k[3], close: +k[4], volume: +k[5], closeTime: (k[6] || k[0]) + 1});
const get = async p => { const c = new AbortController(), t = setTimeout(() => c.abort(), 12000); try { const r = await fetch(API + p, {signal: c.signal}); if (!r.ok) throw Object.assign(new Error('http ' + r.status), {status: r.status}); return await r.json(); } finally { clearTimeout(t); } };
const start = (t, tf) => { if (tf === 'M') { const d = new Date(t); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1); } if (tf === 'W') return Math.floor((t - 3456e5) / 6048e5) * 6048e5 + 3456e5; return Math.floor(t / tfMs(tf)) * tfMs(tf); };
const group = (B, tf) => { const o = []; for (const b of B) { const t = start(b.openTime, tf), p = o[o.length - 1]; if (p && p.openTime === t) { p.high = Math.max(p.high, b.high); p.low = Math.min(p.low, b.low); p.close = b.close; p.volume += b.volume; } else o.push({...b, openTime: t, closeTime: t + tfMs(tf)}); } return o; };
const note = m => { $('note').textContent = m || ''; $('note').hidden = !m; };
const fromSet = d => { baseTf = d.tf; if (tfMs(S.tf) < tfMs(d.tf)) S.tf = d.tf; const raw = d.bars.map(k => ({openTime: k[0], open: k[1], high: k[2], low: k[3], close: k[4], volume: k[5] || 0, closeTime: k[0] + tfMs(d.tf)})); const mn = Math.min(...raw.slice(-200).map(b => b.close)); info = {tick: d.tick || (mn > 10 ? .01 : mn > .1 ? .0001 : 1e-6), quote: ''}; return S.tf === d.tf ? raw : group(raw, S.tf); };
async function load() {
  const no = ++loadNo; if (ws) { ws.onclose = null; ws.close(); ws = null; } hover = null;
  const own = sets.find(d => d.id === S.symbol); let B, liveNow = !own; const {symbol, tf} = S;
  $('sym').textContent = symbol; note('');
  if (own) B = fromSet(own);
  else try {
    const [k, x] = await Promise.all([get(`klines?symbol=${symbol}&interval=${BIN[tf]}&limit=1000`), get(`exchangeInfo?symbol=${symbol}`)]); if (no !== loadNo) return;
    const older = k.length === 1000 ? await get(`klines?symbol=${symbol}&interval=${BIN[tf]}&limit=1000&endTime=${k[0][0] - 1}`).catch(() => []) : [];
    B = older.concat(k).map(toBar); const q = x.symbols[0]; info = {tick: +(q.filters.find(f => f.filterType === 'PRICE_FILTER') || {tickSize: .01}).tickSize, quote: q.quoteAsset};
  } catch (e) {
    if (no !== loadNo) return;
    if (e.status === 400) { toast(symbol + ' is not on Binance. Showing BTCUSDT.'); S.symbol = 'BTCUSDT'; return load(); }
    liveNow = false; const d = await (await fetch('data/sample.json')).json(); S.symbol = 'BTCUSDT'; $('sym').textContent = 'BTCUSDT'; if (tfMs(S.tf) < 36e5) S.tf = '60';
    B = fromSet({tf: '60', bars: d, tick: .01}); note('Live prices are not reachable here. This is a saved BTCUSDT sample ending ' + new Date(d[d.length - 1][0]).toLocaleString(undefined, {dateStyle: 'medium', timeStyle: 'short'}) + '.');
  }
  if (no !== loadNo) return; live = liveNow; bars = B; Object.keys(V).forEach(drop);
  candles.applyOptions({priceFormat: {type: 'price', precision: decimals(info.tick), minMove: info.tick}});
  drawCandles(); chart.timeScale().setVisibleLogicalRange({from: bars.length - 70, to: bars.length + 5}); chart.priceScale('right').applyOptions({autoScale: true}); tfbar(); legend(); saveS();
  if (live) stream(no); await runAll();
}
function stream(no) {
  try { ws = new WebSocket(`wss://data-stream.binance.vision/ws/${S.symbol.toLowerCase()}@kline_${BIN[S.tf]}`); } catch { return; }
  ws.onmessage = e => { if (no !== loadNo) return; const k = JSON.parse(e.data).k; if (!k) return; const b = {openTime: k.t, open: +k.o, high: +k.h, low: +k.l, close: +k.c, volume: +k.v, closeTime: k.T + 1}, last = bars[bars.length - 1];
    if (b.openTime < last.openTime) return; if (b.openTime > last.openTime + tfMs(S.tf) * 1.9 && S.tf !== 'M') return void load();
    bars = b.openTime === last.openTime ? [...bars.slice(0, -1), b] : [...bars, b];
    candles.update({time: b.openTime / 1000, open: b.open, high: b.high, low: b.low, close: b.close}); if (hover === null) values(); tickRun(); };
  ws.onclose = () => { if (no === loadNo) setTimeout(() => { if (no === loadNo && !document.hidden) load(); }, 5000); };
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && live && bars.length && (!ws || ws.readyState > 1)) load(); });
function tfbar() { $('tfs').replaceChildren(...TFS.map(([t, n]) => { const b = el('button', {textContent: n}); b.setAttribute('aria-pressed', t === S.tf); b.disabled = !live && tfMs(t) < tfMs(baseTf); if (b.disabled) b.style.opacity = .35; b.onclick = () => { S.tf = t; load(); }; return b; })); }

/* ---------- sheets ---------- */
const sheet = (title, ...kids) => { $('st').textContent = title; $('sb').replaceChildren(...kids); $('sb').scrollTop = 0; if (!$('sheet').open) $('sheet').showModal(); };
const shut = () => $('sheet').open && $('sheet').close();
$('sx').onclick = shut; $('sheet').onclick = e => { if (e.target === $('sheet')) shut(); };
const btn = (t, f, c = '') => { const b = el('button', {textContent: t, className: c}); b.onclick = f; return b; };
$('sym').onclick = () => {
  const i = el('input', {id: 'q', placeholder: 'Binance pair, such as ETHUSDT', autocapitalize: 'characters', autocomplete: 'off'}), go = s => { s = s.trim().toUpperCase().replace(/[^A-Z0-9._-]/g, ''); if (!s) return; S.symbol = s; shut(); load(); };
  i.onkeydown = e => { if (e.key === 'Enter') go(i.value); };
  sheet('Symbol', el('div', {className: 'row'}, i, btn('Open', () => go(i.value), 'go')), el('div', {className: 'g'}, ...['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'BNBUSDT', 'XRPUSDT', 'EURUSDT'].map(s => btn(s, () => go(s)))),
    ...(sets.length ? [el('b', {textContent: 'Your data'})] : []), ...sets.map(d => el('div', {className: 'row'}, Object.assign(btn(d.id, () => go(d.id)), {style: 'flex:1'}), btn('Delete', () => { sets = sets.filter(x => x !== d); tx('data', 'readwrite', o => o.delete(d.id)); shut(); if (S.symbol === d.id) { S.symbol = 'BTCUSDT'; load(); } }, 'bad'))),
    el('p', {className: 's', textContent: 'For stocks, forex or futures, import a CSV with time, open, high, low and close columns.'}), btn('Import price CSV', () => pick('.csv,text/csv', csv)));
};
function csv(files) { for (const f of files) f.text().then(t => {
  const L = t.trim().split(/\r?\n/), sep = [';', '\t', ','].find(c => L[0].includes(c)) || ',', H = L[0].toLowerCase().split(sep).map(s => s.replace(/["<>\s]/g, '')), at = (...n) => H.findIndex(h => n.some(k => h === k || h.startsWith(k)));
  const c = [at('time', 'date', 'open_time', 'timestamp'), H.indexOf('open'), at('high'), at('low'), at('close'), at('vol')], tcol = H[c[0]] === 'date' ? H.indexOf('time') : -1; if (c.slice(0, 5).some(x => x < 0)) return toast('This file needs time, open, high, low and close columns.');
  const num = s => { s = (s || '').replace(/["\s]/g, ''); return sep !== ',' && s.includes(',') ? +s.replace(/\./g, '').replace(',', '.') : +s; };
  const T = s => { s = s.replace(/"/g, '').trim(); if (/^\d{9,10}$/.test(s)) return s * 1000; if (/^\d{13}$/.test(s)) return +s; if (/^\d{8}$/.test(s)) s = s.replace(/(....)(..)(..)/, '$1-$2-$3'); s = s.replace(/^(\d{4})[./](\d\d)[./](\d\d)/, '$1-$2-$3').replace(' ', 'T'); if (!/^\d{4}-\d\d-\d\d/.test(s)) return NaN; return Date.parse(/T/.test(s) && !/Z|[+-]\d\d:?\d\d$/.test(s) ? s + 'Z' : s); };
  const m = new Map(); let bad = 0; for (const l of L.slice(1)) { const x = l.split(sep), k = [T(x[c[0]] + (tcol > 0 ? ' ' + x[tcol] : '')), ...c.slice(1, 5).map(i => num(x[i])), c[5] < 0 ? 0 : num(x[c[5]]) || 0]; k.every(Number.isFinite) ? m.set(k[0], k) : bad++; }
  const R = [...m.values()].sort((a, b) => a[0] - b[0]).slice(-5000); if (R.length < 20) return toast('Only ' + R.length + ' usable rows found. Dates must start with the year, such as 2026-12-24.');
  const g = R.slice(1).map((k, i) => k[0] - R[i][0]).sort((a, b) => a - b), d = g[g.length >> 1], tf = TFS.map(x => x[0]).reduce((a, b) => Math.abs(tfMs(b) - d) < Math.abs(tfMs(a) - d) ? b : a);
  const id = f.name.replace(/\.[^.]+$/, '').toUpperCase().replace(/[^A-Z0-9._-]/g, '').slice(0, 24) || 'DATA', rec = {id, tf, bars: R}; sets = sets.filter(x => x.id !== id).concat(rec); put('data', rec); S.symbol = id; S.tf = tf; shut(); toast(`${R.length} bars loaded` + (bad ? `, ${bad} rows skipped` : '')); load(); }); }
let onpick; const pick = (accept, f) => { $('file').accept = accept; $('file').value = ''; onpick = f; $('file').click(); }; $('file').onchange = e => { if (e.target.files.length) onpick([...e.target.files]); };

const addLayer = s => { S.layers.push({id: uid(), sid: s.id, inputs: {}, on: true}); saveS(); return S.layers[S.layers.length - 1]; };
const removeLayer = l => { S.layers = S.layers.filter(x => x !== l); drop(l.id); saveS(); drawCandles(); legend(); };
$('addb').onclick = () => { const f = el('input', {id: 'aq', type: 'search', placeholder: 'Search your scripts'}), box = el('div', {style: 'display:grid;gap:6px'}); const fill = () => box.replaceChildren(...scripts.filter(s => s.name.toLowerCase().includes(f.value.toLowerCase())).map(s => btn(s.name, async () => { shut(); const l = addLayer(s); legend(); await runLayer(l); drawCandles(); legend(); if (l.err) toast('This script has an error. Tap its name to see it.'); }))); f.oninput = fill; fill(); sheet('Add script', f, box); };
async function layerSheet(l) {
  const s = byId(l.sid), acts = el('div', {className: 'g'}, btn(l.on === false ? 'Show' : 'Hide', () => { l.on = l.on === false; if (V[l.id]) show(l, V[l.id].R); drawCandles(); legend(); saveS(); shut(); }), btn('Edit code', () => { shut(); openScript(s.id); }), btn('Remove', () => { shut(); removeLayer(l); }, 'bad'));
  const kids = [acts]; if (l.err) kids.unshift(el('p', {className: 'dn', textContent: l.err})); const v = V[l.id]; for (const w of v?.R.warnings || []) kids.push(el('p', {className: 's', textContent: w}));
  sheet(s.name, ...kids); let m; try { m = await call({op: 'meta', code: s.code}); } catch { return; }
  if (!m.inputs.length) return; const f = el('div', {style: 'display:grid;gap:10px'}); let grp;
  for (const i of m.inputs) {
    if (i.group && i.group !== grp) f.append(el('b', {textContent: grp = i.group})); const val = l.inputs[i.varId] ?? i.defval, num = i.type === 'int' || i.type === 'float' || i.type === 'price'; let e;
    if (i.options?.length) { e = el('select', {}, ...i.options.map(o => el('option', {value: String(o), textContent: String(o)}))); e.value = String(val); }
    else if (i.type === 'bool') e = el('input', {type: 'checkbox', checked: !!val});
    else if (i.type === 'color') e = el('input', {type: 'color', value: String(val).slice(0, 7).toLowerCase()});
    else if (i.type === 'timeframe') { e = el('select', {}, ...[['', 'Chart'], ...TFS].map(o => el('option', {value: o[0], textContent: o[1]}))); if (![...e.options].some(o => o.value === String(val))) e.append(el('option', {value: val, textContent: val})); e.value = String(val); }
    else e = el('input', {type: num ? 'number' : 'text', inputMode: num ? 'decimal' : 'text', step: i.type === 'int' ? 1 : 'any', value: val ?? ''});
    e.id = 'in-' + i.varId; if (i.minval !== undefined) e.min = i.minval; if (i.maxval !== undefined) e.max = i.maxval;
    e.onchange = async () => { let x = i.type === 'bool' ? e.checked : i.type === 'color' ? e.value + String(val).slice(7) : num || typeof i.defval === 'number' ? +e.value : e.value; if (num) { if (!Number.isFinite(x) || e.value === '') x = i.defval; if (i.minval !== undefined) x = Math.max(i.minval, x); if (i.maxval !== undefined) x = Math.min(i.maxval, x); if (i.type === 'int') x = Math.round(x); e.value = x; } l.inputs[i.varId] = x; saveS(); await runLayer(l); drawCandles(); legend(); if (l.err) toast(l.err); };
    f.append(el('label', {className: i.type === 'bool' ? 'ck' : ''}, el('span', {textContent: i.title || i.varId}), e));
  }
  if ($('sheet').open && $('st').textContent === s.name) $('sb').append(f, btn('Reset settings', async () => { l.inputs = {}; saveS(); shut(); await runLayer(l); drawCandles(); legend(); }));
}
$('testb').onclick = () => {
  const l = S.layers.find(x => V[x.id]?.R.strat), R = V[l.id].R, s = R.strat, n = s.closed.length, m = v => fmt(v) + ' ' + (s.currency && s.currency !== 'NONE' ? s.currency : info.quote);
  const card = (k, v, c = '') => el('div', {}, el('small', {textContent: k}), el('b', {textContent: v, className: c})); let e = s.capital; const eq = [e, ...s.closed.map(t => e += t.profit)], lo = Math.min(...eq), hi = Math.max(...eq);
  const svg = `<svg id="eq" viewBox="0 0 300 100" preserveAspectRatio="none" role="img" aria-label="Equity after each closed trade"><polyline fill="none" stroke="var(--act)" stroke-width="2" vector-effect="non-scaling-stroke" points="${eq.map((v, i) => (eq.length > 1 ? i / (eq.length - 1) * 300 : 0).toFixed(1) + ',' + (95 - (v - lo) / (hi - lo || 1) * 90).toFixed(1)).join(' ')}"/></svg>`, g = el('div'); g.innerHTML = svg;
  const tb = el('table', {}, el('tr', {}, ...['Trade', 'In', 'Out', 'Profit'].map(t => el('th', {textContent: t}))), ...s.closed.slice(-50).reverse().map(t => el('tr', {}, el('td', {textContent: t.side + ' ' + new Date(t.et).toLocaleDateString(undefined, {day: 'numeric', month: 'short'})}), el('td', {textContent: fmt(t.ep)}), el('td', {textContent: fmt(t.xp)}), el('td', {textContent: fmt(t.profit), className: t.profit >= 0 ? 'up' : 'dn'}))));
  sheet('Strategy results', el('p', {className: 's', textContent: `${R.title || byId(l.sid).name}, ${S.symbol}, ${bars.length} bars from ${new Date(bars[0].openTime).toLocaleDateString()}`}), el('div', {className: 'g st'}, card('Net profit', m(s.net), s.net >= 0 ? 'up' : 'dn'), card('Return', (s.net / s.capital * 100).toFixed(2) + '%', s.net >= 0 ? 'up' : 'dn'), card('Closed trades', n), card('Winning trades', n ? (s.wins / n * 100).toFixed(1) + '%' : 'None yet'), card('Profit factor', s.loss ? Math.abs(s.gross / s.loss).toFixed(2) : 'No losses'), card('Max drawdown', m(Math.abs(s.dd)))), ...(n ? [el('small', {textContent: 'Equity after each closed trade'}), g, tb] : [el('p', {textContent: 'No trades closed. If you expected some, check that the initial capital can buy the order size.'})]), ...(n > 50 ? [el('small', {textContent: 'Showing the latest 50 trades.'})] : []));
};

/* ---------- library ---------- */
const nameOf = c => (c.match(/\b(?:indicator|strategy|library|study)\s*\(\s*(?:title\s*=\s*)?(["'])(.*?)\1/) || [])[2];
const unique = n => { let k = n, i = 2; while (scripts.some(s => s.name === k)) k = `${n} (${i++})`; return k; };
const make = (name, code) => { const s = {id: uid(), name: unique(name || nameOf(code) || 'Untitled'), code, at: Date.now(), hist: []}; scripts.unshift(s); put('scripts', s); return s; };
function lib() {
  const q = $('find').value.toLowerCase(), L = scripts.filter(s => (s.name + s.code).toLowerCase().includes(q)).sort((a, b) => b.at - a.at); $('count').textContent = q ? `${L.length} of ${scripts.length} scripts` : `${scripts.length} script${scripts.length === 1 ? '' : 's'}, no limit`;
  $('list').replaceChildren(...L.map(s => { const on = S.layers.find(l => l.sid === s.id), type = /\bstrategy\s*\(/.test(s.code) ? 'Strategy' : /\blibrary\s*\(/.test(s.code) ? 'Library' : 'Indicator';
    const o = el('button', {className: 'o'}, el('b', {textContent: s.name}), el('small', {textContent: `${type}, edited ${new Date(s.at).toLocaleDateString(undefined, {day: 'numeric', month: 'short', year: 'numeric'})}`})); o.onclick = () => openScript(s.id);
    const a = el('button', {className: 'a' + (on ? ' on' : ''), textContent: on ? 'On chart' : 'Add'}); a.onclick = async () => { if (on) return void go('chart'); const l = addLayer(s); go('chart'); await runLayer(l); drawCandles(); legend(); if (l.err) toast('This script has an error. Tap its name to see it.'); };
    const m = el('button', {className: 'm', textContent: '⋮', ariaLabel: 'More for ' + s.name}); m.onclick = () => sheet(s.name, btn('Duplicate', () => { make(s.name + ' copy', s.code); shut(); lib(); }), btn('Copy code', () => copy(s.code)), btn('Save as .pine file', () => save(s.name.replace(/[^\p{L}\p{N} ._-]/gu, '') + '.pine', s.code)), btn('Delete', () => sheet('Delete this script?', el('p', {textContent: `"${s.name}" and its history will be gone from this phone.`}), btn('Delete', () => { scripts = scripts.filter(x => x !== s); tx('scripts', 'readwrite', d => d.delete(s.id)); S.layers.filter(l => l.sid === s.id).forEach(removeLayer); if (S.open === s.id) { S.open = null; } saveS(); shut(); lib(); }, 'bad'), btn('Keep it', shut)), 'bad'));
    return el('li', {}, o, a, m); }));
}
$('find').oninput = lib;
$('newb').onclick = () => sheet('New script', ...[['Indicator', '//@version=6\nindicator("My indicator", overlay = true)\n\nplot(ta.ema(close, 20), "EMA", color = color.blue)\n'], ['Strategy', '//@version=6\nstrategy("My strategy", overlay = true, initial_capital = 10000, default_qty_type = strategy.percent_of_equity, default_qty_value = 50)\n\nif ta.crossover(ta.sma(close, 10), ta.sma(close, 30))\n    strategy.entry("Long", strategy.long)\nif ta.crossunder(ta.sma(close, 10), ta.sma(close, 30))\n    strategy.close("Long")\n'], ['Blank, to paste code', '']].map(([n, c]) => btn(n, () => { shut(); openScript(make(c ? '' : 'Untitled', c).id); })));
const copy = t => navigator.clipboard.writeText(t).then(() => toast('Copied'), () => { const o = el('textarea', {id: 'out', value: t, readOnly: true}); sheet('Copy this text', o); o.select(); });
async function save(name, text) { try { if (window.claude?.use) { const d = await window.claude.use('downloads'); if (d) { await d.save({filename: name.replace(/\.pine$/, '.txt'), data: text}); return; } } const a = el('a', {href: URL.createObjectURL(new Blob([text], {type: 'text/plain'})), download: name}); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 6e4); } catch { copy(text); } }
$('expb').onclick = () => { const t = JSON.stringify({app: 'pine-pocket', saved: new Date().toISOString(), scripts: scripts.map(({name, code, at}) => ({name, code, at}))}, null, 1); sheet('Back up all scripts', el('p', {textContent: `One file with all ${scripts.length} scripts. Keep a copy off this phone, because clearing browser data deletes the library.`}), btn('Save file', () => save('pine-pocket-backup.json', t), 'go'), btn('Copy as text', () => copy(t))); };
$('impb').onclick = () => pick('', async fs => { let n = 0, bad = 0; for (const f of fs) { const t = await f.text(); if (/\.json$/i.test(f.name)) { try { for (const s of JSON.parse(t).scripts) if (typeof s.code === 'string') { if (scripts.some(x => x.name === s.name && x.code === s.code)) continue; make(String(s.name || ''), s.code); n++; } } catch { bad++; } } else { make(f.name.replace(/\.[^.]+$/, ''), t); n++; } } lib(); toast(`${n} script${n === 1 ? '' : 's'} imported` + (bad ? `, ${bad} file${bad === 1 ? '' : 's'} not readable` : '')); });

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

/* ---------- tabs and start ---------- */
function go(v) { if (v !== 'edit') flush(); if (v === 'edit' && !cur) { const s = byId(S.open) || scripts[0]; if (s) return openScript(s.id); v = 'lib'; toast('Create a script first.'); } for (const k of ['chart', 'lib', 'edit']) $('v-' + k).hidden = k !== v; for (const b of document.querySelectorAll('nav button')) b.setAttribute('aria-selected', b.dataset.v === v); if (v === 'lib') { if (cur && !byId(cur.id)) cur = null; lib(); } }
for (const b of document.querySelectorAll('nav button')) b.onclick = () => { if (cur && !byId(cur.id)) cur = null; go(b.dataset.v); };
(async () => {
  tfbar(); go('chart'); db = await openDb(); storeOK = !!db;
  if (db) { scripts = await tx('scripts', 'readonly', o => o.getAll()) || []; sets = await tx('data', 'readonly', o => o.getAll()) || []; const s = await tx('kv', 'readonly', o => o.get('state')); if (s) S = {...S, ...s}; navigator.storage?.persist?.().catch(() => {}); }
  const first = !scripts.length && !(db && await tx('kv', 'readonly', o => o.get('seeded')));
  if (first) { [...STARTERS].reverse().forEach(s => make(s.name, s.code)); S.layers = scripts.slice(0, 2).map(s => ({id: uid(), sid: s.id, inputs: {}, on: true})); put('kv', 1, 'seeded'); }
  S.layers = S.layers.filter(l => byId(l.sid)).map(l => ({...l, busy: false, err: null})); if (!storeOK) toast('This browser blocks storage, so scripts will not be kept. Back them up before closing.');
  await load();
})();
if ('serviceWorker' in navigator && location.protocol === 'https:' && !window.claude) navigator.serviceWorker.register('sw.js').catch(() => {});
}
