// Drawing tools.
/* ---------- drawings ---------- */
const kvGet = k => tx('kv', 'readonly', o => o.get(k)).catch(() => undefined);
const D = new Drawings({price: v => { const d = decimals(info.tick); return v.toLocaleString(undefined, {minimumFractionDigits: d, maximumFractionDigits: d}); }, changed: () => put('kv', D.list, 'draw:' + D.symbol), state: () => drawBar(), edit: d => drawSheet(d)});
candles.attachPrimitive(D); D.bind($('chart'));
const nameOfTool = t => TOOLS.find(x => x[0] === t)[1], svg = p => { const e = el('span'); e.innerHTML = `<svg viewBox="0 0 24 24"><path d="${p}"/></svg>`; return e.firstChild; };
function drawBar() {
  try { chart.clearCrosshairPosition(); hover = null; if (bars.length) values(); } catch {}
  const b = $('dbar'), d = D.sel; b.hidden = !(D.tool || d);
  if (D.tool) b.replaceChildren(el('span', {textContent: D.live ? 'Tap or drag to the second point' : ONE.includes(D.tool) ? 'Tap the chart: ' + nameOfTool(D.tool).toLowerCase() : D.tool === 'brush' ? 'Draw with your finger' : 'Drag on the chart: ' + nameOfTool(D.tool).toLowerCase()}), btn(D.keep ? 'Done' : 'Cancel', () => D.setTool(null)));
  else if (d) b.replaceChildren(btn('Settings', () => drawSheet(d), 'go'), btn('Done', () => D.pick(null)), btn('Delete', () => D.remove(d), 'bad'), btn('Undo', () => D.back()), btn(d.lock ? 'Unlock' : 'Lock', () => { D.snap(); d.lock = !d.lock; D.saved(); }), btn('Copy', () => D.copy(d)));
}
$('drawb').onclick = () => {
  const n = D.list.length, tog = (t, k, f) => lab(t, tick('dr-' + k, D[k], x => { D[k] = x; f?.(); }), true);
  sheet('Draw', el('div', {className: 'tools'}, ...TOOLS.map(([t, name, p]) => { const b = el('button', {}, svg(p), name); b.onclick = () => { shut(); D.setTool(t); }; return b; })),
    el('div', {className: 'g'}, btn('Undo', () => D.back()), btn('Redo', () => D.again())), tog('Magnet: snap to open, high, low and close', 'magnet'), tog('Keep the tool active after drawing', 'keep'), tog('Hide all drawings', 'hidden', () => D.req()),
    ...(n ? [btn(`List of drawings (${n})`, objects), btn('Delete all drawings', () => { D.snap(); D.list = []; D.sel = null; D.saved(); shut(); toast('Deleted. Draw > Undo brings them back.'); }, 'bad')] : []), el('small', {textContent: 'Drawings save by themselves for each symbol. To move or change one, tap it on the chart.'}));
};
function objects() { sheet('Drawings on ' + Src.label(S.symbol), ...D.list.map(d => { const a = el('button', {}, el('b', {textContent: nameOfTool(d.type) + (d.text ? ': ' + d.text.slice(0, 30) : '')}), el('small', {textContent: D.host.price(d.pts[0].p) + ', ' + new Date(d.pts[0].t).toLocaleDateString()})); a.onclick = () => { shut(); D.pick(d); const i = D.idx(d.pts[0].t); chart.timeScale().setVisibleLogicalRange({from: i - 25, to: i + 45}); }; return el('div', {className: 'li'}, a, btn(d.hide ? 'Show' : 'Hide', () => { d.hide = !d.hide; D.saved(); objects(); }), btn('Delete', () => { D.remove(d); D.list.length ? objects() : shut(); }, 'bad')); })); }
function drawSheet(d) {
  D.snap(); const set = (k, v) => { d[k] = v; if (['color', 'w', 'dash', 'op'].includes(k)) D.last[k] = v; D.req(); D.host.changed(); }, k = d.type, out = [], pos = k === 'long' || k === 'short';
  if (k === 'text') { const t = el('textarea', {id: 'dt', className: 'ta', value: d.text}); t.oninput = () => set('text', t.value); out.push(lab('Text', t), lab('Size', choice('dz', [12, 14, 16, 20, 26, 34].map(x => [x, x + ' px']), d.size || 16, x => set('size', +x)))); setTimeout(() => { t.focus(); t.select(); }, 60); }
  if (!pos && k !== 'measure') { const c = el('input', {type: 'color', id: 'dc', value: d.color.slice(0, 7)}); c.oninput = () => set('color', c.value); out.push(lab('Colour', c)); }
  if (!pos && !['text', 'measure'].includes(k)) out.push(el('div', {className: 'g'}, lab('Thickness', choice('dw', [1, 2, 3, 4, 6].map(x => [x, x + ' px']), d.w, x => set('w', +x))), lab('Line', choice('dd', [['solid', 'Solid'], ['dashed', 'Dashed'], ['dotted', 'Dotted']], d.dash, x => set('dash', x)))));
  if (['rect', 'channel', 'fib'].includes(k)) { const r = el('input', {type: 'range', id: 'do', min: 0, max: 60, value: d.op}); r.oninput = () => set('op', +r.value); out.push(lab('Fill strength', r)); }
  if (['trend', 'ray', 'ext', 'arrow', 'hline', 'hray', 'vline', 'rect', 'channel', 'fib'].includes(k)) { const t = el('input', {id: 'dn', value: d.text || '', placeholder: 'Optional'}); t.oninput = () => set('text', t.value); out.push(lab('Label', t)); }
  if (k !== 'brush' && k !== 'vline') d.pts.forEach((q, i) => { const e = el('input', {type: 'number', id: 'dp' + i, inputMode: 'decimal', step: 'any', value: +q.p.toFixed(decimals(info.tick))}); e.onchange = () => { if (e.value !== '' && Number.isFinite(+e.value)) { q.p = +e.value; set('pts', d.pts); } }; out.push(lab(pos ? ['Entry price', 'Target price', 'Stop price'][i] : d.pts.length > 1 ? `Price at point ${i + 1}` : 'Price', e)); });
  sheet(nameOfTool(k), ...out, el('div', {className: 'g'}, btn('Delete', () => { shut(); D.remove(d); }, 'bad'), btn('Done', shut, 'go')));
}
