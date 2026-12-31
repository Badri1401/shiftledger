import { html, useState, api, dayName, dated, times, lengthOf, plural, hrs, stamp, Icon, Btn, Seg, Sheet, Loading, say, useData, go } from './lib.js';

const h = (m) => Math.round(m / 6) / 10;
const wait = (t) => { if (t == null) return 'None yet'; const m = Math.round(t / 6e4); return m < 1 ? 'Under a minute' : m < 60 ? `${m} min` : m < 2880 ? `${Math.round(m / 6) / 10} hours` : plural(Math.round(m / 1440), 'day'); };
const balance = (m) => (m > 0 ? `Owed ${hrs(m)}` : m < 0 ? `Owes ${hrs(-m)}` : 'Even');

export function Admin({ boot, v, refresh, q }) {
  const tab = ['doctors', 'rules'].includes(q.get('tab')) ? q.get('tab') : 'overview', Page = { overview: Overview, doctors: Doctors, rules: Rules }[tab];
  return html`<main class="narrow"><div class="head"><h1>Admin</h1><${Seg} label="Admin section" value=${tab} set=${(t) => go('#/admin?tab=' + t)} items=${[['overview', 'Overview'], ['doctors', 'Doctors', boot.joins], ['rules', 'Rules']]} /></div>
    <${Page} key=${tab} ...${{ boot, v, refresh }} /></main>`;
}

