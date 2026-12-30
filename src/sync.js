import { createHash } from 'node:crypto';
import { COMPANIES, isCardBill } from './companies.js';
import { normalizeMerchant } from './categorize.js';
import { categorizer, transact } from './db.js';
import { decrypt } from './crypto.js';
import { matchCards } from './expenses.js';
import { openBrowser } from './browser.js';
import { localDate } from './dates.js';

const ERRORS = {
  INVALID_PASSWORD: 'פרטי ההתחברות לא נכונים. עדכנו אותם כדי להמשיך.',
  CHANGE_PASSWORD: 'החברה דורשת להחליף סיסמה. החליפו באתר שלה ואז עדכנו כאן.',
  ACCOUNT_BLOCKED: 'החשבון חסום. צריך לשחרר אותו מול החברה ואז לעדכן כאן.',
  TWO_FACTOR_RETRIEVER_MISSING: 'החברה דורשת קוד חד-פעמי, והייבוא האוטומטי לא תומך בזה.',
  NO_BROWSER: 'לא נמצא דפדפן Chrome, Chromium או Edge.',
  BROWSER_FAILED: 'הדפדפן לא נפתח. אפשר לנסות שוב.',
  NOT_ISOLATED: 'הייבוא נעצר, כי אי אפשר לבודד את הדפדפן מהנתונים בשרת הזה.',
  TIMEOUT: 'האתר של החברה לא הגיב בזמן. נסו שוב מאוחר יותר.',
};
// אחרי שגיאות כאלה לא מנסים שוב אוטומטית, כדי לא לגרום לחסימת החשבון
const BLOCKING = new Set(['INVALID_PASSWORD', 'CHANGE_PASSWORD', 'ACCOUNT_BLOCKED', 'TWO_FACTOR_RETRIEVER_MISSING']);

