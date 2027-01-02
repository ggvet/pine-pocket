// Alerts on Telegram while the app is closed. Runs on Cloudflare's free plan, once a minute. The bot's token is a secret named TELEGRAM_TOKEN there and appears nowhere here.
// The files of the daily job are packed in at every deployment, and every push to this repository deploys again, so they stay as fresh as in the app.
import state from '../state/state.json';
import tension from '../state/tension.json';
import ahead from '../state/ahead.json';

const OUT = {'reuters.com': 'Reuters', 'bloomberg.com': 'Bloomberg', 'cnbc.com': 'CNBC', 'apnews.com': 'AP', 'financialtimes.com': 'Financial Times', 'wsj.com': 'Wall Street Journal', 'nytimes.com': 'New York Times', 'theguardian.com': 'The Guardian', 'economist.com': 'The Economist', 'axios.com': 'Axios', 'aljazeera.com': 'Al Jazeera', 'marketwatch.com': 'MarketWatch', 'yahoofinance.com': 'Yahoo Finance', 'politico.com': 'Politico', 'politico.eu': 'Politico Europe', 'semafor.com': 'Semafor', 'asia.nikkei.com': 'Nikkei Asia', 'scmp.com': 'South China Morning Post', 'federalreserve.gov': 'Federal Reserve', 'ecb.europa.eu': 'ECB'};
// What moves with each theme: shown under a headline, so that it can be read against prices at once
const THEMES = [['war', /\b(war|wars|strikes? (on|against|in)|airstrikes?|attacks?|attacked|blasts?|explosions?|missiles?|troops|iran|iranian|tehran|israel|israeli|ukraine|russia|russian|taiwan|nato|ceasefire|drones?|military|houthis?|gaza|hormuz|pentagon|nuclear|embassy)\b/i, ['xyz:CL', 'xyz:GOLD', 'xyz:SP500', 'BTC']], ['oil', /\b(oil|crude|opec|brent|tankers?|vessels?|refinery|natural gas|lng)\b/i, ['xyz:CL', 'xyz:NATGAS', 'xyz:SP500']], ['trade', /\b(tariffs?|trade (war|deal|talks)|export (ban|controls?)|sanctions?)\b/i, ['xyz:SP500', 'xyz:XYZ100', 'xyz:EUR']], ['rates', /\b(fed|federal reserve|ecb|bank of england|bank of japan|rate (cuts?|hikes?|rises?)|interest rates?|treasury yields?|bond yields?|powell|inflation|consumer prices|cpi|unemployment|jobs report|payrolls|recession|gdp)\b/i, ['xyz:SP500', 'xyz:GOLD', 'xyz:EUR', 'BTC']], ['shares', /\b(stocks?|wall street|nasdaq|s&p|earnings|nvidia|openai|chips?|semiconductors?|bankruptcy|default)\b/i, ['xyz:SP500', 'xyz:XYZ100', 'xyz:NVDA']], ['crypto', /\b(bitcoin|btc|ethereum|crypto|stablecoins?|tether|hack(ed)?|binance|coinbase)\b/i, ['BTC', 'ETH', 'SOL']]];
const MARKETS = {BTC: 'Bitcoin', ETH: 'Ether', SOL: 'Solana', 'xyz:SP500': 'S&P 500', 'xyz:XYZ100': 'Nasdaq 100', 'xyz:GOLD': 'Gold', 'xyz:SILVER': 'Silver', 'xyz:COPPER': 'Copper', 'xyz:CL': 'US oil', 'xyz:NATGAS': 'Natural gas', 'xyz:EUR': 'Euro', 'xyz:JPY': 'Dollar in yen', 'xyz:NVDA': 'Nvidia', 'xyz:TSLA': 'Tesla'};
const WHY = {fed: 'Sets the price of dollars for every market.', jobs: 'The first broad look at the US economy each month.', cpi: 'Decides how free the Fed is to change rates.', pce: "The measure behind the Fed's 2% goal.", gdp: 'Confirms or corrects the picture of the last quarter.', ecb: 'Sets the price of euros.', boe: 'Sets the price of pounds.'};
const NEW = {chat: null, owner: null, offset: 0, set: {news: 'major', moves: true, morning: true, events: true, night: true}, until: 0, seen: [], rows: [], sent: [], px: [], use: {}, hit: {}, dims: null, told: [], morning: '', queue: [], start: 0};
const esc = t => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'), tidy = t => String(t || '').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const theme = t => THEMES.find(x => x[1].test(t)), key = t => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '').slice(0, 60), plus = x => (x > 0 ? '+' : x < 0 ? '−' : '') + Math.abs(x).toFixed(1) + '%';
const STOP = new Set('the a an of in on at to for and or is are was were as by with from after over into its it his her their that this will be has have says say said not but new how why what who amid than more up down out about could may us u s live report reports year day first statement state media'.split(' ')), words = t => new Set(t.toLowerCase().replace(/[’']s\b/g, '').replace(/[^a-z0-9$% ]+/g, ' ').split(/\s+/).filter(w => w.length > 1 && !STOP.has(w)).map(w => w.length > 5 ? w.replace(/(ing|ed|es|s|ian|i)$/, '') : w.replace(/s$/, '')));
const same = (a, b) => { let n = 0; for (const w of a) if (b.has(w)) n++; return n >= 3 && n / Math.min(a.size, b.size) >= .4; };
const rome = t => { const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {timeZone: 'Europe/Rome', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'}).formatToParts(t).map(x => [x.type, x.value])); return {day: `${p.year}-${p.month}-${p.day}`, h: +p.hour, hm: `${p.hour}:${p.minute}`}; };
const json = async (u, o = {}) => { const r = await fetch(u, {...o, signal: AbortSignal.timeout(12000)}); if (!r.ok) throw new Error(r.status); return r.json(); }, hl = b => json('https://api.hyperliquid.xyz/info', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(b)});

export class Watch {
  constructor(ctx, env) { this.ctx = ctx; this.env = env; this.busy = 0; }
  async fetch() { if (this.busy && Date.now() - this.busy < 50000) return new Response('busy'); this.busy = Date.now(); try { await this.tick(Date.now()); } catch (e) { console.error(String(e?.message || e).replaceAll(this.env.TELEGRAM_TOKEN || '\0', 'TOKEN')); } finally { this.busy = 0; } return new Response('ok'); }
  async tg(method, body) { const r = await fetch(`https://api.telegram.org/bot${this.env.TELEGRAM_TOKEN.trim()}/${method}`, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body), signal: AbortSignal.timeout(12000)}), j = await r.json().catch(() => ({})); return {ok: !!j.ok, code: r.status, result: j.result, text: j.description}; }
  say(text, extra = {}) { this.S.queue.push({text: text.slice(0, 3900), ...extra}); }
  async flush(now) {
    const S = this.S, h = rome(now).h, quiet = S.set.night && (h >= 23 || h < 7);
    for (let n = 0; S.queue.length && S.chat && n < 5; n++) { const {text, loud, ...x} = S.queue[0], r = await this.tg('sendMessage', {chat_id: S.chat, text, parse_mode: 'HTML', link_preview_options: {is_disabled: true}, disable_notification: quiet && !loud, ...x}).catch(() => ({code: 0})); if (r.ok || r.code === 400) S.queue.shift(); else if (r.code === 403) { S.chat = null; S.queue = []; } else { console.error('Telegram did not accept a message', r.code, r.text || ''); break; } }
    if (S.queue.length > 20) S.queue = S.queue.slice(-20);
  }
  async tick(now) {
    if (!this.env.TELEGRAM_TOKEN) return console.error('No token'); const S = this.S = {...structuredClone(NEW), ...(await this.ctx.storage.get('S') || {})};
    await this.listen(now).catch(e => console.error('Telegram', e.message)); await this.ctx.storage.put('S', S); console.log(S.chat ? 'connected' : 'nobody has written /start yet', S.queue.length, 'to send'); if (!S.chat) return; if (S.queue.length) { await this.flush(now); await this.ctx.storage.put('S', S); }
    const quiet = now < S.until; await Promise.allSettled([this.prices(now), this.gather(now)]);
    if (!quiet) { this.moves(now); this.news(now); this.calendar(now); } this.changes(now, quiet);
    await this.ctx.storage.put('S', S); await this.flush(now); await this.ctx.storage.put('S', S); console.log(S.rows.length, 'headlines,', Object.keys(S.px.at(-1)?.[1] || {}).length, 'prices,', S.queue.length, 'unsent');
  }
  // ---- messages from the owner. The first private chat that writes /start owns the bot, everyone else is ignored.
  async listen(now) {
    const S = this.S, r = await this.tg('getUpdates', {offset: S.offset, timeout: 0, allowed_updates: ['message', 'callback_query']}); if (!r.ok) throw new Error(`${r.code} ${r.text || ''}`);
    for (const u of r.result) { S.offset = u.update_id + 1; const q = u.callback_query, m = q ? q.message : u.message, t = String(u.message?.text || '').trim().toLowerCase(); if (!m?.chat || m.chat.type !== 'private') continue;
      if (S.owner && m.chat.id !== S.owner) continue;
      if (!S.chat && /^\/start\b/.test(t)) { S.chat = S.owner = m.chat.id; S.start = now; await this.tg('setMyCommands', {commands: [['now', 'State of the markets'], ['next', 'What is scheduled'], ['settings', 'Choose the alerts'], ['mute', 'Pause, for example /mute 3'], ['stop', 'Disconnect']].map(([command, description]) => ({command, description}))}); this.say('Connected. This bot now answers only you.\n\nYou will get large news, unusual price moves, a reminder before important releases and a short note at 08:00. Between 23:00 and 07:00 messages arrive without sound.', {reply_markup: this.keys(), loud: true}); continue; }
      if (m.chat.id !== S.chat) continue;
      if (q) { const [k, v] = String(q.data).split(':'); if (k === 'news') S.set.news = {off: 'major', major: 'more', more: 'off'}[S.set.news]; else if (k in S.set && k !== 'news') S.set[k] = !S.set[k]; await this.tg('answerCallbackQuery', {callback_query_id: q.id}); await this.tg('editMessageReplyMarkup', {chat_id: S.chat, message_id: m.message_id, reply_markup: this.keys()}); continue; }
      if (/^\/now\b/.test(t)) this.say(this.overview(now), {loud: true}); else if (/^\/next\b/.test(t)) this.say(this.schedule(now, 21) || 'Nothing in the next three weeks.', {loud: true}); else if (/^\/(settings|start)\b/.test(t)) this.say('Tap to change.', {reply_markup: this.keys(), loud: true});
      else if (/^\/mute\b/.test(t)) { const h = Math.min(168, Math.max(1, +t.split(/\s+/)[1] || 8)); S.until = now + h * 36e5; this.say(`Paused for ${h} ${h === 1 ? 'hour' : 'hours'}. /settings or /unmute ends it.`, {loud: true}); } else if (/^\/unmute\b/.test(t)) { S.until = 0; this.say('Alerts are on again.', {loud: true}); }
      else if (/^\/stop\b/.test(t)) { await this.tg('sendMessage', {chat_id: S.chat, text: 'Disconnected. /start connects again.'}); const {offset, owner} = S; Object.assign(S, structuredClone(NEW), {offset, owner}); } }
  }
  keys() { const s = this.S.set, on = x => x ? 'on' : 'off'; return {inline_keyboard: [[['News: ' + {off: 'off', major: 'only the largest', more: 'more'}[s.news], 'news']], [['Price moves: ' + on(s.moves), 'moves'], ['Reminders: ' + on(s.events), 'events']], [['08:00 note: ' + on(s.morning), 'morning'], ['Silent at night: ' + on(s.night), 'night']]].map(r => r.map(([text, callback_data]) => ({text, callback_data})))}; }
  // ---- prices once a minute for a day, and the usual size of a day for each market
  async prices(now) {
    const S = this.S, [a, b] = await Promise.allSettled([hl({type: 'allMids'}), hl({type: 'allMids', dex: 'xyz'})]), M = {...(a.value || {}), ...(b.value || {})}, p = {}; for (const k in MARKETS) if (+M[k] > 0) p[k] = +M[k]; if (Object.keys(p).length) S.px.push([now, p]);
    S.px = S.px.filter(([t], i, L) => now - t < 36e5 * 1.1 || now - t < 9e7 && (i === 0 || Math.floor(t / 9e5) !== Math.floor(L[i - 1][0] / 9e5))); // every minute for an hour, every quarter of an hour for a day
    const old = Object.keys(MARKETS).filter(k => !(now - (S.use[k]?.at || 0) < 864e5)).slice(0, 4); await Promise.allSettled(old.map(async k => { const B = await hl({type: 'candleSnapshot', req: {coin: k, interval: '1d', startTime: now - 70 * 864e5, endTime: now}}), m = B.slice(1).map((c, i) => Math.abs(Math.log(c.c / B[i].c))).filter(Number.isFinite).sort((x, y) => x - y); if (m.length >= 20) S.use[k] = {at: now, v: m[m.length >> 1]}; }));
  }
  since(k, min, now) { const L = this.S.px, last = L[L.length - 1]; if (!last || now - last[0] > 3e5 || !last[1][k]) return null; let best = null; for (const x of L) if (x[1][k] && Math.abs(now - x[0] - min * 6e4) < min * 6e4 * .2 + 6e4 && (!best || Math.abs(now - x[0] - min * 6e4) < Math.abs(now - best[0] - min * 6e4))) best = x; return best ? (last[1][k] / best[1][k] - 1) * 100 : null; }
  moves(now) {
    const S = this.S; if (!S.set.moves) return; const out = [];
    for (const k in MARKETS) { const u = S.use[k]?.v * 100; if (!(u > 0)) continue; for (const [min, lim, w] of [[15, 1, '15 minutes'], [60, 1.5, 'an hour'], [1440, 4, '24 hours']]) { const m = this.since(k, min, now); if (m === null || Math.abs(m) < lim * u || Math.abs(m) < .4) continue; const h = S.hit[k]; if (h && now - h.t < 6 * 36e5 && Math.sign(h.m) === Math.sign(m) && Math.abs(m) < Math.abs(h.m) + u) break; S.hit[k] = {t: now, m}; out.push(`<b>${esc(MARKETS[k])} ${plus(m)}</b> in ${w}, ${(Math.abs(m) / u).toFixed(1)} times its usual whole day`); break; } }
    if (!out.length) return; const head = S.rows.filter(r => now / 1000 - r.at < 7200 && theme(r.t)).sort((a, b) => b.imp - a.imp || b.at - a.at)[0]; this.say(out.slice(0, 6).join('\n') + (head ? `\n\nLargest headline of the last two hours: ${esc(head.t)} (${esc(head.src)})` : ''));
  }
  // ---- news
  async gather(now) {
    const S = this.S; if (S.set.news === 'off') return; const R = await Promise.allSettled([json('https://news.treeofalpha.com/api/news?limit=60').then(L => L.map(x => { const t = tidy(x.en || x.title).replace(/https?:\/\/\S+/g, '').trim(), n = String(x.sourceName || x.source || 'Wire'), i = +x.importance || 0, two = +x.importanceScale === 2; return {t, src: /terminal/i.test(n) ? 'Terminal wire' : n === 'Twitter' ? 'X' : n, url: x.url, at: +x.time / 1000, imp: two ? i >= 8 ? 9 : i >= 6 ? 8 : 0 : i}; })),
      ...Object.entries(OUT).map(([h, src]) => json(`https://public.api.bsky.app/xrpc/app.bsky.feed.getAuthorFeed?actor=${h}&limit=10&filter=posts_no_replies`).then(j => j.feed.filter(f => !f.reason).map(f => { const r = f.post.record, e = r.embed?.external, x = tidy(String(r.text || '').replace(/https?:\/\/\S+/g, '')); return {t: e?.title?.length > 20 ? tidy(e.title) : x, src, url: e?.uri || `https://bsky.app/profile/${h}/post/${f.post.uri.split('/').pop()}`, at: Date.parse(r.createdAt) / 1000, imp: /\bbreaking\b/i.test(x) ? 9 : 0}; })))]);
    const seen = new Set(S.seen), first = !S.seen.length; for (const r of R.flatMap(x => x.value || [])) { if (!(r.t?.length > 15) || !(r.at > 0)) continue; r.t = r.t.slice(0, 260); r.at = Math.min(r.at, now / 1000); const k = r.src + key(r.t); if (seen.has(k)) continue; seen.add(k); if (now / 1000 - r.at < 10800) S.rows.push({...r, old: first, url: /^https:\/\//.test(r.url || '') ? r.url : ''}); }
    S.seen = [...seen].slice(-2500); S.rows = S.rows.filter(r => now / 1000 - r.at < 10800).slice(-500);
  }
  news(now) {
    const S = this.S, more = S.set.news === 'more'; if (S.set.news === 'off') return; S.sent = S.sent.filter(x => now - x.t < 432e5); let room = (more ? 10 : 4) - S.sent.filter(x => now - x.t < 36e5).length; if (room <= 0) return;
    const R = S.rows.filter(r => theme(r.t)).map(r => ({...r, w: words(r.t)})), told = S.sent.map(x => new Set(x.w)), pick = [];
    for (const r of R.filter(r => !r.old && now / 1000 - r.at < 2400).sort((a, b) => b.imp - a.imp || a.at - b.at)) { const by = new Set(R.filter(x => same(r.w, x.w)).map(x => x.src)); if (!(r.imp >= (more ? 8.4 : 9) || by.size >= (more ? 3 : 4))) continue; if (told.some(w => same(w, r.w))) continue; told.push(r.w); pick.push({...r, by}); if (pick.length >= Math.min(3, room)) break; }
    if (!pick.length) return; for (const r of pick) S.sent.push({t: now, w: [...r.w]}); const ids = [...new Set(pick.flatMap(r => theme(r.t)[2]))].slice(0, 4), px = ids.map(k => [MARKETS[k], this.since(k, 60, now)]).filter(x => x[1] !== null).map(([n, m]) => `${esc(n)} ${plus(m)}`);
    this.say(pick.map(r => `<b>${r.url ? `<a href="${esc(r.url).replace(/"/g, '&quot;')}">${esc(r.t)}</a>` : esc(r.t)}</b>\n${esc([r.src, ...[...r.by].filter(x => x !== r.src)].slice(0, 4).join(', '))}, ${rome(r.at * 1000).hm}`).join('\n\n') + (px.length ? `\n\nLast hour: ${px.join(', ')}` : ''));
  }
  // ---- calendar, morning note, changes of state
  schedule(now, days) { return ahead.events.filter(e => e.at * 1000 > now && e.at * 1000 < now + days * 864e5).map(e => { const t = rome(e.at * 1000); return `<b>${esc(e.name)}</b>, ${new Date(e.at * 1000).toLocaleDateString('en-GB', {timeZone: 'Europe/Rome', weekday: 'short', day: 'numeric', month: 'short'})} ${t.hm}`; }).join('\n'); }
  overview(now) {
    const D = [...state.dims, tension.dim], odd = D.filter(d => d.heat > 1).sort((a, b) => b.heat - a.heat), S = this.S, px = Object.keys(MARKETS).map(k => [k, this.since(k, 1440, now), S.use[k]?.v * 100]).filter(x => x[1] !== null && x[2] > 0 && Math.abs(x[1]) >= 2 * x[2]).sort((a, b) => Math.abs(b[1] / b[2]) - Math.abs(a[1] / a[2])).slice(0, 5), sea = (tension.dim.straits || []).filter(s => s.tone === 'fall');
    return (odd.length ? `<b>Not in their usual state</b>\n${odd.map(d => `${esc(d.name)}: ${esc(d.state.toLowerCase())}`).join('\n')}` : 'Everything is in its usual state.') + (sea.length ? `\n\n<b>Ships</b>\n${sea.map(s => `${esc(s.name)}: ${esc(s.value)}, ${esc(s.tag)}`).join('\n')}` : '') + (px.length ? `\n\n<b>Unusual moves in 24 hours</b>\n${px.map(([k, m, u]) => `${esc(MARKETS[k])} ${plus(m)}, ${(Math.abs(m) / u).toFixed(1)} times usual`).join('\n')}` : '') + `\n\nStates of ${rome(Date.parse(state.updated)).day}.`;
  }
  calendar(now) {
    const S = this.S, r = rome(now); S.told = S.told.slice(-30);
    if (S.set.events) for (const e of ahead.events) { const k = e.key + e.at, m = (e.at * 1000 - now) / 6e4; if (m > 0 && m <= 30 && !S.told.includes(k)) { S.told.push(k); this.say(`<b>${esc(e.name)} in ${Math.max(1, Math.round(m))} minutes</b>, ${rome(e.at * 1000).hm}\n${esc(WHY[e.key] || '')}`, {loud: true}); } }
    if (S.set.morning && r.h === 8 && S.morning !== r.day && now - S.start > 36e5) { S.morning = r.day; const s = this.schedule(now, 1.5); this.say(`<b>Good morning</b>\n\n${this.overview(now)}${s ? `\n\n<b>Coming up</b>\n${s}` : ''}`); }
  }
  changes(now, quiet) {
    const S = this.S, D = Object.fromEntries([...state.dims, tension.dim].map(d => [d.key, [d.state, d.heat]])); const was = S.dims; S.dims = D; if (!was || quiet) return;
    const L = [...state.dims, tension.dim].filter(d => was[d.key] && was[d.key][0] !== d.state && (d.heat > 1 || was[d.key][1] > 1)); if (L.length) this.say(`<b>Changed</b>\n${L.map(d => `${esc(d.name)}: ${esc(was[d.key][0].toLowerCase())} → <b>${esc(d.state.toLowerCase())}</b>`).join('\n')}`);
  }
}
const poke = env => env.WATCH.get(env.WATCH.idFromName('one')).fetch('https://watch/tick');
export default {scheduled: (e, env, ctx) => ctx.waitUntil(poke(env)), fetch: () => new Response('Nothing here.', {status: 404})};
