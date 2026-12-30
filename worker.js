// Runs Pine scripts away from the screen thread. Receives bars + source, returns plain data.
const L = PineTSLib;
const plain = t => String(t).split(':').pop().split(';')[0].toUpperCase();
const norm = Src.norm, ms = Src.ms;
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
async function klines(id, tf, start, end, limit, key) {
  const k = [id, tf, start, end, limit].join(), hit = cache.get(k), keepFor = id.startsWith('td:') ? 6e5 : 15000;
  if (hit && Date.now() - hit.at < keepFor) return hit.rows;
  const rows = await Src.bars(id, tf, {start, end, limit, key});
  cache.set(k, {at: Date.now(), rows}); if (cache.size > 40) cache.delete(cache.keys().next().value);
  return rows;
}
// Higher timeframes need their whole history (a daily EMA 1440 needs years). It is loaded once, then only the last bars are refreshed.
const deepCache = new Map();
async function deep(id, tf, key) {
  const k = id + '|' + tf, now = Date.now(), hit = deepCache.get(k), fresh = id.startsWith('td:') ? 6e5 : 15000;
  if (hit && now - hit.at < fresh) return hit.rows;
  if (hit && now - hit.at < ms(tf) * 2) try { const n = await Src.bars(id, tf, {limit: 4, key}); if (n.length && n[0].openTime <= hit.rows[hit.rows.length - 1].openTime) { hit.rows = hit.rows.filter(b => b.openTime < n[0].openTime).concat(n); hit.at = now; return hit.rows; } } catch {}
  const rows = await Src.bars(id, tf, {limit: 5000, key}); deepCache.set(k, {at: now, rows}); if (deepCache.size > 12) deepCache.delete(deepCache.keys().next().value); return rows;
}
// Another symbol asked for by request.security(): the person's own market data first, then crypto pairs come from Binance, the rest from the chart's own source.
const other = (sym, job) => Src.mineName(sym) ? 'my:' + Src.mineName(sym) : /(USDT|USDC|FDUSD|BTC|ETH|BNB)$/.test(sym) && sym.length > 4 ? sym : /^[A-Z]{3,5}(USD|EUR|GBP|JPY|CHF|CAD|AUD)$/.test(sym) ? 'kr:' + sym.replace(/^BTC/, 'XBT') : job.src === 'td' ? 'td:' + sym : job.src === 'okx' ? 'okx:' + sym + '-USDT-SWAP' : 'xyz:' + sym;
function provider(job) {
  const info = t => ({ticker: t, tickerid: t, root: t, main_tickerid: t, prefix: ({my: 'MYDATA', binance: 'BINANCE', hl: 'HYPERLIQUID', td: 'TWELVEDATA', okx: 'OKX', kr: 'KRAKEN', krx: 'KRAKEN'})[job.src] || 'FILE', description: t, type: job.kind || 'stock',
    timezone: 'Etc/UTC', session: '24x7', currency: job.quote || 'USD', basecurrency: '', mintick: job.tick, minmove: 1, pricescale: Math.round(1 / job.tick), pointvalue: 1, mincontract: 1e-6, volumetype: 'base'});
  return {
    configure() {},
    async getSymbolInfo(t) { return info(plain(t)); },
    async getMarketData(t, tf, limit, s, e) {
      const sym = plain(t); tf = norm(tf);
      const same = sym === job.symbol;
      if (same && tf === norm(job.tf) && !(s < job.bars[0].openTime - ms(tf) * 1000)) return job.bars;
      if (job.live) { const id = same ? job.coin : other(sym, job); if (!same && /^(xyz|okx):/.test(id)) job.warn.push(sym + ' was loaded as a perpetual contract from ' + (id[0] === 'x' ? 'Hyperliquid' : 'OKX') + ', which follows the price but is not the exchange listing.'); if (ms(tf) > ms(job.tf)) { const rows = await deep(id, tf, job.key); return e ? rows.filter(b => b.openTime <= e) : rows; } return klines(id, tf, s, e, limit, job.key); }
      if (!same) throw new Error('This chart uses saved data, so the script cannot load ' + sym + '.');
      if (ms(tf) < ms(job.tf)) throw new Error('This chart uses saved ' + job.tf + ' data, so the script cannot load the lower timeframe ' + tf + '.');
      return aggregate(job.bars, tf);
    }
  };
}
// Pine lets a variable share its name with a group of constants, as in  location = input(location.abovebar).
// The engine mixes the two up, so such variables get another name here. Line numbers do not change.
const GROUPS = {location: 'abovebar belowbar top bottom absolute', shape: 'xcross cross triangleup triangledown flag circle arrowup arrowdown labelup labeldown square diamond', size: 'auto tiny small normal large huge', extend: 'none left right both', xloc: 'bar_index bar_time', yloc: 'price abovebar belowbar',
  position: 'top_left top_center top_right middle_left middle_center middle_right bottom_left bottom_center bottom_right', display: 'all none pane data_window price_scale status_line', format: 'inherit price volume percent mintick', scale: 'left right none', order: 'ascending descending',
  color: 'aqua black blue fuchsia gray green lime maroon navy olive orange purple red silver teal white yellow new rgb r g b t from_gradient'};
