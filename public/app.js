import { addMonths, api, counted, dayName, daysIn, groupSum, html, money, moneyExact, monthName, percent, rangeOf, sum } from './lib.js';
import { bars, donut, monthColumns } from './charts.js';
import { cancelExpense, forget, keyIn, needs, pair, sendExpense, snapshot } from './viewer.js';

const $ = (s, root = document) => root.querySelector(s);
const root = $('#app');
// cloud: האתר המלא בשרת. local: האתר המלא במחשב. viewer: צפייה בלבד מהטלפון
const MODE = document.documentElement.dataset.mode;
const VIEWER = MODE === 'viewer', LOCAL = MODE === 'local';
const PAGES = { overview: 'סקירה', analytics: 'ניתוח', transactions: 'עסקאות', settings: 'הגדרות' };
// איורים קטנים לקישוט בלבד. השם הכתוב הוא מה שקורא מסך מקריא
const icon = (d) => html`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
const ICONS = {
  overview: icon('M4 11l8-7 8 7v8a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z'),
  analytics: icon('M12 3a9 9 0 1 0 9 9h-9zM16 3.5A9 9 0 0 1 20.500 8H16z'),
  transactions: icon('M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6'),
  settings: icon('M4 7h9M17 7h3M4 17h3M11 17h9M13 7a2 2 0 1 0 4 0 2 2 0 1 0-4 0M7 17a2 2 0 1 0 4 0 2 2 0 1 0-4 0'),
};
const MARK = html`<svg class="mark" viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="10" fill="#0A5D56"/><circle cx="16" cy="16" r="8" fill="none" stroke="#7FD0C5" stroke-width="5"/><path d="M16 8a8 8 0 0 1 8 8" fill="none" stroke="#F2A877" stroke-width="5"/></svg>`;
const PERIODS = [['month', 'החודש'], ['prev', 'חודש קודם'], ['1', '30 יום'], ['3', '3 חודשים'], ['12', 'שנה'], ['custom', 'תאריכים']];
const NONE = { id: 0, name: 'לא מסווג', color: '#B3BECA' };
const FRESH = { period: 'month', from: '', to: '', owner: 'all', cards: [], hidden: [] };

let S;
const saved = () => { try { return JSON.parse(localStorage.getItem('filter')) || {}; } catch { return {}; } };
let filter = { ...FRESH, ...saved() };
let list = { search: '', sort: 'date', limit: 100 };
let poll;
let month = null; // החודש שמוצג בסקירה. null הוא החודש הנוכחי
let beforeDrill = null; // הסינון שהיה לפני מעבר מגרף לעסקאות

const page = () => (location.hash.slice(1) in PAGES ? location.hash.slice(1) : 'overview');
const solo = () => S.people.length === 1;
const cat = (id) => S.categories.find((c) => c.id === id) || NONE;
const owners = () => [...S.people.map((p) => ({ id: String(p.id), name: p.name, color: p.color })), ...(solo() ? [] : [{ id: 'shared', name: 'משותף', color: '#7F95A6' }])];
const ownerName = (id) => owners().find((o) => o.id === id)?.name || 'משותף';
const cardName = (c) => c.label || `${S.companies[c.company].name} ${c.number.slice(-4)}`;
const source = (t) => {
  const c = S.cards.find((x) => x.id === t.card_id);
  return c ? cardName(c) : t.source === 'recurring' ? 'הוצאה קבועה' : t.by_card ? 'נוסף ידנית, באשראי' : 'נוסף ידנית';
};

/* ---------- סינון ---------- */
function setFilter(change) {
  filter = { ...filter, ...change };
  localStorage.setItem('filter', JSON.stringify(beforeDrill || filter));
  list.limit = 100;
  render();
}
const byWho = (t) => (filter.owner === 'all' || t.owner === filter.owner) && (!filter.cards.length || filter.cards.includes(t.card_id || 0));
const visible = (t) => !filter.hidden.includes(t.category_id || 0);
const inRange = ({ from, to }) => (t) => t.date >= from && t.date <= to;

const catTools = () => html`<div class="cat-tools"><button class="link" data-act="cats-none">ניקוי הכול</button><button class="link" data-act="cats-all">סימון הכול</button></div>`;
const onlyButton = (c) => html`<button type="button" class="link only" data-act="cats-only" data-id="${c.id}" aria-label="רק ${c.name}">רק</button>`;
function catsLabel(cats) {
  const on = cats.filter((c) => !filter.hidden.includes(c.id));
  if (on.length === cats.length) return 'כל הקטגוריות';
  if (!on.length) return 'לא נבחרו קטגוריות';
  return on.length <= 2 ? on.map((c) => c.name).join(', ') : `${on.length} מתוך ${cats.length} קטגוריות`;
}

function filterBar() {
  const cardOptions = [...S.cards.map((c) => [c.id, cardName(c)]), [0, 'ללא כרטיס']];
  const cats = [...S.categories, NONE];
  return html`<section class="panel filters" aria-label="סינון">
    <div class="row">
      <div class="seg periods" role="group" aria-label="תקופה">${PERIODS.map(([id, name]) => html`<button data-act="period" data-id="${id}" aria-pressed="${filter.period === id}">${name}</button>`)}</div>
      ${filter.period === 'custom' && html`<div class="row">
        <input type="date" aria-label="מתאריך" data-change="from" value="${rangeOf(filter, S.today).from}">
        <span>עד</span><input type="date" aria-label="עד תאריך" data-change="to" value="${rangeOf(filter, S.today).to}"></div>`}
    </div>
    <div class="row">
      ${!solo() && html`<div class="seg" role="group" aria-label="של מי">${[{ id: 'all', name: 'כולם' }, ...owners()].map((o) => html`<button data-act="owner" data-id="${o.id}" aria-pressed="${filter.owner === o.id}">${o.name}</button>`)}</div>`}
      <details class="pop" data-pop="cards"><summary class="btn">${filter.cards.length ? `${filter.cards.length} אמצעי תשלום` : 'כל הכרטיסים'} <span class="caret" aria-hidden="true">▾</span></summary>
        <div class="pop-body">${cardOptions.map(([id, name]) => html`<label class="check"><input type="checkbox" data-change="card" value="${id}" ${filter.cards.includes(id) ? 'checked' : ''}>${name}</label>`)}</div></details>
      <details class="pop" data-pop="cats"><summary class="btn">${catsLabel(cats)} <span class="caret" aria-hidden="true">▾</span></summary>
        <div class="pop-body">${catTools()}${cats.map((c) => html`<div class="cat-row"><label class="check"><input type="checkbox" data-change="category" value="${c.id}" ${filter.hidden.includes(c.id) ? '' : 'checked'}><span class="dot" style="background:${c.color};margin:0"></span>${c.name}</label>${onlyButton(c)}</div>`)}</div></details>
      ${JSON.stringify(filter) !== JSON.stringify(FRESH) && html`<button class="link" data-act="reset">ניקוי הסינון</button>`}
    </div></section>`;
}

/* ---------- רכיבים ---------- */
const amountText = (t) => (t.amount === null ? `${t.original_amount} ${t.original_currency}` : moneyExact(t.amount));
const txRow = (t, brief = false) => html`<button class="tx ${brief ? 'brief' : ''} ${t.excluded ? 'out' : ''}" data-act="edit" data-id="${t.id}">
  <span class="num when">${dayName(t.date)}</span>
  <span class="what">${t.description}${t.installments ? html` <span class="tag">תשלום ${t.installment} מתוך ${t.installments}</span>` : ''}${t.excluded ? html` <span class="tag">לא נספר</span>` : ''}${t.amount === null ? html` <span class="tag">חסר סכום בשקלים</span>` : ''}${t.pending ? html` <span class="tag">ממתינה למחשב</span>` : ''}
    <small>${brief ? html`<span class="dot small" style="background:${cat(t.category_id).color}"></span>${cat(t.category_id).name}` : source(t)}${!solo() ? html`<span class="${brief ? '' : 'narrow'}"> · ${ownerName(t.owner)}</span>` : ''}${t.note ? ` · ${t.note}` : ''}</small></span>
  ${!brief && html`<span class="cat"><span class="dot" style="background:${cat(t.category_id).color}"></span>${cat(t.category_id).name}</span><span class="who">${solo() ? '' : ownerName(t.owner)}</span>`}
  <span class="num">${amountText(t)}</span></button>`;

const addButton = () => (!VIEWER || S.canAdd) && html`<button class="btn primary" data-act="add">הוספת הוצאה</button>`;
const doubtNotice = () => S.doubts?.length > 0 && html`<div class="notice"><span>${S.doubts.length === 1 ? 'הוצאה אחת שהוספתם אולי כבר הגיעה' : `${S.doubts.length} הוצאות שהוספתם אולי כבר הגיעו`} מחברת האשראי.</span><button class="btn" data-act="doubt">לבדיקה</button></div>`;
const stale = () => VIEWER && Date.now() - Date.parse(S.publishedAt) > 3 * 86_400_000 && html`<div class="notice warn"><span>הנתונים מ-${stamp(S.publishedAt)}. הם יתעדכנו כשהמחשב יידלק.</span></div>`;
const emptyData = () => VIEWER ? html`<div class="panel empty"><h2>עוד אין הוצאות</h2><p>הן יופיעו אחרי הייבוא הראשון במחשב.</p>${addButton()}</div>` : html`<div class="panel empty"><h2>עוד אין הוצאות</h2><p>חברו כרטיס אשראי בהגדרות, או הוסיפו הוצאה ידנית.</p>
  <div class="row"><a class="btn primary" href="#settings">חיבור כרטיס</a><button class="btn" data-act="add">הוספת הוצאה</button></div></div>`;

/* ---------- סקירה ---------- */
function overview() {
  const latest = S.today.slice(0, 7), ym = month || latest, current = ym === latest, prev = addMonths(ym, -1);
  const day = current ? Number(S.today.slice(8)) : daysIn(ym), end = `${ym}-${String(day).padStart(2, '0')}`;
  const oldest = S.transactions.at(-1)?.date.slice(0, 7) || latest;
  const all = S.transactions.filter(counted);
  const now = all.filter(inRange({ from: `${ym}-01`, to: end }));
  // בחודש הנוכחי משווים לאותו מספר ימים בחודש הקודם, אחרת חודש חלקי נראה תמיד זול
  const before = sum(all.filter(inRange({ from: `${prev}-01`, to: `${prev}-${String(current ? Math.min(day, daysIn(prev)) : daysIn(prev)).padStart(2, '0')}` })));
  const total = sum(now), diff = total - before, mine = groupSum(now, 'owner');
  const top = [...groupSum(now, 'category_id')].map(([id, value]) => ({ ...cat(id), value })).filter((r) => r.value > 0).sort((a, b) => b.value - a.value).slice(0, 6);
  const unsorted = S.transactions.filter((t) => !t.category_id && counted(t)).length;
  const recent = now.length ? S.transactions.filter(inRange({ from: `${ym}-01`, to: end })) : [];
  const lastActive = !now.length && all.find((t) => t.date < `${ym}-01`)?.date.slice(0, 7);
  const importing = S.connections.some((c) => ['queued', 'syncing'].includes(c.status));
  const updated = S.connections.map((c) => c.last_success).filter(Boolean).sort().at(-1);
  const broken = S.connections.filter((c) => c.status === 'error').length;
  return html`<div class="head"><div><div class="month-nav">
      <button class="btn icon" data-act="month" data-id="${prev}" aria-label="לחודש הקודם, ${monthName(prev)}" ${ym <= oldest ? 'disabled' : ''}><span aria-hidden="true">›</span></button>
      <h1 aria-live="polite">${monthName(ym)}</h1>
      <button class="btn icon" data-act="month" data-id="${addMonths(ym, 1)}" aria-label="לחודש הבא" ${current ? 'disabled' : ''}><span aria-hidden="true">‹</span></button>
      ${!current && html`<button class="link" data-act="month" data-id="${latest}">לחודש הנוכחי</button>`}</div>
    <p class="muted">${current ? `1 עד ${day} בחודש` : 'חודש מלא'}${importing ? ' · מייבא עכשיו עסקאות…' : updated ? ` · עודכן ${stamp(updated)}` : ''}</p></div>${addButton()}</div>
    ${stale()}${doubtNotice()}
    ${broken > 0 && html`<div class="notice warn"><span>${broken === 1 ? 'חיבור אחד לא התעדכן.' : `${broken} חיבורים לא התעדכנו.`} הסכומים עשויים להיות חלקיים.${VIEWER ? ' אפשר לתקן במחשב.' : ''}</span>${!VIEWER && html`<a class="btn" href="#settings">לבדיקה</a>`}</div>`}
    ${!S.transactions.length ? emptyData() : html`
    ${!now.length && html`<div class="notice"><span>אין הוצאות ב${monthName(ym)}.</span>${lastActive && html`<button class="btn" data-act="month" data-id="${lastActive}">ל${monthName(lastActive)}</button>`}</div>`}
    <section class="totals" aria-label="סיכום החודש">
      <div><span>סך ההוצאות</span><b class="num">${money(total)}</b>
        <span class="muted">${before > 0 ? html`<span class="num">${money(Math.abs(diff))}</span> ${diff >= 0 ? 'יותר' : 'פחות'} ${current ? 'מאותם ימים ב' : 'מ'}${monthName(prev)}` : 'אין נתונים מהחודש הקודם להשוואה'}</span></div>
      ${!solo() && owners().map((o) => html`<div><span><span class="dot" style="background:${o.color}"></span>${o.name}</span><b class="num">${money(mine.get(o.id) || 0)}</b><span class="muted">${percent(mine.get(o.id) || 0, total)}</span></div>`)}
      <div><span>ממוצע ליום</span><b class="num">${money(total / day)}</b><span class="muted">${current ? 'עד כה החודש' : `לאורך ${day} ימים`}</span></div>
    </section>
    ${unsorted > 0 && !VIEWER && html`<div class="notice"><span>${unsorted === 1 ? 'עסקה אחת מחכה' : `${unsorted} עסקאות מחכות`} לקטגוריה. סיווג אחד מלמד את כל החיובים הבאים מאותו בית עסק.</span><button class="btn" data-act="unsorted">לסיווג</button></div>`}
    <div class="two">
      <section class="panel"><div class="panel-head"><h2>לאן הלך הכסף</h2><a href="#analytics" class="link">לניתוח המלא</a></div>
        ${top.length ? bars(top, 'month-category') : html`<p class="muted">אין הוצאות בחודש הזה.</p>`}</section>
      <section class="panel"><div class="panel-head"><h2>${recent.length && !current ? 'העסקאות האחרונות בחודש' : 'עסקאות אחרונות'}</h2><a href="#transactions" class="link">לכל העסקאות</a></div>
        ${(recent.length ? recent : S.transactions).slice(0, 6).map((t) => txRow(t, true))}</section>
    </div>`}`;
}

/* ---------- ניתוח ---------- */
function analytics() {
  if (!S.transactions.length) return html`<h1>ניתוח</h1>${emptyData()}`;
  const range = rangeOf(filter, S.today);
  const who = S.transactions.filter((t) => counted(t) && byWho(t));
  const period = who.filter(inRange(range));
  const shown = period.filter(visible);
  const total = sum(shown);
  const rows = [...groupSum(period, 'category_id')].map(([id, value]) => ({ ...cat(id), value, on: !filter.hidden.includes(id || 0) })).sort((a, b) => b.value - a.value);

  // בטווח קצר עמודה אחת לא אומרת כלום, ולכן מציגים לפחות חצי שנה
  const end = range.to.slice(0, 7);
  const short = range.from.slice(0, 7) > addMonths(end, -2);
  const first = short ? addMonths(end, -5) : range.from.slice(0, 7);
  const months = [];
  for (let ym = first; ym <= end; ym = addMonths(ym, 1)) {
    const from = short || ym !== first ? `${ym}-01` : range.from;
    const last = `${ym}-${daysIn(ym)}`, to = ym === end && range.to < last ? range.to : last;
    months.push({ ym, partial: from > `${ym}-01` || to < last, value: sum(who.filter((t) => visible(t) && t.date >= from && t.date <= to)) });
  }

  const cols = owners();
  const cell = (id, o) => sum(shown.filter((t) => (t.category_id || 0) === id && t.owner === o));
  const biggest = [...shown].sort((a, b) => b.amount - a.amount).slice(0, 10);
  const foreign = S.transactions.filter((t) => t.amount === null && !t.excluded && byWho(t) && inRange(range)(t)).length;

  return html`<div class="head"><div><h1>ניתוח</h1><p class="muted">${dayName(range.from)} עד ${dayName(range.to)}</p></div></div>
    ${filterBar()}
    ${foreign > 0 && html`<div class="notice warn"><span>${foreign} עסקאות במטבע זר לא נכללות בסכומים, כי עוד אין להן סכום בשקלים.</span><a class="btn" href="#transactions">לעסקאות</a></div>`}
    <section class="panel"><div class="panel-head"><h2>הוצאות לפי קטגוריה</h2><span class="muted">הסימון קובע מה נכלל בכל הגרפים</span></div>
      ${rows.length ? html`<div class="donut"><div>${total > 0 ? donut(rows.filter((r) => r.on), total) : html`<p class="empty">${rows.some((r) => r.on) ? 'אין הוצאות להצגה' : 'סמנו קטגוריה אחת או יותר כדי לראות נתונים'}</p>`}</div>
        <div>${catTools()}<ul class="legend">${rows.map((r) => html`<li class="${r.on ? '' : 'off'}"><label class="hit"><input type="checkbox" data-change="category" value="${r.id}" ${r.on ? 'checked' : ''} aria-label="הצגת ${r.name}"></label>
          <span class="dot" style="background:${r.color}"></span><button class="link" data-act="open-category" data-id="${r.id}">${r.name}</button>${onlyButton(r)}
          <span class="num">${money(r.value)}</span><span class="num muted">${r.on ? percent(r.value, total) : ''}</span></li>`)}</ul></div></div>` : html`<p class="empty">אין הוצאות בטווח ובסינון שנבחרו</p>`}</section>
    <section class="panel"><div class="panel-head"><h2>סך ההוצאות בכל חודש</h2><span class="muted">${short ? 'ששת החודשים האחרונים בטווח' : ''}${months.some((m) => m.partial) ? `${short ? '. ' : ''}עמודה בהירה: חודש חלקי` : ''}</span></div>
      ${monthColumns(months)}</section>
    <section class="panel"><div class="panel-head"><h2>${solo() ? 'סכומים לפי קטגוריה' : 'מי הוציא על מה'}</h2></div>
      <div class="scroll" tabindex="0" role="region" aria-label="טבלת סכומים לפי קטגוריה"><table><thead><tr><th>קטגוריה</th>${!solo() && cols.map((o) => html`<th class="n">${o.name}</th>`)}<th class="n">סך הכול</th></tr></thead>
        <tbody>${rows.filter((r) => r.on).map((r) => html`<tr><td><span class="dot" style="background:${r.color}"></span>${r.name}</td>${!solo() && cols.map((o) => html`<td class="n num">${cell(r.id, o.id) ? money(cell(r.id, o.id)) : '–'}</td>`)}<td class="n num">${money(r.value)}</td></tr>`)}</tbody>
        <tfoot><tr><td>סך הכול</td>${!solo() && cols.map((o) => html`<td class="n num">${money(sum(shown.filter((t) => t.owner === o.id)))}</td>`)}<td class="n num">${money(total)}</td></tr></tfoot></table></div></section>
    <section class="panel"><div class="panel-head"><h2>העסקאות הגדולות</h2></div>${biggest.length ? biggest.map((t) => txRow(t)) : html`<p class="empty">אין עסקאות להצגה</p>`}</section>`;
}

/* ---------- עסקאות ---------- */
function matching() {
  const q = list.search.trim().toLowerCase();
  const found = S.transactions.filter((t) => byWho(t) && visible(t) && inRange(rangeOf(filter, S.today))(t)
    && (!q || `${t.description} ${t.note || ''} ${t.memo || ''} ${cat(t.category_id).name} ${t.amount}`.toLowerCase().includes(q)));
  return list.sort === 'amount' ? found.sort((a, b) => (b.amount ?? Infinity) - (a.amount ?? Infinity)) : found;
}
function txList() {
  const found = matching();
  return html`<div class="panel-head"><span>${found.length === 1 ? 'עסקה אחת' : `${found.length} עסקאות`}, <b class="num">${money(sum(found.filter(counted)))}</b></span>
      <button class="link" data-act="export">הורדה לאקסל (CSV)</button></div>
    ${found.slice(0, list.limit).map((t) => txRow(t))}
    ${!found.length && html`<p class="empty">${allCats().every((c) => filter.hidden.includes(c)) ? 'לא נבחרו קטגוריות. סמנו אחת או יותר בסינון.' : list.search.trim() ? `לא נמצאו עסקאות עבור "${list.search.trim()}" בסינון הנוכחי.` : 'אין עסקאות בסינון הנוכחי.'}</p><p class="center"><button class="btn" data-act="search-all">${list.search.trim() ? 'חיפוש בכל התקופה' : 'הצגת כל העסקאות'}</button></p>`}
    ${found.length > list.limit && html`<div class="empty"><button class="btn" data-act="more">הצגת עוד</button></div>`}`;
}
const transactions = () => html`<div class="head"><h1>עסקאות</h1>${addButton()}</div>${doubtNotice()}
  ${!S.transactions.length ? emptyData() : html`${filterBar()}
  <div class="row"><input type="search" id="search" placeholder="חיפוש לפי בית עסק, קטגוריה או סכום" aria-label="חיפוש" value="${list.search}" style="flex:1;min-width:200px;width:auto">
    <div class="seg" role="group" aria-label="מיון"><button data-act="sort" data-id="date" aria-pressed="${list.sort === 'date'}">לפי תאריך</button><button data-act="sort" data-id="amount" aria-pressed="${list.sort === 'amount'}">לפי סכום</button></div></div>
  <section class="panel" id="tx-list">${txList()}</section>`}`;

/* ---------- הגדרות ---------- */
const ownerSelect = (value, attrs = '') => html`<select name="owner" aria-label="של מי" ${attrs}>${owners().map((o) => html`<option value="${o.id}" ${o.id === value ? 'selected' : ''}>${o.name}</option>`)}</select>`;
const catSelect = (value, extra = true) => html`<select name="categoryId" data-change="${extra ? 'pick-category' : ''}"><option value="">בחירת קטגוריה</option>${S.categories.map((c) => html`<option value="${c.id}" ${c.id === value ? 'selected' : ''}>${c.name}</option>`)}${extra && html`<option value="new">+ קטגוריה חדשה</option>`}</select>`;
const stamp = (iso) => new Date(iso).toLocaleString('he-IL', { day: 'numeric', month: 'numeric', year: '2-digit', hour: '2-digit', minute: '2-digit' });
const STATUS = { new: 'עוד לא יובא', queued: 'ממתין לייבוא', syncing: 'מייבא עכשיו…' };

const phonePanel = () => {
  const v = S.viewer;
  return html`<section class="panel"><div class="panel-head"><h2>צפייה מהטלפון</h2>${v.connected ? html`<button class="btn primary" data-act="phone-link">חיבור טלפון</button>` : html`<button class="btn primary" data-act="phone-setup">הגדרה</button>`}</div>
    ${v.connected ? html`<p class="${v.error ? 'error' : 'muted'}">${v.error || `${v.url.replace('https://', '')}${v.at ? ` · הועלה ${stamp(v.at)}` : ''}`}</p>
      <div class="row"><button class="btn" data-act="phone-publish">העלאה עכשיו</button><button class="link danger" data-act="phone-rotate">ניתוק כל הטלפונים</button><button class="link danger" data-act="phone-off">הפסקת הצפייה</button></div>`
    : html`<p class="muted">לטלפון עולה עותק מוצפן של ההוצאות, ואפשר גם להוסיף ממנו הוצאות. פרטי הכניסה לחברות נשארים במחשב.</p>`}</section>`;
};
const viewerSettings = () => html`<h1>הגדרות</h1><section class="panel"><div class="panel-head"><h2>הטלפון הזה</h2></div>
  <p class="muted">מכאן רואים הוצאות ומוסיפים חדשות. את כל השאר משנים במחשב.<br>הנתונים מ-${stamp(S.publishedAt)}.</p><p><button class="btn danger" data-act="phone-forget">ניתוק הטלפון הזה</button></p></section>`;

function settings() {
  if (VIEWER) return viewerSettings();
  return html`<h1>הגדרות</h1>
  <section class="panel"><div class="panel-head"><h2>חיבורים</h2><button class="btn primary" data-act="connect">חיבור חברה</button></div>
    ${S.connections.length ? html`<ul class="items">${S.connections.map((c) => html`<li><span class="grow"><b>${S.companies[c.company].name}</b>${!solo() ? ` · ${ownerName(c.owner)}` : ''}<br>
      <span class="${c.status === 'error' ? 'error' : 'muted'}">${STATUS[c.status] || c.error || `עודכן ${stamp(c.last_success)}`}</span></span>
      <button class="btn" data-act="sync" data-id="${c.id}" ${['syncing', 'queued'].includes(c.status) ? 'disabled' : ''}>ייבוא עכשיו</button>
      <button class="link" data-act="credentials" data-id="${c.id}">עדכון פרטים</button><button class="link danger" data-act="disconnect" data-id="${c.id}">ניתוק</button></li>`)}</ul>
      <p class="muted">${S.autoSyncHours ? `ייבוא אוטומטי כל ${S.autoSyncHours} שעות.` : 'הייבוא האוטומטי כבוי.'} עסקה נכנסת לכאן אחרי שחברת האשראי מאשרת אותה.</p>`
    : html`<p class="muted">מקס, כאל, ישראכרט ואמריקן אקספרס, וגם בנקים. כל הכרטיסים שבאותו חשבון מגיעים בחיבור אחד.</p>`}</section>
  ${LOCAL && S.viewer && phonePanel()}
  ${S.cards.length > 0 && html`<section class="panel"><div class="panel-head"><h2>כרטיסים וחשבונות</h2><span class="muted">שם לתצוגה${solo() ? '' : ', ולמי הכרטיס שייך'}</span></div>
    <ul class="items">${S.cards.map((c) => html`<li class="card-row"><span class="muted">${S.companies[c.company].name} ${c.number.slice(-4)}</span>
      <input data-change="card-label" data-id="${c.id}" value="${c.label || ''}" placeholder="שם לכרטיס" aria-label="שם לכרטיס ${c.number.slice(-4)}" maxlength="40">
      ${!solo() && ownerSelect(c.owner, html`data-change="card-owner" data-id="${c.id}"`)}</li>`)}</ul></section>`}
  <details class="panel fold" data-fold="categories"><summary><h2>קטגוריות</h2><span class="muted">${S.categories.length} · שמות וצבעים</span></summary>
    <ul class="items">${S.categories.map((c) => html`<li><input type="color" value="${c.color}" data-change="cat-color" data-id="${c.id}" aria-label="צבע של ${c.name}">
      <input value="${c.name}" data-change="cat-name" data-id="${c.id}" aria-label="שם הקטגוריה" maxlength="40"><button class="link danger" data-act="delete-category" data-id="${c.id}">מחיקה</button></li>`)}</ul>
    <form data-form="category" class="row"><input type="color" name="color" value="#5E8F88" aria-label="צבע"><input name="name" placeholder="קטגוריה חדשה" aria-label="קטגוריה חדשה" required maxlength="40" style="flex:1;width:auto;min-width:0"><button class="btn">הוספה</button></form></details>
  <details class="panel fold" data-fold="rules"><summary><h2>מה האפליקציה למדה</h2><span class="muted">${S.rules.length ? (S.rules.length === 1 ? 'כלל אחד' : `${S.rules.length} כללים`) : 'עוד אין כללים'}</span></summary>
    ${S.rules.length ? html`<ul class="items">${S.rules.map((r) => html`<li><span class="grow">${r.merchant}${r.amount !== null ? html` בסביבות <span class="num">${moneyExact(r.amount)}</span>` : ''}</span><span><span class="dot" style="background:${cat(r.category_id).color}"></span>${cat(r.category_id).name}</span><button class="link danger" data-act="delete-rule" data-id="${r.id}">מחיקה</button></li>`)}</ul>`
    : html`<p class="muted">כשמשנים קטגוריה לעסקה, האפליקציה זוכרת את הבחירה לחיובים הבאים. הכללים יופיעו כאן.</p>`}</details>
  <section class="panel"><div class="panel-head"><h2>הוצאות קבועות</h2><button class="btn" data-act="add-recurring">הוספה</button></div>
    ${S.recurring.length ? html`<ul class="items">${S.recurring.map((r) => html`<li><span class="grow">${r.description}, <span class="num">${moneyExact(r.amount)}</span> ב-${r.day} לחודש${!solo() ? ` · ${ownerName(r.owner)}` : ''}</span><button class="link danger" data-act="delete-recurring" data-id="${r.id}">הפסקה</button></li>`)}</ul>`
    : html`<p class="muted">לתשלומים שלא עוברים בכרטיס, כמו שכר דירה בהעברה או בצ׳ק. הם יתווספו לבד בכל חודש.</p>`}</section>
  <section class="panel"><div class="panel-head"><h2>אנשים</h2></div>
    <ul class="items">${S.people.map((p) => html`<li><input type="color" value="${p.color}" data-change="person-color" data-id="${p.id}" aria-label="צבע של ${p.name}"><input value="${p.name}" data-change="person-name" data-id="${p.id}" aria-label="שם" maxlength="30">${!solo() && html`<button class="link danger" data-act="delete-person" data-id="${p.id}">הסרה</button>`}</li>`)}</ul>
    <form data-form="person" class="row"><input name="name" placeholder="שם נוסף" aria-label="שם נוסף" required maxlength="30" style="flex:1;width:auto"><button class="btn">הוספה</button></form></section>
  <section class="panel"><div class="panel-head"><h2>${LOCAL ? 'גיבוי' : 'גיבוי ויציאה'}</h2></div>
    <div class="row">${!S.demo && html`<a class="btn" href="/api/backup" download>הורדת גיבוי</a>${!LOCAL && html`<button class="btn" data-act="logout">יציאה</button><button class="link danger" data-act="logout-all">יציאה מכל המכשירים</button>`}`}<span class="muted">הגיבוי כולל את כל ההוצאות. פרטי ההתחברות שבו מוצפנים.</span></div></section>`;
}

/* ---------- חלונות ---------- */
function dialog(content, onSubmit) {
  const d = document.createElement('dialog');
  d.setAttribute('aria-labelledby', 'dialog-title');
  d.innerHTML = html`<form method="dialog">${content}<p class="error" role="alert" hidden></p></form>`;
  document.body.append(d);
  d.addEventListener('close', () => d.remove());
  $('h2', d).id = 'dialog-title';
  // לחיצה מחוץ לחלון סוגרת אותו רק אם לא הוקלד בו כלום. גרירת סימון טקסט החוצה לא נחשבת
  let dirty = false, pressed = false;
  d.addEventListener('input', () => { dirty = true; });
  d.addEventListener('pointerdown', (e) => { pressed = e.target === d; });
  d.addEventListener('click', (e) => { if (e.target.closest('[data-close]') || (e.target === d && pressed && !dirty)) d.close(); });
  $('form', d).addEventListener('submit', async (e) => {
    e.preventDefault();
    const button = $('button[data-submit]', d), label = button.textContent;
    button.disabled = true;
    button.textContent = 'רגע…';
    try {
      await onSubmit(Object.fromEntries(new FormData(e.target)), d);
      d.close();
      await reload();
    } catch (err) {
      Object.assign($('.error', d), { textContent: err.message, hidden: false });
      button.disabled = false;
      button.textContent = label;
    }
  });
  d.showModal();
  return d;
}
const actions = (label, extra = '', danger = false) => html`<div class="row"><button class="btn ${danger ? 'destroy' : 'primary'}" data-submit>${label}</button><button type="button" class="btn" data-close ${danger ? 'autofocus' : ''}>ביטול</button>${extra}</div>`;
const confirmBox = (title, body, label, fn) => dialog(html`<h2>${title}</h2><p>${body}</p>${actions(label, '', true)}`, fn);

async function categoryId(data) {
  if (data.categoryId !== 'new') return data.categoryId ? Number(data.categoryId) : null;
  const used = new Set(S.categories.map((c) => c.color.toUpperCase()));
  const color = ['#8A5A78', '#5E8F88', '#C27C2C', '#3E7CB1', '#9C4F63', '#6B7F2A', '#7663B0'].find((c) => !used.has(c)) || '#5E8F88';
  return (await api('POST', '/categories', { name: data.newCategory, color })).id;
}
const newCat = html`<label class="field" data-new-category hidden>שם הקטגוריה החדשה<input name="newCategory" maxlength="40"></label>`;

function viewTx(t) {
  dialog(html`<h2>${t.description}</h2><p><b class="num">${amountText(t)}</b> · ${dayName(t.date)}</p>
    <p><span class="dot" style="background:${cat(t.category_id).color}"></span>${cat(t.category_id).name}${solo() ? '' : ` · ${ownerName(t.owner)}`}</p>
    <p class="muted">${source(t)}${t.excluded ? ' · לא נכלל בסכומים' : ''}${t.memo ? html`<br>${t.memo}` : ''}${t.note ? html`<br>${t.note}` : ''}</p>
    ${t.pending ? html`<p class="muted">תישמר במחשב כשהוא יידלק.</p>` : ''}
    <div class="row"><button type="button" class="btn" data-close autofocus>סגירה</button>${t.pending ? html`<button type="button" class="btn danger" data-act="cancel-tx" data-id="${t.id}">ביטול ההוצאה</button>` : ''}</div>`);
}
function editTx(t) {
  const foreign = t.source === 'import' && t.original_currency && t.original_currency !== 'ILS';
  const similar = S.transactions.filter((x) => x.merchant === t.merchant).length;
  const cardOwner = S.cards.find((c) => c.id === t.card_id)?.owner;
  dialog(html`<h2>${t.description}</h2>
    <p class="muted"><span class="num">${amountText(t)}</span> · ${dayName(t.date)} · ${source(t)}${foreign && t.amount !== null ? ` · במקור ${t.original_amount} ${t.original_currency}` : ''}${t.memo ? html`<br>${t.memo}` : ''}</p>
    <label class="field">קטגוריה${catSelect(t.category_id)}</label>${newCat}
    <fieldset><legend>על מה להחיל את הקטגוריה</legend>
      <label class="check"><input type="radio" name="scope" value="merchant" checked><span>כל החיובים מבית העסק ומסניפים שלו, גם בעתיד${similar > 1 ? ` (${similar} עד היום)` : ''}</span></label>
      ${t.amount !== null && html`<label class="check"><input type="radio" name="scope" value="amount"><span>רק חיובים ממנו בסביבות <span class="num">${moneyExact(Math.abs(t.amount))}</span>, גם בעתיד</span></label>`}
      <label class="check"><input type="radio" name="scope" value="one"><span>רק העסקה הזאת</span></label></fieldset>
    ${!solo() && html`<label class="field">של מי ההוצאה<select name="owner">${cardOwner && html`<option value="" ${t.own_owner === null ? 'selected' : ''}>לפי הכרטיס (${ownerName(cardOwner)})</option>`}${owners().map((o) => html`<option value="${o.id}" ${t.own_owner === o.id ? 'selected' : ''}>${o.name}</option>`)}</select></label>`}
    ${(foreign || t.source === 'manual') && html`<label class="field">סכום בשקלים<input name="amount" type="number" step="0.01" value="${t.amount ?? ''}" dir="ltr"></label>`}
    <label class="field">הערה<input name="note" maxlength="200" value="${t.note || ''}"></label>
    <label class="check"><input type="checkbox" name="excluded" ${t.excluded ? 'checked' : ''}>לא לכלול בסכומים (למשל העברה בינינו)</label>
    ${actions('שמירה', t.source === 'manual' && html`<button type="button" class="btn danger" data-act="delete-tx" data-id="${t.id}">מחיקה</button>`)}`,
  async (data) => {
    const picked = await categoryId(data);
    const change = { note: data.note, excluded: data.excluded === 'on' };
    if (!solo()) change.owner = data.owner || null;
    if (data.amount) change.amount = Number(data.amount);
    await api('PATCH', `/transactions/${t.id}`, change);
    if (picked && (picked !== t.category_id || data.scope !== 'merchant')) await api('POST', `/transactions/${t.id}/categorize`, { categoryId: picked, scope: data.scope });
    toast('נשמר');
  });
}

const expenseFields = html`<label class="field">על מה<input name="description" required maxlength="80"></label>`;
const ownerField = () => (solo() ? '' : html`<label class="field">של מי ההוצאה${ownerSelect('shared')}</label>`);
// הוצאה באשראי תגיע גם מחברת האשראי. הסימון מאפשר לחבר ביניהן ולא לספור פעמיים
const paidField = () => (S.cards.length || S.connections.length) > 0 && html`<fieldset><legend>איך שילמתם</legend>
  <label class="check"><input type="radio" name="paid" value="card" required><span>באשראי. כשהחיוב יגיע מחברת האשראי, הוא יחליף את ההוצאה הזאת.</span></label>
  <label class="check"><input type="radio" name="paid" value="other"><span>במזומן, בביט או בדרך אחרת</span></label></fieldset>`;
const ownerValue = (data) => data.owner || String(S.people[0].id);

function addTx() {
  const id = crypto.randomUUID(), today = VIEWER ? new Date().toLocaleDateString('en-CA') : S.today;
  dialog(html`<h2>הוספת הוצאה</h2>${expenseFields}
    <div class="grid2"><label class="field">סכום בשקלים<input name="amount" type="number" inputmode="decimal" step="0.01" required dir="ltr"></label><label class="field">תאריך<input name="date" type="date" required value="${today}"></label></div>
    ${paidField()}<label class="field">קטגוריה (לא חובה)${catSelect(null, !VIEWER)}</label>${newCat}${ownerField()}${actions('הוספה')}`,
  async (data) => {
    const expense = { description: data.description.trim(), date: data.date, amount: Number(data.amount), byCard: data.paid === 'card', categoryId: await categoryId(data), owner: ownerValue(data) };
    if (VIEWER) {
      if (!expense.description || !expense.amount) throw new Error('צריך למלא על מה וסכום');
      await sendExpense(id, expense);
      return toast('ההוצאה נוספה');
    }
    const { matched } = await api('POST', '/transactions', expense);
    toast(matched ? 'החיוב כבר הגיע מחברת האשראי, וההוצאה חוברה אליו' : 'ההוצאה נוספה');
  });
}
function askDoubt() {
  const { manual, imports } = S.doubts[0], t = find('transactions', manual);
  dialog(html`<h2>האם זו אותה הוצאה?</h2><p>הוספתם: <b>${t.description}</b>, <span class="num">${amountText(t)}</span>, ${dayName(t.date)}</p>
    <fieldset><legend>החיוב שהגיע מחברת האשראי</legend>${imports.map((id) => find('transactions', id)).map((x) => html`<label class="check"><input type="radio" name="importId" value="${x.id}" required><span>${x.description}, <span class="num">${amountText(x)}</span>, ${dayName(x.date)}</span></label>`)}
      <label class="check"><input type="radio" name="importId" value="none"><span>אף אחד מהם</span></label></fieldset>
    ${actions('שמירה')}`,
  async ({ importId }) => { await api('POST', `/transactions/${manual}/match`, { importId: importId === 'none' ? null : Number(importId) }); toast('נשמר'); });
}
function addRecurring() {
  dialog(html`<h2>הוצאה קבועה</h2>${expenseFields}
    <div class="grid2"><label class="field">סכום בשקלים<input name="amount" type="number" step="0.01" required dir="ltr"></label><label class="field">יום בחודש<input name="day" type="number" min="1" max="31" required value="1" dir="ltr"></label></div>
    <label class="field">החל מחודש<input name="start" type="month" required value="${S.today.slice(0, 7)}" placeholder="2026-01" pattern="\\d{4}-\\d{2}"></label>
    <label class="field">קטגוריה${catSelect(null)}</label>${newCat}${ownerField()}${actions('הוספה')}`,
  async (data) => {
    await api('POST', '/recurring', { ...data, amount: Number(data.amount), day: Number(data.day), categoryId: await categoryId(data), owner: ownerValue(data) });
    toast('ההוצאה הקבועה נוספה');
  });
}
const secret = (name, complete, extra = '') => html`<span class="secret"><input name="${name}" type="password" autocomplete="${complete}" required dir="ltr" ${extra}><button type="button" class="link" data-act="reveal" aria-label="הצגה של הסיסמה">הצגה</button></span>`;
const credentialFields = (company) => S.companies[company].fields.map((f) => html`<label class="field">${f.label}${f.secret ? secret(f.name, 'off') : html`<input name="${f.name}" required dir="ltr" autocomplete="off" autocapitalize="none" spellcheck="false" ${['id', 'card6Digits'].includes(f.name) ? html`inputmode="numeric"` : ''}>`}</label>`);
const safety = html`<p class="muted">הפרטים נשמרים מוצפנים ${LOCAL ? 'במחשב הזה בלבד' : 'בשרת שלכם'}, ומשמשים רק לכניסה לאתר של החברה כדי לקרוא עסקאות.</p>`;

function connect() {
  const groups = [['card', 'חברות אשראי'], ['bank', 'בנקים']];
  dialog(html`<h2>חיבור חברה</h2>
    <label class="field">חברה<select name="company" data-change="company">${groups.map(([kind, name]) => html`<optgroup label="${name}">${Object.entries(S.companies).filter(([, c]) => c.kind === kind).map(([id, c]) => html`<option value="${id}">${c.name}</option>`)}</optgroup>`)}</select></label>
    ${!solo() && html`<label class="field">של מי החשבון${ownerSelect(String(S.people[0].id))}</label>`}
    <div data-credentials style="display:grid;gap:14px">${credentialFields('max')}</div>${safety}${actions('חיבור וייבוא')}`,
  async ({ company, owner, ...credentials }) => {
    await api('POST', '/connections', { company, owner: owner || String(S.people[0].id), credentials });
    toast('החיבור נשמר. הייבוא הראשון לוקח כמה דקות.');
  });
}

/* ---------- אירועים ---------- */
const find = (key, id) => S[key].find((x) => x.id === Number(id));
function drill(change) {
  beforeDrill ||= filter;
  setFilter(change);
  if (page() !== 'transactions') location.hash = 'transactions';
}
const allCats = () => [...S.categories.map((c) => c.id), 0];
const mutate = async (method, path, body, message) => { await api(method, path, body); if (message) toast(message); await reload(); };

const ACT = {
  period: (id) => setFilter({ period: id }),
  owner: (id) => setFilter({ owner: id }),
  reset: () => setFilter(FRESH),
  month: (id) => { month = id >= S.today.slice(0, 7) ? null : id; render(); },
  'search-all': () => setFilter({ ...FRESH, period: 'custom', from: S.transactions.at(-1).date, to: S.today }),
  reload: () => location.reload(),
  reveal: (_id, el) => { const input = el.previousElementSibling, show = input.type === 'password'; input.type = show ? 'text' : 'password'; el.textContent = show ? 'הסתרה' : 'הצגה'; el.setAttribute('aria-label', show ? 'הסתרה של הסיסמה' : 'הצגה של הסיסמה'); },
  'cats-all': () => setFilter({ hidden: [] }),
  'cats-none': () => setFilter({ hidden: allCats() }),
  'cats-only': (id) => setFilter({ hidden: allCats().filter((c) => c !== Number(id)) }),
  sort: (id) => { list.sort = id; render(); },
  more: () => { list.limit += 200; render(); },
  edit: (id) => (VIEWER ? viewTx : editTx)(find('transactions', id)),
  add: () => { if (S.mustPair) throw new Error('כדי להוסיף מהטלפון צריך לסרוק שוב את הקוד מהמחשב: הגדרות, "חיבור טלפון".'); addTx(); },
  doubt: askDoubt,
  'cancel-tx': async (id, el) => { el.closest('dialog').close(); await cancelExpense(find('transactions', id).pending); toast('ההוצאה בוטלה'); await reload(); },
  'add-recurring': addRecurring,
  connect,
  export: exportCsv,
  'open-category': (id) => drill({ hidden: allCats().filter((c) => c !== Number(id)) }),
  'month-category': (id) => drill({ ...FRESH, ...(month && { period: 'custom', from: `${month}-01`, to: `${month}-${daysIn(month)}` }), hidden: allCats().filter((c) => c !== Number(id)) }),
  'open-month': (id) => drill({ period: 'custom', from: `${id}-01`, to: `${id}-${daysIn(id)}` }),
  unsorted: () => drill({ ...FRESH, period: 'custom', from: S.transactions.at(-1).date, to: S.today, hidden: S.categories.map((c) => c.id) }),
  sync: (id) => mutate('POST', `/connections/${id}/sync`, {}, 'הייבוא התחיל'),
  credentials: (id) => {
    const c = find('connections', id);
    dialog(html`<h2>עדכון פרטים: ${S.companies[c.company].name}</h2>${credentialFields(c.company)}${safety}${actions('שמירה וייבוא')}`,
      async (credentials) => { await api('PUT', `/connections/${id}/credentials`, { credentials }); toast('הפרטים עודכנו'); });
  },
  disconnect: (id) => confirmBox('לנתק את החיבור?', 'פרטי ההתחברות יימחקו והייבוא ייפסק. העסקאות שכבר יובאו יישארו.', 'ניתוק', () => api('DELETE', `/connections/${id}`)),
  'delete-category': (id) => confirmBox(`למחוק את "${find('categories', id).name}"?`, 'העסקאות יחזרו לזיהוי האוטומטי, והכללים של הקטגוריה יימחקו.', 'מחיקה', () => api('DELETE', `/categories/${id}`)),
  'delete-person': (id) => confirmBox(`להסיר את ${find('people', id).name}?`, 'הכרטיסים וההוצאות יעברו ל"משותף". אי אפשר לבטל.', 'הסרה', () => api('DELETE', `/people/${id}`)),
  'delete-recurring': (id) => confirmBox('להפסיק את ההוצאה הקבועה?', 'חיובים שכבר נוספו יישארו.', 'הפסקה', () => api('DELETE', `/recurring/${id}`)),
  'delete-rule': (id) => mutate('DELETE', `/rules/${id}`, null, 'הכלל נמחק'),
  'delete-tx': (id, el) => { el.closest('dialog').close(); confirmBox('למחוק את ההוצאה?', 'אי אפשר לבטל את המחיקה.', 'מחיקה', () => api('DELETE', `/transactions/${id}`)); },
  'logout-all': () => confirmBox('לצאת מכל המכשירים?', 'בכל טלפון ומחשב יהיה צריך להזין שוב את הסיסמה, גם כאן.', 'יציאה מהכול', () => api('POST', '/logout-all')),
  'phone-setup': async () => {
    const { secret: code } = await api('POST', '/viewer/secret', {});
    dialog(html`<h2>צפייה מהטלפון</h2>
      <p>1. מעתיקים את קוד ההעלאה, ומדביקים אותו ב-Railway במשתנה <b dir="ltr">UPLOAD_SECRET</b>.</p>
      <div class="row"><button type="button" class="btn" data-act="copy" data-id="${code}">העתקת קוד ההעלאה</button></div>
      <label class="field">2. הכתובת של שרת הצפייה<input name="url" required dir="ltr" placeholder="https://…up.railway.app" autocomplete="off" autocapitalize="none" spellcheck="false"></label>
      ${actions('בדיקה וחיבור')}`, async ({ url }) => { await api('POST', '/viewer/connect', { url }); toast('מחובר. עכשיו אפשר לחבר טלפון.'); });
  },
  'phone-link': async () => {
    const { size, path } = await api('POST', '/viewer/link', {});
    dialog(html`<h2>חיבור טלפון</h2><p>סורקים עם המצלמה של הטלפון.</p>
      <svg class="qr" viewBox="-3 -3 ${size + 6} ${size + 6}" role="img" aria-label="קוד QR לחיבור הטלפון" shape-rendering="crispEdges"><path d="M-3-3h${size + 6}v${size + 6}h-${size + 6}z" fill="#fff"/><path d="${path}" fill="#000"/></svg>
      <p class="muted">מי שסורק את הקוד יכול לראות את כל ההוצאות. לא מצלמים אותו ולא שולחים אותו הלאה.</p>
      <div class="row"><button type="button" class="btn" data-close autofocus>סגירה</button></div>`);
  },
  'phone-publish': () => mutate('POST', '/viewer/publish', {}, 'הועלה'),
  'phone-rotate': () => confirmBox('לנתק את כל הטלפונים?', 'כל טלפון יצטרך לסרוק קוד חדש. מתאים אם טלפון אבד.', 'ניתוק', () => api('POST', '/viewer/rotate', {})),
  'phone-off': () => confirmBox('להפסיק את הצפייה מהטלפון?', 'העותק המוצפן יימחק מהשרת. ההוצאות במחשב לא ישתנו.', 'הפסקה', () => api('DELETE', '/viewer')),
  'phone-forget': () => confirmBox('לנתק את הטלפון הזה?', 'כדי לחזור צריך לסרוק שוב קוד מהמחשב.', 'ניתוק', forget),
  copy: async (code) => { await navigator.clipboard.writeText(code); toast('הועתק'); },
  logout: async () => { await api('POST', '/logout'); location.reload(); },
};
const toggle = (arr, v, on) => (on ? [...new Set([...arr, v])] : arr.filter((x) => x !== v));
const CHANGE = {
  from: (el) => el.value && setFilter({ from: el.value, to: rangeOf(filter, S.today).to }),
  to: (el) => el.value && setFilter({ to: el.value, from: rangeOf(filter, S.today).from }),
  card: (el) => setFilter({ cards: toggle(filter.cards, Number(el.value), el.checked) }),
  category: (el) => setFilter({ hidden: toggle(filter.hidden, Number(el.value), !el.checked) }),
  'card-label': (el) => mutate('PATCH', `/cards/${el.dataset.id}`, { label: el.value }, 'נשמר'),
  'card-owner': (el) => mutate('PATCH', `/cards/${el.dataset.id}`, { owner: el.value }, 'נשמר'),
  'cat-color': (el) => mutate('PATCH', `/categories/${el.dataset.id}`, { color: el.value }, 'הצבע נשמר'),
  'cat-name': (el) => mutate('PATCH', `/categories/${el.dataset.id}`, { name: el.value }, 'נשמר'),
  'person-color': (el) => mutate('PATCH', `/people/${el.dataset.id}`, { color: el.value }, 'הצבע נשמר'),
  'person-name': (el) => mutate('PATCH', `/people/${el.dataset.id}`, { name: el.value }, 'נשמר'),
  company: (el) => { $('[data-credentials]', el.form).innerHTML = html`${credentialFields(el.value)}`; },
  'pick-category': (el) => {
    const box = $('[data-new-category]', el.form), on = el.value === 'new';
    box.hidden = !on;
    $('input', box).required = on;
    if (on) $('input', box).focus();
  },
};
const guard = async (fn) => { try { await fn(); } catch (e) { toast(e.message, true); if (S) await reload().catch(() => {}); } };

document.addEventListener('click', (e) => {
  // קודם סוגרים תפריטים אחרים. הפעולה מציירת מחדש, ואז הלחיצה כבר לא נראית כאילו היא בתוך התפריט
  document.querySelectorAll('.pop[open]').forEach((p) => { if (!p.contains(e.target)) p.open = false; });
  const el = e.target.closest('[data-act]');
  if (el) guard(() => ACT[el.dataset.act](el.dataset.id, el));
});
document.addEventListener('keydown', (e) => {
  const pop = e.key === 'Escape' && $('.pop[open]');
  if (pop) { pop.open = false; $('summary', pop).focus(); }
});
document.addEventListener('change', (e) => { const fn = CHANGE[e.target.dataset?.change]; if (fn) guard(() => fn(e.target)); });
document.addEventListener('input', (e) => { if (e.target.id === 'search') { list.search = e.target.value; list.limit = 100; $('#tx-list').innerHTML = txList(); } });
document.addEventListener('submit', (e) => {
  const kind = e.target.dataset.form;
  if (!kind) return;
  e.preventDefault();
  const data = Object.fromEntries(new FormData(e.target));
  guard(() => mutate('POST', kind === 'person' ? '/people' : '/categories', data, 'נוסף'));
});
window.addEventListener('hashchange', () => {
  if (VIEWER && location.hash.startsWith('#k=')) return location.reload(); // סריקה חוזרת כשהאתר כבר פתוח
  if (!S) return; // מסך הכניסה עדיין פתוח
  if (beforeDrill && page() !== 'transactions') {
    const back = beforeDrill;
    beforeDrill = null;
    setFilter(back);
  } else render();
  scrollTo(0, 0);
  $('main')?.focus({ preventScroll: true }); // קורא מסך ומקלדת ממשיכים מתחילת העמוד החדש
});

const tip = $('#tip');
function showTip(el, x, y) {
  tip.textContent = el.dataset.tip;
  tip.hidden = false;
  const b = tip.getBoundingClientRect();
  tip.style.left = `${Math.min(Math.max(8, x - b.width / 2), innerWidth - b.width - 8)}px`;
  tip.style.top = `${Math.max(8, y - b.height - 14)}px`;
}
// בעכבר מספיק מעבר. במגע רק לחיצה מציגה נתונים, כדי שאפשר יהיה לגלול מעל הגרפים
const tipAt = (e, selector) => { const el = e.target.closest?.(selector); if (el) showTip(el, e.clientX, e.clientY); else tip.hidden = true; };
document.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse') tipAt(e, '[data-tip]'); });
document.addEventListener('click', (e) => tipAt(e, '.donut path'));
document.addEventListener('scroll', () => { tip.hidden = true; }, { passive: true });
document.addEventListener('focusin', (e) => { const el = e.target.closest('[data-tip]'); if (el?.matches(':focus-visible')) { const b = el.getBoundingClientRect(); showTip(el, b.x + b.width / 2, b.y + 40); } else if (e.target.matches(':focus-visible')) tip.hidden = true; });

let toastTimer;
function toast(message, bad = false) {
  const el = $('#toast');
  el.textContent = message;
  el.classList.toggle('bad', bad);
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), bad ? 7000 : 3500);
}

function exportCsv() {
  // גרש בתחילת תא מונע מאקסל להריץ טקסט כנוסחה
  const cell = (v) => { const s = String(v ?? ''); return `"${(typeof v === 'string' && /^[=+\-@\t\r]/.test(s) ? `'${s}` : s).replaceAll('"', '""')}"`; };
  const rows = [['תאריך', 'תיאור', 'סכום בשקלים', 'קטגוריה', 'של מי', 'אמצעי תשלום', 'הערה', 'נספר'],
    ...matching().map((t) => [t.date, t.description, t.amount, cat(t.category_id).name, ownerName(t.owner), source(t), t.note, t.excluded ? 'לא' : 'כן'])];
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([`\ufeff${rows.map((r) => r.map(cell).join(',')).join('\r\n')}`], { type: 'text/csv' }));
  a.download = `expenses-${S.today}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/* ---------- טעינה ---------- */
function render() {
  const open = $('.pop[open]')?.dataset.pop;
  const folds = [...document.querySelectorAll('.fold[open]')].map((d) => d.dataset.fold);
  const scroll = $('.pop[open] .pop-body')?.scrollTop;
  // הציור מחדש מחליף את הרכיבים, ולכן מחזירים את המיקוד למי שמנווט במקלדת
  const at = document.activeElement?.dataset || {};
  const focus = (at.act || at.change) && `${['.pop', '.donut'].find((x) => document.activeElement.closest(x)) || ''} ${at.act ? `[data-act="${at.act}"]${at.id ? `[data-id="${at.id}"]` : ''}` : `[data-change="${at.change}"][value="${document.activeElement.value}"]`}`;
  const current = page();
  root.innerHTML = html`<header class="top"><div class="top-in"><span class="brand">${MARK}הוצאות הבית</span>
      <nav class="nav" aria-label="ראשי">${Object.entries(PAGES).map(([id, name]) => html`<a href="#${id}" ${id === current ? html`aria-current="page"` : ''}>${ICONS[id]}${name}</a>`)}</nav></div>
    ${S.demo && html`<div class="banner">הדגמה: כל הנתונים מומצאים, ושינויים נמחקים כשסוגרים את השרת.</div>`}
    ${S.storageWarning && html`<div class="banner"><b>לא מחובר אחסון קבוע.</b> צריך להוסיף Volume ב-Railway, אחרת כל הנתונים יימחקו בפריסה הבאה.</div>`}</header>
    <main tabindex="-1">${{ overview, analytics, transactions, settings }[current]()}</main>`;
  document.title = `${PAGES[current]} · הוצאות הבית`;
  folds.forEach((id) => { const d = $(`[data-fold=${id}]`); if (d) d.open = true; });
  if (open) { const p = $(`[data-pop=${open}]`); if (p) { p.open = true; $('.pop-body', p).scrollTop = scroll; } }
  if (focus) $(focus, root)?.focus({ preventScroll: true });
  tip.hidden = true;
}

function gate(content, onSubmit) {
  root.innerHTML = html`<main class="gate"><form>${content}<p class="error" role="alert" hidden></p></form></main>`;
  $('form', root).addEventListener('submit', async (e) => {
    e.preventDefault();
    const button = $('.btn.primary', e.target);
    button.disabled = true;
    try { await onSubmit(new FormData(e.target)); await reload(); } catch (err) { button.disabled = false; Object.assign($('.gate .error'), { textContent: err.message, hidden: false }); }
  });
}
const login = () => gate(html`${MARK}<h1>הוצאות הבית</h1><label class="field">סיסמה${secret('password', 'current-password', 'autofocus')}</label><button class="btn primary">כניסה</button>`,
  (data) => api('POST', '/login', { password: data.get('password') }));
const setup = () => gate(html`<h1>מי בבית?</h1><p>לכל אדם יוצגו ההוצאות שלו, ולצידן ההוצאות המשותפות. לשימוש אישי ממלאים שם אחד.</p>
    <label class="field">שם ראשון<input name="name" required autofocus maxlength="30"></label><label class="field">שם שני<input name="name" placeholder="לא חובה" maxlength="30"></label>
    <button class="btn primary">התחלה</button><p class="muted">אפשר לשנות ולהוסיף אנשים בהגדרות.</p>`,
  (data) => api('POST', '/setup', { people: data.getAll('name').map((s) => s.trim()).filter(Boolean) }));

const openLocally = () => gate(html`${MARK}<h1>הוצאות הבית</h1><p>כדי להיכנס, פותחים את "הוצאות הבית" מהאייקון במחשב.</p>`, () => {});
const pairing = (message) => gate(html`${MARK}<h1>חיבור הטלפון</h1><p>${message || 'במחשב פותחים הגדרות, "חיבור טלפון", וסורקים את הקוד עם המצלמה.'}</p>
    <label class="field">או מדביקים כאן קוד חיבור<input name="key" type="password" required dir="ltr" autocomplete="off"></label><button class="btn primary">חיבור</button>`,
  async (data) => { await pair(keyIn(data.get('key')) || (() => { throw new Error('הקוד לא תקין'); })()); });
// עם מניפסט האייקון באייפון נפתח בלי המפתח. באנדרואיד האחסון משותף, והמניפסט נחוץ להתקנה
if (VIEWER && navigator.standalone === undefined) document.head.append(Object.assign(document.createElement('link'), { rel: 'manifest', href: '/site.webmanifest' }));

/** הגיעו מקוד QR: שומרים את המפתח ומוחקים אותו מהכתובת. */
async function pairFromLink() {
  const key = VIEWER && location.hash.startsWith('#k=') && keyIn(location.hash);
  if (!key) return false;
  const clean = () => history.replaceState(null, '', '/');
  clean();
  // באייפון לאייקון במסך הבית יש אחסון נפרד מ-Safari, ולכן הוא נוצר עם המפתח בכתובת שלו.
  // המפתח לא נקלט ממנה בכל פתיחה, כדי לא לבטל ניתוק או קוד חדש שהודבק
  if (navigator.standalone) { if (await needs(key)) await pair(key); return false; }
  await pair(key);
  if (navigator.standalone === undefined) return false;
  const withKey = () => history.replaceState(null, '', `/#k=${key}`);
  const hide = () => (document.hidden ? clean() : withKey());
  withKey();
  document.addEventListener('visibilitychange', hide);
  gate(html`${MARK}<h1>הטלפון חובר</h1><p><b>רוצים אייקון במסך הבית?</b> מוסיפים אותו עכשיו, מהמסך הזה: בתפריט של Safari לוחצים "שיתוף", ואז "הוספה למסך הבית". האייקון ייפתח ישר להוצאות.</p>
    <p class="muted">אייקון שנוסף קודם צריך למחוק.</p><button class="btn primary">המשך בלי אייקון</button>`, () => {
    document.removeEventListener('visibilitychange', hide);
    clean();
  });
  return true;
}

