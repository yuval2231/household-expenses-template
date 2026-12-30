import { DatabaseSync } from 'node:sqlite';
import { chmodSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { DEFAULT_CATEGORIES, pickCategory } from './categorize.js';
import { addMonths, daysInMonth, localDate } from './dates.js';

// owner הוא מזהה אדם כטקסט, או 'shared'
const SCHEMA = `
CREATE TABLE IF NOT EXISTS people (id INTEGER PRIMARY KEY, name TEXT NOT NULL, color TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS categories (id INTEGER PRIMARY KEY, key TEXT UNIQUE, name TEXT NOT NULL UNIQUE, color TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS connections (
  id INTEGER PRIMARY KEY, company TEXT NOT NULL, owner TEXT NOT NULL, credentials TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'new', error TEXT, blocked INTEGER NOT NULL DEFAULT 0, last_attempt TEXT, last_success TEXT);
CREATE TABLE IF NOT EXISTS cards (
  id INTEGER PRIMARY KEY, connection_id INTEGER REFERENCES connections(id) ON DELETE SET NULL,
  company TEXT NOT NULL, number TEXT NOT NULL, label TEXT, owner TEXT NOT NULL, UNIQUE (company, number));
CREATE TABLE IF NOT EXISTS recurring (
  id INTEGER PRIMARY KEY, description TEXT NOT NULL, amount REAL NOT NULL, day INTEGER NOT NULL,
  category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL, owner TEXT NOT NULL, start TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS transactions (
  id INTEGER PRIMARY KEY, uid TEXT NOT NULL UNIQUE, source TEXT NOT NULL,
  card_id INTEGER REFERENCES cards(id) ON DELETE CASCADE,
  date TEXT NOT NULL, description TEXT NOT NULL, merchant TEXT NOT NULL,
  amount REAL, original_amount REAL, original_currency TEXT,
  installment INTEGER, installments INTEGER, hint TEXT, memo TEXT,
  category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
  category_by TEXT NOT NULL DEFAULT 'auto', owner TEXT, note TEXT, excluded INTEGER NOT NULL DEFAULT 0,
  by_card INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS tx_merchant ON transactions(merchant);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS rules (
  id INTEGER PRIMARY KEY, merchant TEXT NOT NULL, amount REAL,
  category_id INTEGER NOT NULL REFERENCES categories(id) ON DELETE CASCADE);
CREATE TABLE IF NOT EXISTS inbox (id TEXT PRIMARY KEY);
CREATE TABLE IF NOT EXISTS not_same (
  manual_id INTEGER NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
  import_id INTEGER NOT NULL REFERENCES transactions(id) ON DELETE CASCADE, PRIMARY KEY (manual_id, import_id));
`;

export function openDb(dir) {
  if (dir) {
    // רק המשתמש שמריץ את השרת יכול לקרוא את הנתונים
    process.umask(0o077);
    mkdirSync(dir, { recursive: true });
    chmodSync(dir, 0o700);
    for (const f of readdirSync(dir)) {
      if (/^backup-[\w-]+\.db$/.test(f)) rmSync(join(dir, f)); // הורדת גיבוי שנקטעה
      else if (/^expenses\.db/.test(f)) chmodSync(join(dir, f), 0o600);
    }
  }
  const db = new DatabaseSync(dir ? join(dir, 'expenses.db') : ':memory:');
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000; PRAGMA secure_delete = ON;');
  db.exec(SCHEMA);
  // נתונים שנוצרו בגרסה קודמת
  if (!db.prepare('PRAGMA table_info(transactions)').all().some((c) => c.name === 'by_card')) db.exec('ALTER TABLE transactions ADD COLUMN by_card INTEGER NOT NULL DEFAULT 0');
  if (!db.prepare('SELECT 1 FROM categories').get()) {
    const add = db.prepare('INSERT INTO categories (key, name, color) VALUES (?, ?, ?)');
    for (const row of DEFAULT_CATEGORIES) add.run(...row);
  }
  // ייבוא שנקטע באמצע בגלל הפעלה מחדש
  db.exec("UPDATE connections SET status = 'error', error = 'הייבוא נקטע. אפשר לנסות שוב.' WHERE status IN ('syncing', 'queued')");
  // כדי ששיפור בזיהוי יחול גם על עסקאות שכבר נשמרו
  transact(db, () => recategorize(db));
  return db;
}

export function transact(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

export function categorizer(db) {
  const rules = db.prepare('SELECT * FROM rules').all();
  const keys = new Map(db.prepare('SELECT key, id FROM categories WHERE key IS NOT NULL').all().map((c) => [c.key, c.id]));
  return (tx) => pickCategory(tx, rules, keys);
}

/** מחשב מחדש את הקטגוריות. בחירה ידנית לעסקה בודדת לא משתנה. */
export function recategorize(db) {
  const pick = categorizer(db);
  const set = db.prepare('UPDATE transactions SET category_id = ?, category_by = ? WHERE id = ?');
  for (const t of db.prepare("SELECT * FROM transactions WHERE category_by <> 'manual'").all()) {
    const { categoryId, by } = pick(t);
    if (categoryId !== t.category_id || by !== t.category_by) set.run(categoryId, by, t.id);
  }
}

/** יוצר את החיובים הקבועים (כמו שכר דירה) עד היום. */
export function materializeRecurring(db, today = localDate()) {
  const insert = db.prepare(`INSERT OR IGNORE INTO transactions
    (uid, source, date, description, merchant, amount, category_id, category_by, owner)
    VALUES (?, 'recurring', ?, ?, ?, ?, ?, 'manual', ?)`);
  for (const r of db.prepare('SELECT * FROM recurring').all()) {
    for (let ym = r.start; ym <= today.slice(0, 7); ym = addMonths(ym, 1)) {
      const date = `${ym}-${String(Math.min(r.day, daysInMonth(ym))).padStart(2, '0')}`;
      if (date <= today) insert.run(`rec:${r.id}:${ym}`, date, r.description, r.description, r.amount, r.category_id, r.owner);
    }
  }
}
