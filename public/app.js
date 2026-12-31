import { render } from './vendor/preact.js';
import { html, useState, useEffect, useRef, useLayoutEffect, api, ms, iso, add, dayName, longDay, monthName, dated, times, plural, hrs, until, setServerNow, serverNow, stamp, Icon, Btn, Seg, Loading, Sheet, Toast, say, streamUrl, useData, useMedia, useTheme, secret, newSecret, go } from './lib.js';
import { Chip, Shake, DutySheet, PostSheet, typeName, partner } from './duty.js';
import { Admin } from './admin.js';

const parse = () => { const [p, q] = (location.hash.slice(2) || 'calendar').split('?'); return { page: p || 'calendar', q: new URLSearchParams(q || '') }; };

function App() {
  const [boot, setBoot] = useState(null), [fatal, setFatal] = useState(null), [v, setV] = useState(0), [route, setRoute] = useState(parse()), [sheet, setSheet] = useState(null), [ring, setRing] = useState(0), timer = useRef();
  const load = async () => { try { const b = await api('GET', '/me'); setServerNow(b.now); setBoot(b); setFatal(null); setV((x) => x + 1); } catch (e) { setFatal(e); } };
  const refresh = () => { clearTimeout(timer.current); timer.current = setTimeout(load, 60); };
  useEffect(() => { load(); const f = () => { setRoute(parse()); scrollTo(0, 0); }, w = () => document.visibilityState === 'visible' && refresh(); addEventListener('hashchange', f); document.addEventListener('visibilitychange', w); return () => { removeEventListener('hashchange', f); document.removeEventListener('visibilitychange', w); }; }, []);
  const uid = boot?.me?.id;
  useEffect(() => {
    if (!uid) return; const es = new EventSource(streamUrl);
    es.addEventListener('sync', refresh); es.onopen = refresh;
    es.addEventListener('note', (e) => { const n = JSON.parse(e.data); refresh(); if (n.priority !== 'low') { say(n.title, n.body, false); setRing((x) => x + 1); } });
    return () => es.close();
  }, [uid]);
  const dutyId = route.q.get('duty');
  useEffect(() => { if (dutyId && boot?.me?.member === 'active') api('GET', '/duties/' + dutyId).then((d) => setSheet({ duty: d }), (e) => say(e.message, '', false)); }, [dutyId, uid]);
  if (!boot) return fatal ? html`<div class="gate"><div><h1>ShiftLedger</h1><p>${fatal.message}</p><${Btn} run=${load}>Try again<//></div></div>` : null;
  const demo = boot.demo && html`<${DemoBar} boot=${boot} load=${load} />`;
  if (route.page === 'reset') return html`${demo}<${Reset} boot=${boot} token=${route.q.get('token')} load=${load} /><${Toast} />`;
  if (boot.me?.member !== 'active') return html`${demo}<${Gate} boot=${boot} load=${load} /><${Toast} />`;
  const isAdmin = boot.me.role === 'admin', openDuty = (duty) => setSheet({ duty }), post = (type, date) => setSheet({ post: { type, date } });
  const pages = { calendar: Calendar, mine: Mine, ledger: Ledger, profile: Profile, ...(isAdmin && { admin: Admin }) }, page = pages[route.page] ? route.page : 'calendar', Page = pages[page];
  const tabs = [['calendar', 'Calendar', 'cal'], ['mine', 'My duties', 'duties', boot.todo], ['ledger', 'Account', 'ledger', boot.asks], ['profile', 'Profile', 'me'], ...(isAdmin ? [['admin', 'Admin', 'admin', boot.joins]] : [])];
  const closeSheet = () => { setSheet(null); if (dutyId) history.replaceState(null, '', '#/calendar'); };
  return html`${demo}
    <header class="top"><div class="brand grow"><b>ShiftLedger</b><span class="small soft">${boot.institution.name}</span></div>
      <${Tabs} tabs=${tabs} page=${page} />
      <${ThemeBtn} />${boot.alerts && html`<button key=${ring} class=${`icon ${ring ? 'ring' : ''}`} type="button" aria-label=${`Notifications, ${boot.unread} unread`} onClick=${() => setSheet({ bell: true })}><${Icon} n="bell" />${boot.unread > 0 && html`<span class="count" key=${boot.unread}>${Math.min(boot.unread, 99)}</span>`}</button>`}</header>
    <${Page} key=${page + uid} ...${{ boot, v, refresh, openDuty, post, q: route.q }} />
    ${sheet?.duty && html`<${DutySheet} key=${sheet.duty.id} duty=${sheet.duty} boot=${boot} refresh=${refresh} onClose=${closeSheet} />`}
    ${sheet?.post && html`<${PostSheet} start=${sheet.post} boot=${boot} refresh=${refresh} openDuty=${openDuty} onClose=${() => setSheet((s) => (s?.post ? null : s))} />`}
    ${sheet?.bell && html`<${Bell} boot=${boot} v=${v} refresh=${refresh} onClose=${() => setSheet(null)} />`}<${Toast} />`;
}

