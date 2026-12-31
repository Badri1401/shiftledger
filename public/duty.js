import { html, useState, useEffect, api, dayName, longDay, times, add, ms, until, hrs, lengthOf, serverNow, wallNow, stamp, Icon, Btn, Seg, Sheet, say, go } from './lib.js';

export const typeName = (d) => (d.type === 'need' ? 'Need duty' : 'Offer duty');
export const partner = (d) => (d.mine ? d.acceptor : d.creator);
const fresh = (d) => serverNow() - d.updatedAt < 2500;
export const earlyNote = (date, s) => (s.kind === 'night' && s.start < 480 ? `Early morning: the night of ${dayName(add(date, -1))} into ${dayName(date)}.` : '');

export const Chip = ({ d, open }) => (d.status === 'pending' ? html`<button type="button" class=${`chip own-t ${fresh(d) ? 'fresh' : ''}`} onClick=${() => open(d)}>
  <b>${times(d)}${d.kind === 'night' && html`<${Icon} n="moon" /><span class="sr">night</span>`}<${Icon} n="tick" /><span class="sr">confirmed</span></b><span>${d.iWork ? `You cover ${partner(d).name}` : `${partner(d).name} covers you`}</span></button>` : html`<button type="button" class=${`chip ${d.type}-t ${d.status === 'awaiting' ? 'review' : ''} ${fresh(d) ? 'fresh' : ''}`} onClick=${() => open(d)}>
  <b>${times(d)}${d.kind === 'night' && html`<${Icon} n="moon" /><span class="sr">night</span>`}</b><span>${d.type === 'need' ? 'Need' : 'Offer'}${d.status === 'awaiting' ? ' in review' : ''}: ${d.mine ? 'You' : d.creator.name}</span></button>`);

const STAGE = { open: 0, awaiting: 1, pending: 2, completed: 2, cancelled: 0, expired: 0 };
export function Shake({ d }) {
  const s = STAGE[d.status], off = d.status === 'cancelled' || d.status === 'expired';
  const text = { open: 'Waiting for a colleague to accept', awaiting: d.mine ? 'Accepted, needs your approval' : `Waiting for ${d.creator.name} to approve`, pending: 'Confirmed by both', completed: 'Completed', cancelled: 'Cancelled', expired: 'Expired unconfirmed' }[d.status];
  return html`<div class=${`shake s${s} ${off ? 'off' : ''}`}><i class="on"></i><u></u><i class=${s ? 'on' : ''}></i><span>${text}</span></div>`;
}

const ACTION = { posted: 'posted this', accepted: 'accepted', approved: 'approved', declined: 'declined', withdrew: 'withdrew', cancelled: 'cancelled', completed: 'Shift ended, added to the duty account', expired: 'Expired before it was confirmed' };
export function DutySheet({ duty, boot, onClose, refresh }) {
  const [d, set] = useState(duty), [err, setErr] = useState(null), [sure, setSure] = useState(false), tz = boot.institution.tz;
  const act = (name, msg, body, close) => async () => { setErr(null); const r = await api('POST', `/duties/${d.id}/${name}`, body || {}); set(r); refresh(); say(msg); if (close) setTimeout(close, 480); };
  const cutoff = d.startAt - d.cancelMin * 6e4, now = serverNow(), locked = d.status === 'pending' && now > cutoff, other = partner(d);
  const p = { onErr: setErr };
  return html`<${Sheet} title=${d.mine ? `Your ${typeName(d).toLowerCase()}` : `${d.creator.name} ${d.type === 'need' ? 'needs cover' : 'offers to cover'}`} onClose=${onClose}>${(close) => html`
    <div><p><strong>${longDay(d.date)}</strong></p><p>${times(d)}, ${d.kind}, ${hrs(d.minutes)}</p>${earlyNote(d.date, d) && html`<p class="soft small">${earlyNote(d.date, d)}</p>`}<${Shake} d=${d} /></div>
    ${d.status === 'open' && !d.mine && html`<p>${d.type === 'need' ? `You work this shift, and ${d.creator.name} owes you ${hrs(d.minutes)}.` : `${d.creator.name} works your shift, and you owe them ${hrs(d.minutes)}.`} It’s confirmed once they approve.</p>`}
    ${d.on && other && ['awaiting', 'pending', 'completed'].includes(d.status) && html`<p>${d.iWork ? `You are covering ${other.name}.` : `${other.name} is covering you.`}</p>`}
    ${d.phone && html`<a class="btn quiet" href=${'tel:' + d.phone.replace(/[^\d+]/g, '')}><${Icon} n="phone" />Call ${other.name}</a>`}
    ${['awaiting', 'open'].includes(d.status) && now > cutoff && html`<p class="small soft">It starts in under ${hrs(d.cancelMin)}, so it can’t be cancelled after approval.</p>`}
    ${d.status === 'pending' && html`<p class="small soft">${locked ? `Locked: duties can’t be cancelled in the last ${hrs(d.cancelMin)}.` : `Either of you can cancel until ${stamp(cutoff, tz)}.`}</p>`}
    ${err && html`<p class="err" role="alert">${err.message}</p>`}
    <div class="acts">
      ${d.status === 'open' && !d.mine && (err?.code === 'own_open' ? html`<${Btn} ...${p} run=${act('accept', 'Accepted. They’ve been asked to approve.', { replace: true }, close)}>Cancel mine and accept<//>` : html`<${Btn} ...${p} run=${act('accept', 'Accepted. They’ve been asked to approve.', null, close)}>Accept duty<//>`)}
      ${d.status === 'awaiting' && d.mine && html`<${Btn} ...${p} run=${act('approve', 'Duty confirmed', null, close)}>Approve<//><${Btn} kind="quiet" ...${p} run=${act('decline', 'Declined. Your posting is open again.')}>Decline<//>`}
      ${d.status === 'awaiting' && !d.mine && d.on && html`<${Btn} kind="quiet" ...${p} run=${act('withdraw', 'Withdrawn', null, close)}>Withdraw<//>`}
      ${((d.mine && ['open', 'awaiting'].includes(d.status)) || (d.on && d.status === 'pending' && !locked)) && (sure ? html`<${Btn} ...${p} run=${act('cancel', 'Cancelled', null, close)}>Yes, cancel it<//><button type="button" class="btn quiet" onClick=${() => setSure(false)}>Keep it</button>` : html`<button type="button" class="btn quiet" onClick=${() => setSure(true)}>${d.status === 'pending' ? 'Cancel duty' : 'Cancel posting'}</button>`)}
    </div>
    ${d.events?.length > 1 && html`<ul class="steps" aria-label="History">${d.events.map((e) => html`<li>${stamp(e.at, tz)}: ${e.name ? (e.name === boot.me.name ? 'You' : e.name) + ' ' : ''}${ACTION[e.action]}</li>`)}</ul>`}`}<//>`;
}

