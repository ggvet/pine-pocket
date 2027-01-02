// What the add-on shows on the chart, and its settings.
/* ---------- add-on on the chart: zones and marks it finds, a line of context, and a page for the ticker ---------- */
const OV = new DrawLayer(); let ovNo = 0, ovM = null, ovOpen = false, ovT = null; candles.attachPrimitive(OV);
const ovKey = () => S.symbol + '|' + S.tf;
function ovAsk(now) { clearTimeout(ovT); ovT = setTimeout(() => { if (!aw || !bars.length || !live && Src.kind(S.symbol) !== 'my') return ovSet(null); const B = live && Src.kind(S.symbol) !== 'my' ? bars.slice(0, -1) : bars, a = new Float64Array(B.length * 6); B.forEach((b, i) => { a[i * 6] = b.openTime; a[i * 6 + 1] = b.open; a[i * 6 + 2] = b.high; a[i * 6 + 3] = b.low; a[i * 6 + 4] = b.close; a[i * 6 + 5] = b.volume || 0; }); awSend({op: 'chart', no: ++ovNo, id: S.symbol, tf: S.tf, cat: catOf(S.symbol), a}); }, now ? 0 : 400); }
function ovSet(m) {
  if (m && (m.no !== ovNo || m.id + '|' + m.tf !== ovKey())) return; ovM = m; $('rib').hidden = !m?.ribbon?.length;
  if (m) { $('rib').replaceChildren(el('b', {textContent: 'Details'}), ...m.ribbon.map(r => el('span', {className: r.tone ? 't-' + r.tone : '', textContent: r.text}))); $('rib').insertAdjacentHTML('beforeend', '<svg viewBox="0 0 24 24"><path d="M6 15l6-6 6 6"/></svg>'); } ovDraw();
  if (m && ovOpen) { ovOpen = false; detailSheet(); }
}
function ovDraw() {
  const m = ovM, none = {bg: [], fills: [], linefills: [], boxes: [], lines: [], polys: [], shapes: [], labels: [], marks: []}; if (!m || S.ov === false || !bars.length) return OV.set(null, bars, tfMs(S.tf));
  OV.bars = bars; OV.step = tfMs(S.tf); const at = t => Math.round(OV.idx(t)), w = Math.max(1, S.tf === 'D' ? 1 : 1);
  OV.set({...none, boxes: m.zones.map(z => ({left: at(z.from) - .5, right: at(z.to) + .5 * w, top: z.top, bottom: z.bottom, bgcolor: TONE[z.tone] + (z.tone === 'warm' ? '33' : '1f'), border_color: TONE[z.tone] + (z.tone === 'warm' ? 'cc' : '00'), border_width: z.tone === 'warm' ? 1 : 0})), marks: m.marks.map(k => ({i: at(k.t), up: k.up, t: k.text, c: TONE[k.tone]})), zoneText: m.zones.map(z => ({i: at(z.from), y: z.above ? z.top : z.bottom, up: z.above, t: z.text, c: TONE[z.tone]}))}, bars, tfMs(S.tf));
}
function detailSheet() { if (!aw) return; sheet(Src.label(S.symbol) + ' ' + (TFS.find(t => t[0] === S.tf) || ['', S.tf])[1], el('p', {className: 's', textContent: 'Loading…'})); $('sheet').dataset.kind = 'detail'; awSend({op: 'detail', id: S.symbol, tf: S.tf, cat: catOf(S.symbol)}); }
function drawDetail(m) { if (!$('sheet').open || $('sheet').dataset.kind !== 'detail' || m.id + '|' + m.tf !== ovKey()) return; const y = $('sb').scrollTop, t = btn(S.ov === false ? 'Show patterns on the chart' : 'Hide patterns on the chart', () => { S.ov = S.ov === false; saveS(); ovDraw(); drawDetail(m); }); $('sb').replaceChildren(drawPage(m.page, true), t); $('sb').scrollTop = y; }
$('rib').onclick = detailSheet; $('snew').onclick = () => { if (aNext) apage = aNext; aNext = null; $('snew').hidden = true; $('sgrid').scrollTop = 0; drawScan(); };
$('sset').onclick = () => { if (!aview?.fields.length) return; const got = {}, box = el('div', {className: 'pane'}, ...aview.fields.map(f => { let val = f.value; got[f.key] = () => val; const w = el('div', {className: 'item'}, el('label', {textContent: f.label, htmlFor: 'af-' + f.key}));
    if (f.type === 'many') { const c = el('div', {className: 'chips', id: 'af-' + f.key}), fill = () => c.replaceChildren(...f.opts.map(([k, t]) => { const on = val.includes(k), b = btn(t, () => { val = on ? val.filter(x => x !== k) : [...val, k]; fill(); }); b.setAttribute('aria-pressed', on); return b; })); fill(); w.append(c); }
    else { const i = f.type === 'lines' ? el('textarea', {id: 'af-' + f.key, className: 'ta', value: val.join('\n'), style: 'min-height:170px'}) : el('input', {id: 'af-' + f.key, type: 'number', value: val, min: f.min, max: f.max}); got[f.key] = () => f.type === 'lines' ? i.value.split('\n') : +i.value; w.append(i); } return w; }));
  const save = s => { aset = s; s ? put('kv', s, 'addonset') : tx('kv', 'readwrite', o => o.delete('addonset')); awSend({op: 'set', set: s}); shut(); };
  sheet(addon.title + ' settings', box, el('div', {className: 'row'}, btn('Save', () => save(Object.fromEntries(Object.entries(got).map(([k, g]) => [k, g()]))), 'go'), btn('Use defaults', () => save(null)))); };
