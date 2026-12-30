import express from 'express';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApi } from './api.js';
import { createAuth } from './auth.js';
import { securityHeaders } from './headers.js';

const PUBLIC = fileURLToPath(new URL('../public', import.meta.url));

export function createApp(db, config, sync, publisher) {
  const app = express();
  const auth = createAuth(db, config);
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use((_req, res, next) => {
    res.set(securityHeaders(config.secureCookie));
    next();
  });
  app.get('/healthz', (_req, res) => res.json({ ok: true }));
  if (config.mode === 'local') {
    // אתר זדוני יכול להפנות דומיין שלו ל-127.0.0.1. מקבלים רק בקשות לכתובת המקומית עצמה
    app.use((req, res, next) => ([`127.0.0.1:${req.socket.localPort}`, `localhost:${req.socket.localPort}`].includes(req.headers.host) ? next() : res.status(421).json({ error: 'הבקשה נדחתה' })));
    app.get('/open/:code', auth.open);
  }
  const index = readFileSync(join(PUBLIC, 'index.html'), 'utf8').replace('<html ', `<html data-mode="${config.mode}" `);
  app.get(['/', '/index.html'], (_req, res) => res.set('Cache-Control', 'no-cache').type('html').send(index));
  app.use(express.static(PUBLIC, { index: false }));

  app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    // הגנה מבקשות מאתרים אחרים, בנוסף ל-SameSite
    if (req.method !== 'GET' && req.get('X-App') !== '1') return res.status(403).json({ error: 'הבקשה נדחתה' });
    next();
  }, express.json({ limit: '50kb' }));
  app.get('/api/session', (req, res) => res.json({ ok: auth.valid(req) }));
  if (config.mode !== 'local') app.post('/api/login', auth.login);
  app.post('/api/logout', auth.logout);
  app.post('/api/logout-all', auth.require, auth.logoutAll);
  app.use('/api', auth.require, createApi(db, config, sync, publisher));
  // בלי זה Express מחזיר נתיבים פנימיים, וגוף של בקשה שבורה עלול להגיע ליומן
  app.use((err, _req, res, _next) => {
    const status = err.status >= 400 && err.status < 500 ? err.status : 500;
    if (status === 500) console.error('[server]', err.message);
    res.status(status).json({ error: status === 500 ? 'משהו השתבש בשרת' : 'הבקשה לא תקינה' });
  });
  return app;
}