async function reload() {
  clearTimeout(poll);
  try {
    S = await (VIEWER ? snapshot() : api('GET', '/state'));
  } catch (e) {
    if (e.status === 401) return VIEWER ? pairing(e.message) : LOCAL ? openLocally() : login();
    throw e;
  }
  if (!S.people.length) return setup();
  // קטגוריה, כרטיס או אדם שנמחקו לא נשארים בסינון
  if (filter.owner !== 'all' && !owners().some((o) => o.id === filter.owner)) filter.owner = 'all';
  filter.cards = filter.cards.filter((id) => id === 0 || find('cards', id));
  filter.hidden = filter.hidden.filter((id) => id === 0 || find('categories', id));
  render();
  if (!VIEWER && S.connections.some((c) => ['queued', 'syncing'].includes(c.status))) poll = setTimeout(pollStatus, 5000);
}
// לא מרעננים כשמישהו באמצע הקלדה
const pollStatus = () => ($('dialog') || document.activeElement?.matches('input, select') ? (poll = setTimeout(pollStatus, 5000)) : reload().catch(() => { poll = setTimeout(pollStatus, 15000); }));

if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
// חזרה לאפליקציה בטלפון אחרי זמן מה מביאה את העותק האחרון
let loadedAt = Date.now();
if (VIEWER) document.addEventListener('visibilitychange', () => { if (!document.hidden && S && Date.now() - loadedAt > 5 * 60_000 && !$('dialog')) { loadedAt = Date.now(); reload().catch(() => {}); } });
pairFromLink().then((shown) => shown || reload()).catch((e) => { root.innerHTML = html`<div class="boot"><p>${e.message}</p><p><button class="btn" data-act="reload">ניסיון חוזר</button></p></div>`; });
