// Runs every script on the chart, again at each new price.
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
