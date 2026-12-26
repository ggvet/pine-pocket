// Where prices come from. Used by the page and by the script engine.
// Symbol ids: BTCUSDT = Binance, xyz:TSLA = Hyperliquid perpetual, td:AAPL or td:ENEL@XMIL = Twelve Data.
const Src = (() => {
  const BA = 'https://data-api.binance.vision/api/v3/', HL = 'https://api.hyperliquid.xyz/info', TD = 'https://api.twelvedata.com/';
  const norm = t => ({'1D': 'D', '1W': 'W', '1M': 'M'})[t] || String(t);
  const ms = t => { t = norm(t); return ({D: 864e5, W: 6048e5, M: 2592e6, '3D': 2592e5})[t] || +t * 6e4; };
  const BI = {1: '1m', 3: '3m', 5: '5m', 15: '15m', 30: '30m', 60: '1h', 120: '2h', 240: '4h', 360: '6h', 480: '8h', 720: '12h', D: '1d', '3D': '3d', W: '1w', M: '1M'};
  const TI = {1: '1min', 5: '5min', 15: '15min', 30: '30min', 45: '45min', 60: '1h', 120: '2h', 240: '4h', 480: '8h', D: '1day', W: '1week', M: '1month'};
  const kind = id => id.startsWith('td:') ? 'td' : id.includes(':') ? 'hl' : 'binance';
  const fail = (m, status) => Object.assign(new Error(m), {status});
  const get = async (u, o = {}) => { const c = new AbortController(), t = setTimeout(() => c.abort(), 15000); try { return await fetch(u, {...o, signal: c.signal}); } catch (e) { throw fail('No connection to the price source.', 0); } finally { clearTimeout(t); } };
  const hl = async body => { const ask = () => get(HL, {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify(body)}); let r = await ask(); for (let i = 1; r.status === 429 && i < 4; i++) { await new Promise(f => setTimeout(f, 1500 * i)); r = await ask(); } if (!r.ok) throw fail('Hyperliquid did not answer (' + r.status + ').', r.status); return r.json(); };
  async function binance(symbol, tf, {start, end, limit = 1000}) {
    if (!BI[tf]) throw fail('Timeframe "' + tf + '" is not available from Binance.');
    let rows = [], from = start, to = end;
    for (let i = 0; i < 6; i++) {
      const q = new URLSearchParams({symbol, interval: BI[tf], limit: 1000}); if (from) q.set('startTime', from); if (to) q.set('endTime', to);
      const r = await get(BA + 'klines?' + q); if (!r.ok) throw fail(r.status === 400 ? symbol + ' is not on Binance.' : 'Binance did not answer (' + r.status + ').', r.status);
      const k = await r.json(); rows = start ? rows.concat(k) : k.concat(rows);
      if (k.length < 1000 || !start && rows.length >= limit) break;
      if (start) from = k[k.length - 1][6] + 1; else to = k[0][0] - 1;
    }
    return rows.map(k => ({openTime: k[0], open: +k[1], high: +k[2], low: +k[3], close: +k[4], volume: +k[5], closeTime: k[6] + 1}));
  }
  async function hyper(coin, tf, {start, end, limit = 1000}) {
    if (!BI[tf] || tf === '360') throw fail('Timeframe "' + tf + '" is not available from Hyperliquid.');
    end = end || Date.now(); const k = await hl({type: 'candleSnapshot', req: {coin, interval: BI[tf], startTime: Math.max(0, Math.round(start || end - limit * ms(tf))), endTime: Math.round(end)}});
    if (!k?.length) throw fail('Hyperliquid has no price history for ' + coin.split(':').pop() + '.', 400);
    return k.map(b => ({openTime: b.t, open: +b.o, high: +b.h, low: +b.l, close: +b.c, volume: +b.v, closeTime: b.T + 1}));
  }
  const day = t => new Date(t).toISOString().slice(0, 19).replace('T', ' ');
  // A US daily bar is finished at 16:00 New York time, not at midnight.
  const nyHour = new Intl.DateTimeFormat('en-US', {timeZone: 'America/New_York', hour: 'numeric', hour12: false});
  const nyClose = t => t + (+nyHour.format(t + 432e5) === 8 ? 72e6 : 756e5);
  async function twelve(id, tf, {start, end, limit = 2000, key}) {
    if (!key) throw fail('Add your free Twelve Data key first (tap the symbol name, then Real shares).', 401);
    if (!TI[tf]) throw fail('Timeframe "' + tf + '" is not available from Twelve Data.');
    const [symbol, mic] = id.slice(3).split('@'), q = new URLSearchParams({symbol, interval: TI[tf], outputsize: start ? 5000 : Math.min(5000, limit), timezone: 'UTC', order: 'ASC'});
    if (mic) q.set('mic_code', mic); if (start) q.set('start_date', day(start)); if (end) q.set('end_date', day(end));
    const j = await (await get(TD + 'time_series?' + q, {headers: {Authorization: 'apikey ' + key}})).json();
    if (j.status === 'error' || !j.values) throw fail(j.code === 401 ? 'Twelve Data did not accept this key.' : j.code === 429 ? 'Twelve Data free limit reached (8 requests a minute, 800 a day). Try again shortly.' : 'Twelve Data: ' + String(j.message || 'no data').replace(/\*\*/g, '').slice(0, 160), j.code);
    const out = j.values.map(v => { const t = Date.parse(v.datetime.length > 10 ? v.datetime.replace(' ', 'T') + 'Z' : v.datetime + 'T00:00:00Z'); return {openTime: t, open: +v.open, high: +v.high, low: +v.low, close: +v.close, volume: +v.volume || 0, closeTime: tf === 'D' && j.meta?.exchange_timezone === 'America/New_York' ? nyClose(t) : t + ms(tf)}; }).sort((a, b) => a.openTime - b.openTime);
    out.quote = j.meta?.currency || j.meta?.currency_quote || ''; return out;
  }
  const bars = (id, tf, o = {}) => { tf = norm(tf); const k = kind(id); return k === 'td' ? twelve(id, tf, o) : k === 'hl' ? hyper(id, tf, o) : binance(id, tf, o); };
  const NAMES = {XYZ100: 'US tech 100 index', SP500: 'S&P 500 index', KR200: 'Korea 200 index', JP225: 'Japan 225 index', NIFTY: 'India Nifty index', GOLD: 'Gold', SILVER: 'Silver', COPPER: 'Copper', PLATINUM: 'Platinum', PALLADIUM: 'Palladium', CL: 'WTI crude oil', BRENTOIL: 'Brent crude oil', NATGAS: 'Natural gas', HO: 'Heating oil', EUR: 'Euro / US dollar', GBP: 'British pound / US dollar', JPY: 'US dollar / Japanese yen',
    TSLA: 'Tesla', NVDA: 'Nvidia', AAPL: 'Apple', MSFT: 'Microsoft', GOOGL: 'Alphabet', AMZN: 'Amazon', META: 'Meta', AMD: 'AMD', INTC: 'Intel', PLTR: 'Palantir', COIN: 'Coinbase', HOOD: 'Robinhood', ORCL: 'Oracle', MU: 'Micron', SNDK: 'Sandisk', MSTR: 'Strategy', CRCL: 'Circle', NFLX: 'Netflix', COST: 'Costco', LLY: 'Eli Lilly', TSM: 'TSMC', RIVN: 'Rivian', BABA: 'Alibaba', CRWV: 'CoreWeave', GME: 'GameStop', SOFTBANK: 'SoftBank', HYUNDAI: 'Hyundai', KIOXIA: 'Kioxia', SMSN: 'Samsung Electronics', SKHX: 'SK Hynix', EWY: 'South Korea ETF', EWJ: 'Japan ETF', EWZ: 'Brazil ETF', EWT: 'Taiwan ETF', URNM: 'Uranium miners ETF', XLE: 'Energy sector ETF', SMH: 'Semiconductor ETF', TLT: 'Long US Treasuries ETF', XBI: 'Biotech ETF', SOXL: 'Semiconductors 3x ETF', ASML: 'ASML', ARM: 'Arm', AVGO: 'Broadcom', QCOM: 'Qualcomm', IBM: 'IBM', DELL: 'Dell', NOK: 'Nokia', EBAY: 'eBay', CVX: 'Chevron', CRWD: 'CrowdStrike', NET: 'Cloudflare', RDDT: 'Reddit', MRNA: 'Moderna', PANW: 'Palo Alto Networks', SNOW: 'Snowflake', TENCENT: 'Tencent', RKLB: 'Rocket Lab', MELI: 'MercadoLibre', NU: 'Nubank', ZM: 'Zoom', BX: 'Blackstone', '10Y': 'US 10-year yield', '30Y': 'US 30-year yield', '2Y': 'US 2-year yield', TOTAL2: 'Crypto market cap without BTC', BTCD: 'Bitcoin dominance'};
  const Q = ['USDT', 'USDC', 'FDUSD', 'BTC', 'ETH', 'BNB', 'EUR', 'TRY', 'BRL', 'JPY'];
  async function list() { // every tradable symbol that needs no key: {id, n: name, c: category}
    const res = await Promise.allSettled([get(BA + 'ticker/price?symbolStatus=TRADING').then(r => r.json()), hl({type: 'allPerpMetas'}), hl({type: 'perpCategories'})]), out = [];
    if (res[1].status === 'fulfilled') { const cat = new Map(res[2].status === 'fulfilled' ? res[2].value : []); for (const m of res[1].value) for (const u of m.universe) { if (u.isDelisted || !/^(xyz|para):/.test(u.name)) continue; const s = u.name.split(':')[1], c = String(cat.get(u.name) || '').toLowerCase(); if (u.name.startsWith('para:') && !/^(10Y|30Y|2Y|TOTAL2|BTCD|OTHERS)$/.test(s)) continue; out.push({id: u.name, n: NAMES[s] || s, sz: u.szDecimals, c: c === 'commodities' ? 'Commodities' : c === 'fx' ? 'Forex' : c === 'indices' || /Y$/.test(s) && u.name.startsWith('para') ? 'Indices' : c === 'crypto' || u.name.startsWith('para') ? 'Crypto' : 'Stocks'}); } }
    if (res[0].status === 'fulfilled' && Array.isArray(res[0].value)) for (const {symbol: s} of res[0].value) { const q = Q.find(x => s.endsWith(x) && s.length > x.length); out.push({id: s, n: q ? s.slice(0, -q.length) + ' / ' + q : s, c: 'Crypto'}); }
    return out;
  }
  const search = async q => { const j = await (await get(TD + 'symbol_search?' + new URLSearchParams({symbol: q, outputsize: 30}))).json(); return (j.data || []).filter(x => /stock|etf|currency|index|receipt|trust|reit/i.test(x.instrument_type)).map(x => ({id: 'td:' + x.symbol + (/^(United States|)$/.test(x.country) ? '' : '@' + x.mic_code), n: x.instrument_name, c: [x.instrument_type, x.exchange === 'PHYSICAL CURRENCY' ? '' : x.exchange, x.country].filter(Boolean).join(', '), us: /^(United States|)$/.test(x.country)})); };
  const label = id => id.replace(/^[a-z]+:/, '').split('@')[0];
  const from = (id, own) => own ? 'Your file' : ({td: 'Twelve Data', hl: 'Perpetual, Hyperliquid', binance: 'Binance'})[kind(id)];
  return {bars, list, search, kind, label, from, ms, norm, BI};
})();
