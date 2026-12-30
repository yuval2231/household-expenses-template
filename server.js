import { config, configErrors } from './src/config.js';
import { openDb } from './src/db.js';
import { createSync } from './src/sync.js';
import { canIsolate } from './src/browser.js';
import { createApp } from './src/app.js';
import { createPublisher } from './src/publisher.js';
import { seedDemo } from './src/demo.js';

const errors = configErrors();
if (errors.length) {
  console.error(`האפליקציה לא יכולה לעלות:\n- ${errors.join('\n- ')}\nבהרצה מקומית: npm run setup. ב-Railway: לשונית Variables.`);
  process.exit(1);
}

const db = openDb(config.demo ? null : config.dataDir);
if (config.demo) seedDemo(db);
if (config.storageWarning) console.warn('אזהרה: לא מחובר Volume. הנתונים יימחקו בפריסה הבאה.');

const publisher = config.mode === 'local' ? createPublisher(db, config) : undefined;
const sync = createSync(db, config, undefined, () => publisher?.schedule());
if (!config.demo) {
  if (process.env.BROWSER_WRAPPER) console.log(canIsolate() ? 'הדפדפן מבודד: משתמש נפרד, בלי גישה לנתונים ולמפתח.' : 'אזהרה: אי אפשר לבודד את הדפדפן, ולכן הייבוא לא יפעל.');
  setTimeout(() => sync.runDue(), 10_000).unref();
  setInterval(() => sync.runDue(), 15 * 60_000).unref();
  // פעם בדקה, כדי שהוצאה מהטלפון תיקלט מהר. עותק חדש עולה רק אם משהו השתנה
  if (publisher) { setTimeout(publisher.tick, 5000).unref(); setInterval(publisher.tick, 60_000).unref(); }
}

const server = createApp(db, config, sync, publisher).listen(config.port, config.host, () => console.log(`האפליקציה פועלת: http://localhost:${config.port}`));
for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, () => {
    server.close(() => { db.close(); process.exit(0); });
    setTimeout(() => process.exit(0), 5000).unref();
  });
}
