import { COMPANIES } from './companies.js';
import { materializeRecurring } from './db.js';
import { doubts } from './expenses.js';
import { localDate } from './dates.js';

/** כל מה שהממשק מציג. פרטי ההתחברות לחברות לא נכללים. */
export function readState(db, config) {
  materializeRecurring(db);
  const all = (sql) => db.prepare(sql).all();
  return {
    demo: config.demo,
    storageWarning: config.storageWarning,
    autoSyncHours: config.autoSyncHours,
    today: localDate(),
    companies: COMPANIES,
    people: all('SELECT * FROM people ORDER BY id'),
    categories: all('SELECT * FROM categories ORDER BY id'),
    cards: all('SELECT * FROM cards ORDER BY id'),
    connections: all('SELECT id, company, owner, status, error, last_success FROM connections ORDER BY id'),
    rules: all('SELECT * FROM rules ORDER BY id DESC'),
    recurring: all('SELECT * FROM recurring ORDER BY id'),
    doubts: doubts(db),
    transactions: all(`SELECT t.id, t.source, t.card_id, t.date, t.description, t.merchant, t.amount,
      t.original_amount, t.original_currency, t.installment, t.installments, t.memo, t.hint, t.category_id, t.category_by,
      t.note, t.excluded, t.by_card, t.owner AS own_owner, COALESCE(t.owner, c.owner, 'shared') AS owner
      FROM transactions t LEFT JOIN cards c ON c.id = t.card_id ORDER BY t.date DESC, t.id DESC`),
  };
}

/** רק מה שצריך לצפייה מהטלפון. */
export function viewerState(db, config) {
  const s = readState(db, config);
  return {
    demo: false, storageWarning: false, autoSyncHours: s.autoSyncHours, today: s.today,
    companies: Object.fromEntries(Object.entries(s.companies).map(([id, c]) => [id, { name: c.name }])),
    people: s.people, categories: s.categories,
    cards: s.cards.map((c) => ({ id: c.id, company: c.company, number: c.number.slice(-4), label: c.label, owner: c.owner })),
    connections: s.connections, rules: [], recurring: [], doubts: [],
    // הוצאות מהטלפון שכבר נקלטו כאן, כדי שהטלפון לא יציג אותן פעמיים
    received: db.prepare('SELECT id FROM inbox ORDER BY rowid DESC LIMIT 500').all().map((r) => r.id),
    transactions: s.transactions.map(({ hint, category_by, merchant, ...t }) => t),
  };
}