function ThemeBtn() { const t = useTheme(), dark = t.dark; return html`<button class="icon theme" type="button" aria-label=${dark ? 'Switch to light mode' : 'Switch to dark mode'} onClick=${() => t.set(dark ? 'light' : 'dark')}><${Icon} key=${dark} n=${dark ? 'sun' : 'moon'} /></button>`; }
function Tabs({ tabs, page }) {
  const nav = useRef(), ink = useRef();
  useLayoutEffect(() => { const place = () => { const a = nav.current.querySelector('[aria-current=page]'); if (a) { const phone = innerWidth < 900, w = phone ? 32 : a.offsetWidth - 28; ink.current.style.width = w + 'px'; ink.current.style.transform = `translateX(${a.offsetLeft + (a.offsetWidth - w) / 2}px)`; } }; place(); const o = new ResizeObserver(place); o.observe(nav.current); return () => o.disconnect(); }, [page, tabs.length]);
  return html`<nav class="tabs" ref=${nav} aria-label="Main">${tabs.map(([k, l, i, n]) => html`<a class="tab" key=${k} href=${'#/' + k} aria-current=${page === k ? 'page' : undefined}><${Icon} n=${i} />${l}${n > 0 && html`<span class="count">${n}<span class="sr"> waiting</span></span>`}</a>`)}<i class="ink" ref=${ink}></i></nav>`;
}
function DemoBar({ boot, load }) {
  const skip = (minutes) => async () => { await api('POST', '/demo/skip', { minutes }); const b = await api('GET', '/me'); await load(); say('Demo clock moved', `It’s now ${stamp(b.now, b.institution?.tz)}. Finished duties are now in the account.`); };
  return html`<div class="demo" role="region" aria-label="Demo controls"><label><span>Demo as</span> <select value=${boot.me?.id || ''} onChange=${async (e) => { await api('POST', '/demo/as', { id: Number(e.target.value) }); location.hash = '#/calendar'; load(); }}>${!boot.me && html`<option value="">choose a doctor</option>`}${boot.demo.map((u) => html`<option value=${u.id}>${u.name}${u.role === 'admin' ? ' (admin)' : ''}</option>`)}</select></label>
    <span class="now">Demo clock: ${stamp(boot.now, boot.institution?.tz)}</span><span class="nowrap"><button type="button" aria-label="Move the demo clock 1 hour ahead" onClick=${skip(60)}>Skip 1 hour</button><button type="button" aria-label="Move the demo clock 1 day ahead" onClick=${skip(1440)}>Skip 1 day</button></span></div>`;
}

