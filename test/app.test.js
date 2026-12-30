import test from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb, materializeRecurring } from '../src/db.js';
import { createSync, saveAccounts } from '../src/sync.js';
import { createApp } from '../src/app.js';
import { guessKey, normalizeMerchant, pickCategory } from '../src/categorize.js';
import { isCardBill } from '../src/companies.js';
import { decrypt, encrypt } from '../src/crypto.js';
import { configErrors } from '../src/config.js';

const config = { demo: false, password: 'correct horse battery', encryptionKey: 'k'.repeat(64), dataDir: '.', autoSyncHours: 24 };
const tx = (o = {}) => ({ type: 'normal', status: 'completed', date: '2026-11-04T10:00:00.000Z', originalAmount: -97, originalCurrency: 'ILS', chargedAmount: -97, chargedCurrency: 'ILS', description: 'הפניקס ביטוח', identifier: '1', ...o });

function setupDb() {
  const db = openDb(null);
  db.exec("INSERT INTO people (id, name, color) VALUES (1, 'א', '#000000'), (2, 'ב', '#111111')");
  const add = (company, owner = '1') => {
    const { lastInsertRowid } = db.prepare('INSERT INTO connections (company, owner, credentials) VALUES (?, ?, ?)').run(company, owner, encrypt({ password: 'p' }, config.encryptionKey));
    return db.prepare('SELECT * FROM connections WHERE id = ?').get(lastInsertRowid);
  };
  return { db, add, txs: () => db.prepare('SELECT * FROM transactions ORDER BY date, id').all() };
}

