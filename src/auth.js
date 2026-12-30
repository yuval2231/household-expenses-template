import { safeEqual, sign } from './crypto.js';

const DAYS = 30;
const WINDOW = 15 * 60_000;
const MAX_FAILS = 8;

export function createAuth(config) {
  // החלפת הסיסמה מנתקת את כל המכשירים
  const secret = `session:${config.password}:${config.encryptionKey}`;
  const fails = new Map();

  const valid = (req) => {
    if (config.demo) return true;
    const token = /(?:^|;\s*)session=([^;]+)/.exec(req.headers.cookie || '')?.[1];
    if (!token) return false;
    const [exp, mac] = token.split('.');
    return Boolean(mac) && safeEqual(mac, sign(exp, secret)) && Number(exp) > Date.now();
  };

  const cookie = (value, maxAge) =>
    `session=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${config.secureCookie ? '; Secure' : ''}`;

  return {
    valid,
    require: (req, res, next) => (valid(req) ? next() : res.status(401).json({ error: 'צריך להתחבר' })),
    login(req, res) {
      const now = Date.now();
      for (const [ip, f] of fails) if (f.until < now) fails.delete(ip);
      const f = fails.get(req.ip) || { count: 0, until: now + WINDOW };
      if (f.count >= MAX_FAILS) return res.status(429).json({ error: 'יותר מדי ניסיונות. נסו שוב בעוד רבע שעה.' });
      if (!safeEqual(req.body?.password ?? '', config.password)) {
        f.count++;
        fails.set(req.ip, f);
        return res.status(401).json({ error: 'הסיסמה לא נכונה' });
      }
      fails.delete(req.ip);
      const exp = String(now + DAYS * 86_400_000);
      res.setHeader('Set-Cookie', cookie(`${exp}.${sign(exp, secret)}`, DAYS * 86_400));
      res.json({ ok: true });
    },
    logout(_req, res) {
      res.setHeader('Set-Cookie', cookie('', 0));
      res.json({ ok: true });
    },
  };
}
