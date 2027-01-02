// Runs Pine scripts in a worker and stops them when they take too long.
/* ---------- engine ---------- */
let mineRaw = null, wk = null, wurl = null, jobs = new Map(), jn = 0, chain = Promise.resolve();
async function worker() {
  if (wk) return wk;
  if (!wurl) { const t = await Promise.all(['vendor/pinets.js', 'data.js', 'worker.js'].map(async u => { const r = await fetch(u + '?v=' + VERSION); if (!r.ok) throw new Error('The Pine engine did not load. Check your connection and reopen the app.'); return r.text(); })); wurl = URL.createObjectURL(new Blob(['var window=self;\n', t[0], '\n', t[1], '\n', t[2]], {type: 'text/javascript'})); }
  wk = new Worker(wurl); if (mineRaw) wk.postMessage({op: 'mine', data: mineRaw});
  wk.onmessage = ({data}) => { const j = jobs.get(data.id); if (!j) return; jobs.delete(data.id); clearTimeout(j.t); data.err ? j.no(new Error(data.err)) : j.ok(data.ok); };
  wk.onerror = e => { const x = [...jobs.values()]; jobs.clear(); wk = null; x.forEach(j => { clearTimeout(j.t); j.no(new Error(e.message || 'The Pine engine stopped.')); }); };
  return wk;
}
const call = m => { const p = chain.then(async () => { const w = await worker(); return new Promise((ok, no) => { const id = ++jn, t = setTimeout(() => { jobs.delete(id); w.terminate(); wk = null; no(new Error('Stopped after 30 seconds. The script may be too heavy or stuck in a loop.')); }, 30000); jobs.set(id, {ok, no, t, at: Date.now()}); w.postMessage({...m, id}); }); }); chain = p.catch(() => {}); return p; };

// Leaving a chart stops a long calculation for it, so the next chart does not wait.
const stopOld = () => { const x = [...jobs.values()]; if (!wk || !x.some(j => Date.now() - j.at > 800)) return; jobs.clear(); wk.terminate(); wk = null; x.forEach(j => { clearTimeout(j.t); j.no(new Error('Stopped')); }); };
