// Helpers, storage on the device, and the state of the app.
const $ = id => document.getElementById(id), LC = LightweightCharts;
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter(k => k !== null && k !== undefined)); return e; };
const VERSION = 28; // the same number as in sw.js and behind the files in index.html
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
