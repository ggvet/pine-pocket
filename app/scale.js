// Appearance and the price scale.
/* ---------- appearance ---------- */
$('lookb').onclick = () => {
  const pick = (key, opts) => { const c = el('div', {className: 'chips wrap'}); const fill = () => c.replaceChildren(...opts.map(([k, t]) => { const b = btn(t, () => { look[key] = k; wear(); retheme(); fill(); }); b.setAttribute('aria-pressed', look[key] === k); return b; })); fill(); return c; };
  sheet('Appearance', lab('Theme', pick('theme', [['dark', 'Dark'], ['light', 'Light'], ['system', 'Like the phone']])), lab('Rising and falling', pick('candles', [['green', 'Green and red'], ['blue', 'Blue and orange']])), lab('Heat behind the candles', pick('heat', [[true, 'On'], [false, 'Off']])), el('p', {className: 's', textContent: 'Heat compares the range of each candle with the middle range of the 100 before it. The three shades start at 1.5, 2.5 and 4 times. It shows how large a move was, not where price goes next.'}));
};

/* ---------- price scale: automatic, locked ratio, logarithmic ---------- */
const PS = () => chart.priceScale('right'); let ratio = null, lastBs = 0;
function applyScale() { PS().applyOptions({mode: S.scale.log ? 1 : 0}); PS().setAutoScale ? PS().setAutoScale(S.scale.auto !== false) : PS().applyOptions({autoScale: S.scale.auto !== false}); scaleBar(); }
function scaleBar() { const s = S.scale; $('sauto').textContent = s.auto !== false ? 'Auto' : 'Manual'; $('sauto').setAttribute('aria-pressed', s.auto !== false); $('slock').setAttribute('aria-pressed', !!s.lock); $('slog').setAttribute('aria-pressed', !!s.log); }
const readRatio = () => { const r = PS().getVisibleRange?.(); lastBs = D.sp(); ratio = r ? (r.to - r.from) / D.H() * lastBs : null; };
$('scale').addEventListener('click', () => uncross());
/* full screen: only the chart, and without the browser's own bars where the browser allows it */
const isFull = () => document.body.classList.contains('full'), fsEl = () => document.fullscreenElement || document.webkitFullscreenElement;
function setFull(on) {
  document.body.classList.toggle('full', on); const b = $('fulls'); b.setAttribute('aria-pressed', on); b.ariaLabel = on ? 'Exit full screen' : 'Full screen'; b.querySelector('path').setAttribute('d', on ? 'M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5' : 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5');
  const h = document.documentElement; try { const r = on ? !fsEl() && (h.requestFullscreen ? h.requestFullscreen({navigationUI: 'hide'}) : h.webkitRequestFullscreen?.()) : fsEl() && (document.exitFullscreen || document.webkitExitFullscreen).call(document); r?.catch?.(() => {}); } catch {}
  setTimeout(layout, 80);
}
$('fulls').onclick = () => setFull(!isFull());
for (const t of ['fullscreenchange', 'webkitfullscreenchange']) document.addEventListener(t, () => { if (!fsEl() && isFull()) setFull(false); }); // leaving with the phone's Back gesture
addEventListener('keydown', e => { if (e.key === 'Escape' && isFull() && !$('sheet').open) setFull(false); });
setFull(false);
$('sauto').onclick = () => { S.scale.auto = S.scale.auto === false; if (S.scale.auto) S.scale.lock = false; applyScale(); saveS(); toast(S.scale.auto ? 'Automatic: the price scale fits the visible bars, not the indicators' : 'Manual: drag the chart freely, or drag the price scale to stretch the bars'); };
$('slog').onclick = () => { S.scale.log = !S.scale.log; if (S.scale.log) S.scale.lock = false; applyScale(); saveS(); };
$('slock').onclick = () => { const s = S.scale; s.lock = !s.lock; if (s.lock) { s.auto = false; s.log = false; applyScale(); setTimeout(readRatio, 60); toast('Locked: zooming keeps the shape of the bars'); } else scaleBar(); saveS(); };
chart.timeScale().subscribeVisibleLogicalRangeChange(() => { if (!S.scale.lock || !ratio) return; const bs = D.sp(); if (Math.abs(bs / lastBs - 1) < .002) return; const r = PS().getVisibleRange(); if (!r) return; const mid = (r.from + r.to) / 2, half = ratio * D.H() / bs / 2; lastBs = bs; PS().setVisibleRange({from: mid - half, to: mid + half}); });
setInterval(() => { if ($('v-chart').hidden || !bars.length) return; const a = PS().options().autoScale; if (a !== (S.scale.auto !== false)) { S.scale.auto = a; scaleBar(); saveS(); } if (S.scale.lock && Math.abs(D.sp() / lastBs - 1) < .002) readRatio(); }, 400);
