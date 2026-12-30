import { compact, html, money, monthName, monthShort, percent } from './lib.js';

const MAX_SLICES = 8;

/** גרף עוגה. הפרוסות הקטנות מתאחדות, והפירוט המלא נמצא במקרא. */
export function donut(rows, total) {
  const positive = rows.filter((r) => r.value > 0);
  const slices = positive.length > MAX_SLICES
    ? [...positive.slice(0, MAX_SLICES - 1), { name: `עוד ${positive.length - MAX_SLICES + 1} קטגוריות`, color: '#C3CDD8', value: positive.slice(MAX_SLICES - 1).reduce((s, r) => s + r.value, 0) }]
    : positive;
  const whole = slices.reduce((s, r) => s + r.value, 0);
  const point = (r, a) => `${(100 + r * Math.sin(a)).toFixed(2)} ${(100 - r * Math.cos(a)).toFixed(2)}`;
  let at = 0;
  const paths = slices.map((s) => {
    const a = at, b = (at += (s.value / whole) * Math.PI * 2 * 0.99999), big = b - a > Math.PI ? 1 : 0;
    return html`<path d="M${point(96, a)}A96 96 0 ${big} 1 ${point(96, b)}L${point(62, b)}A62 62 0 ${big} 0 ${point(62, a)}Z"
      fill="${s.color}" stroke="#fff" stroke-width="2" ${s.id === undefined ? '' : html`data-act="open-category" data-id="${s.id}"`}
      data-tip="${s.name}\n${money(s.value)} · ${percent(s.value, whole)}"></path>`;
  });
  return html`<svg viewBox="0 0 200 200" role="img" aria-label="חלוקת ההוצאות לקטגוריות. הסכומים ברשימה שליד הגרף.">
    ${paths}
    <text x="100" y="100" text-anchor="middle" font-size="25" font-weight="650" fill="#20334C" direction="ltr">${money(total)}</text>
    <text x="100" y="121" text-anchor="middle" font-size="12" fill="#56667C">סך הכול</text></svg>`;
}

export function monthColumns(months) {
  const max = Math.max(...months.map((m) => m.value), 1);
  const dense = months.length > 13;
  const peak = months.findIndex((m) => m.value === max);
  return html`<div class="cols">${months.map((m, i) => html`
    <button class="col ${m.partial ? 'partial' : ''}" data-act="open-month" data-id="${m.ym}" aria-label="${monthName(m.ym)}: ${money(m.value)}${m.partial ? ', חודש חלקי' : ''}"
      data-tip="${monthName(m.ym)}${m.partial ? ' (חלקי)' : ''}\n${money(m.value)}">
      ${!dense || i === peak || i === months.length - 1 ? html`<span class="num">${compact(m.value)}</span>` : ''}
      <div class="fill" style="height:${Math.max((Math.max(m.value, 0) / max) * 86, 0.5)}%"></div>
    </button>`)}</div>
  <div class="col-names" aria-hidden="true">${months.map((m, i) => html`<span>${!dense || i % 3 === 0 ? monthShort(m.ym) : ''}</span>`)}</div>`;
}

export function bars(rows, act) {
  const max = Math.max(...rows.map((r) => r.value), 1);
  return rows.map((r) => html`<button class="hbar" data-act="${act}" data-id="${r.id}">
    <span>${r.name}</span><div class="fill" style="width:${Math.max((r.value / max) * 100, 0)}%;background:${r.color}"></div>
    <span class="num">${money(r.value)}</span></button>`);
}