// ---- Calendar ----
function Calendar({ boot, v, openDuty, post, q }) {
  const today = boot.institution.today, wide = useMedia('(min-width:900px)'), [anchor, setAnchor] = useState(q.get('at') || today), [week, setWeek] = useState(false), [sel, setSel] = useState(null);
  useEffect(() => { if (q.get('at')) setAnchor(q.get('at')); }, [q.get('at')]);
  const monday = (d) => add(d, -((new Date(ms(d)).getUTCDay() + 6) % 7)), first = anchor.slice(0, 8) + '01', thisMonth = !week && first === today.slice(0, 8) + '01', from = monday(week ? anchor : thisMonth ? today : first); // open duties are never in the past, so start at this week
  const lastDay = iso(Date.UTC(+anchor.slice(0, 4), +anchor.slice(5, 7), 0)), to = week ? add(from, 6) : thisMonth ? add(from, 34) : add(monday(lastDay), 6), days = []; for (let d = from; d <= to; d = add(d, 1)) days.push(d);
  const { data, err } = useData(`/calendar?from=${from}&to=${to}`, v), on = (d) => (data || []).filter((x) => x.date === d), out = (d) => !week && !thisMonth && d.slice(0, 7) !== anchor.slice(0, 7);
  const step = (n) => { setSel(null); setAnchor(week ? add(anchor, 7 * n) : iso(Date.UTC(+anchor.slice(0, 4), +anchor.slice(5, 7) - 1 + n, 1))); };
  const title = week ? `${dayName(from)} to ${dayName(to)}` : thisMonth && to.slice(0, 7) !== today.slice(0, 7) ? `${monthName(today).split(' ')[0]} to ${monthName(to)}` : monthName(anchor), past = from <= today, num = (d) => (d.slice(8) === '01' ? dayName(d).split(' ').slice(1).join(' ') : +d.slice(8)), dow = html`<div class="dow" aria-hidden="true">${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((x) => html`<span>${x}</span>`)}</div>`;
  const head = html`<div class="head"><h1 aria-live="polite">${title}</h1><div class="row"><button class="icon" type="button" aria-label=${week ? 'Previous week' : 'Previous month'} disabled=${past} onClick=${() => step(-1)}><${Icon} n="left" /></button><button class="btn quiet" type="button" onClick=${() => { setAnchor(today); setSel(null); }}>Today</button><button class="icon" type="button" aria-label=${week ? 'Next week' : 'Next month'} onClick=${() => step(1)}><${Icon} n="right" /></button></div>
    <${Seg} label="View" value=${week} set=${(w) => { setWeek(w); setSel(null); }} items=${[[false, 'Month'], [true, 'Week']]} />
    ${wide && html`<div class="row"><button class="btn need" type="button" onClick=${() => post('need')}>Need duty</button><button class="btn offer" type="button" onClick=${() => post('offer')}>Offer duty</button></div>`}</div>`;
  if (wide) return html`<main>${head}<div class="month">${dow}<div class=${`grid ${week ? 'week' : ''}`}>${days.map((d) => { const gone = d < today; return html`<section key=${d} aria-label=${longDay(d)} class=${`cell ${out(d) ? 'out' : ''} ${gone ? 'gone' : ''} ${d === today ? 'today' : ''}`}>
      ${gone ? html`<span class="date">${num(d)}</span>` : html`<button type="button" class="date" aria-label=${`Post a duty on ${longDay(d)}`} onClick=${() => post('need', d)}>${num(d)}</button><span class="plus"><${Icon} n="plus" /></span>`}
      ${on(d).map((x) => html`<${Chip} key=${x.id + x.status} d=${x} open=${openDuty} />`)}</section>`; })}</div></div>${err && html`<${Loading} err=${err} />`}<p class="small soft" style=${{ marginTop: '12px' }}>Select a date to post, or a duty to respond. A dashed duty is waiting for approval. A ticked duty is yours and confirmed, and only the two of you see it.</p></main>`;
  const list = (sel ? [sel] : days.filter((d) => d >= today && !out(d) && on(d).length));
  return html`<main>${head}<div class="split"><div class="mini">${dow}<div class="grid">${days.map((d) => html`<button type="button" key=${d} class=${`pick ${out(d) ? 'out' : ''} ${d < today ? 'gone' : ''} ${d === today ? 'today' : ''}`} aria-pressed=${sel === d} aria-label=${`${longDay(d)}, ${plural(on(d).length, 'duty').replace('dutys', 'duties')}`} onClick=${() => setSel(sel === d ? null : d)}><em>${+d.slice(8)}</em><span class="dots">${on(d).slice(0, 4).map((x) => html`<i class=${x.status === 'pending' ? 'm' : x.type === 'offer' ? 'o' : ''}></i>`)}</span></button>`)}</div></div>
    <div class="agenda"><div class="two"><button class="btn need" type="button" onClick=${() => post('need', sel >= today ? sel : null)}>Need duty</button><button class="btn offer" type="button" onClick=${() => post('offer', sel >= today ? sel : null)}>Offer duty</button></div>
      ${!data ? html`<${Loading} err=${err} />` : list.map((d) => html`<section key=${d}><h2>${d === today ? 'Today' : dayName(d)}</h2>${on(d).map((x) => html`<${Chip} key=${x.id + x.status} d=${x} open=${openDuty} />`)}${!on(d).length && html`<p class="soft">No open duties on this date.</p>`}</section>`)}
      ${data && !list.length && html`<p class="soft">No open duties ${week ? 'this week' : 'this month'}. Post one, and your colleagues are told.</p>`}${sel && html`<button type="button" class="btn text" style=${{ justifySelf: 'start' }} onClick=${() => setSel(null)}>Show all dates</button>`}</div></div></main>`;
}

