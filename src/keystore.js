// מפתח ההצפנה נשמר במחזיק המפתחות של מערכת ההפעלה, ולא בקובץ לצד הנתונים.
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const SERVICE = process.env.KEYSTORE_SERVICE || 'household-expenses';
const ACCOUNT = 'encryption-key';
const run = (cmd, args, input) => spawnSync(cmd, args, { input, encoding: 'utf8', windowsHide: true, timeout: 60_000 });
const fail = (what, r) => { throw new Error(`${what} (${r.error?.code || r.status})`); };

const mac = {
  read() {
    const r = run('/usr/bin/security', ['find-generic-password', '-s', SERVICE, '-a', ACCOUNT, '-w']);
    if (r.status === 0) return r.stdout.trim();
    if (r.status === 44) return null; // לא קיים
    return fail('אי אפשר לקרוא את המפתח מ-Keychain', r);
  },
  write(value) { // דרך הקלט ולא כפרמטר, כדי שלא יופיע ברשימת התהליכים
    const r = run('/usr/bin/security', ['-i'], `add-generic-password -U -s "${SERVICE}" -a "${ACCOUNT}" -w "${value}"\n`);
    if (r.status !== 0) fail('אי אפשר לשמור את המפתח ב-Keychain', r);
  },
  remove() { run('/usr/bin/security', ['delete-generic-password', '-s', SERVICE, '-a', ACCOUNT]); },
};

// DPAPI: רק אותו משתמש באותו מחשב יכול לפתוח
const dpapi = (method, input) => {
  const script = `Add-Type -AssemblyName System.Security; $b=[Convert]::FromBase64String([Console]::In.ReadToEnd().Trim()); [Console]::Out.Write([Convert]::ToBase64String([Security.Cryptography.ProtectedData]::${method}($b,$null,'CurrentUser')))`;
  const r = run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], input);
  if (r.status !== 0 || !r.stdout) fail('אי אפשר להשתמש בהצפנה של Windows', r);
  return r.stdout.trim();
};
const windows = (dir) => ({
  file: join(dir, 'key.dpapi'),
  read() { return existsSync(this.file) ? Buffer.from(dpapi('Unprotect', readFileSync(this.file, 'utf8')), 'base64').toString('utf8') : null; },
  write(value) { writeFileSync(this.file, dpapi('Protect', Buffer.from(value).toString('base64'))); },
});

const linux = {
  read() {
    const r = run('secret-tool', ['lookup', 'service', SERVICE, 'account', ACCOUNT]);
    if (r.error) fail('חסרה התוכנה secret-tool (החבילה libsecret-tools)', r);
    return r.stdout.trim() || null;
  },
  write(value) {
    const r = run('secret-tool', ['store', '--label=Household expenses', 'service', SERVICE, 'account', ACCOUNT], value);
    if (r.status !== 0) fail('אי אפשר לשמור את המפתח', r);
  },
};

export const keystore = (dir) => ({ darwin: mac, win32: windows(dir) }[process.platform] || linux);

export function encryptionKey(dir, create = false) {
  const store = keystore(dir);
  const found = store.read();
  if (found || !create) return found;
  store.write(randomBytes(32).toString('hex'));
  return store.read() || fail('המפתח לא נשמר', {});
}