async function serve(db, sync = createSync(db, config, async () => ({ success: true, accounts: [] }))) {
  const server = createApp(db, config, sync).listen(0);
  await new Promise((r) => server.once('listening', r));
  let cookie = '';
  const call = async (method, path, body, headers = { 'X-App': '1' }) => {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/api${path}`, { method, headers: { ...headers, cookie, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
    if (res.headers.get('set-cookie')) cookie = res.headers.get('set-cookie').split(';')[0];
    return { status: res.status, body: await res.json() };
  };
  return { call, url: `http://127.0.0.1:${server.address().port}/api`, close: () => server.close(), login: () => call('POST', '/login', { password: config.password }) };
}

test('ייבוא חוזר לא יוצר כפילויות, ושתי קניות זהות נשמרות', () => {
  const { db, add, txs } = setupDb();
  const c = add('max');
  const accounts = [{ accountNumber: '1234', txns: [tx(), tx(), tx({ identifier: '2', chargedAmount: 40, originalAmount: 40 })] }];
  assert.equal(saveAccounts(db, c, accounts), 3);
  assert.equal(saveAccounts(db, c, accounts), 0);
  assert.deepEqual(txs().map((t) => t.amount), [97, 97, -40]);
});

test('עסקה ממתינה לא נכנסת, תשלומים נשמרים בנפרד, ומט"ח מחכה לסכום בשקלים', () => {
  const { db, add, txs } = setupDb();
  saveAccounts(db, add('visaCal'), [{ accountNumber: '1', txns: [
    tx({ status: 'pending' }),
    tx({ installments: { number: 1, total: 3 }, chargedCurrency: '₪' }),
    tx({ installments: { number: 2, total: 3 }, date: '2026-12-04T10:00:00.000Z', chargedCurrency: undefined }),
    tx({ identifier: '9', chargedCurrency: 'USD', chargedAmount: -20, date: '2026-12-05T10:00:00.000Z' }),
  ] }]);
  assert.deepEqual(txs().map((t) => [t.amount, t.installment, t.original_currency]), [[97, 1, 'ILS'], [97, 2, 'ILS'], [null, null, 'USD']]);
});

test('תאריך נשמר לפי שעון ישראל', () => {
  const { db, add, txs } = setupDb();
  saveAccounts(db, add('max'), [{ accountNumber: '1', txns: [tx({ date: '2026-10-31T22:30:00.000Z' })] }]);
  assert.equal(txs()[0].date, '2026-11-01');
});

test('בנק: חיוב אשראי מרוכז והכנסות לא נספרים', () => {
  const { db, add, txs } = setupDb();
  saveAccounts(db, add('leumi'), [{ accountNumber: '1', txns: [
    tx({ description: 'ישראכרט בע"מ', identifier: 'a' }), tx({ description: 'משכורת', chargedAmount: 9000, identifier: 'b' }), tx({ description: 'שכר דירה', identifier: 'c' })] }]);
  assert.deepEqual(txs().map((t) => t.excluded), [1, 1, 0]);
  assert.equal(isCardBill('כאל'), true);
  assert.equal(isCardBill('מכאלה'), false);
});

test('זיהוי קטגוריות', () => {
  const cases = { 'סופר-פארם דיזנגוף': 'health', 'שופרסל דיל': 'groceries', 'WOLT': 'dining', 'מחסני חשמל': 'shopping', 'חברת החשמל': 'bills', 'שלומי עיצובים': null, 'הראל ביטוח': 'insurance', 'פז יילו': 'transport' };
  for (const [name, key] of Object.entries(cases)) assert.equal(guessKey(name), key, name);
  assert.equal(normalizeMerchant('הפניקס ביטוח 1234567'), normalizeMerchant('הפניקס  ביטוח 7654321'));
});

test('זיהוי לפי רשת, אחר כך ענף, אחר כך מילה כללית', () => {
  const cases = [
    ['ד"ר כהן יוסי', '', 'health'], ['ג\'פניקה', '', 'dining'], ['WOLT MARKET', '', 'groceries'], ['YES PLANET', '', 'leisure'], ['yes', '', 'bills'],
    ['AMAZON PRIME', '', 'subscriptions'], ['AMAZON MKTPLACE', '', 'shopping'], ['חניון עזריאלי', '', 'transport'],
    ['שלומי', 'מזון וצריכה', 'groceries'], ['שלומי', 'דלק, חשמל וגז', 'transport'], ['אמישראגז', 'דלק, חשמל וגז', 'bills'], ['שלומי', 'שונות', null],
    ['בר השרון', 'אופנה', 'shopping'], ['סופר-פארם', 'מזון וצריכה', 'health'],
    ['קיוסק רכבת צפון', 'מסעדות, קפה וברים', 'dining'], ['סופר אלונית', 'מזון וצריכה', 'groceries'], ['סונול', 'דלק, חשמל וגז', 'transport'],
    ['גלידה בפארק', 'מזון וצריכה', 'dining'],
    // לא מנחשים כשאין סימן
    ['DAVIS LTD', '', null], ['CHANEL ALON', '', null], ['ברק לוי', '', null], ['BIT העברה', '', null],
  ];
  for (const [name, hint, key] of cases) assert.equal(guessKey(name, hint), key, `${name} / ${hint}`);
});

test('בחירה לסניף אחד חלה על סניפים אחרים, ולא על עסק אחר באותה עיר', () => {
  const keys = new Map([['dining', 3]]);
  const rule = (merchant, category_id, amount = null) => ({ merchant: normalizeMerchant(merchant), category_id, amount });
  const pick = (name, rules) => pickCategory({ merchant: normalizeMerchant(name), description: name, amount: 50 }, rules, keys).categoryId;
  assert.equal(pick('נגריית אורן חיפה', [rule('נגריית אורן תל אביב', 7)]), 7);
  assert.equal(pick('תל אביב הפקות', [rule('תל אביב נגרות', 7)]), null);
  assert.equal(pick('PAYPAL *BOB', [rule('PAYPAL', 7)]), null);
  assert.equal(pick('נגריית אורן חיפה', [rule('נגריית אורן יפו', 7), rule('נגריית אורן עכו', 8)]), null);
  assert.equal(pick('נגריית אורן חיפה', [rule('נגריית אורן יפו', 7, 50)]), null);
});

test('שיפור בזיהוי חל בהפעלה על עסקאות קיימות, ולא על בחירה ידנית', () => {
  const dir = mkdtempSync(join(tmpdir(), 'expenses-'));
  const db = openDb(dir);
  const add = db.prepare("INSERT INTO transactions (uid, source, date, description, merchant, amount, category_id, category_by) VALUES (?, 'manual', '2026-12-01', 'NETFLIX', 'NETFLIX', 50, ?, ?)");
  add.run('a', null, 'auto');
  add.run('b', 1, 'manual');
  db.close();
  const again = openDb(dir);
  const id = again.prepare("SELECT id FROM categories WHERE key = 'subscriptions'").get().id;
  assert.deepEqual(again.prepare('SELECT category_id AS c FROM transactions ORDER BY uid').all().map((t) => t.c), [id, 1]);
  again.close();
  rmSync(dir, { recursive: true });
});

test('הדוגמה מההקלטה: 97 ש"ח מהפניקס לקטגוריה אחרת, גם בחודשים הבאים', async () => {
  const { db, add, txs } = setupDb();
  const c = add('amex');
  const insurance = db.prepare("SELECT id FROM categories WHERE key = 'insurance'").get().id;
  saveAccounts(db, c, [{ accountNumber: '1', txns: [tx({ identifier: 1 }), tx({ identifier: 2, chargedAmount: -312, originalAmount: -312 })] }]);
  const app = await serve(db);
  await app.login();
  const { body } = await app.call('POST', '/categories', { name: 'אמא', color: '#8A5A78' });
  await app.call('POST', `/transactions/${txs()[0].id}/categorize`, { categoryId: body.id, scope: 'amount' });
  saveAccounts(db, c, [{ accountNumber: '1', txns: [
    tx({ identifier: 3, date: '2026-12-04T10:00:00Z', chargedAmount: -98.4 }), tx({ identifier: 4, date: '2026-12-04T10:00:00Z', chargedAmount: -312 })] }]);
  assert.deepEqual(txs().map((t) => t.category_id), [body.id, insurance, body.id, insurance]);
  // מחיקת הקטגוריה מחזירה לזיהוי האוטומטי
  await app.call('DELETE', `/categories/${body.id}`);
  assert.ok(txs().every((t) => t.category_id === insurance));
  app.close();
});

test('בחירה לעסקה בודדת שורדת כלל חדש לבית העסק', async () => {
  const { db, add, txs } = setupDb();
  saveAccounts(db, add('max'), [{ accountNumber: '1', txns: [tx({ identifier: 1 }), tx({ identifier: 2 })] }]);
  const app = await serve(db);
  await app.login();
  const [a, b] = txs();
  await app.call('POST', `/transactions/${a.id}/categorize`, { categoryId: 1, scope: 'one' });
  await app.call('POST', `/transactions/${b.id}/categorize`, { categoryId: 2, scope: 'merchant' });
  assert.deepEqual(txs().map((t) => t.category_id), [1, 2]);
  app.close();
});

test('בלי התחברות אין גישה, ובקשה מאתר אחר נדחית', async () => {
  const { db } = setupDb();
  const app = await serve(db);
  assert.equal((await app.call('GET', '/state')).status, 401);
  assert.equal((await app.call('POST', '/login', { password: 'wrong' })).status, 401);
  assert.equal((await app.call('POST', '/login', { password: config.password }, {})).status, 403);
  assert.equal((await app.login()).status, 200);
  assert.equal((await app.call('GET', '/state')).status, 200);
  for (let i = 0; i < 8; i++) await app.call('POST', '/login', { password: 'wrong' });
  assert.equal((await app.login()).status, 429);
  app.close();
});

test('יציאה מבטלת את ההתחברות בשרת, ויציאה מכל המכשירים מבטלת את כולן', async () => {
  const { db } = setupDb();
  const app = await serve(db);
  const login = async () => (await fetch(`${app.url}/login`, { method: 'POST', headers: { 'X-App': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ password: config.password }) })).headers.get('set-cookie').split(';')[0];
  const state = async (cookie) => (await fetch(`${app.url}/state`, { headers: { cookie } })).status;
  const post = (path, cookie) => fetch(`${app.url}${path}`, { method: 'POST', headers: { 'X-App': '1', cookie } });
  const [a, b, c] = [await login(), await login(), await login()];
  assert.ok(!JSON.stringify(db.prepare('SELECT * FROM sessions').all()).includes(a.split('=')[1]));
  await post('/logout', a);
  assert.deepEqual([await state(a), await state(b)], [401, 200]);
  assert.equal((await post('/logout-all', a)).status, 401);
  await post('/logout-all', b);
  assert.deepEqual([await state(b), await state(c)], [401, 401]);
  app.close();
});

