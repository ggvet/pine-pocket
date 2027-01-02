// Tabs, start and updates.
/* ---------- tabs and start ---------- */
const wide = matchMedia('(min-width:1100px)'); let view = 'chart';
const toChart = () => { if (!wide.matches) go('chart'); }; // beside an open panel the chart is already on screen
wide.addEventListener('change', () => go(view));
function go(v) { if (v !== 'chart' && isFull()) setFull(false); if (v !== 'edit') flush(); if (v === 'edit' && !cur) { const s = byId(S.open) || scripts[0]; if (s) return openScript(s.id); v = 'lib'; toast('Create a script first.'); } if (v === 'scan' || v === 'market') { if (atab !== v || (apanel ? (aview?.panels || []).find(t => t.key === apanel)?.tab : 'scan') !== v && !apanel.includes(':')) { apanels[atab] = apanel; if (atab !== v) { apanel = apanels[v] ?? (v === 'market' ? 'now' : ''); apage = null; } atab = v; } } const sec = v === 'market' ? 'scan' : v; for (const k of ['chart', 'scan', 'lib', 'edit']) $('v-' + k).hidden = k !== sec && !(k === 'chart' && wide.matches); view = v; for (const b of document.querySelectorAll('nav [data-v]')) b.setAttribute('aria-selected', b.dataset.v === (v === 'edit' ? 'lib' : v)); if (sec === 'scan') { drawScan(); addonAsk(); } if (v === 'lib') { if (cur && !byId(cur.id)) cur = null; lib(); } }
for (const b of document.querySelectorAll('nav [data-v]')) b.onclick = () => { if (cur && !byId(cur.id)) cur = null; go(b.dataset.v); };
(async () => {
  tfbar(); go('chart'); db = await openDb(); storeOK = !!db;
  if (db) { scripts = await tx('scripts', 'readonly', o => o.getAll()) || []; sets = await tx('data', 'readonly', o => o.getAll()) || []; const s = await kvGet('state'); if (s) S = {...S, ...s}; layouts = await kvGet('layouts') || []; tdKey = await kvGet('tdkey') || ''; gh = await kvGet('github') || null; const y = await kvGet('symbols2'); symbols = y?.l || []; const mk = await kvGet('mine'); if (mk?.b && (mk.repo === gh?.repo || mk.repo === SITE)) { useMine(mk.b); mineAt = mk.at; } else symbols = withMine(symbols); if (!y || Date.now() - y.at > 432e5) setTimeout(loadSymbols, symbols.length ? 4000 : 0); navigator.storage?.persist?.().catch(() => {}); }
  const first = !scripts.length && !(db && await tx('kv', 'readonly', o => o.get('seeded')));
  if (first) { [...STARTERS].reverse().forEach(s => make(s.name, s.code)); S.layers = scripts.slice(0, 2).map(s => ({id: uid(), sid: s.id, inputs: {}, on: true})); put('kv', 1, 'seeded'); }
  S.layers = S.layers.filter(l => byId(l.sid)).map(l => ({...l, busy: false, err: null})); if (!storeOK) toast('This browser blocks storage, so scripts will not be kept. Back them up before closing.');
  if (!db) loadSymbols(); S.scale ||= {}; if (!mineRaw) await Promise.race([loadMine(true), pause(6000)]); else setTimeout(loadMine, 1500); aset = await kvGet('addonset') || null; const ad = await kvGet('addon'); if (ad?.code && (ad.repo === gh?.repo || ad.repo === SITE)) { addon = ad; addonStart(); } setTimeout(() => loadAddon(true), addon ? 2500 : 300); await load(); fromLink();
})();
if ('serviceWorker' in navigator && location.protocol === 'https:' && !window.claude) { const had = navigator.serviceWorker.controller; navigator.serviceWorker.register('sw.js', {updateViaCache: 'none'}).then(r => document.addEventListener('visibilitychange', () => document.hidden || r.update().catch(() => {}))).catch(() => {});
  // A new version starts by itself, but never while something is being typed, drawn or read in a panel.
  let ready = false; const swap = () => { if (ready && !D.tool && !D.grab && !$('sheet').open && !isFull() && $('v-edit').hidden) { ready = false; flush(); setTimeout(() => location.reload(), 300); } };
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (had) { ready = true; swap(); setInterval(swap, 3000); } }); }
