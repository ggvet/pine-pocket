// Where prices come from. Used by the page and by the script engine.
// Symbol ids: BTCUSDT = Binance, xyz:TSLA = Hyperliquid perpetual, okx:AAPL-USDT-SWAP = OKX perpetual, kr:EURUSD = Kraken,
// krx:AAPLxUSD = Kraken tokenized share, td:AAPL or td:ENEL@XMIL = Twelve Data, my:VIX = the daily market file (market-data/open.json, or market.json of a connected repository).
const Src = (() => {
  const BA = 'https://data-api.binance.vision/api/v3/', HL = 'https://api.hyperliquid.xyz/info', TD = 'https://api.twelvedata.com/';
  const norm = t => ({'1D': 'D', '1W': 'W', '1M': 'M'})[t] || String(t);
  const ms = t => { t = norm(t); return ({D: 864e5, W: 6048e5, M: 2592e6, '3D': 2592e5})[t] || +t * 6e4; };
  const BI = {1: '1m', 3: '3m', 5: '5m', 15: '15m', 30: '30m', 60: '1h', 120: '2h', 240: '4h', 360: '6h', 480: '8h', 720: '12h', D: '1d', '3D': '3d', W: '1w', M: '1M'};
  const TI = {1: '1min', 5: '5min', 15: '15min', 30: '30min', 45: '45min', 60: '1h', 120: '2h', 240: '4h', 480: '8h', D: '1day', W: '1week', M: '1month'};
  const kind = id => ({td: 'td', okx: 'okx', kr: 'kr', krx: 'krx', my: 'my'})[id.split(':')[0]] || (id.includes(':') ? 'hl' : 'binance');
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
  const OI = {1: '1m', 3: '3m', 5: '5m', 15: '15m', 30: '30m', 60: '1H', 120: '2H', 240: '4H', 360: '6Hutc', 720: '12Hutc', D: '1Dutc', '3D': '3Dutc', W: '1Wutc', M: '1Mutc'};
  async function okx(id, tf, {start, end, limit = 1000}) {
    if (!OI[tf]) throw fail('Timeframe "' + tf + '" is not available from OKX.');
    const stop = end || Date.now() + ms(tf), n = Math.min(3000, start ? Math.ceil((stop - start) / ms(tf)) + 1 : limit), page = async (after, size) => { // newest first, up to 300 at a time
      const r = await get('https://www.okx.com/api/v5/market/' + (after > Date.now() ? 'candles?' : 'history-candles?') + new URLSearchParams({instId: id.slice(4), bar: OI[tf], limit: size, after: Math.round(after)})); if (!r.ok) throw fail('OKX did not answer (' + r.status + ').', r.status);
      const j = await r.json(); if (j.code !== '0') throw fail('OKX: ' + (j.msg || 'no data') + '.', 400); return j.data; };
    const rows = new Map(); let after = Math.max(stop, end ? 0 : Date.now() + 6e4);
    for (let i = 0; rows.size < n && i < 11; i++) { const k = await page(after, Math.min(300, Math.max(2, n - rows.size))); if (!k.length) break; for (const b of k) if (!start || +b[0] >= start) rows.set(+b[0], b); const last = +k[k.length - 1][0]; if (start && last <= start) break; after = last; }
    if (!rows.size) throw fail('OKX has no price history for this symbol.', 400);
    return [...rows.values()].sort((a, b) => a[0] - b[0]).map(b => ({openTime: +b[0], open: +b[1], high: +b[2], low: +b[3], close: +b[4], volume: +b[6], closeTime: +b[0] + ms(tf)}));
  }
  const KI = {1: 1, 5: 5, 15: 15, 30: 30, 60: 60, 120: 60, 240: 240, 480: 240, 720: 240, D: 1440, W: 10080, M: 1440};
  async function kraken(id, tf, {start, end, limit}) { // Kraken gives the latest 720 bars only
    if (!KI[tf]) throw fail('Timeframe "' + tf + '" is not available from Kraken.');
    const q = new URLSearchParams({pair: id.split(':')[1], interval: KI[tf]}); if (id.startsWith('krx:')) q.set('asset_class', 'tokenized_asset'); if (limit && limit < 10 && KI[tf] * 6e4 === ms(tf)) q.set('since', Math.floor((Date.now() - limit * ms(tf)) / 1000));
    const r = await get('https://api.kraken.com/0/public/OHLC?' + q); if (!r.ok) throw fail('Kraken did not answer (' + r.status + ').', r.status);
    const j = await r.json(); if (j.error?.length) throw fail(/limit|busy/i.test(j.error[0]) ? 'Kraken is busy. Try again in a moment.' : 'Kraken: ' + j.error[0], 400);
    const k = Object.entries(j.result).find(e => e[0] !== 'last')?.[1] || [], step = ms(tf), out = [];
    for (const b of k) { const t = b[0] * 1000, d = new Date(t), at = tf === 'M' ? Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) : KI[tf] * 6e4 === step ? t : Math.floor(t / step) * step, p = out[out.length - 1]; if (p && p.openTime === at) { p.high = Math.max(p.high, +b[2]); p.low = Math.min(p.low, +b[3]); p.close = +b[4]; p.volume += +b[6]; } else out.push({openTime: at, open: +b[1], high: +b[2], low: +b[3], close: +b[4], volume: +b[6], closeTime: at + step}); }
    return out.filter(b => (!start || b.openTime >= start) && (!end || b.openTime <= end));
  }
  // Daily market data collected in the person's own repository: volatility, rates, credit, economy. Rows are [day described, day public, close] or [.., .., open, high, low, close].
  // Each bar sits on the day the value became public. With one value a day, the candle runs from the previous value to the new one.
  let my = {}, myAlias = {};
  function setMine(b) {
    my = {}; myAlias = {}; if (b?.v !== 1) return;
    for (const [name, s] of Object.entries(b.series)) { const out = []; let was = null;
      for (const [, d, ...v] of s.rows) { const c = v[v.length - 1], o = v.length === 4 ? v[0] : was ?? c, t = d * 864e5, bar = {openTime: t, open: o, high: v.length === 4 ? v[1] : Math.max(o, c), low: v.length === 4 ? v[2] : Math.min(o, c), close: c, volume: 0, closeTime: t + 864e5}, p = out[out.length - 1];
        if (p && p.openTime === t) out[out.length - 1] = {...bar, open: p.open, high: Math.max(p.high, bar.high), low: Math.min(p.low, bar.low)}; else out.push(bar); was = c; }
      my[name] = {n: s.n, g: s.g, f: s.f, bars: out}; for (const a of s.a || []) myAlias[a] = name; }
  }
  const mineName = s => my[s] ? s : myAlias[s] || null, mineList = () => Object.entries(my).map(([k, s]) => ({id: 'my:' + k, n: s.n, c: 'Macro', from: s.g + ', ' + s.f}));
  const span = (t, tf) => { if (tf === 'M') { const d = new Date(t), a = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1); return [a, Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1)]; } const w = ms(tf), z = tf === 'W' ? 3456e5 : 0, a = Math.floor((t - z) / w) * w + z; return [a, a + w]; };
  function mine(id, tf, {start, end, limit = 5000}) { // these series are daily at best, so shorter timeframes get the daily bars
    const s = my[mineName(id.slice(3))]; if (!s) throw fail('No data for ' + id.slice(3) + ' in your repository. Connect it under Scripts, GitHub.', 400);
    let B = s.bars; if (ms(tf) > 864e5) { const o = []; for (const b of B) { const [t, z] = span(b.openTime, tf), p = o[o.length - 1]; if (p && p.openTime === t) { p.high = Math.max(p.high, b.high); p.low = Math.min(p.low, b.low); p.close = b.close; } else o.push({...b, openTime: t, closeTime: z}); } B = o; }
    if (start) start -= 4e10; // over a year extra, so monthly series have enough values
    if (start || end) B = B.filter(b => (!start || b.closeTime > start) && (!end || b.openTime <= end)); return (start ? B : B.slice(-limit)).map(b => ({...b}));
  }
  const bars = async (id, tf, o = {}) => { tf = norm(tf); const k = kind(id); return k === 'my' ? mine(id, tf, o) : k === 'td' ? twelve(id, tf, o) : k === 'okx' ? okx(id, tf, o) : k[0] === 'k' ? kraken(id, tf, o) : k === 'hl' ? hyper(id, tf, o) : binance(id, tf, o); };
  const NAMES = {XYZ100: 'US tech 100 index', SP500: 'S&P 500 index', KR200: 'Korea 200 index', JP225: 'Japan 225 index', NIFTY: 'India Nifty index', GOLD: 'Gold', SILVER: 'Silver', COPPER: 'Copper', PLATINUM: 'Platinum', PALLADIUM: 'Palladium', CL: 'WTI crude oil', BRENTOIL: 'Brent crude oil', NATGAS: 'Natural gas', HO: 'Heating oil', EUR: 'Euro / US dollar', GBP: 'British pound / US dollar', JPY: 'US dollar / Japanese yen',
    TSLA: 'Tesla', NVDA: 'Nvidia', AAPL: 'Apple', MSFT: 'Microsoft', GOOGL: 'Alphabet', AMZN: 'Amazon', META: 'Meta', AMD: 'AMD', INTC: 'Intel', PLTR: 'Palantir', COIN: 'Coinbase', HOOD: 'Robinhood', ORCL: 'Oracle', MU: 'Micron', SNDK: 'Sandisk', MSTR: 'Strategy', CRCL: 'Circle', NFLX: 'Netflix', COST: 'Costco', LLY: 'Eli Lilly', TSM: 'TSMC', RIVN: 'Rivian', BABA: 'Alibaba', CRWV: 'CoreWeave', GME: 'GameStop', SOFTBANK: 'SoftBank', HYUNDAI: 'Hyundai', KIOXIA: 'Kioxia', SMSN: 'Samsung Electronics', SKHX: 'SK Hynix', EWY: 'South Korea ETF', EWJ: 'Japan ETF', EWZ: 'Brazil ETF', EWT: 'Taiwan ETF', URNM: 'Uranium miners ETF', XLE: 'Energy sector ETF', SMH: 'Semiconductor ETF', TLT: 'Long US Treasuries ETF', XBI: 'Biotech ETF', SOXL: 'Semiconductors 3x ETF', ASML: 'ASML', ARM: 'Arm', AVGO: 'Broadcom', QCOM: 'Qualcomm', IBM: 'IBM', DELL: 'Dell', NOK: 'Nokia', EBAY: 'eBay', CVX: 'Chevron', CRWD: 'CrowdStrike', NET: 'Cloudflare', RDDT: 'Reddit', MRNA: 'Moderna', PANW: 'Palo Alto Networks', SNOW: 'Snowflake', TENCENT: 'Tencent', RKLB: 'Rocket Lab', MELI: 'MercadoLibre', NU: 'Nubank', ZM: 'Zoom', BX: 'Blackstone', '10Y': 'US 10-year yield', '30Y': 'US 30-year yield', '2Y': 'US 2-year yield', TOTAL2: 'Crypto market cap without BTC', BTCD: 'Bitcoin dominance'};
  Object.assign(NAMES, {"ABBV": "AbbVie", "ABT": "Abbott", "ACN": "Accenture", "ADBE": "Adobe", "ADI": "Analog Devices", "ALAB": "Astera Labs", "AMAT": "Applied Materials", "AMC": "AMC Entertainment", "AMGN": "Amgen", "ANET": "Arista Networks", "APLD": "Applied Digital", "APP": "AppLovin", "ASTS": "AST SpaceMobile", "AZN": "AstraZeneca", "BAC": "Bank of America", "BB": "BlackBerry", "BE": "Bloom Energy", "BIDU": "Baidu", "BILI": "Bilibili", "BITO": "Bitcoin futures ETF", "BKR": "Baker Hughes", "BMNR": "BitMine", "BRKB": "Berkshire Hathaway", "BRK.B": "Berkshire Hathaway", "BYD": "BYD", "BZ": "Brent crude oil", "CATERPILLAR": "Caterpillar", "CEG": "Constellation Energy", "CIEN": "Ciena", "CLSK": "CleanSpark", "CMCSA": "Comcast", "COHR": "Coherent", "COPX": "Copper miners ETF", "CRDO": "Credo Technology", "CRM": "Salesforce", "CSCO": "Cisco", "CVNA": "Carvana", "DDOG": "Datadog", "DHR": "Danaher", "DIS": "Disney", "DJT": "Trump Media", "DKNG": "DraftKings", "EIDO": "Indonesia ETF", "EQT": "EQT", "ETN": "Eaton", "EWG": "Germany ETF", "EWQ": "France ETF", "EWU": "United Kingdom ETF", "FEZ": "Euro area large companies ETF", "GDX": "Gold miners ETF", "GE": "GE Aerospace", "GEV": "GE Vernova", "GILD": "Gilead", "GLD": "Gold ETF", "GLW": "Corning", "GLXY": "Galaxy Digital", "GPRO": "GoPro", "GS": "Goldman Sachs", "HIMS": "Hims and Hers", "HON": "Honeywell", "HPE": "Hewlett Packard Enterprise", "HUT": "Hut 8", "IBIT": "Bitcoin ETF by BlackRock", "IBKR": "Interactive Brokers", "IEMG": "Emerging markets ETF", "IJR": "US small companies ETF", "INTU": "Intuit", "IONQ": "IonQ", "IREN": "IREN", "ISRG": "Intuitive Surgical", "ITA": "Aerospace and defence ETF", "IWM": "US small companies ETF, Russell 2000", "JD": "JD.com", "JNJ": "Johnson and Johnson", "JPM": "JPMorgan Chase", "KLAC": "KLA", "KO": "Coca-Cola", "KWEB": "China internet ETF", "LENOVO": "Lenovo", "LGELECTRONICS": "LG Electronics", "LI": "Li Auto", "LIN": "Linde", "LITE": "Lumentum", "LNG": "Cheniere Energy", "LRCX": "Lam Research", "LUNR": "Intuitive Machines", "MARA": "MARA Holdings", "MCD": "McDonald's", "MDB": "MongoDB", "MDT": "Medtronic", "MEITUAN": "Meituan", "MP": "MP Materials", "MPWR": "Monolithic Power", "MRK": "Merck", "MRVL": "Marvell", "MURATA": "Murata", "NAVER": "Naver", "NBIS": "Nebius", "NG": "Natural gas", "NIO": "NIO", "NKE": "Nike", "NOW": "ServiceNow", "NVDL": "Nvidia 2x ETF", "NVO": "Novo Nordisk", "OKLO": "Oklo", "OKTA": "Okta", "ON": "ON Semiconductor", "OPENAI": "OpenAI, private company", "ANTHROPIC": "Anthropic, private company", "OXY": "Occidental Petroleum", "PALL": "Palladium ETF", "PDD": "PDD Holdings", "PEP": "PepsiCo", "PFE": "Pfizer", "PG": "Procter and Gamble", "PM": "Philip Morris", "POPMART": "Pop Mart", "PPLT": "Platinum ETF", "PYPL": "PayPal", "QQQ": "Nasdaq 100 ETF", "RBLX": "Roblox", "RIOT": "Riot Platforms", "ROK": "Rockwell Automation", "SAMSUNG": "Samsung Electronics", "SGOV": "US Treasury bills ETF", "SHOP": "Shopify", "SKHYNIX": "SK Hynix", "SLV": "Silver ETF", "SMCI": "Super Micro Computer", "SMR": "NuScale Power", "SNPS": "Synopsys", "SOFI": "SoFi", "SONY": "Sony", "SOXS": "Semiconductors inverse 3x ETF", "SOXX": "Semiconductor ETF", "SPCE": "Virgin Galactic", "SPY": "S&P 500 ETF", "SQQQ": "Nasdaq 100 inverse 3x ETF", "TEAM": "Atlassian", "TEM": "Tempus AI", "TER": "Teradyne", "TMF": "Long US Treasuries 3x ETF", "TMO": "Thermo Fisher", "TMUS": "T-Mobile US", "TQQQ": "Nasdaq 100 3x ETF", "TSLL": "Tesla 2x ETF", "TTWO": "Take-Two", "TWLO": "Twilio", "TXN": "Texas Instruments", "UBER": "Uber", "UMC": "United Microelectronics", "UNH": "UnitedHealth", "URA": "Uranium ETF", "US100": "US tech 100 index", "US500": "S&P 500 index", "USO": "US oil ETF", "UVXY": "Volatility ETF", "V": "Visa", "VGK": "Europe ETF", "VOO": "S&P 500 ETF", "VRT": "Vertiv", "VST": "Vistra", "VT": "World stocks ETF", "VTI": "Total US market ETF", "VUG": "US growth ETF", "VXUS": "World stocks without US ETF", "WBD": "Warner Bros. Discovery", "WDC": "Western Digital", "WEN": "Wendy's", "WMT": "Walmart", "WULF": "TeraWulf", "XAG": "Silver", "XAU": "Gold", "XCU": "Copper", "XPT": "Platinum", "XPD": "Palladium", "XIAOMI": "Xiaomi", "XLF": "Financial sector ETF", "XLV": "Health sector ETF", "XOM": "ExxonMobil", "XOP": "Oil and gas producers ETF", "DAX": "Germany ETF"});
  const FX = {USD: 'US dollar', EUR: 'Euro', GBP: 'British pound', JPY: 'Japanese yen', CHF: 'Swiss franc', CAD: 'Canadian dollar', AUD: 'Australian dollar'};
  const Q = ['USDT', 'USDC', 'FDUSD', 'BTC', 'ETH', 'BNB', 'EUR', 'TRY', 'BRL', 'JPY'];
  async function list() { // every tradable symbol that needs no key: {id, n: name, c: category}
    const res = await Promise.allSettled([get(BA + 'ticker/price?symbolStatus=TRADING').then(r => r.json()), hl({type: 'allPerpMetas'}), hl({type: 'perpCategories'}), get('https://www.okx.com/api/v5/public/instruments?instType=SWAP').then(r => r.json()), get('https://api.kraken.com/0/public/AssetPairs').then(r => r.json()), get('https://api.kraken.com/0/public/AssetPairs?aclass_base=tokenized_asset').then(r => r.json())]), out = [];
    const val = i => res[i].status === 'fulfilled' ? res[i].value : null, okxL = val(3)?.data || [], krL = Object.values(val(4)?.result || {}), krxL = Object.values(val(5)?.result || {});
    if (res[1].status === 'fulfilled') { const cat = new Map(res[2].status === 'fulfilled' ? res[2].value : []); for (const m of res[1].value) for (const u of m.universe) { if (u.isDelisted || !/^(xyz|para):/.test(u.name)) continue; const s = u.name.split(':')[1], c = String(cat.get(u.name) || '').toLowerCase(); if (u.name.startsWith('para:') && !/^(10Y|30Y|2Y|TOTAL2|BTCD|OTHERS)$/.test(s)) continue; out.push({id: u.name, n: NAMES[s] || s, sz: u.szDecimals, c: c === 'commodities' ? 'Commodities' : c === 'fx' ? 'Forex' : c === 'indices' || /Y$/.test(s) && u.name.startsWith('para') ? 'Indices' : c === 'crypto' || u.name.startsWith('para') ? 'Crypto' : 'Stocks'}); } }
    const IDX = /^(US100|US500|JP225|KR200)$/;
    for (const u of okxL) if (u.state === 'live' && /^[34]$/.test(u.instCategory) && u.instId.endsWith('-USDT-SWAP')) { const s = u.instId.slice(0, -10); out.push({id: 'okx:' + u.instId, n: NAMES[s] || s, tk: +u.tickSz, c: IDX.test(s) ? 'Indices' : u.instCategory === '4' || /^(BZ|CL|NG|XA[UG]|XCU|XP[TD])$/.test(s) ? 'Commodities' : 'Stocks'}); }
    for (const u of krxL) if (/x\/USD$/.test(u.wsname) && u.status !== 'cancel_only' && u.status !== 'delisted') { const s = u.wsname.slice(0, -5); out.push({id: 'krx:' + u.altname, n: NAMES[s] || s, tk: +u.tick_size, c: 'Stocks'}); }
    const krC = []; for (const u of krL) { if (!u.wsname || !/^(online|post_only|limit_only)$/.test(u.status)) continue; const [a, b] = u.wsname.replace('XBT', 'BTC').replace('XDG', 'DOGE').split('/'), x = {id: 'kr:' + u.altname, tk: +u.tick_size}; if (FX[a] && FX[b]) out.push({...x, n: FX[a] + ' / ' + FX[b], c: 'Forex'}); else if (/^(USD|EUR|GBP|CHF)$/.test(b)) krC.push({...x, n: a + ' / ' + b, c: 'Crypto'}); }
    if (res[0].status === 'fulfilled' && Array.isArray(res[0].value)) for (const {symbol: s} of res[0].value) { const q = Q.find(x => s.endsWith(x) && s.length > x.length); out.push({id: s, n: q ? s.slice(0, -q.length) + ' / ' + q : s, c: 'Crypto'}); }
    return out.concat(krC);
  }
  const search = async q => { const j = await (await get(TD + 'symbol_search?' + new URLSearchParams({symbol: q, outputsize: 30}))).json(); return (j.data || []).filter(x => /stock|etf|currency|index|receipt|trust|reit/i.test(x.instrument_type)).map(x => ({id: 'td:' + x.symbol + (/^(United States|)$/.test(x.country) ? '' : '@' + x.mic_code), n: x.instrument_name, c: [x.instrument_type, x.exchange === 'PHYSICAL CURRENCY' ? '' : x.exchange, x.country].filter(Boolean).join(', '), us: /^(United States|)$/.test(x.country)})); };
  const label = id => id.startsWith('okx:') ? id.slice(4).replace('-USDT-SWAP', '') : id.startsWith('krx:') ? id.slice(4).replace(/USD$/, '') : id.replace(/^[a-z]+:/, '').split('@')[0].replace(/^XBT/, 'BTC').replace(/^XDG/, 'DOGE');
  const from = (id, own) => own ? 'Your file' : ({my: 'Daily market data', td: 'Twelve Data', hl: 'Perpetual, Hyperliquid', okx: 'Perpetual, OKX', kr: 'Kraken', krx: 'Tokenized share, Kraken', binance: 'Binance'})[kind(id)];
  return {setMine, mineName, mineList, bars, list, search, kind, label, from, ms, norm, BI};
})();