test('ניחוש סיסמה מהרבה כתובות נחסם, ובקשה שבורה לא חושפת פרטים', async () => {
  const { db } = setupDb();
  const app = await serve(db);
  assert.equal((await app.login()).status, 200);
  const post = (body, ip) => fetch(`${app.url}/login`, { method: 'POST', headers: { 'X-App': '1', 'Content-Type': 'application/json', 'X-Forwarded-For': ip }, body });
  const broken = await post('{"password":"my-secret', '10.0.0.1');
  assert.equal(broken.status, 400);
  assert.deepEqual(await broken.json(), { error: 'הבקשה לא תקינה' });
  let answered = 0;
  for (let i = 0; i < 100; i++) if ((await post(JSON.stringify({ password: i % 2 ? { toString: 1 } : `x${i}` }), `10.0.1.${i}`)).status === 401) answered++;
  assert.equal(answered, 60);
  assert.equal((await app.call('GET', '/state')).status, 200); // מי שמחובר ממשיך לעבוד
  app.close();
});

test('קובצי הנתונים קריאים רק למי שמריץ את השרת', { skip: process.platform === 'win32' }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'expenses-'));
  openDb(dir).close();
  chmodSync(join(dir, 'expenses.db'), 0o644);
  writeFileSync(join(dir, 'backup-abc.db'), '');
  const db = openDb(dir);
  assert.equal(statSync(dir).mode & 0o777, 0o700);
  assert.equal(statSync(join(dir, 'expenses.db')).mode & 0o777, 0o600);
  assert.ok(!existsSync(join(dir, 'backup-abc.db')));
  db.close();
  rmSync(dir, { recursive: true });
});

