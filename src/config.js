import { existsSync, readFileSync } from 'node:fs';

process.env.TZ ||= 'Asia/Jerusalem';
// במצב DEBUG ספריית הייבוא כותבת עסקאות ליומן השרת
delete process.env.DEBUG;

// קריאת .env בהרצה מקומית. משתנים שכבר הוגדרו בסביבה גוברים.
if (existsSync('.env')) {
  for (const line of readFileSync('.env', 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/);
    if (m && m[2] && m[1] !== 'DEBUG' && process.env[m[1]] === undefined) process.env[m[1]] = m[2];
  }
}

const env = process.env;
const onRailway = Boolean(env.RAILWAY_ENVIRONMENT || env.RAILWAY_PROJECT_ID);
// local: האתר המלא רץ במחשב האישי. cloud: האתר המלא רץ בשרת
const local = env.MODE === 'local';
const syncHours = Number(env.AUTO_SYNC_HOURS ?? (local ? 12 : 24));

export const config = {
  demo: env.DEMO === '1',
  mode: local ? 'local' : 'cloud',
  port: Number(env.PORT) || 3000,
  // במחשב אישי האתר נגיש רק מהמחשב עצמו, אלא אם בחרו אחרת
  host: local ? '127.0.0.1' : env.HOST || (onRailway || env.NODE_ENV === 'production' ? '::' : '127.0.0.1'),
  password: env.APP_PASSWORD || '',
  encryptionKey: env.ENCRYPTION_KEY || '',
  dataDir: env.DATA_DIR || env.RAILWAY_VOLUME_MOUNT_PATH || './data',
  // בלי Volume, הנתונים ב-Railway נמחקים בכל פריסה
  storageWarning: onRailway && !env.RAILWAY_VOLUME_MOUNT_PATH,
  secureCookie: onRailway || env.NODE_ENV === 'production',
  autoSyncHours: Number.isFinite(syncHours) && syncHours >= 0 ? syncHours : 24,
  retryHours: local ? 2 : undefined,
};

export function configErrors(c = config) {
  if (c.demo) return [];
  const errors = [];
  if (c.password.length < 10) errors.push('APP_PASSWORD חסר או קצר מ-10 תווים');
  if (c.encryptionKey.length < 32) errors.push('ENCRYPTION_KEY חסר או קצר מ-32 תווים');
  return errors;
}
