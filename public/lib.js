// תבנית HTML שבורחת מתווים מסוכנים כברירת מחדל. תיאורי עסקאות מגיעים מבחוץ.
class Html { constructor(s) { this.s = s; } toString() { return this.s; } }
const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const part = (v) => (v instanceof Html ? v.s : Array.isArray(v) ? v.map(part).join('') : v === null || v === undefined || v === false ? '' : esc(v));
export const html = (s, ...v) => new Html(s.reduce((out, x, i) => out + x + (i < v.length ? part(v[i]) : ''), ''));

const whole = new Intl.NumberFormat('he-IL', { maximumFractionDigits: 0 });
const exact = new Intl.NumberFormat('he-IL', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
const signed = (n, f) => `${n < 0 ? '\u200e-' : ''}₪${f.format(Math.abs(n))}`;
export const money = (n) => signed(Math.round(n) || 0, whole);
export const moneyExact = (n) => signed(n, exact);
export const compact = (n) => (Math.abs(n) >= 1000 ? `${(n / 1000).toFixed(1).replace('.0', '')}K` : whole.format(n));
export const percent = (part, total) => (total > 0 ? `${Math.round((part / total) * 100)}%` : '');

const utc = (d) => new Date(`${d}T00:00:00Z`);
const f = (o) => new Intl.DateTimeFormat('he-IL', { timeZone: 'UTC', ...o });
const fMonth = f({ month: 'long', year: 'numeric' }), fShort = f({ month: 'short' }), fDay = f({ day: 'numeric', month: 'numeric', year: '2-digit' });
export const monthName = (ym) => fMonth.format(utc(`${ym}-01`));
export const monthShort = (ym) => fShort.format(utc(`${ym}-01`));
export const dayName = (d) => fDay.format(utc(d));

export const daysIn = (ym) => { const [y, m] = ym.split('-').map(Number); return new Date(Date.UTC(y, m, 0)).getUTCDate(); };
export const addMonths = (ym, n) => { const [y, m] = ym.split('-').map(Number); return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7); };
export const addDays = (d, n) => new Date(utc(d).getTime() + n * 86_400_000).toISOString().slice(0, 10);
export function monthsBack(day, n) {
  const ym = addMonths(day.slice(0, 7), -n);
  return addDays(`${ym}-${String(Math.min(Number(day.slice(8)), daysIn(ym))).padStart(2, '0')}`, 1);
}

export function rangeOf(filter, today) {
  switch (filter.period) {
    case 'month': return { from: `${today.slice(0, 7)}-01`, to: today };
    case 'prev': { const ym = addMonths(today.slice(0, 7), -1); return { from: `${ym}-01`, to: `${ym}-${daysIn(ym)}` }; }
    case '1': return { from: addDays(today, -29), to: today };
    case '3': case '12': return { from: monthsBack(today, Number(filter.period)), to: today };
    default: {
      const from = filter.from || `${today.slice(0, 7)}-01`, to = filter.to || today;
      return from <= to ? { from, to } : { from: to, to: from };
    }
  }
}

export const counted = (t) => !t.excluded && t.amount !== null;
export const sum = (list) => list.reduce((s, t) => s + t.amount, 0);
export function groupSum(list, key) {
  const m = new Map();
  for (const t of list) m.set(t[key], (m.get(t[key]) || 0) + t.amount);
  return m;
}

export async function api(method, path, body) {
  let res;
  try {
    res = await fetch(`/api${path}`, { method, headers: { 'X-App': '1', ...(body && { 'Content-Type': 'application/json' }) }, body: body && JSON.stringify(body) });
  } catch {
    throw new Error('אין חיבור לשרת. בדקו את האינטרנט ונסו שוב.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || 'משהו השתבש'), { status: res.status });
  return data;
}
