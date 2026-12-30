// בדיקת ההתקנה ב-CI. מתקין ומסיר באמת, ולכן לא מריצים את זה במחשב שהאתר מותקן בו
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openBrowser } from '../src/browser.js';
import { openDb } from '../src/db.js';

if (!process.env.CI) { console.error('רק ב-CI'); process.exit(1); }
const local = (command, env = {}, ...args) => {
  const r = spawnSync(process.execPath, ['scripts/local.js', command, ...args], { encoding: 'utf8', env: { ...process.env, ...env } });
  console.log(`${command}: ${r.stdout}${r.stderr}`);
  assert.equal(r.status, 0, command);
  return r.stdout.trim();
};
// השרת הוחלף בין הקריאות, וחיבור שנשאר פתוח לשרת הקודם נופל פעם אחת
const request = (url, options) => fetch(url, options).catch(() => fetch(url, options));
async function enter() {
  const link = local('open', { HOUSEHOLD_PRINT_LINK: '1' }).split('\n').find((l) => l.startsWith('http'));
  const res = await request(link, { redirect: 'manual' });
  assert.equal(res.status, 302);
  const cookie = res.headers.get('set-cookie').split(';')[0];
  const base = new URL(link).origin;
  return (path, options = {}) => request(`${base}/api${path}`, { ...options, headers: { cookie, 'X-App': '1', 'Content-Type': 'application/json' } });
}

local('install');
// העברת גיבוי עוצרת את האתר, והוא צריך לעלות מחדש לבד
const backup = join(mkdtempSync(join(tmpdir(), 'backup-')), 'backup.db');
const source = openDb(null);
source.exec("INSERT INTO transactions (uid, source, date, description, merchant, amount, owner) VALUES ('m', 'manual', '2026-12-01', 'מהגיבוי', 'x', 5, 'shared')");
source.prepare('VACUUM INTO ?').run(backup);
source.close();
local('import', {}, backup);
assert.equal((await request('http://127.0.0.1:47600/healthz')).status, 200, 'האתר לא עלה אחרי ההעברה');
const first = await enter();
assert.equal((await first('/setup', { method: 'POST', body: '{"people":["בדיקה"]}' })).status, 200);
local('install'); // עדכון שומר על הנתונים ועל המפתח
const state = await (await (await enter())('/state')).json();
assert.equal(state.people[0].name, 'בדיקה');
assert.equal(state.transactions[0].description, 'מהגיבוי');
const opened = await openBrowser();
assert.ok(opened, 'אין דפדפן');
await opened.close();
local('uninstall');
await assert.rejects(request('http://127.0.0.1:47600/healthz'));
assert.ok(existsSync('package.json'));
console.log('ההתקנה תקינה');
process.exit(0);
