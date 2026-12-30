import express from 'express';
import { fileURLToPath } from 'node:url';
import { createApi } from './api.js';
import { createAuth } from './auth.js';

const PUBLIC = fileURLToPath(new URL('../public', import.meta.url));

export function createApp(db, config, sync) {
  const app = express();
  const auth = createAuth(config);
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use((_req, res, next) => {
    res.set({
      'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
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
  app.use('/api', auth.require, createApi(db, config, sync));
  return app;
}