export function PostSheet({ start, boot, onClose, refresh, openDuty }) {
  const { institution: I, slots } = boot, [type, setType] = useState(start.type), [date, setDate] = useState(start.date || add(I.today, 1)), [slot, setSlot] = useState(null), [near, setNear] = useState([]), [held, setHeld] = useState([]), [err, setErr] = useState(null);
  const at = (s) => ms(date) + s.start * 6e4, gone = (s) => at(s) <= wallNow(I.tz), late = (s) => at(s) - wallNow(I.tz) < I.leadMin * 6e4;
  const busy = (s) => held.find((d) => { const a = ms(d.date) + d.start * 6e4; return a < at(s) + lengthOf(s) * 6e4 && a + d.minutes * 6e4 > at(s); }); // the same overlap rule as the server
  const why = (s) => (gone(s) ? 'Already started' : busy(s) ? (busy(s).status === 'pending' ? 'You have a duty then' : 'You already posted or accepted this time') : late(s) ? 'Too soon to post' : ''), s = slots.find((x) => x.id === slot && !why(x)), none = slots.every(why), night = none && slots.find((x) => x.kind === 'night' && x.start < 480);
  useEffect(() => { let on = true; date && api('GET', `/calendar?from=${date}&to=${date}`).then((l) => on && setNear(l), () => {}); return () => { on = false; }; }, [date]);
  useEffect(() => { let on = true; api('GET', '/mine').then((l) => on && setHeld(l.filter((d) => ['open', 'awaiting', 'pending'].includes(d.status))), () => {}); return () => { on = false; }; }, []);
  const match = s && near.find((d) => !d.mine && d.status === 'open' && d.type !== type && d.start === s.start && d.end === s.end);
  return html`<${Sheet} title="Post a duty" onClose=${onClose}>${(close) => html`
    <${Seg} label="Kind of posting" value=${type} set=${setType} items=${[['need', 'I need cover'], ['offer', 'I can cover']]} />
    <label class="f">Date<input type="date" value=${date} min=${I.today} max=${add(I.today, 365)} onInput=${(e) => { setDate(e.target.value || I.today); setErr(null); }} /></label>
    <fieldset class="opts"><legend>Time slot</legend>${slots.map((x) => html`<label class="opt" key=${x.id}><input type="radio" name="slot" checked=${slot === x.id} disabled=${!!why(x)} onChange=${() => { setSlot(x.id); setErr(null); }} /><b><${Icon} n=${x.kind === 'night' ? 'moon' : 'sun'} />${x.kind === 'night' ? 'Night' : 'Day'}</b>${times(x)}${why(x) && html`<span class="why">${why(x)}</span>`}</label>`)}</fieldset>
    ${none ? html`<div class="none" role="status"><p><strong>Nothing left to post for ${dayName(date)}.</strong>${slots.some((x) => late(x) && !gone(x)) && ` Your department needs ${hrs(I.leadMin)}’ notice.`}${night && ` The ${times(night)} slot tonight is listed under ${dayName(add(date, 1))}.`}</p><button type="button" class="btn quiet" onClick=${() => { setDate(add(date, 1)); setErr(null); }}>Go to ${dayName(add(date, 1))}</button></div>` : slots.some((x) => late(x) && !gone(x)) && html`<p class="small soft">Your department needs ${hrs(I.leadMin)}’ notice to post.</p>`}
    ${s && html`<p><strong>${longDay(date)}, ${times(s)}.</strong> ${earlyNote(date, s)}</p>`}
    ${match && html`<div class="row wrap"><p class="grow">${match.creator.name} already ${match.type === 'offer' ? 'offers this slot' : 'needs this slot covered'}.</p><button type="button" class="btn quiet" onClick=${() => { close(); setTimeout(() => openDuty(match), 160); }}>View it</button></div>`}
    ${err && html`<p class="err" role="alert">${err.message}</p>`}
    <div class="acts"><${Btn} kind=${type} disabled=${!s} onErr=${setErr} run=${async () => { await api('POST', '/duties', { type, date, slotId: slot }); refresh(); say('Posted to the calendar'); go(`#/calendar?at=${date}`); close(); }}>${type === 'need' ? 'Post need duty' : 'Post offer duty'}<//></div>`}<//>`;
}
