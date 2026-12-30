import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { decrypt, encrypt } from './crypto.js';
import { matchCards, receive } from './expenses.js';
import { viewerState } from './state.js';

// הטלפון מחשב את אותם ערכים ב-public/viewer.js. שינוי כאן מחייב שינוי שם
const AAD = Buffer.from('household-expenses/1');
export const derive = (key, purpose) => Buffer.from(hkdfSync('sha256', Buffer.from(key, 'base64url'), Buffer.alloc(0), `household-expenses/${purpose}`, 32));
export const readToken = (key) => derive(key, 'read').toString('base64url');

export function seal(state, key) {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', derive(key, 'data'), iv);
  c.setAAD(AAD);
  return Buffer.concat([iv, c.update(gzipSync(JSON.stringify(state))), c.final(), c.getAuthTag()]);
}

/** פותח הוצאה שהטלפון שלח. המזהה חתום יחד עם התוכן, ולכן השרת לא יכול להחליף ביניהם. */
export function openItem(id, raw, key) {
  const d = createDecipheriv('aes-256-gcm', derive(key, 'add'), raw.subarray(0, 12), { authTagLength: 16 });
  d.setAAD(Buffer.from(`household-expenses/add/1/${id}`));
  d.setAuthTag(raw.subarray(-16));
  return JSON.parse(Buffer.concat([d.update(raw.subarray(12, -16)), d.final()]));
}

export function viewerUrl(text) {
  let url;
  try { url = new URL(/^https?:/i.test(text.trim()) ? text.trim() : `https://${text.trim()}`); } catch { return null; }
  const local = ['localhost', '127.0.0.1'].includes(url.hostname);
  return url.protocol === 'https:' || local ? url.origin : null;
}

/** מעלה לשרת הצפייה עותק מוצפן של ההוצאות. המפתח נשאר במחשב ובטלפונים שחוברו. */
export function createPublisher(db, config) {
  const read = () => {
    const row = db.prepare("SELECT value FROM settings WHERE key = 'viewer'").get();
    try { return row ? decrypt(row.value, config.encryptionKey) : null; } catch { return null; }
  };
  const write = (v) => db.prepare("INSERT INTO settings (key, value) VALUES ('viewer', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value").run(encrypt(v, config.encryptionKey));
  const newKey = () => randomBytes(32).toString('base64url');
  let last = { hash: null, at: null, error: null };
  let timer;
  let chain = Promise.resolve();

  async function send(v, method, body, headers = {}, path = 'snapshot') {
    let res;
    try {
      res = await fetch(`${v.url}/api/${path}`, { method, body, redirect: 'error', signal: AbortSignal.timeout(30_000), headers: { Authorization: `Bearer ${v.secret}`, ...headers } });
    } catch { throw new Error('אין חיבור לשרת הצפייה. בדקו את הכתובת ואת האינטרנט.'); }
    if (res.status === 401) throw new Error('שרת הצפייה לא מזהה את קוד ההעלאה. בדקו את UPLOAD_SECRET ב-Railway.');
    if (res.status === 404 && path === 'inbox') return null; // שרת צפייה מגרסה קודמת
    if (!res.ok) throw new Error(`שרת הצפייה החזיר שגיאה ${res.status}.`);
    return res;
  }

  async function upload(v, force) {
    const state = viewerState(db, config);
    const hash = createHash('sha256').update(v.url + v.key + JSON.stringify(state)).digest('hex');
    // מדי כמה שעות מעלים בכל מקרה, למקרה ששרת הצפייה נפרס מחדש בלי אחסון קבוע
    if (!force && hash === last.hash && Date.now() - Date.parse(last.at) < 6 * 3_600_000) return;
    const at = new Date().toISOString();
    try {
      await send(v, 'PUT', seal({ ...state, publishedAt: at }, v.key), {
        'Content-Type': 'application/octet-stream',
        'X-Read-Hash': createHash('sha256').update(readToken(v.key)).digest('hex'),
      });
      last = { hash, at, error: null };
    } catch (e) {
      last = { ...last, hash: null, error: e.message };
      throw e;
    }
  }
  /** קולט הוצאות שנוספו בטלפון, מעלה את המצב החדש, ורק אז מוחק אותן מהשרת. */
  async function exchange(v, force) {
    const items = await collect(v);
    await upload(v, force);
    for (const id of items) await send(v, 'DELETE', undefined, {}, `inbox/${id}`);
  }
  async function collect(v) {
    let items;
    try { items = await (await send(v, 'GET', undefined, {}, 'inbox'))?.json() || []; } catch (e) { last = { ...last, hash: null, error: e.message }; throw e; }
    const ids = items.map((i) => String(i.id)).filter((id) => /^[0-9a-f-]{36}$/.test(id));
    for (const { id, data } of items.filter((i) => ids.includes(i.id))) {
      let b;
      try { b = openItem(id, Buffer.from(String(data), 'base64'), v.key); } catch { console.error('[phone] פריט שלא נחתם במפתח של הבית נדחה'); continue; }
      receive(db, id, b);
    }
    if (ids.length) matchCards(db);
    return ids;
  }
  // העלאה אחת בכל פעם, כדי שגרסה ישנה לא תדרוס חדשה
  const queue = (fn) => { const p = chain.then(fn); chain = p.catch(() => {}); return p; };
  const publish = (force = false) => queue(async () => { const v = read(); if (v?.url) await exchange(v, force); });

  return {
    publish,
    tick: () => publish().catch(() => {}),
    schedule() {
      clearTimeout(timer);
      timer = setTimeout(() => publish().catch(() => {}), 3000);
      timer.unref?.();
    },
    status() { const v = read(); return { connected: Boolean(v?.url), url: v?.url || null, at: last.at, error: last.error }; },
    /** קוד ההעלאה נוצר במחשב, והמשתמש מדביק אותו ב-Railway. */
    secret() {
      const v = read() || { secret: randomBytes(32).toString('base64url'), key: newKey() };
      write(v);
      return v.secret;
    },
    connect: (url) => queue(async () => {
      const v = { ...read(), url };
      if (!v.secret) throw new Error('צריך קודם ליצור קוד העלאה');
      await upload(v, true);
      write(v);
    }),
    link() { const v = read(); return v?.url ? `${v.url}/#k=${v.key}` : null; },
    /** מפתח חדש. טלפונים שחוברו קודם לא יוכלו לקרוא יותר. */
    rotate: () => queue(async () => {
      const old = read();
      await exchange(old, false); // מה שנוסף עם המפתח הישן
      const v = { ...old, key: newKey() };
      await upload(v, true);
      write(v);
    }),
    disconnect: () => queue(async () => {
      const v = read();
      if (v?.url) await collect(v).catch(() => {});
      db.prepare("DELETE FROM settings WHERE key = 'viewer'").run();
      last = { hash: null, at: null, error: null };
      // גם אם השרת כבר לא קיים, אפשר להפסיק ולהתחיל מחדש
      if (v?.url) await send(v, 'DELETE').catch(() => { throw new Error('הצפייה הופסקה, אבל העותק המוצפן לא נמחק מהשרת. מחקו את השירות ב-Railway.'); });
    }),
  };
}
