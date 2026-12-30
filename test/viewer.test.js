import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createApp } from '../src/app.js';
import { openCode } from '../src/auth.js';
import { createDecipheriv } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { openDb } from '../src/db.js';
import { createPublisher, derive, readToken, viewerUrl } from '../src/publisher.js';
import { createSync } from '../src/sync.js';
import { createViewer } from '../viewer.js';

const config = { demo: false, mode: 'local', password: 'x'.repeat(20), encryptionKey: 'k'.repeat(64), dataDir: '.', autoSyncHours: 12, retryHours: 2 };
const listen = async (server) => { const s = server.listen(0, '127.0.0.1'); await new Promise((r) => s.once('listening', r)); return { url: `http://127.0.0.1:${s.address().port}`, port: s.address().port, close: () => { s.closeAllConnections(); s.close(); } }; };
function localDb() {
  const db = openDb(null);
  db.exec(`INSERT INTO people (id, name, color) VALUES (1, 'א', '#000000');
    INSERT INTO connections (id, company, owner, credentials) VALUES (1, 'max', '1', 'SECRET-CREDENTIALS');
    INSERT INTO transactions (uid, source, date, description, merchant, amount, owner) VALUES ('m', 'manual', '2026-12-01', 'מאפיית-סימן', 'x', 5, '1')`);
  return db;
}

test('לשרת הצפייה מגיע רק קובץ מוצפן, ורק הטלפון שחובר יכול לפתוח אותו', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'viewer-'));
  const db = localDb();
  const publisher = createPublisher(db, config);
  const secret = publisher.secret();
  const server = await listen(createViewer({ dir, secret }));
  await publisher.connect(server.url);
  const key = publisher.link().split('#k=')[1];

  const stored = readFileSync(join(dir, 'snapshot.bin'));
  for (const s of ['מאפיית', 'SECRET', key, readToken(key), secret]) assert.ok(!stored.includes(s));
  if (process.platform !== 'win32') assert.equal(statSync(join(dir, 'snapshot.bin')).mode & 0o777, 0o600);

  const get = (token) => fetch(`${server.url}/api/snapshot`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  for (const token of [null, key, secret, 'x'.repeat(43)]) assert.equal((await get(token)).status, 401);
  const open = async (k) => {
    const raw = Buffer.from(await (await get(readToken(k))).arrayBuffer());
    const d = createDecipheriv('aes-256-gcm', derive(k, 'data'), raw.subarray(0, 12));
    d.setAAD(Buffer.from('household-expenses/1'));
    d.setAuthTag(raw.subarray(-16));
    return JSON.parse(gunzipSync(Buffer.concat([d.update(raw.subarray(12, -16)), d.final()])));
  };
  const state = await open(key);
  assert.equal(state.transactions[0].description, 'מאפיית-סימן');
  assert.ok(!JSON.stringify(state).includes('SECRET'));

  // ניתוק הטלפונים: המפתח הישן כבר לא מקבל כלום
  await publisher.rotate();
  assert.equal((await get(readToken(key))).status, 401);
  assert.equal((await open(publisher.link().split('#k=')[1])).people.length, 1);
  await publisher.disconnect();
  assert.equal(publisher.link(), null);
  server.close();
  rmSync(dir, { recursive: true });
});

test('שרת הצפייה דוחה העלאה בלי הקוד, וקורא רק קבצים מהרשימה', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'viewer-'));
  const server = await listen(createViewer({ dir, secret: 's'.repeat(43) }));
  const put = (token, hash = 'a'.repeat(64), body = Buffer.alloc(100)) => fetch(`${server.url}/api/snapshot`, { method: 'PUT', body, headers: { Authorization: `Bearer ${token}`, 'X-Read-Hash': hash } }).then((r) => r.status);
  assert.equal(await put('t'.repeat(43)), 401);
  assert.equal(await put('s'.repeat(43), '../../x'), 400);
  assert.equal(await put('s'.repeat(43), undefined, Buffer.alloc(5)), 400);
  assert.equal(await put('s'.repeat(43)), 200);
  assert.equal((await fetch(`${server.url}/api/snapshot`, { method: 'DELETE' })).status, 401);
  const raw = (path) => new Promise((r) => request({ host: '127.0.0.1', port: server.port, path }, (res) => { res.resume(); r(res.statusCode); }).end());
  for (const path of ['/../viewer.js', '/..%2fviewer.js', '/viewer-data', '/package.json', '/api/state', '//etc/passwd']) assert.equal(await raw(path), 404);
  assert.match(await (await fetch(server.url)).text(), /data-mode="viewer"/);
  server.close();
  rmSync(dir, { recursive: true });
});

