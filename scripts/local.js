// האתר במחשב האישי. install מתקין הפעלה אוטומטית ואייקון, open פותח, uninstall מסיר, import מעביר גיבוי.
import { spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { openCode } from '../src/auth.js';
import { browserPath } from '../src/browser.js';
import { encryptionKey } from '../src/keystore.js';

const SOURCE = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const HOME = homedir();
const { platform } = process;
const DIR = process.env.HOUSEHOLD_DIR || {
  darwin: join(HOME, 'Library', 'Application Support', 'HouseholdExpenses'),
  win32: join(process.env.LOCALAPPDATA || HOME, 'HouseholdExpenses'),
}[platform] || join(HOME, '.local', 'share', 'household-expenses');
const DATA = join(DIR, 'data'), APP = join(DIR, 'app'), PID = join(DIR, 'pid');
const PORT = Number(process.env.HOUSEHOLD_PORT) || 47600;
const URL_ = `http://127.0.0.1:${PORT}`;
const LABEL = 'com.household-expenses.local';
const NAME = 'הוצאות הבית';

const sh = (cmd, args, options) => spawnSync(cmd, args, { encoding: 'utf8', windowsHide: true, ...options });
const say = (s) => console.log(s);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const running = () => fetch(`${URL_}/healthz`, { signal: AbortSignal.timeout(2000) }).then((r) => r.ok, () => false);
async function waitFor(state, seconds = 20) {
  for (let i = 0; i < seconds * 2; i++) { if (await running() === state) return true; await sleep(500); }
  return false;
}

async function run() {
  mkdirSync(DIR, { recursive: true, mode: 0o700 });
  process.chdir(DIR); // שלא ייקרא קובץ .env מתיקייה אחרת
  if (await running()) { say('האתר כבר פועל.'); return; }
  const key = encryptionKey(DIR, true);
  Object.assign(process.env, { MODE: 'local', DATA_DIR: DATA, PORT: String(PORT), ENCRYPTION_KEY: key, APP_PASSWORD: openCode(key, 'unused-password') });
  writeFileSync(PID, String(process.pid));
  await import('../server.js');
}

async function open() {
  if (!(await running())) { start(); if (!(await waitFor(true))) throw new Error(`האתר לא עלה. היומן: ${join(DIR, 'log.txt')}`); }
  const at = String(Date.now());
  const link = `${URL_}/open/${at}.${openCode(encryptionKey(DIR), at)}`;
  if (process.env.HOUSEHOLD_PRINT_LINK) return say(link); // לבדיקות
  if (platform === 'darwin') sh('/usr/bin/open', [link]);
  else if (platform === 'win32') sh('rundll32.exe', ['url.dll,FileProtocolHandler', link]);
  else sh('xdg-open', [link]);
}

const plist = join(HOME, 'Library', 'LaunchAgents', `${LABEL}.plist`);
const macApp = join(HOME, 'Applications', `${NAME}.app`);
const startup = join(process.env.APPDATA || HOME, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup', 'household-expenses.vbs');
const desktop = () => sh('powershell.exe', ['-NoProfile', '-Command', "[Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes([Environment]::GetFolderPath('Desktop')))"]).stdout.trim();
const winIcon = () => join(Buffer.from(desktop(), 'base64').toString('utf8') || join(HOME, 'Desktop'), `${NAME}.vbs`);
const unit = join(HOME, '.config', 'systemd', 'user', 'household-expenses.service');
const script = join(APP, 'scripts', 'local.js');
const xml = (s) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
const quote = (s) => `'${s.replaceAll("'", "'\\''")}'`;
// VBScript פותח את Node בלי חלון. UTF-16 כדי שנתיב בעברית יעבוד
const vbs = (command) => Buffer.from(`\ufeffCreateObject("WScript.Shell").Run """${process.execPath}"" ""${script}"" ${command}", 0, False\r\n`, 'utf16le');

function start() {
  if (platform === 'darwin') {
    sh('/bin/launchctl', ['bootstrap', `gui/${process.getuid()}`, plist]);
    sh('/bin/launchctl', ['kickstart', `gui/${process.getuid()}/${LABEL}`]);
  } else if (platform === 'win32') sh('wscript.exe', [startup]);
  else sh('systemctl', ['--user', 'enable', '--now', basename(unit)]);
}
async function stop() {
  if (platform === 'darwin') {
    const service = `gui/${process.getuid()}/${LABEL}`;
    sh('/bin/launchctl', ['bootout', service]);
    // הסגירה נגמרת ברקע, והפעלה לפני שהיא הסתיימה נכשלת
    for (let i = 0; i < 40 && sh('/bin/launchctl', ['print', service]).status === 0; i++) await sleep(250);
  }
  if (platform === 'linux') sh('systemctl', ['--user', 'stop', basename(unit)]);
  if (await running() && existsSync(PID)) { try { process.kill(Number(readFileSync(PID, 'utf8'))); } catch { /* כבר נסגר */ } }
  if (!(await waitFor(false, 10))) throw new Error(`אי אפשר לעצור את האתר. פורט ${PORT} תפוס.`);
}

async function install() {
  if (!existsSync(join(SOURCE, 'node_modules', 'israeli-bank-scrapers-core'))) throw new Error('קודם מריצים: npm ci --ignore-scripts');
  if (!browserPath()) throw new Error('צריך להתקין Google Chrome או Microsoft Edge.');
  if (SOURCE === APP) throw new Error('מריצים מתוך תיקיית הפרויקט, לא מתוך ההתקנה.');
  await stop();
  mkdirSync(DATA, { recursive: true, mode: 0o700 });
  if (platform !== 'win32') chmodSync(DIR, 0o700);
  encryptionKey(DIR, true);
  // עותק נפרד, כדי שהאתר יעבוד גם אם תיקיית הפרויקט תזוז או תסונכרן לענן
  rmSync(APP, { recursive: true, force: true });
  mkdirSync(APP);
  for (const item of ['server.js', 'package.json', 'package-lock.json', 'src', 'public', 'scripts', 'node_modules']) cpSync(join(SOURCE, item), join(APP, item), { recursive: true });

  if (platform === 'darwin') {
    mkdirSync(dirname(plist), { recursive: true });
    const log = xml(join(DIR, 'log.txt'));
    writeFileSync(plist, `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict><key>Label</key><string>${LABEL}</string>
<key>ProgramArguments</key><array><string>${xml(process.execPath)}</string><string>${xml(script)}</string><string>run</string></array>
<key>RunAtLoad</key><true/><key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict><key>ThrottleInterval</key><integer>60</integer>
<key>Umask</key><integer>63</integer><key>StandardOutPath</key><string>${log}</string><key>StandardErrorPath</key><string>${log}</string></dict></plist>\n`);
    mkdirSync(join(macApp, 'Contents', 'MacOS'), { recursive: true });
    writeFileSync(join(macApp, 'Contents', 'Info.plist'), `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict><key>CFBundleName</key><string>${NAME}</string><key>CFBundleIdentifier</key><string>${LABEL}.open</string><key>CFBundleExecutable</key><string>open</string><key>CFBundlePackageType</key><string>APPL</string><key>CFBundleIconFile</key><string>icon</string><key>LSUIElement</key><true/><key>LSArchitecturePriority</key><array><string>arm64</string><string>x86_64</string></array></dict></plist>\n`);
    writeFileSync(join(macApp, 'Contents', 'MacOS', 'open'), `#!/bin/sh\nexec ${quote(process.execPath)} ${quote(script)} open\n`, { mode: 0o755 });
    mkdirSync(join(macApp, 'Contents', 'Resources'), { recursive: true });
    sh('/usr/bin/sips', ['-s', 'format', 'icns', join(APP, 'public', 'icon-512.png'), '--out', join(macApp, 'Contents', 'Resources', 'icon.icns')]);
  } else if (platform === 'win32') {
    mkdirSync(dirname(startup), { recursive: true });
    writeFileSync(startup, vbs('run'));
    const icon = winIcon();
    mkdirSync(dirname(icon), { recursive: true });
    writeFileSync(icon, vbs('open'));
  } else {
    mkdirSync(dirname(unit), { recursive: true });
    writeFileSync(unit, `[Unit]\nDescription=Household expenses\n[Service]\nExecStart="${process.execPath}" "${script}" run\nRestart=on-failure\nRestartSec=60\n[Install]\nWantedBy=default.target\n`);
    sh('systemctl', ['--user', 'daemon-reload']);
  }
  start();
  if (!(await waitFor(true, 30))) throw new Error(`האתר הותקן אבל לא עלה. היומן: ${join(DIR, 'log.txt')}`);
  const where = { darwin: `האייקון "${NAME}" נמצא בתיקיית Applications שבתיקיית הבית.`, win32: `האייקון "${NAME}" נמצא על שולחן העבודה.` }[platform] || `פותחים עם: node "${script}" open`;
  say(`הותקן. האתר יעלה בכל הדלקה של המחשב. ${where}`);
}

async function uninstall() {
  await stop();
  if (platform === 'darwin') { rmSync(plist, { force: true }); rmSync(macApp, { recursive: true, force: true }); }
  if (platform === 'win32') { rmSync(startup, { force: true }); rmSync(winIcon(), { force: true }); }
  if (platform === 'linux') { sh('systemctl', ['--user', 'disable', basename(unit)]); rmSync(unit, { force: true }); }
  rmSync(APP, { recursive: true, force: true });
  rmSync(PID, { force: true });
  say(`הוסר. ההוצאות ופרטי הכניסה המוצפנים נשארו ב-${DATA}. כדי למחוק גם אותם, מוחקים את התיקייה.`);
}

/** מעביר הוצאות, קטגוריות וכללים מקובץ גיבוי. פרטי הכניסה לחברות לא עוברים, ומזינים אותם מחדש. */
async function importBackup(file) {
  if (!file || !existsSync(file)) throw new Error('שימוש: node scripts/local.js import <קובץ הגיבוי>');
  const { DatabaseSync } = await import('node:sqlite');
  const target = join(DATA, 'expenses.db');
  if (existsSync(target)) {
    const db = new DatabaseSync(target);
    const busy = db.prepare('SELECT (SELECT COUNT(*) FROM transactions) + (SELECT COUNT(*) FROM connections) AS n').get().n;
    db.close();
    if (busy) throw new Error('כבר יש נתונים במחשב הזה, ולכן לא העברתי כלום.');
  }
  const wasRunning = await running();
  await stop();
  mkdirSync(DATA, { recursive: true, mode: 0o700 });
  const temp = `${target}.import`;
  copyFileSync(file, temp);
  try {
    const db = new DatabaseSync(temp);
    try {
      if (Object.values(db.prepare('PRAGMA integrity_check').get())[0] !== 'ok') throw new Error('הקובץ פגום');
      db.exec('PRAGMA journal_mode = DELETE; PRAGMA foreign_keys = ON; PRAGMA secure_delete = ON; SELECT 1 FROM transactions; DELETE FROM connections; DROP TABLE IF EXISTS sessions; DROP TABLE IF EXISTS settings; VACUUM;');
    } finally { db.close(); }
    for (const f of ['expenses.db', 'expenses.db-wal', 'expenses.db-shm']) rmSync(join(DATA, f), { force: true });
    copyFileSync(temp, target);
    chmodSync(target, 0o600);
  } catch { throw new Error('הקובץ הוא לא גיבוי תקין של הוצאות הבית.'); } finally { rmSync(temp, { force: true }); }
  if (wasRunning) { start(); if (!(await waitFor(true))) say('האתר לא עלה מחדש. פתחו אותו מהאייקון.'); }
  say('הנתונים הועברו. עכשיו מחברים מחדש את חברות האשראי בהגדרות. עסקאות שכבר קיימות לא יוכפלו.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const commands = { run, open, install, uninstall, stop, import: () => importBackup(process.argv[3]) };
  const command = commands[process.argv[2]];
  if (!command) { say(`פקודות: ${Object.keys(commands).join(', ')}`); process.exit(1); }
  command().catch((e) => { console.error(e.message); process.exit(1); });
}
