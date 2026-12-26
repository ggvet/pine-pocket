// Runs Pine scripts away from the screen thread. Receives bars + source, returns plain data.
const API = 'https://data-api.binance.vision/api/v3/';
const BIN = {'1':'1m','3':'3m','5':'5m','15':'15m','30':'30m','60':'1h','120':'2h','240':'4h','360':'6h','480':'8h','720':'12h',D:'1d','1D':'1d','3D':'3d',W:'1w','1W':'1w',M:'1M','1M':'1M'};
const L = PineTSLib;
const plain = t => String(t).split(':').pop().split(';')[0].toUpperCase();
const norm = tf => ({'1D':'D','1W':'W','1M':'M'})[tf] || String(tf);
const ms = tf => { tf = norm(tf); return tf === 'D' ? 864e5 : tf === 'W' ? 6048e5 : tf === 'M' ? 2592e6 : tf === '3D' ? 2592e5 : +tf * 6e4; };
const cache = new Map();

function bucket(t, tf) {
  tf = norm(tf);
  if (tf === 'M') { const d = new Date(t); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1); }
  if (tf === 'W') return Math.floor((t - 3456e5) / 6048e5) * 6048e5 + 3456e5; // weeks start on Monday
  return Math.floor(t / ms(tf)) * ms(tf);
}
function aggregate(bars, tf) {
  const out = [];
  for (const b of bars) {
    const t = bucket(b.openTime, tf), p = out[out.length - 1];
    if (p && p.openTime === t) { p.high = Math.max(p.high, b.high); p.low = Math.min(p.low, b.low); p.close = b.close; p.volume += b.volume; p.closeTime = b.closeTime; }
    else out.push({...b, openTime: t});
  }
  return out;
}
async function klines(symbol, tf, start, end, limit) {
  const interval = BIN[tf];
  if (!interval) throw new Error('Timeframe "' + tf + '" is not available from Binance.');
  const key = [symbol, tf, start, end, limit].join(), hit = cache.get(key);
  if (hit && Date.now() - hit.at < 15000) return hit.rows;
  let rows = [], from = start, to = end;
  for (let i = 0; i < 6; i++) {
    const q = new URLSearchParams({symbol, interval, limit: 1000});
    if (from) q.set('startTime', from);
    if (to) q.set('endTime', to);
    const r = await fetch(API + 'klines?' + q);
    if (!r.ok) throw new Error('Binance has no data for ' + symbol + ' (' + r.status + ').');
    const k = await r.json();
    rows = from ? rows.concat(k) : k.concat(rows);
    if (k.length < 1000 || (!from && rows.length >= (limit || 1000))) break;
    if (from) from = k[k.length - 1][6] + 1; else to = k[0][0] - 1;
  }
  rows = rows.map(k => ({openTime: k[0], open: +k[1], high: +k[2], low: +k[3], close: +k[4], volume: +k[5], closeTime: k[6] + 1}));
  cache.set(key, {at: Date.now(), rows});
  return rows;
}
function provider(job) {
  const info = t => ({ticker: t, tickerid: t, root: t, main_tickerid: t, prefix: job.live ? 'BINANCE' : 'FILE', description: t, type: job.live ? 'crypto' : 'stock',
    timezone: 'Etc/UTC', session: '24x7', currency: job.quote || 'USD', basecurrency: '', mintick: job.tick, minmove: 1, pricescale: Math.round(1 / job.tick), pointvalue: 1, mincontract: 1e-6, volumetype: 'base'});
  return {
    configure() {},
    async getSymbolInfo(t) { return info(plain(t)); },
    async getMarketData(t, tf, limit, s, e) {
      const sym = plain(t); tf = norm(tf);
      const same = sym === job.symbol;
      if (same && tf === norm(job.tf) && !(s < job.bars[0].openTime - ms(tf) * 1000)) return job.bars;
      if (job.live) return klines(sym, tf, s, e, limit);
      if (!same) throw new Error('This chart uses saved data, so the script cannot load ' + sym + '.');
      if (ms(tf) < ms(job.tf)) throw new Error('This chart uses saved ' + job.tf + ' data, so the script cannot load the lower timeframe ' + tf + '.');
      return aggregate(job.bars, tf);
    }
  };
}
function meta(code) {
  const I = new L.Indicator(code), inputs = I.getInputsMeta();
  return {type: I.getDeclarationType(), inputs};
}
async function run(job) {
  const t0 = performance.now(), I = new L.Indicator(job.code), type = I.getDeclarationType();
  for (const k in job.inputs || {}) I.inputs[k] = job.inputs[k];
  const P = new L.PineTS(provider(job), job.symbol, job.tf, job.bars.length);
  P.setMaxLoops(500000);
  const c = await P.run(I), n = job.bars.length;
  const cfg = (type === 'strategy' ? c.strategy.config : c.indicator) || {};
  const first = job.bars[0].openTime, at = new Map(job.bars.map((b, i) => [b.openTime, i]));
  const plots = [], draw = {};
  for (const key in c.plots) {
    const p = c.plots[key], o = p.options || {};
    if (key.startsWith('__')) {
      const kind = key.replace(/_/g, '');
      draw[kind] = (p.data || []).flatMap(d => Array.isArray(d.value) ? d.value : []).filter(x => x && !x._deleted);
      continue;
    }
    const v = Array(n).fill(null), po = Array(n).fill(null);
    for (const d of p.data) {
      const i = at.get(d.time); if (i === undefined) continue;
      const x = d.value;
      v[i] = typeof x === 'number' && !Number.isFinite(x) ? null : x === undefined ? null : x;
      po[i] = d.options || null;
    }
    // Per-bar options are only sent when a script changes them; repeated ones are sent as one.
    const same = po.every(x => JSON.stringify(x) === JSON.stringify(po[n - 1]));
    plots.push({key, title: p.title || '', o, v, po: same ? po[n - 1] || {} : po, same});
  }
  let strat = null;
  if (type === 'strategy') {
    const s = c.strategy, tr = t => ({id: t.entry_id, side: t.size < 0 ? 'Short' : 'Long', size: Math.abs(t.size), ei: t.entry_bar_index, et: t.entry_time, ep: t.entry_price, xi: t.exit_bar_index, xt: t.exit_time, xp: t.exit_price, xid: t.exit_comment || '', profit: t.profit});
    strat = {capital: s.initial_capital, net: s.netprofit, gross: s.grossprofit, loss: s.grossloss, open: s.openprofit, dd: s.max_drawdown, wins: s.wintrades, losses: s.losstrades, closed: s.closedtrades.map(tr), opened: s.opentrades.map(tr), currency: s.account_currency};
  }
  return {type, title: cfg.shorttitle || cfg.title || '', overlay: !!cfg.overlay, plots, draw, strat, warnings: (c.warnings || []).map(w => w.message || String(w)).slice(0, 5), ms: Math.round(performance.now() - t0)};
}
onmessage = async ({data: m}) => {
  try {
    const r = m.op === 'meta' ? meta(m.code) : await run(m);
    postMessage(JSON.parse(JSON.stringify({id: m.id, ok: r})));
  } catch (e) { postMessage({id: m.id, err: e && e.message || String(e)}); }
};
