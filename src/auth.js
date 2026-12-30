import { randomBytes } from 'node:crypto';
import { safeEqual, sign } from './crypto.js';

const DAYS = 30;
const WINDOW = 15 * 60_000;
const MAX_FAILS = 8;
// תקרה לכל הכתובות יחד, נגד מי שמנחש מהרבה כתובות. מי שכבר מחובר לא מושפע
const MAX_TOTAL = 60;

export const openCode = (key, at) => sign(`open:${at}`, key);

export function createAuth(db, config) {
  // רק טביעת האצבע של ההתחברות נשמרת. החלפת הסיסמה או המפתח מנתקת את כל המכשירים
  const secret = `session:${config.password}:${config.encryptionKey}`;
  const name = config.secureCookie ? '__Host-session' : 'session';
  const read = new RegExp(`(?:^|;\\s*)${name}=([\\w-]+)`);
  const fails = new Map();
  let total = { count: 0, until: 0 };

  const idOf = (req) => { const token = read.exec(req.headers.cookie || '')?.[1]; return token ? sign(token, secret) : null; };
  const valid = (req) => {
    if (config.demo) return true;
    const id = idOf(req);
    return Boolean(id && db.prepare('SELECT 1 FROM sessions WHERE id = ? AND expires > ?').get(id, Date.now()));
  };

  const cookie = (value, maxAge) =>
    `${name}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${config.secureCookie ? '; Secure' : ''}`;

  const start = (res) => {
    const now = Date.now(), token = randomBytes(32).toString('base64url');
    db.prepare('DELETE FROM sessions WHERE expires <= ?').run(now);
    db.prepare('INSERT INTO sessions (id, expires) VALUES (?, ?)').run(sign(token, secret), now + DAYS * 86_400_000);
    res.setHeader('Set-Cookie', cookie(token, DAYS * 86_400));
  };
  const used = new Set();

  return {
    valid,
    /** במחשב האישי אין סיסמה. האייקון יוצר קוד חד-פעמי לדקה, בעזרת המפתח שב-Keychain. */
    open(req, res) {
      const [at, mac] = String(req.params.code).split('.');
      const fresh = Math.abs(Date.now() - Number(at)) < 60_000;
      if (!mac || !fresh || used.has(at) || !safeEqual(mac, openCode(config.encryptionKey, at))) return res.status(403).send('הקישור כבר לא תקף. פותחים שוב מהאייקון.');
      used.add(at);
      start(res);
      res.redirect('/');
    },
    require: (req, res, next) => (valid(req) ? next() : res.status(401).json({ error: 'צריך להתחבר' })),
    login(req, res) {
      const now = Date.now();
      for (const [ip, f] of fails) if (f.until < now) fails.delete(ip);
      if (total.until < now) total = { count: 0, until: now + WINDOW };
      const f = fails.get(req.ip) || { count: 0, until: now + WINDOW };
      if (f.count >= MAX_FAILS || total.count >= MAX_TOTAL) return res.status(429).json({ error: 'יותר מדי ניסיונות. נסו שוב בעוד רבע שעה.' });
      const given = req.body?.password;
      if (typeof given !== 'string' || !safeEqual(given, config.password)) {
        f.count++;
        fails.set(req.ip, f);
        if (++total.count === MAX_TOTAL) console.warn('[auth] הכניסה נחסמה לרבע שעה אחרי ניסיונות רבים');
        return res.status(401).json({ error: 'הסיסמה לא נכונה' });
      }
      fails.delete(req.ip);
      start(res);
      res.json({ ok: true });
    },
    logout(req, res) {
      const id = idOf(req);
      if (id) db.prepare('DELETE FROM sessions WHERE id = ?').run(id);
      res.setHeader('Set-Cookie', cookie('', 0));
      res.json({ ok: true });
    },
    logoutAll(_req, res) {
      db.exec('DELETE FROM sessions');
      res.setHeader('Set-Cookie', cookie('', 0));
      res.json({ ok: true });
    },
  };
}