// ---- Overview: what needs attention, then what happened ----
const FIGURES = [
  ['Needs covered', 'A colleague was confirmed', (s) => (s.asked ? `${s.covered} of ${s.asked}` : 'None posted')],
  ['Left without cover', 'Expired, cancelled after confirming, or reversed', (s) => s.uncovered],
  ['Offers taken up', '', (s) => (s.offers ? `${s.offersTaken} of ${s.offers}` : 'None posted')],
  ['Duties completed', '', (s) => s.completed],
  ['Day hours covered', '', (s) => h(s.dayMinutes)],
  ['Night hours covered', '', (s) => h(s.nightMinutes)],
  ['Usual wait for someone to accept', 'Half were quicker, half slower', (s) => wait(s.acceptMs)],
  ['Usual wait for approval', 'Half were quicker, half slower', (s) => wait(s.approveMs)],
  ['Cancelled after confirming', 'Either doctor', (s) => (s.droppedLate ? `${s.dropped}, ${s.droppedLate} in the last day` : s.dropped)],
  ['Reversed', 'Both doctors agreed it was wrong', (s) => s.reversed],
];
function Overview({ boot, v }) {
  const [days, setDays] = useState(30), { data: m, err } = useData('/admin/metrics?days=' + days, v);
  if (!m) return html`<${Loading} err=${err} />`;
  const top = Math.max(1, ...m.people.map((p) => p.dayMinutes + p.nightMinutes)), people = [...m.people].sort((a, b) => b.dayMinutes + b.nightMinutes - a.dayMinutes - a.nightMinutes || a.name.localeCompare(b.name)), ago = `${m.days} days before`;
  return html`<section class="block first"><h2>Still needs cover, next 7 days</h2>
      ${m.needCover.length ? html`<div class="list">${m.needCover.map((d) => html`<a class="item link" key=${d.id} href=${`#/calendar?at=${d.date}&duty=${d.id}`}><div class="when"><strong>${dayName(d.date)}</strong><div>${times(d)}</div></div><div class="what">${d.creator}<br /><span class="soft small">${d.status === 'awaiting' ? `${d.works} accepted, waiting for ${d.creator} to approve` : 'No one has accepted yet'}</span></div><${Icon} n="right" /></a>`)}</div>` : html`<p class="soft">Nothing is waiting for cover.</p>`}</section>
    <section class="block"><h2>Confirmed, next 7 days</h2>
      ${m.onDuty.length ? html`<div class="list">${m.onDuty.map((d) => html`<div class="item" key=${d.id}><div class="when"><strong>${dayName(d.date)}</strong><div>${times(d)}</div></div><div class="what">${d.works} works for ${d.covers}</div></div>`)}</div>` : html`<p class="soft">No swaps are confirmed for the next 7 days.</p>`}</section>
    <section class="block"><div class="head"><h2 class="grow">Figures</h2><${Seg} label="Period" value=${days} set=${setDays} items=${[[30, '30 days'], [90, '90 days'], [0, 'All time']]} /></div>
      <div class="list pad"><table class="figs"><thead><tr><th scope="col"><span class="sr">Measure</span></th><th scope="col">${m.days ? `Last ${m.days} days` : 'All time'}</th>${m.before && html`<th scope="col">${ago}</th>`}</tr></thead>
        <tbody>${FIGURES.map(([t, note, f]) => html`<tr key=${t}><th scope="row">${t}${note && html`<br /><span class="small soft">${note}</span>`}</th><td><strong>${f(m.now)}</strong></td>${m.before && html`<td class="soft">${f(m.before)}</td>`}</tr>`)}</tbody></table></div>
      ${m.waitingReversals > 0 && html`<p class="small soft gap">${plural(m.waitingReversals, 'reversal request')} waiting for the other doctor’s answer.</p>`}</section>
    <section class="block"><h2>By doctor</h2><p class="small soft">Counts of swaps made here, not a rating. ShiftLedger doesn’t know your regular rota. The balance covers all time.</p>
      <div class="key soft gap"><span><i></i>Day hours</span><span><i class="n"></i>Night hours</span></div>
      <div class="list people"><div class="phead" aria-hidden="true"><span>Doctor</span><span>Hours worked for others</span><span>Covered by others</span><span>Cancelled</span><span>Unanswered</span><span>Balance</span></div>
        ${people.map((p) => { const all = p.dayMinutes + p.nightMinutes; return html`<div class="pro" key=${p.id}><strong class="nm">${p.name}${p.member !== 'active' && html` <span class="soft small">removed</span>`}</strong>
          <span class="load">${all > 0 && html`<span class="meter" aria-hidden="true">${p.dayMinutes > 0 && html`<i style=${{ width: `${(p.dayMinutes / top) * 100}%` }}></i>`}${p.nightMinutes > 0 && html`<i class="n" style=${{ width: `${(p.nightMinutes / top) * 100}%` }}></i>`}</span>`}<span>${all ? `${h(p.dayMinutes)} day, ${h(p.nightMinutes)} night` : 'None'}<span class="sr"> hours worked for others</span></span></span>
          <span><span class="lab">Covered by others </span>${p.receivedMinutes ? hrs(p.receivedMinutes) : 'None'}</span><span><span class="lab">Cancelled </span>${p.dropped}</span><span><span class="lab">Unanswered </span>${p.unanswered}</span><span><span class="lab">Balance </span>${balance(p.balanceMinutes)}</span></div>`; })}</div>
      <p class="small soft gap">Cancelled: called off after both had confirmed. Unanswered: a colleague accepted, and the posting expired before it was approved.</p></section>
    <section class="block"><h2>Which slots need cover</h2>${m.bySlot.length ? html`<div class="list pad"><table class="figs"><thead><tr><th scope="col">Slot</th><th scope="col">Needs posted</th><th scope="col">Covered</th></tr></thead><tbody>${m.bySlot.map((s) => html`<tr key=${s.start + '-' + s.end}><th scope="row"><span class="row slotname"><${Icon} n=${s.kind === 'night' ? 'moon' : 'sun'} />${times(s)}</span></th><td><strong>${s.asked}</strong></td><td>${s.covered}</td></tr>`)}</tbody></table></div>` : html`<p class="soft">No needs were posted in this period.</p>`}</section>
    <section class="block"><h2>Records</h2><p class=${`row ${m.check.ok ? '' : 'err'}`}>${m.check.ok ? html`<${Icon} n="tick" />All ${plural(m.check.count, 'completed record')} unaltered` : `Record ${m.check.brokenAt || ''} fails its check. Someone changed the database file directly.`}</p>
      <div class="acts gap"><a class="btn quiet" href="api/admin/duties.csv" download="department-duties.csv">Download all duties</a><a class="btn quiet" href=${`api/admin/doctors.csv?days=${days}`} download="department-doctors.csv">Download doctor totals</a></div></section>`;
}

// ---- Doctors: who is in, who is waiting, who left ----
function Doctors({ boot, v, refresh }) {
  const { data, err } = useData('/admin', v), [sure, setSure] = useState(null), [link, setLink] = useState(null);
  if (!data) return html`<${Loading} err=${err} />`;
  const act = (url, body, msg) => async () => { await api('POST', '/admin/' + url, body); setSure(null); refresh(); say(msg); }, live = data.doctors.filter((u) => u.member === 'active'), gone = data.doctors.filter((u) => u.member !== 'active');
  const Contact = ({ u }) => html`<span class="contact small"><a href=${'mailto:' + u.email}>${u.email}</a><a href=${'tel:' + u.phone.replace(/[^\d+]/g, '')}>${u.phone}</a></span>`;
  return html`<section class="block first"><h2>Join requests</h2>${data.joins.length ? html`<div class="list">${data.joins.map((j) => html`<div class="item" key=${j.id}><div class="what"><strong>${j.name}</strong><${Contact} u=${j} /></div><div class="acts"><${Btn} run=${act('joins/' + j.id, { yes: true }, `${j.name} approved`)}>Approve<//><${Btn} kind="quiet" run=${act('joins/' + j.id, { yes: false }, 'Request rejected')}>Reject<//></div></div>`)}</div>` : html`<p class="soft">No one is waiting.</p>`}</section>
    <section class="block"><h2>${plural(live.length, 'doctor')}</h2><div class="list">${live.map((u) => html`<div class="item" key=${u.id}><div class="what"><strong>${u.name}</strong>${u.role === 'admin' ? html` <span class="soft">admin</span>` : ''}<${Contact} u=${u} />${u.joinedAt && html`<span class="small soft">Joined ${dated(new Date(u.joinedAt).toISOString().slice(0, 10))}</span>`}</div>
      ${u.role !== 'admin' && html`<div class="acts">${sure?.id === u.id ? html`<${Btn} run=${act(`doctors/${u.id}/${sure.a}`, {}, sure.a === 'remove' ? `${u.name} removed` : `${u.name} is now the admin`)}>${sure.a === 'remove' ? 'Yes, remove' : 'Yes, hand over admin'}<//><button type="button" class="btn quiet" onClick=${() => setSure(null)}>Keep</button>` : html`<${Btn} kind="text" aria-label=${`Reset password for ${u.name}`} run=${async () => { const r = await api('POST', `/admin/doctors/${u.id}/reset-link`, {}); setLink({ name: u.name, url: `${location.origin}${location.pathname}#/reset?token=${r.token}` }); refresh(); }}>Reset password<//><button type="button" class="btn text" aria-label=${`Make ${u.name} admin`} onClick=${() => setSure({ id: u.id, a: 'make-admin' })}>Make admin</button><button type="button" class="btn text" aria-label=${`Remove ${u.name}`} onClick=${() => setSure({ id: u.id, a: 'remove' })}>Remove</button>`}</div>`}</div>`)}</div></section>
    ${link && html`<${Sheet} title="Password reset link" onClose=${() => setLink(null)}><p>Give this to ${link.name} yourself, and only to them. It works once, for 24 hours, and lets them choose a new password. Making it is recorded in Admin changes.</p><label class="f">Link<input readonly value=${link.url} onFocus=${(e) => e.target.select()} /></label><div class="acts"><${Btn} run=${async () => { await navigator.clipboard.writeText(link.url); say('Link copied'); }}>Copy link<//></div><//>`}
    ${gone.length > 0 && html`<section class="block"><h2>Removed</h2><p class="small soft">They can’t sign in to the calendar. Their past duties stay in everyone’s account.</p><div class="list gap">${gone.map((u) => html`<div class="item" key=${u.id}><div class="what"><strong>${u.name}</strong><${Contact} u=${u} /></div><div class="acts"><${Btn} kind="quiet" run=${act(`doctors/${u.id}/restore`, {}, `${u.name} restored`)}>Restore<//></div></div>`)}</div></section>`}`;
}

// ---- Rules: what new postings must follow, and what has been changed ----
const toT = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`, toM = (t) => { const [a, b] = t.split(':').map(Number); return a * 60 + b; };
function Rules({ boot, v, refresh }) {
  const { data } = useData('/admin', v), I = boot.institution, [slots, setSlots] = useState(boot.slots), [lim, setLim] = useState({ lead: I.leadMin / 60, cancel: I.cancelMin / 60 }), [bad, setBad] = useState({});
  const done = (m) => { refresh(); say(m); }, edit = (i, p) => setSlots(slots.map((s, j) => (j === i ? { ...s, ...p } : s)));
  return html`<p>These apply to future postings only. No one, including you, can change a doctor’s duties or duty account.</p>
    <section class="block"><h2>Shift slots</h2><div class="list">${slots.map((s, i) => html`<div class="slot" key=${s.id}><select class="in kind" aria-label="Type" value=${s.kind} onChange=${(e) => edit(i, { kind: e.target.value })}><option value="day">Day</option><option value="night">Night</option></select><input class="in" type="time" aria-label="Starts" value=${toT(s.start)} onInput=${(e) => e.target.value && edit(i, { start: toM(e.target.value) })} /><input class="in" type="time" aria-label="Ends" value=${toT(s.end)} onInput=${(e) => e.target.value && edit(i, { end: toM(e.target.value) })} /><span class="len soft small">${hrs(lengthOf(s))}</span><button type="button" class="icon" aria-label=${`Remove slot ${times(s)}`} onClick=${() => setSlots(slots.filter((x) => x !== s))}><${Icon} n="bin" /></button></div>`)}</div>
      ${bad.slots && html`<p class="err" role="alert">${bad.slots}</p>`}<div class="acts gap"><${Btn} onErr=${(e) => setBad({ slots: e.message })} run=${async () => { setBad({}); await api('PUT', '/admin/slots', { slots }); done('Slots saved for future postings'); }}>Save slots<//><button type="button" class="btn quiet" onClick=${() => setSlots([...slots, { id: 'n' + Date.now(), kind: 'day', start: 480, end: 840 }])}>Add slot</button></div></section>
    <section class="block"><h2>Time limits</h2><div class="fields"><label class="f">Hours’ notice needed to post<input type="number" inputmode="decimal" min="0" max="168" step="0.5" value=${lim.lead} onInput=${(e) => setLim({ ...lim, lead: e.target.value })} /></label><label class="f">Hours before a shift when cancelling locks<input type="number" inputmode="decimal" min="0" max="168" step="0.5" value=${lim.cancel} onInput=${(e) => setLim({ ...lim, cancel: e.target.value })} /></label></div>
      ${bad.lim && html`<p class="err" role="alert">${bad.lim}</p>`}<div class="gap"><${Btn} onErr=${(e) => setBad({ lim: e.message })} run=${async () => { setBad({}); await api('PUT', '/admin/rules', lim); done('Limits saved for future postings'); }}>Save limits<//></div></section>
    ${data && html`${!boot.cloud && !boot.demo && html`<section class="block"><h2>Server</h2><ul class="steps"><li>Email alerts: ${boot.emailOn ? 'on' : 'not set up'}</li><li>Push alerts: ${boot.pushKey ? 'on' : 'not set up'}</li><li>Last backup: ${data.backup ? dated(data.backup) : 'none yet'}</li></ul></section>`}
    <section class="block"><h2>Admin changes</h2><p class="small soft">Permanent. No one can edit this list.</p><ul class="steps gap">${data.log.map((l) => html`<li>${stamp(l.at, I.tz)}: ${l.name} ${l.action}</li>`)}</ul></section>`}`;
}
