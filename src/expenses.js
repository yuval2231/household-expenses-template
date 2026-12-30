import { categorizer, transact } from './db.js';
import { normalizeMerchant } from './categorize.js';
import { isDate, localDate } from './dates.js';

export class BadRequest extends Error {}
export const fail = (message) => { throw new BadRequest(message); };

export const text = (v, label, max = 80) => {
  const s = typeof v === 'string' ? v.trim() : '';
  if (!s) fail(`חסר: ${label}`);
  if (s.length > max) fail(`${label}: ארוך מדי`);
  return s;
};
export const amount = (v) => (typeof v === 'number' && Number.isFinite(v) && v !== 0 && Math.abs(v) < 1e8 ? Math.round(v * 100) / 100 : fail('הסכום לא תקין'));
export const owner = (db, v) => {
  if (v === 'shared') return v;
  return db.prepare('SELECT 1 FROM people WHERE id = ?').get(Number(v) || 0) ? String(Number(v)) : fail('לא נבחר אדם קיים');
};
export const category = (db, v) => {
  if (v === null || v === undefined || v === '') return null;
  return db.prepare('SELECT id FROM categories WHERE id = ?').get(Number(v) || 0)?.id ?? fail('הקטגוריה לא קיימת');
};

/** הוצאה שהמשתמש כתב, במחשב או בטלפון. byCard: צפויה להגיע גם מחברת האשראי. */
export function addExpense(db, b, uid = `man:${crypto.randomUUID()}`) {
  const description = text(b.description, 'תיאור');
  if (!isDate(b.date)) fail('התאריך לא תקין');
  const merchant = normalizeMerchant(description), value = amount(b.amount), chosen = category(db, b.categoryId);
  const { categoryId, by } = chosen ? { categoryId: chosen, by: 'manual' } : categorizer(db)({ merchant, description, amount: value });
  db.prepare(`INSERT OR IGNORE INTO transactions (uid, source, date, description, merchant, amount, category_id, category_by, owner, by_card)
    VALUES (?, 'manual', ?, ?, ?, ?, ?, ?, ?, ?)`).run(uid, b.date, description, merchant, value, categoryId, by, owner(db, b.owner), b.byCard === true ? 1 : 0);
}

/** קולט הוצאה מהטלפון פעם אחת, גם אם היא מגיעה שוב. */
export function receive(db, id, b) {
  transact(db, () => {
    if (!db.prepare('INSERT OR IGNORE INTO inbox (id) VALUES (?)').run(id).changes) return;
    const lenient = (fn, fallback) => { try { return fn(); } catch { return fallback; } };
    // ייתכן שהאדם או הקטגוריה נמחקו במחשב מאז שהטלפון התעדכן
    try {
      addExpense(db, { ...b, owner: lenient(() => owner(db, b.owner), 'shared'), categoryId: lenient(() => category(db, b.categoryId), null) }, `phone:${id}`);
    } catch (e) {
      if (!(e instanceof BadRequest)) throw e;
      console.error('[phone] הוצאה לא תקינה מהטלפון נדחתה');
    }
  });
}

/* ---------- חיבור הוצאה שנכתבה ידנית לחיוב שהגיע מחברת האשראי ---------- */
// by_card בהוצאה ידנית: עוד מחכים לחיוב. by_card בעסקה מיובאת: כבר חוברה להוצאה ידנית
const DAYS = 3;
const days = (a, b) => Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000;
const sameSum = (m, i) => i.amount === m.amount || (i.installment === 1 && i.original_currency === 'ILS' && i.original_amount === m.amount);

function candidates(db) {
  const manual = db.prepare("SELECT * FROM transactions WHERE source = 'manual' AND by_card = 1 AND excluded = 0 ORDER BY id").all();
  if (!manual.length) return [];
  const no = new Set(db.prepare('SELECT manual_id, import_id FROM not_same').all().map((r) => `${r.manual_id}|${r.import_id}`));
  const from = db.prepare(`SELECT * FROM transactions WHERE source = 'import' AND by_card = 0 AND excluded = 0
    AND (installment IS NULL OR installment = 1) AND date BETWEEN date(?, '-${DAYS} days') AND date(?, '+${DAYS} days') ORDER BY date, id`);
  const today = localDate();
  return manual.map((m) => {
    const near = from.all(m.date, m.date).filter((i) => !no.has(`${m.id}|${i.id}`));
    const exact = near.filter((i) => sameSum(m, i));
    // סכום קצת שונה (טיפ) או חיוב במט"ח. שואלים רק אחרי שהחיוב המדויק היה אמור להגיע
    const close = exact.length || days(today, m.date) < DAYS ? [] : near.filter((i) => i.amount === null || Math.abs(i.amount - m.amount) <= Math.abs(m.amount) * 0.1);
    return { manual: m, exact, close };
  });
}

function merge(db, m, i) {
  const note = [m.note, m.description].filter(Boolean).join(' · ').slice(0, 200);
  db.prepare('UPDATE transactions SET by_card = 1, owner = ?, note = ?, amount = COALESCE(amount, ?) WHERE id = ?').run(m.owner, i.note || note, m.amount, i.id);
  if (m.category_by === 'manual' && m.category_id) db.prepare("UPDATE transactions SET category_id = ?, category_by = 'manual' WHERE id = ?").run(m.category_id, i.id);
  db.prepare('DELETE FROM transactions WHERE id = ?').run(m.id);
}

/** מחבר לבד רק כשיש התאמה אחת ויחידה. */
export function matchCards(db) {
  return transact(db, () => {
    const all = candidates(db);
    const claims = new Map();
    for (const { exact } of all) for (const i of exact) claims.set(i.id, (claims.get(i.id) || 0) + 1);
    let matched = 0;
    for (const { manual, exact } of all) if (exact.length === 1 && claims.get(exact[0].id) === 1) { merge(db, manual, exact[0]); matched++; }
    return matched;
  });
}

/** התאמות לא ודאיות, שהמשתמש צריך להכריע בהן. */
export const doubts = (db) => candidates(db).map(({ manual, exact, close }) => ({ manual: manual.id, imports: (exact.length ? exact : close).map((i) => i.id) })).filter((d) => d.imports.length);

export function resolveDoubt(db, manualId, importId) {
  const d = candidates(db).find((c) => c.manual.id === manualId);
  const options = d ? [...d.exact, ...d.close] : [];
  if (!options.length) fail('ההוצאה כבר טופלה');
  transact(db, () => {
    if (importId === null) {
      const no = db.prepare('INSERT OR IGNORE INTO not_same (manual_id, import_id) VALUES (?, ?)');
      for (const i of options) no.run(manualId, i.id);
    } else merge(db, d.manual, options.find((i) => i.id === importId) ?? fail('ההוצאה כבר טופלה'));
  });
}
