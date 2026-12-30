// שרת הצפייה. מחזיק עותק מוצפן אחד של ההוצאות, שאין לו איך לפתוח.
// בכוונה בלי ספריות חיצוניות, בלי סקרייפר ובלי פרטי התחברות.
import { createHash, timingSafeEqual } from 'node:crypto';
import { chmodSync, chownSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { securityHeaders } from './src/headers.js';

const MAX = 20 * 1024 * 1024;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const sha = (v) => createHash('sha256').update(v).digest();
const same = (a, b) => timingSafeEqual(sha(a), sha(b));

export function createViewer({ dir, secret, https = true }) {
  const publicDir = fileURLToPath(new URL('./public/', import.meta.url));
  // רשימה סגורה שנקראת פעם אחת. נתיב מהבקשה אף פעם לא מגיע לדיסק
  const files = new Map(readdirSync(publicDir).filter((f) => TYPES[extname(f)]).map((f) => [`/${f}`, { type: TYPES[extname(f)], body: readFileSync(join(publicDir, f)) }]));
  const index = files.get('/index.html');
  // המניפסט נוסף בדף, ורק אם זה לא אייפון. ר' pairFromLink
  index.body = Buffer.from(index.body.toString().replace('<html ', '<html data-mode="viewer" ').replace(/ *<link rel="manifest".*\n/, ''));
  files.set('/', index);
  const store = join(dir, 'snapshot.bin');
  const load = () => { try { return readFileSync(store); } catch { return null; } };

  return createServer({ requestTimeout: 60_000 }, (req, res) => {
    const send = (status, body = '', type = 'application/json') => {
      res.writeHead(status, { ...securityHeaders(https), 'Content-Type': type, 'Cache-Control': req.url.startsWith('/api') ? 'no-store' : 'no-cache' });
      res.end(req.method === 'HEAD' ? undefined : body);
    };
    const reject = (status, error) => { res.setHeader('Connection', 'close'); send(status, JSON.stringify({ error })); req.resume(); };
    const path = req.url.split('?')[0];
    if (path === '/healthz') return send(200, '{"ok":true}');
    if (path !== '/api/snapshot') {
      const file = files.get(path);
      return file && ['GET', 'HEAD'].includes(req.method) ? send(200, file.body, file.type) : send(404, '{"error":"הכתובת לא קיימת"}');
    }

    const token = /^Bearer ([\w-]{32,200})$/.exec(req.headers.authorization || '')?.[1] || '';
    if (req.method === 'GET') {
      const saved = load();
      // 64 התווים הראשונים הם טביעת האצבע של קוד הקריאה
      if (!saved || !same(sha(token).toString('hex'), saved.subarray(0, 64).toString())) return reject(401, 'הטלפון לא מחובר');
      return send(200, saved.subarray(64), 'application/octet-stream');
    }
    if (!['PUT', 'DELETE'].includes(req.method)) return reject(405, 'הבקשה לא תקינה');
    if (!token || !same(token, secret)) return reject(401, 'קוד ההעלאה לא נכון');
    if (req.method === 'DELETE') { rmSync(store, { force: true }); return send(200, '{"ok":true}'); }

    const readHash = String(req.headers['x-read-hash'] || '');
    if (!/^[0-9a-f]{64}$/.test(readHash)) return reject(400, 'הבקשה לא תקינה');
    if (Number(req.headers['content-length']) > MAX) return reject(413, 'הקובץ גדול מדי');
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX) { chunks.length = 0; req.destroy(); } else chunks.push(c);
    });
    req.on('end', () => {
      if (size < 29) return send(400, '{"error":"הקובץ ריק"}');
      try {
        writeFileSync(`${store}.tmp`, Buffer.concat([Buffer.from(readHash), ...chunks]), { mode: 0o600 });
        renameSync(`${store}.tmp`, store);
        send(200, '{"ok":true}');
      } catch (e) {
        console.error('[viewer]', e.code);
        send(500, '{"error":"השמירה נכשלה"}');
      }
    });
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const env = process.env;
  const secret = (env.UPLOAD_SECRET || '').trim();
  if (!/^[\w-]{32,200}$/.test(secret)) {
    console.error('חסר UPLOAD_SECRET. מעתיקים אותו מהאתר שבמחשב: הגדרות, צפייה מהטלפון.');
    process.exit(1);
  }
  const dir = env.DATA_DIR || env.RAILWAY_VOLUME_MOUNT_PATH || './viewer-data';
  mkdirSync(dir, { recursive: true });
  chmodSync(dir, 0o700);
  const uid = Number(env.VIEWER_UID);
  if (uid && process.getuid?.() === 0) { // ה-Volume שייך ל-root. מעבירים בעלות ומוותרים על ההרשאות
    chownSync(dir, uid, uid);
    for (const f of readdirSync(dir)) if (f.startsWith('snapshot.bin')) chownSync(join(dir, f), uid, uid);
    process.setgroups([]);
    process.setgid(uid);
    process.setuid(uid);
  }
  if ((env.RAILWAY_PROJECT_ID || env.RAILWAY_ENVIRONMENT) && !env.RAILWAY_VOLUME_MOUNT_PATH) console.warn('אזהרה: לא מחובר Volume. אחרי כל פריסה הנתונים יחזרו רק בסנכרון הבא מהמחשב.');
  const server = createViewer({ dir, secret, https: env.NODE_ENV === 'production' }).listen(Number(env.PORT) || 3000, env.HOST || '::', () => console.log(`שרת הצפייה פועל${uid ? ` כמשתמש ${process.getuid()}` : ''}`));
  for (const s of ['SIGTERM', 'SIGINT']) process.on(s, () => { server.close(() => process.exit(0)); setTimeout(() => process.exit(0), 3000).unref(); });
}
