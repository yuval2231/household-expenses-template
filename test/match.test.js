import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openDb } from '../src/db.js';
import { addExpense, doubts, matchCards, resolveDoubt } from '../src/expenses.js';
import { saveAccounts } from '../src/sync.js';

const setup = () => {
  const db = openDb(null);
  db.exec("INSERT INTO people (id, name, color) VALUES (1, 'א', '#000000'); INSERT INTO connections (id, company, owner, credentials) VALUES (1, 'max', '1', '')");
  const c = db.prepare('SELECT * FROM connections').get();
  return { db,
    manual: (amount, date, extra = {}) => addExpense(db, { description: 'קפה עם דנה', amount, date, owner: 'shared', byCard: true, ...extra }),
    card: (...txns) => { saveAccounts(db, c, [{ accountNumber: '1234', txns: txns.map(([amount, date, extra]) => ({ status: 'completed', date: `${date}T12:00:00+02:00`, description: 'בית קפה', originalAmount: -amount, chargedAmount: -amount, originalCurrency: 'ILS', ...extra })) }]); return matchCards(db); },
    rows: () => db.prepare('SELECT * FROM transactions ORDER BY id').all() };
};

test('הוצאה שסומנה באשראי מוחלפת בחיוב, עם הקטגוריה והתיאור שנכתבו', () => {
  const { db, manual, card, rows } = setup();
  const cat = db.prepare("SELECT id FROM categories WHERE key = 'housing'").get().id;
  manual(42, '2026-12-01', { categoryId: cat });
  assert.equal(card([42, '2026-12-02']), 1);
  const [only, ...rest] = rows();
  assert.equal(rest.length, 0);
  assert.deepEqual([only.source, only.amount, only.category_id, only.owner, only.note], ['import', 42, cat, 'shared', 'קפה עם דנה']);
  card([42, '2026-12-02']); // ייבוא חוזר
  assert.equal(rows().length, 1);
  // קנייה שנייה זהה לא נבלעת בחיוב שכבר חובר
  manual(42, '2026-12-02');
  assert.equal(matchCards(db), 0);
  assert.equal(rows().length, 2);
});

test('החיוב הגיע קודם, תשלומים, ומזומן שלא מתחבר', () => {
  const { db, manual, card, rows } = setup();
  card([30, '2026-12-01'], [100, '2026-12-05', { originalAmount: -1200, installments: { number: 1, total: 12 } }]);
  manual(30, '2026-12-01');
  manual(1200, '2026-12-05');
  assert.equal(matchCards(db), 2);
  assert.deepEqual(rows().map((r) => r.amount), [30, 100]);
  card([70, '2026-12-08']);
  manual(70, '2026-12-08', { byCard: false });
  assert.equal(matchCards(db), 0);
  assert.equal(rows().length, 4);
});

test('כשיש ספק שואלים, וזוכרים את התשובה', () => {
  const { db, manual, card, rows } = setup();
  manual(50, '2026-12-01');
  assert.equal(card([50, '2026-12-01', { identifier: 1 }], [50, '2026-12-02', { identifier: 2 }]), 0);
  assert.equal(doubts(db)[0].imports.length, 2);
  const { manual: id, imports } = doubts(db)[0];
  assert.throws(() => resolveDoubt(db, id, 9999));
  resolveDoubt(db, id, imports[1]);
  assert.equal(rows().length, 2);
  assert.deepEqual(doubts(db), []);
  // טיפ: סכום קרוב
  manual(100, '2026-11-01');
  card([108, '2026-11-01']);
  assert.equal(doubts(db).length, 1);
  resolveDoubt(db, doubts(db)[0].manual, null);
  assert.deepEqual(doubts(db), []);
  assert.equal(rows().length, 4);
});
