import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { COMPANIES, isCardBill } from './companies.js';
import { normalizeMerchant } from './categorize.js';
import { categorizer, transact } from './db.js';
import { decrypt } from './crypto.js';
import { localDate } from './dates.js';

const ERRORS = {
  INVALID_PASSWORD: 'פרטי ההתחברות לא נכונים. עדכנו אותם כדי להמשיך.',
  CHANGE_PASSWORD: 'החברה דורשת להחליף סיסמה. החליפו באתר שלה ואז עדכנו כאן.',
  ACCOUNT_BLOCKED: 'החשבון חסום. צריך לשחרר אותו מול החברה ואז לעדכן כאן.',
  TWO_FACTOR_RETRIEVER_MISSING: 'החברה דורשת קוד חד-פעמי, והייבוא האוטומטי לא תומך בזה.',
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

function browserPath() {
  const candidates = [
    process.env.PUPPETEER_EXECUTABLE_PATH,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  ];
  return candidates.find((p) => p && existsSync(p));
}

export async function scrape(company, credentials, startDate) {
  const executablePath = browserPath();
  if (!executablePath) return { success: false, errorMessage: 'לא נמצא דפדפן Chrome או Chromium בשרת.' };
  const { createScraper } = (await import('israeli-bank-scrapers-core')).default;
  return createScraper({
    companyId: company,
    startDate,
    combineInstallments: false,
    executablePath,
    defaultTimeout: 90_000,
    args: process.env.CHROMIUM_NO_SANDBOX === '1' ? ['--no-sandbox', '--disable-dev-shm-usage'] : [],
  }).scrape(credentials);
}

export function createSync(db, config, scraper = scrape) {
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
      const result = await scraper(c.company, credentials, start);
      if (!result.success) {
        const message = ERRORS[result.errorType] || 'הייבוא לא הצליח. ייתכן שהאתר של החברה חסם את השרת או השתנה.';
        console.error(`[sync] ${c.company} #${id}: ${result.errorType || 'ERROR'}`);
        return finish('error', result.errorType ? message : result.errorMessage || message, BLOCKING.has(result.errorType));
      }
      const added = saveAccounts(db, c, result.accounts || []);
      console.log(`[sync] ${c.company} #${id}: ${added} עסקאות חדשות`);
      finish('ok', null, false);
    } catch (e) {
      console.error(`[sync] ${c.company} #${id}:`, e.message);
      finish('error', 'הייבוא נכשל בגלל תקלה לא צפויה. הפרטים ביומן השרת.', false);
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
      if (!c.last_attempt || now - Date.parse(c.last_attempt) >= config.autoSyncHours * 3_600_000) enqueue(c.id);
    }
  }

  return { enqueue, runDue, idle: () => queue };
}
