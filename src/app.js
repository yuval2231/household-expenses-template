import express from 'express';
import { fileURLToPath } from 'node:url';
import { createApi } from './api.js';
import { createAuth } from './auth.js';

const PUBLIC = fileURLToPath(new URL('../public', import.meta.url));

export function createApp(db, config, sync) {
  const app = express();
  const auth = createAuth(db, config);
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use((_req, res, next) => {
    res.set({
      'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Resource-Policy': 'same-origin',
      'X-Robots-Tag': 'noindex, nofollow',
      ...(config.secureCookie && { 'Strict-Transport-Security': 'max-age=31536000' }),
    });
    next();
  });
  app.get('/healthz', (_req, res) => res.json({ ok: true }));
  app.use(express.static(PUBLIC));

  app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    // הגנה מבקשות מאתרים אחרים, בנוסף ל-SameSite
    if (req.method !== 'GET' && req.get('X-App') !== '1') return res.status(403).json({ error: 'הבקשה נדחתה' });
    next();
  }, express.json({ limit: '50kb' }));
  app.get('/api/session', (req, res) => res.json({ ok: auth.valid(req) }));
  app.post('/api/login', auth.login);
  app.post('/api/logout', auth.logout);
  app.post('/api/logout-all', auth.require, auth.logoutAll);
  app.use('/api', auth.require, createApi(db, config, sync));
  // בלי זה Express מחזיר נתיבים פנימיים, וגוף של בקשה שבורה עלול להגיע ליומן
  app.use((err, _req, res, _next) => {
    const status = err.status >= 400 && err.status < 500 ? err.status : 500;
    if (status === 500) console.error('[server]', err.message);
    res.status(status).json({ error: status === 500 ? 'משהו השתבש בשרת' : 'הבקשה לא תקינה' });
  });
  return app;
}