function untangle(code) {
  const T = code.match(/\/\/[^\n]*|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|#[0-9a-fA-F]+|[A-Za-z_]\w*|\d[\w.]*|:=|==|=>|!=|<=|>=|[ \t\r]+|[\s\S]/g) || [];
  const word = /^[A-Za-z_]/, side = (i, d) => { do i += d; while (/^[ \t\r]+$/.test(T[i] || '')); return T[i] || ''; }, mine = new Set(), spoiled = new Set(), at = []; let depth = 0;
  T.forEach((t, i) => { if (t === '(' || t === '[') depth++; else if (t === ')' || t === ']') depth = Math.max(0, depth - 1); const set = GROUPS[t]; if (!set || side(i, -1) === '.') return; const next = side(i, 1);
    if (next === '.') { let j = i; do j++; while (T[j] !== '.'); if (!set.split(' ').includes(side(j, 1))) spoiled.add(t); return; }
    if (depth && next === '=' || word.test(next) && !/^(and|or|to|by)$/.test(next)) return; // a named argument or a type
    if (!depth && (next === '=' || next === ':=')) mine.add(t); at.push(i); });
  for (const i of at) if (mine.has(T[i]) && !spoiled.has(T[i])) T[i] = 'my_' + T[i];
  return T.join('');
}
function meta(code) {
  code = untangle(code);
  const I = new L.Indicator(code), inputs = I.getInputsMeta(), type = I.getDeclarationType();
  let props = null;
  if (type === 'strategy') { props = {}; for (const p of I.getPropsMeta()) props[p.name] = I.prop[p.name] ?? p.defval; }
  return {type, inputs, props};
}
async function run(job) {
  const t0 = performance.now(), I = new L.Indicator(untangle(job.code)), type = I.getDeclarationType();
  for (const k in job.inputs || {}) I.inputs[k] = job.inputs[k];
  if (type === 'strategy') for (const k in job.props || {}) I.prop[k] = job.props[k];
  job.warn = [];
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
  return {type, title: cfg.shorttitle || cfg.title || '', overlay: !!cfg.overlay, plots, draw, strat, warnings: [...new Set(job.warn), ...(c.warnings || []).map(w => w.message || String(w))].slice(0, 5), ms: Math.round(performance.now() - t0)};
}
onmessage = async ({data: m}) => {
  if (m.op === 'mine') { Src.setMine(m.data); cache.clear(); deepCache.clear(); return; }
  try {
    const r = m.op === 'meta' ? meta(m.code) : await run(m);
    postMessage(JSON.parse(JSON.stringify({id: m.id, ok: r})));
  } catch (e) { postMessage({id: m.id, err: e && e.message || String(e)}); }
};