// ---- My duties ----
function Mine({ boot, v, refresh, openDuty, post }) {
  const { data, err } = useData('/mine', v); if (!data) return html`<main class="narrow"><${Loading} err=${err} /></main>`;
  const f = (fn) => data.filter(fn), todo = f((d) => d.status === 'awaiting' && d.mine), conf = f((d) => d.status === 'pending'), sent = f((d) => d.status === 'awaiting' && !d.mine), open = f((d) => d.status === 'open'), past = f((d) => ['completed', 'cancelled', 'expired'].includes(d.status)), next = conf.find((d) => d.iWork && d.startAt > serverNow());
  const act = (d, a, msg) => async () => { await api('POST', `/duties/${d.id}/${a}`, {}); refresh(); say(msg); };
  const Item = ({ d }) => { const o = partner(d); return html`<div class="item"><div class="when"><strong>${dayName(d.date)}</strong><div>${times(d)}</div></div><div class="what">${o ? (d.iWork ? `You cover ${o.name}` : `${o.name} covers you`) : typeName(d)}<${Shake} d=${d} /></div>
    <div class="acts">${d.status === 'awaiting' && d.mine && html`<${Btn} run=${act(d, 'approve', 'Duty confirmed')}>Approve<//><${Btn} kind="quiet" run=${act(d, 'decline', 'Declined. Your posting is open again.')}>Decline<//>`}<button type="button" class="btn text" aria-label=${`Details, ${dayName(d.date)} ${times(d)}`} onClick=${() => openDuty(d)}>Details</button></div></div>`; };
  const Block = ({ t, l }) => l.length > 0 && html`<section class="block"><h2>${t}</h2><div class="list">${l.map((d) => html`<${Item} key=${d.id} d=${d} />`)}</div></section>`;
  return html`<main class="narrow"><div class="head"><h1>My duties</h1><div class="row"><button class="btn need" type="button" onClick=${() => post('need')}>Need duty</button><button class="btn offer" type="button" onClick=${() => post('offer')}>Offer duty</button></div></div>
    <p>${next ? html`Your next shift starts in <strong>${until(next.startAt - serverNow())}</strong>, covering ${partner(next).name}.` : 'You have no shifts to cover.'}</p>
    <${Block} t="Needs your approval" l=${todo} /><${Block} t="Confirmed" l=${conf} /><${Block} t="Waiting for the other doctor" l=${sent} /><${Block} t="My open postings" l=${open} /><${Block} t="Past" l=${past} />
    ${!data.length && html`<p class="empty">Nothing here yet. Post a duty, or accept one from the calendar.</p>`}</main>`;
}

// ---- Duty account ----
const signed = (n, w) => (n ? `${n > 0 ? '+' : '−'}${plural(Math.abs(n), w)}` : '');
const Blocks = ({ day, night, cls }) => (day > 0 || night > 0) && html`<span class=${`side ${cls}`}>${Array.from({ length: Math.min(day, 12) }, () => html`<i></i>`)}${Array.from({ length: Math.min(night, 8) }, () => html`<i class="n"></i>`)}</span>`;
function Ledger({ boot, v, refresh }) {
  const { data, err } = useData('/ledger', v), [open, setOpen] = useState(null), [ask, setAsk] = useState(null);
  if (!data) return html`<main class="narrow"><${Loading} err=${err} /></main>`;
  const { check } = data, people = [...data.people].sort((a, b) => !!b.entries.length - !!a.entries.length), net = people.reduce((a, p) => a + p.minutes, 0), answer = (id, yes) => async () => { await api('POST', '/reversals/' + id, { yes }); refresh(); say(yes ? 'Reversed. Both entries stay visible.' : 'Declined. The record stands.'); };
  return html`<main class="narrow"><div class="head"><h1>Duty account</h1><a class="btn quiet" href="api/ledger.csv" download="duty-account.csv">Download</a></div>
    <p>${net > 0 ? html`Overall, colleagues owe you <strong>${hrs(net)}</strong>.` : net < 0 ? html`Overall, you owe colleagues <strong>${hrs(-net)}</strong>.` : 'Overall, you’re even.'} Only completed duties count.</p>
    <div class="head"><div class="key soft grow"><span><i></i>Day slot</span><span><i class="n"></i>Night slot</span></div><p class=${`row small ${check.ok ? 'soft' : 'err'}`} style=${{ gap: '6px' }}>${check.ok ? html`<${Icon} n="tick" c="tick" />All ${plural(check.count, 'department record')} unaltered` : `Record ${check.brokenAt || ''} fails its check. Tell your admin.`}</p></div>
    <div class="list"><div class="beamhead"><span>Colleague</span><div><span>You owe</span><span>Owed to you</span></div><span>Balance</span></div>${people.map((p) => { const is = open === p.id, waits = p.entries.some((e) => e.reversal && !e.reversal.mine), bal = [signed(p.day, 'day slot'), signed(p.night, 'night slot')].filter(Boolean).join(', '); return html`<div class="person" key=${p.id}>
      <button type="button" class="bar" aria-expanded=${is} disabled=${!p.entries.length} onClick=${() => setOpen(is ? null : p.id)}><strong>${p.name}${waits ? html` <span class="count">1</span>` : ''}</strong>
        <span class=${`beam ${p.day || p.night ? '' : 'zero'}`} aria-hidden="true"><span><${Blocks} day=${-p.day} night=${-p.night} cls="l" /></span><span><${Blocks} day=${p.day} night=${p.night} cls="r" /></span></span>
        <span class="sum">${bal || (p.entries.length ? 'Even' : 'No duties yet')}${p.minutes ? html`<br /><span class="soft small">${p.minutes > 0 ? `${hrs(p.minutes)} owed to you` : `You owe ${hrs(-p.minutes)}`}</span>` : ''}</span>${p.entries.length ? html`<${Icon} n="down" c="chev" />` : html`<span></span>`}</button>
      <div class=${`fold ${is ? 'open' : ''}`}><div>${p.entries.map((e) => html`<div class="entry" key=${e.seq}><strong class=${e.state === 'reversed' ? 'struck' : ''}>${dated(e.date)}</strong><span class=${`nowrap ${e.state === 'reversed' ? 'struck' : ''}`}>${times(e)}</span>
        <span class="who">${e.state === 'reversal' ? 'Reverses the entry for this date' : e.iWorked ? `You covered ${p.name}` : `${p.name} covered you`}${e.reversal && html`<br /><span class="small">${e.reversal.mine ? `You asked to reverse this: “${e.reversal.reason}”` : `${p.name} asks to reverse this: “${e.reversal.reason}”`}</span>`}</span>
        <span class="st">${e.reversal && !e.reversal.mine ? html`<span class="acts"><${Btn} run=${answer(e.reversal.id, true)}>Reverse<//><${Btn} kind="quiet" run=${answer(e.reversal.id, false)}>Keep<//></span>` : e.state === 'completed' ? html`<span class="row"><span class="soft small">Completed</span><button type="button" class="btn text small" aria-label=${`Report a problem with ${dated(e.date)}`} onClick=${() => setAsk({ ...e, name: p.name })}>Report</button></span>` : html`<span class="soft small">${{ reversed: 'Reversed', reversal: 'Reversal', waiting: 'Waiting for their answer' }[e.state]}</span>`}</span></div>`)}</div></div></div>`; })}</div>
    ${!people.length && html`<p class="empty">No colleagues yet. They appear once the admin approves them.</p>`}
    ${ask && html`<${AskSheet} e=${ask} refresh=${refresh} onClose=${() => setAsk(null)} />`}</main>`;
}
function AskSheet({ e, refresh, onClose }) {
  const [reason, set] = useState(''), [err, setErr] = useState(null);
  return html`<${Sheet} title="Report a problem" onClose=${onClose}>${(close) => html`<p>${dated(e.date)}, ${times(e)}. If this duty didn’t happen as recorded, ask ${e.name} to reverse it. The original stays visible, and a second entry cancels it out.</p>
    <label class="f">What went wrong?<textarea rows="2" maxlength="200" value=${reason} onInput=${(x) => set(x.target.value)}></textarea></label>${err && html`<p class="err" role="alert">${err.message}</p>`}
    <div class="acts"><${Btn} onErr=${setErr} run=${async () => { await api('POST', `/ledger/${e.seq}/reversal`, { reason }); refresh(); say('Request sent'); close(); }}>Ask to reverse<//></div>`}<//>`;
}

// ---- Notifications ----
function Bell({ boot, v, refresh, onClose }) {
  const { data, err } = useData('/notifications', v);
  return html`<${Sheet} title="Notifications" cls="side-panel" onClose=${onClose}>${(close) => html`${data?.some((n) => !n.readAt) && html`<${Btn} kind="quiet" run=${async () => { await api('POST', '/notifications/read', {}); refresh(); }}>Mark all read<//>`}
    <div>${!data ? html`<${Loading} err=${err} />` : !data.length ? html`<p class="empty">Nothing yet. Requests, confirmations and reminders show up here.</p>` : data.map((n) => html`<button type="button" key=${n.id} class=${`note ${n.readAt ? '' : 'un'}`} onClick=${async () => { close(); setTimeout(() => go(n.link), 140); await api('POST', '/notifications/read', { id: n.id }).catch(() => {}); refresh(); }}><i></i><span><b>${n.title}</b>${!n.readAt && html`<span class="sr"> (unread)</span>`}<br />${n.body}<br /><span class="soft small">${stamp(n.at, boot.institution.tz)}</span></span></button>`)}</div>`}<//>`;
}

// ---- Profile ----
const ALERTS = [['reminder_day', '1 day before my duty', 'Only when you’re the one working'], ['reminder_hour', '1 hour before my duty', 'Only when you’re the one working'], ['action', 'Requests and changes', 'Accepted, confirmed, cancelled'], ['update', 'Completed and expired', ''], ['broadcast', 'New duty posted', 'Can be turned off fully']];
function Field({ l, k, o, set, ...rest }) { return html`<label class="f">${l}<input value=${o[k]} onInput=${(e) => set({ ...o, [k]: e.target.value })} ...${rest} /></label>`; }
function Profile({ boot, refresh }) {
  const { me } = boot, [o, set] = useState({ name: me.name, phone: me.phone, email: me.email, current: '' }), [pw, setPw] = useState({ current: '', password: '' }), [pwErr, setPwErr] = useState(null), theme = useTheme(), newMail = o.email.trim().toLowerCase() !== me.email.toLowerCase(), [prefs, setPrefs] = useState(me.prefs), [err, setErr] = useState(null);
  const flip = (c, k) => async (e) => { const old = prefs, next = { ...prefs, [c]: { ...prefs[c], [k]: e.target.checked ? 1 : 0 } }; setPrefs(next); try { await api('PUT', '/prefs', next); } catch (x) { setPrefs({ ...old }); say(x.message, '', false); } };
  return html`<main class="narrow"><div class="head"><h1>Profile</h1></div>
    <form onSubmit=${(e) => e.preventDefault()} class="fields"><${Field} l="Full name" k="name" o=${o} set=${set} autocomplete="name" /><${Field} l="Contact number" k="phone" o=${o} set=${set} type="tel" autocomplete="tel" /><${Field} l="Email" k="email" o=${o} set=${set} type="email" autocomplete="email" />${newMail && html`<${Field} l="Current password, to change your email" k="current" o=${o} set=${set} type="password" autocomplete="current-password" />`}</form>
    <p class="small soft" style=${{ margin: '10px 0 14px' }}>${boot.institution.name}, ${me.role === 'admin' ? 'creator admin' : 'doctor'}. A colleague sees your number only while you share a live duty. Your admin sees your number, email and duty totals.</p>${err && html`<p class="err" role="alert">${err.message}</p>`}
    <${Btn} onErr=${setErr} run=${async () => { setErr(null); await api('PUT', '/profile', newMail ? { ...o, current: await secret(boot, me.email, o.current), next: await secret(boot, o.email, o.current) } : { ...o, current: '' }); set({ ...o, current: '' }); refresh(); say('Saved'); }}>Save changes<//>
    <section class="block"><h2>Appearance</h2><div class="fit"><${Seg} label="Appearance" value=${theme.choice} set=${theme.set} items=${[['system', 'Match device'], ['light', 'Light'], ['dark', 'Dark']]} /></div></section>
    ${boot.alerts && html`<section class="block"><h2>Reminders and alerts</h2><p class="soft small" style=${{ marginBottom: '10px' }}>Saved as you change them. Everything except new posts needs at least one channel.</p>
      <div class="list" style=${{ padding: '4px 16px' }}><table class="matrix"><thead><tr><th scope="col">Alert</th><th scope="col">In app</th><th scope="col">Push</th><th scope="col">Email</th></tr></thead><tbody>${ALERTS.map(([c, l, h]) => html`<tr><th scope="row">${l}${h && html`<br /><span class="small soft">${h}</span>`}</th>${['app', 'push', 'email'].map((k) => html`<td><input type="checkbox" role="switch" class="sw" aria-label=${`${l}, ${k === 'app' ? 'in app' : k}`} checked=${!!prefs[c][k]} disabled=${k === 'email' && !boot.emailOn} onChange=${flip(c, k)} /></td>`)}</tr>`)}</tbody></table></div>
      ${!boot.emailOn && html`<p class="small soft" style=${{ marginTop: '8px' }}>Email isn’t set up on this server yet.</p>`}<${Push} boot=${boot} /></section>`}
    <section class="block"><h2>Password</h2><form onSubmit=${(e) => e.preventDefault()} class="fields"><input class="sr" type="email" autocomplete="username" value=${me.email} readonly tabindex="-1" aria-hidden="true" /><${Field} l="Current password" k="current" o=${pw} set=${setPw} type="password" autocomplete="current-password" /><${Field} l="New password, at least 10 characters" k="password" o=${pw} set=${setPw} type="password" autocomplete="new-password" /></form>
      ${pwErr && html`<p class="err" role="alert">${pwErr.message}</p>`}<div class="gap"><${Btn} kind="quiet" onErr=${setPwErr} run=${async () => { setPwErr(null); await api('POST', '/password', { current: await secret(boot, me.email, pw.current), password: await newSecret(boot, me.email, pw.password) }); setPw({ current: '', password: '' }); say('Password changed', 'Your other devices are signed out.'); }}>Change password<//></div></section>
    <section class="block"><${Btn} kind="quiet" run=${async () => { await api('POST', '/logout', {}); location.hash = ''; refresh(); }}>Sign out<//></section></main>`;
}
const pushOk = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
function Push({ boot }) {
  const [on, set] = useState(null);
  useEffect(() => { if (pushOk) navigator.serviceWorker.getRegistration().then((r) => r?.pushManager.getSubscription()).then((s) => set(!!s && Notification.permission === 'granted'), () => set(false)); }, []);
  const ios = /iPhone|iPad/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const box = (x) => html`<div style=${{ marginTop: '14px' }}>${x}</div>`;
  if (!boot.pushKey) return box(html`<p class="small soft">Push isn’t set up on this server yet.</p>`);
  if (!pushOk) return box(html`<p class="small soft">${ios ? 'For push on iPhone or iPad, tap Share, then Add to Home Screen, and open ShiftLedger from there.' : 'This browser doesn’t support push here. It needs a secure (https) address.'}</p>`);
  const enable = async () => {
    if ((await Notification.requestPermission()) !== 'granted') throw new Error('Notifications are blocked. Allow them in your browser’s site settings.');
    await navigator.serviceWorker.register('sw.js'); const reg = await navigator.serviceWorker.ready, raw = atob(boot.pushKey.replace(/-/g, '+').replace(/_/g, '/')), key = Uint8Array.from(raw, (c) => c.charCodeAt(0));
    await (await reg.pushManager.getSubscription())?.unsubscribe(); await api('POST', '/push', (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key })).toJSON()); set(true); say('Push is on for this device');
  };
  const disable = async () => { const s = await (await navigator.serviceWorker.ready).pushManager.getSubscription(); if (s) { await api('POST', '/push/remove', { endpoint: s.endpoint }); await s.unsubscribe(); } set(false); say('Push is off for this device'); };
  return box(on ? html`<${Btn} kind="quiet" run=${disable}>Turn off push on this device<//>` : html`<${Btn} run=${enable}>Turn on push on this device<//>`);
}

// ---- Sign in, sign up, join ----
function Gate({ boot, load }) {
  const { me } = boot, [mode, setMode] = useState('in'), [sent, setSent] = useState(false), [o, set] = useState({ name: '', email: '', phone: '', password: '' }), [err, setErr] = useState(null), [q, setQ] = useState(''), [found, setFound] = useState(null), [create, setCreate] = useState(null);
  useEffect(() => { if (q.trim().length < 2) return setFound(null); const t = setTimeout(() => api('GET', '/institutions?q=' + encodeURIComponent(q)).then(setFound, setErr), 180); return () => clearTimeout(t); }, [q]);
  const bad = err && html`<p class="err" role="alert" key=${err.message}>${err.message}</p>`, mark = html`<div class="big-shake" aria-hidden="true"><i></i><u></u><i></i></div>`, sw = (m) => () => { setErr(null); setMode(m); };
  const submit = (url, body) => async () => { setErr(null); await api('POST', url, body); await load(); };
  let body;
  if (!me && mode === 'forgot') body = html`<div><h1>Reset password</h1><p class="soft">${!boot.emailOn ? 'Ask your admin for a reset link. They make it under Admin, Doctors.' : sent ? 'If that email has an account, a link is on its way. It works for 30 minutes.' : 'Enter your email, and we’ll send a link to choose a new one.'}</p></div>
    ${boot.emailOn && !sent && html`<form onSubmit=${(e) => e.preventDefault()}><${Field} l="Email" k="email" o=${o} set=${set} type="email" autocomplete="email" />${bad}<${Btn} type="submit" onErr=${setErr} run=${async () => { setErr(null); await api('POST', '/forgot', { email: o.email }); setSent(true); }}>Send link<//></form>`}<button type="button" class="btn text" onClick=${() => { setSent(false); sw('in')(); }}>Back to sign in</button>`;
  else if (!me) body = html`${mark}<div><h1>${mode === 'in' ? 'Sign in' : 'Create account'}</h1><p class="soft">Swap duties, and always know who covered whom.</p></div>
    <form onSubmit=${(e) => e.preventDefault()}>${mode === 'up' && html`<${Field} l="Full name" k="name" o=${o} set=${set} autocomplete="name" />`}<${Field} l="Email" k="email" o=${o} set=${set} type="email" autocomplete="email" />${mode === 'up' && html`<${Field} l="Contact number" k="phone" o=${o} set=${set} type="tel" autocomplete="tel" />`}<${Field} l=${mode === 'up' ? 'Password, at least 10 characters' : 'Password'} k="password" o=${o} set=${set} type="password" autocomplete=${mode === 'up' ? 'new-password' : 'current-password'} />
    ${mode === 'up' && html`<p class="small soft">We store your name, email and number to run duty swaps. Colleagues see your name. A colleague sees your number only while you share a live duty. Your admin sees your number, email and duty totals.</p>`}${bad}<${Btn} type="submit" onErr=${setErr} run=${async () => { setErr(null); await submit(mode === 'in' ? '/login' : '/signup', { ...o, password: await (mode === 'in' ? secret : newSecret)(boot, o.email, o.password) })(); }}>${mode === 'in' ? 'Sign in' : 'Create account'}<//></form>
    <button type="button" class="btn text" onClick=${sw(mode === 'in' ? 'up' : 'in')}>${mode === 'in' ? 'New here? Create an account' : 'Have an account? Sign in'}</button>${mode === 'in' && html`<button type="button" class="btn text" onClick=${sw('forgot')}>Forgot your password?</button>`}`;
  else if (me.member === 'pending') body = html`${mark}<div><h1>Request sent</h1><p>${boot.institution.admins.join(', ')} must approve you to join ${boot.institution.name}. This page opens the calendar as soon as they do.</p></div><${Btn} kind="quiet" run=${submit('/join/withdraw', {})}>Withdraw request<//>`;
  else if (me.member === 'deactivated') body = html`<h1>Account closed</h1><p>Your admin removed you from this institution. Your past duties stay in your colleagues’ accounts.</p>`;
  else if (create) body = html`<h1>Create institution</h1><form onSubmit=${(e) => e.preventDefault()}><${Field} l="Institution name" k="name" o=${create} set=${setCreate} placeholder="Internal Medicine, City Hospital" /><${Field} l="Hours’ notice needed to post" k="lead" o=${create} set=${setCreate} type="number" min="0" step="0.5" /><${Field} l="Hours before a shift when cancelling locks" k="cancel" o=${create} set=${setCreate} type="number" min="0" step="0.5" /><p class="small soft">You start with four 3-hour day slots and two 6-hour night slots. Change them any time under Admin.</p>${bad}<${Btn} type="submit" onErr=${setErr} run=${submit('/institutions', { ...create, tz: Intl.DateTimeFormat().resolvedOptions().timeZone })}>Create institution<//></form><button type="button" class="btn text" onClick=${() => { setErr(null); setCreate(null); }}>Back to search</button>`;
  else body = html`<div><h1>Find your institution</h1><p class="soft">Search by its name, or by the admin’s name.</p></div><label class="f">Search<input type="search" value=${q} onInput=${(e) => setQ(e.target.value)} /></label>
    ${found && (found.length ? html`<div class="list">${found.map((i) => html`<div class="found" key=${i.id + i.admin}><span><strong>${i.name}</strong><br /><span class="soft small">Admin: ${i.admin}</span></span><span><${Btn} kind="quiet" onErr=${setErr} run=${submit('/join', { id: i.id })}>Join<//></span></div>`)}</div>` : html`<p class="soft">No match. Check the spelling, or create it.</p>`)}${bad}
    <button type="button" class="btn quiet" onClick=${() => { setErr(null); setCreate({ name: '', lead: 2, cancel: 4 }); }}>Create a new institution</button><${Btn} kind="text" run=${submit('/logout', {})}>Sign out<//>`;
  return html`<main class="gate" key=${(me?.member || mode) + !!create}><div>${body}</div></main>`;
}

function Reset({ boot, token, load }) {
  const [o, set] = useState({ email: '', password: '' }), [err, setErr] = useState(null);
  return html`<main class="gate"><div><div><h1>Choose a new password</h1><p class="soft">This signs you out on every other device.</p></div><form onSubmit=${(e) => e.preventDefault()}>${boot.cloud && html`<${Field} l="Your email" k="email" o=${o} set=${set} type="email" autocomplete="email" />`}<${Field} l="New password, at least 10 characters" k="password" o=${o} set=${set} type="password" autocomplete="new-password" />${err && html`<p class="err" role="alert">${err.message}</p>`}
    <${Btn} type="submit" onErr=${setErr} run=${async () => { setErr(null); await api('POST', '/reset', { token, email: o.email, password: await newSecret(boot, o.email, o.password) }); location.replace('#/calendar'); await load(); say('Password changed'); }}>Save password<//></form><a class="btn text" href="#/">Back to sign in</a></div></main>`;
}

render(html`<${App} />`, document.getElementById('app'));