test('פרטי התחברות מוצפנים ולא נשלחים לדפדפן', async () => {
  const { db } = setupDb();
  const app = await serve(db);
  await app.login();
  const saved = await app.call('POST', '/connections', { company: 'isracard', owner: '2', credentials: { id: '000', card6Digits: '123456', password: 'very-secret' } });
  assert.equal(saved.status, 200);
  const stored = db.prepare('SELECT credentials FROM connections').get().credentials;
  assert.ok(!stored.includes('very-secret'));
  assert.equal(decrypt(stored, config.encryptionKey).password, 'very-secret');
  assert.throws(() => decrypt(stored, 'x'.repeat(64)));
  assert.ok(!JSON.stringify((await app.call('GET', '/state')).body).includes(stored));
  app.close();
});

test('סיסמה שגויה עוצרת ניסיונות אוטומטיים, ותקלה זמנית לא', async () => {
  const { db, add } = setupDb();
  const a = add('max'), b = add('amex');
  let calls = 0;
  const sync = createSync(db, config, async (company) => { calls++; return { success: false, errorType: company === 'max' ? 'INVALID_PASSWORD' : 'TIMEOUT' }; });
  sync.enqueue(a.id); sync.enqueue(b.id);
  await sync.idle();
  sync.runDue(Date.now() + 25 * 3_600_000);
  await sync.idle();
  assert.equal(calls, 3);
});

test('כניסה לאתר מפעילה ייבוא רק כשהגיע זמנו', async () => {
  const { db, add } = setupDb();
  add('max');
  let calls = 0;
  const sync = createSync(db, config, async () => { calls++; return { success: true, accounts: [] }; });
  const app = await serve(db, sync);
  await app.login();
  for (let i = 0; i < 3; i++) { await app.call('GET', '/state'); await sync.idle(); }
  assert.equal(calls, 1);
  app.close();
});

test('הוצאה קבועה: ביום 31 גם בחודש קצר, בלי כפילות ובלי חיוב עתידי', () => {
  const { db, txs } = setupDb();
  db.exec("INSERT INTO recurring (description, amount, day, owner, start) VALUES ('שכר דירה', 5000, 31, 'shared', '2026-01')");
  materializeRecurring(db, '2026-03-30');
  materializeRecurring(db, '2026-03-30');
  assert.deepEqual(txs().map((t) => t.date), ['2026-01-31', '2026-02-28']);
});

test('השרת לא עולה בלי סיסמה ומפתח', () => {
  assert.equal(configErrors({ demo: false, password: 'short', encryptionKey: '' }).length, 2);
  assert.equal(configErrors(config).length, 0);
});
