// Loads, extends and streams prices; symbol groups; timeframes.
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
  chart.timeScale().setVisibleLogicalRange(view ? {from: view.from + bars.length - had, to: view.to + bars.length - had} : {from: bars.length - Math.max(70, Math.round($('chart').clientWidth / 9)), to: bars.length + 5}); if (!view) { S.scale.auto = true; applyScale(); } tfbar(); legend(); if (!sample) saveS();
  ovSet(null); ovAsk(true); if (live) stream(no); await runAll(); fillHistory(no);
}
function onBar(b) {
  const last = bars[bars.length - 1]; if (b.openTime < last.openTime) return;
  bars = b.openTime === last.openTime ? [...bars.slice(0, -1), b] : [...bars, b]; candles.update({time: b.openTime / 1000, open: b.open, high: b.high, low: b.low, close: b.close}); D.data(bars, tfMs(S.tf)); OV.bars = bars; heat.data(bars); if (b.openTime !== last.openTime) ovAsk(); if (hover === null) values(); else ohlc(); tickRun();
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
