import { rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { Router } from 'express';
import qrcode from 'qrcode-generator';
import { COMPANIES } from './companies.js';
import { encrypt } from './crypto.js';
import { categorizer, recategorize, transact } from './db.js';
import { normalizeMerchant } from './categorize.js';
import { isDate, localDate } from './dates.js';
import { viewerUrl } from './publisher.js';
import { readState } from './state.js';

class BadRequest extends Error {}
const fail = (message) => { throw new BadRequest(message); };

const PEOPLE_COLORS = ['#1C9C8F', '#E8945A', '#6E8CE0', '#E26F90', '#A47AD4', '#DDB02F'];

export function createApi(db, config, sync, publisher) {
  const api = Router();
  const get = (sql, ...a) => db.prepare(sql).get(...a);
  const all = (sql, ...a) => db.prepare(sql).all(...a);
  const run = (sql, ...a) => db.prepare(sql).run(...a);

  const text = (v, label, max = 80) => {
    const s = typeof v === 'string' ? v.trim() : '';
    if (!s) fail(`חסר: ${label}`);
    if (s.length > max) fail(`${label}: ארוך מדי`);
    return s;
  };
  const color = (v) => (/^#[0-9a-f]{6}$/i.test(v) ? v : fail('צבע לא תקין'));
  const amount = (v) => (typeof v === 'number' && Number.isFinite(v) && v !== 0 && Math.abs(v) < 1e8 ? Math.round(v * 100) / 100 : fail('הסכום לא תקין'));
  const owner = (v) => {
    if (v === 'shared') return v;
    return get('SELECT 1 FROM people WHERE id = ?', Number(v) || 0) ? String(Number(v)) : fail('לא נבחר אדם קיים');
  };
  const category = (v) => {
    if (v === null || v === undefined || v === '') return null;
    return get('SELECT id FROM categories WHERE id = ?', Number(v) || 0)?.id ?? fail('הקטגוריה לא קיימת');
  };
  const row = (table, id) => get(`SELECT * FROM ${table} WHERE id = ?`, Number(id) || 0) ?? fail('הפריט לא נמצא');
  const uniqueName = (name, id = 0) => {
    if (get('SELECT 1 FROM categories WHERE name = ? AND id <> ?', name, id)) fail('כבר יש קטגוריה בשם הזה');
    return name;
  };
  const on = (method, path, fn) => api[method](path, async (req, res) => {
    const result = await fn(req.body ?? {}, req.params, req);
    if (method !== 'get') publisher?.schedule();
    res.json(result ?? { ok: true });
  });

  on('get', '/state', () => {
    // באירוח חינמי השרת נרדם, ולכן גם כניסה לאתר מפעילה ייבוא שהגיע זמנו
    if (!config.demo) sync.runDue();
    return { ...readState(db, config), viewer: publisher?.status() };
  });

  // אנשים
  const addPerson = (name) => {
    const count = get('SELECT COUNT(*) AS n FROM people').n;
    run('INSERT INTO people (name, color) VALUES (?, ?)', text(name, 'שם', 30), PEOPLE_COLORS[count % PEOPLE_COLORS.length]);
  };
  on('post', '/setup', (b) => {
    if (get('SELECT 1 FROM people')) fail('ההגדרה הראשונית כבר בוצעה');
    if (!Array.isArray(b.people) || !b.people.length || b.people.length > 6) fail('צריך בין אדם אחד לשישה');
    transact(db, () => b.people.forEach(addPerson));
  });
  on('post', '/people', (b) => {
    if (get('SELECT COUNT(*) AS n FROM people').n >= 6) fail('אפשר להוסיף עד שישה אנשים');
    addPerson(b.name);
  });
  on('patch', '/people/:id', (b, p) => {
    const person = row('people', p.id);
    run('UPDATE people SET name = ?, color = ? WHERE id = ?', text(b.name ?? person.name, 'שם', 30), color(b.color ?? person.color), person.id);
  });
  on('delete', '/people/:id', (_b, p) => {
    const person = row('people', p.id);
    if (get('SELECT COUNT(*) AS n FROM people').n === 1) fail('חייב להישאר לפחות אדם אחד');
    transact(db, () => {
      for (const t of ['cards', 'transactions', 'connections', 'recurring']) run(`UPDATE ${t} SET owner = 'shared' WHERE owner = ?`, String(person.id));
      run('DELETE FROM people WHERE id = ?', person.id);
    });
  });

  // קטגוריות
  on('post', '/categories', (b) => ({
    id: Number(run('INSERT INTO categories (name, color) VALUES (?, ?)', uniqueName(text(b.name, 'שם הקטגוריה', 40)), color(b.color)).lastInsertRowid),
  }));
  on('patch', '/categories/:id', (b, p) => {
    const c = row('categories', p.id);
    run('UPDATE categories SET name = ?, color = ? WHERE id = ?', uniqueName(text(b.name ?? c.name, 'שם הקטגוריה', 40), c.id), color(b.color ?? c.color), c.id);
  });
  on('delete', '/categories/:id', (_b, p) => {
    const c = row('categories', p.id);
    transact(db, () => {
      run("UPDATE transactions SET category_by = 'auto' WHERE category_id = ?", c.id);
      run('DELETE FROM categories WHERE id = ?', c.id);
      recategorize(db);
    });
  });

  // חיבורים וכרטיסים
  const credentials = (company, input) => encrypt(
    Object.fromEntries(COMPANIES[company].fields.map((f) => [f.name, text(input?.[f.name], f.label, 100)])), config.encryptionKey);
  const live = () => config.demo && fail('בהדגמה אי אפשר לחבר חשבונות אמיתיים');
  on('post', '/connections', (b) => {
    live();
    if (!Object.hasOwn(COMPANIES, b.company)) fail('החברה לא נתמכת');
    const { lastInsertRowid } = run('INSERT INTO connections (company, owner, credentials) VALUES (?, ?, ?)', b.company, owner(b.owner), credentials(b.company, b.credentials));
    sync.enqueue(Number(lastInsertRowid));
  });
  on('put', '/connections/:id/credentials', (b, p) => {
    live();
    const c = row('connections', p.id);
    run('UPDATE connections SET credentials = ?, blocked = 0 WHERE id = ?', credentials(c.company, b.credentials), c.id);
    sync.enqueue(c.id);
  });
  on('delete', '/connections/:id', (_b, p) => {
    const c = row('connections', p.id);
    if (c.status === 'syncing') fail('יש ייבוא פעיל. נסו שוב כשיסתיים.');
    run('DELETE FROM connections WHERE id = ?', c.id);
  });
  on('post', '/connections/:id/sync', (_b, p) => {
    live();
    const c = row('connections', p.id);
    if (c.blocked) fail('צריך קודם לעדכן את פרטי ההתחברות');
    sync.enqueue(c.id);
  });
  on('patch', '/cards/:id', (b, p) => {
    const c = row('cards', p.id);
    const label = b.label === undefined ? c.label : String(b.label).trim().slice(0, 40) || null;
    run('UPDATE cards SET label = ?, owner = ? WHERE id = ?', label, owner(b.owner ?? c.owner), c.id);
  });

  // עסקאות
  on('post', '/transactions', (b) => {
    const description = text(b.description, 'תיאור');
    if (!isDate(b.date)) fail('התאריך לא תקין');
    const merchant = normalizeMerchant(description), value = amount(b.amount), chosen = category(b.categoryId);
    const { categoryId, by } = chosen ? { categoryId: chosen, by: 'manual' } : categorizer(db)({ merchant, description, amount: value });
    run(`INSERT INTO transactions (uid, source, date, description, merchant, amount, category_id, category_by, owner)
      VALUES (?, 'manual', ?, ?, ?, ?, ?, ?, ?)`,
    `man:${crypto.randomUUID()}`, b.date, description, merchant, value, categoryId, by, owner(b.owner));
  });
  on('patch', '/transactions/:id', (b, p) => {
    const t = row('transactions', p.id);
    const next = {
      owner: b.owner === undefined ? t.owner : b.owner === null ? null : owner(b.owner),
      note: b.note === undefined ? t.note : String(b.note ?? '').trim().slice(0, 200) || null,
      excluded: b.excluded === undefined ? t.excluded : b.excluded ? 1 : 0,
      amount: t.amount,
    };
    if (b.amount !== undefined && b.amount !== t.amount) {
      const foreign = t.source === 'import' && t.original_currency && t.original_currency !== 'ILS';
      if (t.source !== 'manual' && !foreign) fail('אי אפשר לשנות סכום של עסקה מיובאת');
      next.amount = amount(b.amount);
    }
    run('UPDATE transactions SET owner = ?, note = ?, excluded = ?, amount = ? WHERE id = ?', next.owner, next.note, next.excluded, next.amount, t.id);
  });
  on('delete', '/transactions/:id', (_b, p) => {
    const t = row('transactions', p.id);
    if (t.source !== 'manual') fail('אפשר למחוק רק עסקה שנוספה ידנית. עסקה אחרת אפשר לא לכלול בסכומים.');
    run('DELETE FROM transactions WHERE id = ?', t.id);
  });

  // scope: one = רק העסקה, merchant = כל בית העסק, amount = בית העסק בסכום דומה
  on('post', '/transactions/:id/categorize', (b, p) => {
    const t = row('transactions', p.id);
    const id = category(b.categoryId) ?? fail('צריך לבחור קטגוריה');
    if (!['one', 'merchant', 'amount'].includes(b.scope)) fail('צריך לבחור על מה להחיל');
    if (b.scope === 'amount' && t.amount === null) fail('לעסקה אין סכום בשקלים');
    transact(db, () => {
      if (b.scope === 'one') return run("UPDATE transactions SET category_id = ?, category_by = 'manual' WHERE id = ?", id, t.id);
      const value = b.scope === 'amount' ? Math.abs(t.amount) : null;
      run('DELETE FROM rules WHERE merchant = ? AND amount IS ?', t.merchant, value);
      run('INSERT INTO rules (merchant, amount, category_id) VALUES (?, ?, ?)', t.merchant, value, id);
      run("UPDATE transactions SET category_by = 'rule' WHERE id = ?", t.id);
      recategorize(db);
    });
  });
  on('delete', '/rules/:id', (_b, p) => {
    const r = row('rules', p.id);
    transact(db, () => {
      run('DELETE FROM rules WHERE id = ?', r.id);
      recategorize(db);
    });
  });

  // הוצאות קבועות
  on('post', '/recurring', (b) => {
    if (!Number.isInteger(b.day) || b.day < 1 || b.day > 31) fail('היום בחודש צריך להיות בין 1 ל-31');
    if (!isDate(`${b.start}-01`) || b.start < '2015-01') fail('חודש ההתחלה לא תקין');
    run('INSERT INTO recurring (description, amount, day, category_id, owner, start) VALUES (?, ?, ?, ?, ?, ?)',
      text(b.description, 'תיאור'), amount(b.amount), b.day, category(b.categoryId), owner(b.owner), b.start);
  });
  on('delete', '/recurring/:id', (_b, p) => { run('DELETE FROM recurring WHERE id = ?', row('recurring', p.id).id); });

  // צפייה מהטלפון. קיים רק במחשב האישי
  if (publisher) {
    const remote = (fn) => async (...args) => { try { return await fn(...args); } catch (e) { fail(e.message); } };
    on('post', '/viewer/secret', () => ({ secret: publisher.secret() }));
    on('post', '/viewer/connect', remote((b) => publisher.connect(viewerUrl(text(b.url, 'כתובת', 200)) ?? fail('הכתובת צריכה להתחיל ב-https'))));
    on('post', '/viewer/link', () => {
      const link = publisher.link() ?? fail('עוד לא חובר שרת צפייה');
      const qr = qrcode(0, 'M');
      qr.addData(link);
      qr.make();
      const n = qr.getModuleCount();
      let path = '';
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (qr.isDark(y, x)) path += `M${x} ${y}h1v1h-1z`;
      return { size: n, path };
    });
    on('post', '/viewer/publish', remote(() => publisher.publish(true)));
    on('post', '/viewer/rotate', remote(() => publisher.rotate()));
    on('delete', '/viewer', remote(() => publisher.disconnect()));
  }

  api.get('/backup', (_req, res) => {
    const file = `expenses-${localDate()}.db`;
    // VACUUM INTO יוצר עותק עקבי גם בזמן כתיבה
    const target = resolve(config.dataDir, `backup-${crypto.randomUUID()}.db`);
    if (config.demo) fail('אין גיבוי בהדגמה');
    db.prepare('VACUUM INTO ?').run(target);
    res.download(target, file, () => rmSync(target, { force: true }));
  });

  api.use((_req, res) => res.status(404).json({ error: 'הכתובת לא קיימת' }));
  api.use((err, _req, res, _next) => {
    if (err instanceof BadRequest) return res.status(400).json({ error: err.message });
    if (err.status && err.status < 500) return res.status(err.status).json({ error: 'הבקשה לא תקינה' });
    console.error(err);
    res.status(500).json({ error: 'משהו השתבש בשרת' });
  });
  return api;
}
