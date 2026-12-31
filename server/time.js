// Clock (movable in demo and tests) and institution-local time helpers.
let offset = 0;
export const now = () => Date.now() + offset;
export const setNow = (ms) => { offset = ms - Date.now(); };
export const HOUR = 3600e3, DAY = 86400e3;

const fmts = new Map();
const fmt = (tz) => {
  if (!fmts.has(tz)) fmts.set(tz, new Intl.DateTimeFormat('en-GB', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }));
  return fmts.get(tz);
};
const wall = (ms, tz) => { const p = Object.fromEntries(fmt(tz).formatToParts(ms).map((x) => [x.type, x.value])); return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second); };
export const validTz = (tz) => { try { fmt(tz); return true; } catch { return false; } };
export const localDate = (ms, tz) => new Date(wall(ms, tz)).toISOString().slice(0, 10);
/** Institution-local date + minutes after midnight -> UTC ms. Two passes handle daylight-saving changes. */
export function toUtc(date, min, tz) {
  const want = Date.parse(date + 'T00:00:00Z') + min * 60e3;
  let t = want;
  for (let i = 0; i < 2; i++) t = want - (wall(Math.floor(t / 1000) * 1000, tz) - Math.floor(t / 1000) * 1000);
  return t;
}
export const validDate = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d)) && new Date(d + 'T00:00:00Z').toISOString().slice(0, 10) === d;
const t12 = (m) => `${(Math.floor(m / 60) + 11) % 12 + 1}:${String(m % 60).padStart(2, '0')} ${m < 720 ? 'AM' : 'PM'}`;
export const span = (d) => `${t12(d.start_min)} – ${t12(d.end_min)}`;
export const dayLabel = (date) => new Date(date + 'T00:00:00Z').toLocaleDateString('en-GB', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' });
