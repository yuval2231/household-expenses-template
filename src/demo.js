// נתונים מומצאים להדגמה בלבד
import { saveAccounts } from './sync.js';
import { recategorize } from './db.js';
import { normalizeMerchant } from './categorize.js';
import { addMonths, daysInMonth, localDate } from './dates.js';

const SHOPS = [
  // תיאור, מינימום, מקסימום, פעמים בחודש, משקל לכל כרטיס (יואב מקס, יואב ישראכרט, יואב כאל, דנה אמקס)
  ['שופרסל דיל', 90, 460, 5, [2, 1, 0, 3]],
  ['רמי לוי שיווק השקמה', 180, 620, 2, [1, 1, 0, 1]],
  ['WOLT', 48, 165, 7, [4, 0, 1, 3]],
  ['ארומה', 18, 74, 5, [1, 1, 1, 3]],
  ['פז אפליקציית יילו', 120, 310, 3, [1, 3, 0, 1]],
  ['פנגו חניה', 9, 58, 4, [0, 3, 0, 1]],
  ['סופר-פארם', 35, 290, 3, [1, 0, 1, 3]],
  ['זארה ישראל', 119, 520, 1, [0, 0, 1, 3]],
  ['KSP מחשבים', 80, 940, 0.5, [1, 0, 2, 0]],
  ['סינמה סיטי', 45, 160, 1.5, [1, 0, 2, 2]],
  ['BOOKING.COM', 480, 2300, 0.3, [1, 0, 1, 1]],
  ['י.ד. שירותים בע"מ', 60, 340, 0.8, [1, 1, 1, 1]],
];
const FIXED = [
  // תיאור, סכום, יום, כרטיס
  ['הפניקס ביטוח', 97, 4, 3], ['הפניקס ביטוח', 312, 10, 1], ['פרטנר תקשורת', 119.9, 12, 0], ['חברת החשמל', 386, 18, 1],
  ['NETFLIX.COM', 54.9, 7, 2], ['SPOTIFY', 33.9, 15, 3], ['הולמס פלייס', 289, 2, 3],
];

export function seedDemo(db) {
  let s = 20260;
  const rnd = () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648);
  const today = localDate();
  const run = (sql, ...a) => db.prepare(sql).run(...a);
  run("INSERT INTO people (id, name, color) VALUES (1, 'דנה', '#1C9C8F'), (2, 'יואב', '#E8945A')");

  const cards = [['max', '4821', '2'], ['isracard', '7730', '2'], ['visaCal', '1956', '2'], ['amex', '3064', '1']]
    .map(([company, number, owner], i) => ({ id: i + 1, company, number, owner, txns: [] }));
  const push = (card, date, description, value) => {
    if (date > today) return;
    const amount = -Math.round(value * 100) / 100;
    cards[card].txns.push({ status: 'completed', date: `${date}T12:00:00+02:00`, description, originalAmount: amount, chargedAmount: amount, originalCurrency: 'ILS' });
  };
  const start = addMonths(today.slice(0, 7), -12);
  for (let i = 0; i <= 12; i++) {
    const ym = addMonths(start, i);
    const day = (d) => `${ym}-${String(d).padStart(2, '0')}`;
    for (const [name, value, d, card] of FIXED) push(card, day(d), name, value);
    for (const [name, min, max, times, weights] of SHOPS) {
      const n = Math.floor(times * (0.75 + rnd() * 0.5) + rnd());
      for (let k = 0; k < n; k++) {
        let r = rnd() * weights.reduce((a, b) => a + b, 0);
        const card = weights.findIndex((w) => (r -= w) < 0);
        push(Math.max(card, 0), day(1 + Math.floor(rnd() * daysInMonth(ym))), name, Math.round(min + (max - min) * rnd() ** 1.6));
      }
    }
  }
  for (const c of cards) {
    run("INSERT INTO connections (id, company, owner, credentials, status, last_success) VALUES (?, ?, ?, '', 'ok', ?)", c.id, c.company, c.owner, new Date().toISOString());
    saveAccounts(db, c, [{ accountNumber: c.number, txns: c.txns }]);
  }
  run("INSERT INTO recurring (description, amount, day, category_id, owner, start) VALUES ('שכר דירה', 5800, 1, (SELECT id FROM categories WHERE key = 'housing'), 'shared', ?)", start);

  // הדוגמה מההקלטה: 97 ש"ח מהפניקס שייכים לקטגוריה אחרת מביטוחים
  const { lastInsertRowid } = run("INSERT INTO categories (name, color) VALUES ('אמא', '#8A5A78')");
  const merchant = normalizeMerchant('הפניקס ביטוח');
  run('INSERT INTO rules (merchant, amount, category_id) VALUES (?, 97, ?)', merchant, lastInsertRowid);
  recategorize(db, merchant);
}