test('במחשב נכנסים רק עם קוד חד-פעמי, ורק דרך הכתובת המקומית', async () => {
  const db = localDb();
  const server = await listen(createApp(db, config, createSync(db, config, async () => ({ success: true, accounts: [] })), createPublisher(db, config)));
  const at = String(Date.now()), link = `/open/${at}.${openCode(config.encryptionKey, at)}`;
  const get = (path, headers = {}) => fetch(server.url + path, { redirect: 'manual', headers });
  assert.equal((await get('/api/state')).status, 401);
  assert.equal((await get('/open/1.x')).status, 403);
  const old = String(Date.now() - 120_000);
  assert.equal((await get(`/open/${old}.${openCode(config.encryptionKey, old)}`)).status, 403);
  const ok = await get(link);
  assert.equal(ok.status, 302);
  assert.equal((await get(link)).status, 403); // שימוש שני
  const cookie = ok.headers.get('set-cookie').split(';')[0];
  assert.equal((await get('/api/state', { cookie })).status, 200);
  const foreign = await new Promise((r) => request({ host: '127.0.0.1', port: server.port, path: '/api/state', headers: { host: 'evil.example', cookie } }, (res) => { res.resume(); r(res.statusCode); }).end());
  assert.equal(foreign, 421);
  const login = await fetch(`${server.url}/api/login`, { method: 'POST', headers: { 'X-App': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ password: config.password }) });
  assert.equal(login.status, 401);
  server.close();
});

test('הודעת שגיאה של הספרייה לא נשמרת ולא נרשמת', async () => {
  const lines = [], original = console.error;
  console.error = (...a) => lines.push(a.join(' '));
  try {
    for (const scraper of [async () => ({ success: false, errorMessage: 'Sisma: LEAK' }), async () => ({ success: false, errorType: 'LEAK' }), async () => { throw new Error('LEAK'); }]) {
      const db = openDb(null);
      const { encrypt } = await import('../src/crypto.js');
      db.prepare("INSERT INTO connections (id, company, owner, credentials) VALUES (1, 'amex', '1', ?)").run(encrypt({}, config.encryptionKey));
      await createSync(db, config, scraper).enqueue(1);
      const row = db.prepare('SELECT * FROM connections').get();
      assert.equal(row.status, 'error');
      assert.ok(!`${row.error}${lines.join()}`.includes('LEAK'));
    }
  } finally { console.error = original; }
});

test('כתובת צפייה חייבת להיות מוצפנת', () => {
  assert.equal(viewerUrl('abc.up.railway.app/x'), 'https://abc.up.railway.app');
  assert.equal(viewerUrl('http://abc.up.railway.app'), null);
  assert.equal(viewerUrl('http://127.0.0.1:3000'), 'http://127.0.0.1:3000');
});

test('הוצאה מהטלפון נשמרת במחשב פעם אחת, והשרת לא יכול לקרוא או לזייף אותה', async () => {
  const { createCipheriv, randomBytes } = await import('node:crypto');
  const dir = mkdtempSync(join(tmpdir(), 'viewer-'));
  const db = localDb();
  const publisher = createPublisher(db, config), secret = publisher.secret();
  const server = await listen(createViewer({ dir, secret }));
  await publisher.connect(server.url);
  const key = publisher.link().split('#k=')[1], token = readToken(key);
  const sealItem = (id, b, k = key) => {
    const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', derive(k, 'add'), iv);
    c.setAAD(Buffer.from(`household-expenses/add/1/${id}`));
    return Buffer.concat([iv, c.update(JSON.stringify(b)), c.final(), c.getAuthTag()]);
  };
  const call = (method, path, body, auth = token) => fetch(`${server.url}/api/inbox${path}`, { method, body, headers: { Authorization: `Bearer ${auth}` } });
  const id = crypto.randomUUID(), expense = { description: 'קפה-סימן', amount: 18, date: '2026-12-02', owner: '1', categoryId: 9999, byCard: false };
  const sealed = sealItem(id, expense);
  assert.equal((await call('PUT', `/${id}`, sealed, 'x'.repeat(43))).status, 401);
  assert.equal((await call('GET', '', undefined, 'x'.repeat(43))).status, 401);
  assert.equal((await call('PUT', '/../../x', sealed)).status, 404);
  assert.equal((await call('PUT', `/${id}`, Buffer.alloc(5000))).status, 413);
  assert.equal((await call('PUT', `/${id}`, sealed)).status, 200);
  assert.ok(!readFileSync(join(dir, `inbox-${id}.bin`)).includes('קפה'));
  // פריט שהשרת ממציא, ופריט אמיתי שהועבר למזהה אחר
  await call('PUT', `/${crypto.randomUUID()}`, sealItem('x', expense, randomBytes(32).toString('base64url')));
  await call('PUT', `/${crypto.randomUUID()}`, sealed);

  const original = console.error;
  console.error = () => {};
  try {
    await publisher.publish();
    await call('PUT', `/${id}`, sealed); // השרת מחזיר פריט ישן
    await publisher.publish();
  } finally { console.error = original; }
  const rows = db.prepare("SELECT * FROM transactions WHERE uid LIKE 'phone:%'").all();
  assert.equal(rows.length, 1);
  assert.equal(rows[0].amount, 18);
  assert.deepEqual(await (await call('GET', '')).json(), []);
  // גם אחרי מחיקה במחשב היא לא חוזרת
  db.exec("DELETE FROM transactions WHERE uid LIKE 'phone:%'");
  await call('PUT', `/${id}`, sealed);
  await publisher.publish();
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM transactions WHERE uid LIKE 'phone:%'").get().n, 0);
  // הוצאה שחיכתה בזמן ניתוק הטלפונים לא הולכת לאיבוד
  const late = crypto.randomUUID();
  await call('PUT', `/${late}`, sealItem(late, expense));
  await publisher.rotate();
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM transactions WHERE uid = ?').get(`phone:${late}`).n, 1);
  assert.equal((await call('GET', '')).status, 401);
  server.close();
  rmSync(dir, { recursive: true });
});