const currencyOf = (c) => {
  const s = String(c ?? '').trim();
  if (!s || /^(₪|ILS|NIS|ש"ח|שח)$/i.test(s)) return 'ILS';
  return { $: 'USD', '€': 'EUR', '£': 'GBP' }[s] || s.toUpperCase();
};
const round = (n) => Math.round(n * 100) / 100;

/** שומר חשבונות שהתקבלו מהספרייה. ייבוא חוזר לא יוצר כפילויות. */
export function saveAccounts(db, connection, accounts) {
  const bank = COMPANIES[connection.company].kind === 'bank';
  const pick = categorizer(db);
  const upsertCard = db.prepare(`INSERT INTO cards (connection_id, company, number, owner) VALUES (?, ?, ?, ?)
    ON CONFLICT (company, number) DO UPDATE SET connection_id = excluded.connection_id RETURNING id`);
  const insert = db.prepare(`INSERT OR IGNORE INTO transactions
    (uid, source, card_id, date, description, merchant, amount, original_amount, original_currency,
     installment, installments, hint, memo, category_id, category_by, excluded)
    VALUES (?, 'import', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);

  return transact(db, () => {
    let added = 0;
    for (const account of accounts) {
      const { id: cardId } = upsertCard.get(connection.id, connection.company, String(account.accountNumber), connection.owner);
      const seen = new Map();
      for (const t of account.txns || []) {
        // עסקה ממתינה עוד יכולה להשתנות. היא תיכנס כשתאושר.
        if (t.status === 'pending') continue;
        const description = String(t.description || '').trim() || 'ללא תיאור';
        const date = localDate(t.date);
        const n = t.installments?.number ?? null;
        const ref = t.identifier === undefined || Number.isNaN(t.identifier) ? '' : String(t.identifier);
        const base = [connection.company, account.accountNumber, ref, date, t.originalAmount, t.chargedAmount, description, n ?? ''].join('|');
        // שתי קניות זהות באותו יום הן שתי עסקאות
        const nth = (seen.get(base) || 0) + 1;
        seen.set(base, nth);
        const uid = createHash('sha256').update(`${base}|${nth}`).digest('hex');

        const charged = currencyOf(t.chargedCurrency);
        // אצלנו הוצאה חיובית וזיכוי שלילי. חיוב במט"ח מחכה לסכום בשקלים.
        const amount = charged === 'ILS' ? round(-t.chargedAmount) : null;
        const tx = { merchant: normalizeMerchant(description), description, amount, hint: t.category || null };
        const { categoryId, by } = pick(tx);
        const excluded = bank && (t.chargedAmount > 0 || isCardBill(description)) ? 1 : 0;
        const original = charged === 'ILS' ? currencyOf(t.originalCurrency) : charged;
        const originalAmount = charged === 'ILS' ? -t.originalAmount : -t.chargedAmount;
        added += Number(insert.run(uid, cardId, date, description, tx.merchant, amount, round(originalAmount), original,
          n, t.installments?.total ?? null, tx.hint, t.memo || null, categoryId, by, excluded).changes);
      }
    }
    return added;
  });
}

export async function scrape(company, credentials, startDate) {
  let opened;
  try {
    opened = await openBrowser();
  } catch (e) {
    console.error('[browser]', e.message); // לפני שהועברו פרטים, ולכן אין כאן מידע רגיש
    return { success: false, errorType: e.code === 'NOT_ISOLATED' ? 'NOT_ISOLATED' : 'BROWSER_FAILED' };
  }
  if (!opened) return { success: false, errorType: 'NO_BROWSER' };
  try {
    const { createScraper } = (await import('israeli-bank-scrapers-core')).default;
    return await createScraper({
      companyId: company,
      startDate,
      combineInstallments: false,
      browser: opened.browser,
      defaultTimeout: 90_000,
    }).scrape(credentials);
  } finally {
    await opened.close();
  }
}

export function createSync(db, config, scraper = scrape, onChange = () => {}) {
  let queue = Promise.resolve();
  const queued = new Set();

  async function run(id) {
    queued.delete(id);
    const c = db.prepare('SELECT * FROM connections WHERE id = ?').get(id);
    if (!c) return;
    const finish = (status, error, blocked) =>
      db.prepare(`UPDATE connections SET status = ?, error = ?, blocked = ?,
        last_success = CASE WHEN ? = 'ok' THEN ? ELSE last_success END WHERE id = ?`)
        .run(status, error, blocked ? 1 : 0, status, new Date().toISOString(), id);
    db.prepare("UPDATE connections SET status = 'syncing', error = NULL, last_attempt = ? WHERE id = ?").run(new Date().toISOString(), id);
    try {
      // בפעם הראשונה שנה אחורה, ואחר כך חודשיים כדי לתפוס חיובים מאוחרים
      const start = new Date();
      start.setDate(start.getDate() - (c.last_success ? 60 : 364));
      let credentials;
      try {
        credentials = decrypt(c.credentials, config.encryptionKey);
      } catch {
        return finish('error', 'מפתח ההצפנה השתנה. צריך להזין מחדש את פרטי ההתחברות.', true);
      }
      // הודעות השגיאה של הספרייה יכולות לכלול סיסמה ותעודת זהות. משתמשים רק בסוג השגיאה
      const result = await scraper(c.company, credentials, start).catch(() => ({ success: false }));
      if (!result.success) {
        const message = ERRORS[result.errorType] || 'הייבוא לא הצליח. ייתכן שהאתר של החברה חסם את השרת או השתנה.';
        console.error(`[sync] ${c.company} #${id}: ${ERRORS[result.errorType] ? result.errorType : 'ERROR'}`);
        return finish('error', message, BLOCKING.has(result.errorType));
      }
      const added = saveAccounts(db, c, result.accounts || []);
      matchCards(db);
      console.log(`[sync] ${c.company} #${id}: ${added} עסקאות חדשות`);
      finish('ok', null, false);
    } catch (e) {
      console.error(`[sync] ${c.company} #${id}:`, e.message);
      finish('error', 'הייבוא נכשל בגלל תקלה לא צפויה. הפרטים ביומן השרת.', false);
    } finally {
      onChange();
    }
  }

  // אחד בכל פעם: כל ייבוא פותח דפדפן וצורך זיכרון
  function enqueue(id) {
    const c = db.prepare('SELECT status FROM connections WHERE id = ?').get(id);
    if (!c || queued.has(id) || c.status === 'syncing') return queue;
    queued.add(id);
    db.prepare("UPDATE connections SET status = 'queued', error = NULL WHERE id = ?").run(id);
    queue = queue.then(() => run(id));
    return queue;
  }

  function runDue(now = Date.now()) {
    if (!config.autoSyncHours) return;
    for (const c of db.prepare("SELECT * FROM connections WHERE blocked = 0 AND status <> 'syncing'").all()) {
      // מחשב שרק נדלק עוד לא תמיד מחובר לרשת, ולכן אחרי תקלה מנסים שוב מוקדם יותר
      const hours = c.status === 'error' ? Math.min(config.retryHours ?? config.autoSyncHours, config.autoSyncHours) : config.autoSyncHours;
      if (!c.last_attempt || now - Date.parse(c.last_attempt) >= hours * 3_600_000) enqueue(c.id);
    }
  }

  return { enqueue, runDue, idle: () => queue };
}
