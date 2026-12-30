// בדיקה בתוך הקונטיינר: הדפדפן עובד, ולא יכול לקרוא את הנתונים או את הסודות של השרת.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { canIsolate, openBrowser } from '../src/browser.js';

assert.ok(canIsolate(), 'אין בידוד');
const { browser, close } = await openBrowser();
const page = await browser.newPage();
await page.goto(`http://127.0.0.1:${process.env.PORT || 3000}/`);
await page.waitForSelector('input[type=password]');

const uid = process.env.BROWSER_UID;
const readAsBrowser = (file) => spawnSync('setpriv', [`--reuid=${uid}`, `--regid=${uid}`, '--clear-groups', 'cat', file], { encoding: 'utf8' });
const processes = readdirSync('/proc').filter((p) => /^\d+$/.test(p)).flatMap((pid) => {
  try { return [{ pid, cmd: readFileSync(`/proc/${pid}/cmdline`, 'utf8'), uid: /^Uid:\s+(\d+)/m.exec(readFileSync(`/proc/${pid}/status`, 'utf8'))[1] }]; } catch { return []; }
}).filter((p) => p.cmd.includes('/chromium'));
assert.ok(processes.length > 1, 'לא נמצאו תהליכים של הדפדפן');
let checked = 0;
for (const p of processes) {
  assert.equal(p.uid, uid);
  const env = readAsBrowser(`/proc/${p.pid}/environ`);
  if (env.status !== 0) continue; // תהליכים פנימיים של Chromium חסומים לקריאה
  checked++;
  assert.ok(!/ENCRYPTION_KEY|APP_PASSWORD/.test(env.stdout), 'סוד בסביבת הדפדפן');
}
assert.ok(checked > 0, 'לא הצלחנו לקרוא את סביבת הדפדפן');
assert.equal(readAsBrowser('/etc/hostname').status, 0); // הבדיקה עצמה עובדת
for (const file of [`${process.env.DATA_DIR}/expenses.db`, '/proc/1/environ']) assert.notEqual(readAsBrowser(file).status, 0, `הדפדפן יכול לקרוא ${file}`);
await close();
console.log(`הדפדפן מבודד (${processes.length} תהליכים)`);
