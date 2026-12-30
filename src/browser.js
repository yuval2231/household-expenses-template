import { spawnSync } from 'node:child_process';
import { chownSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const PATHS = [
  process.env.PUPPETEER_EXECUTABLE_PATH,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, 'Google\\Chrome\\Application\\chrome.exe'),
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
];
const WRAPPER = process.env.BROWSER_WRAPPER;
const UID = Number(process.env.BROWSER_UID) || 0;

/** האם אפשר להריץ את הדפדפן כמשתמש נפרד, שלא יכול לקרוא את הנתונים ואת מפתח ההצפנה. */
export const canIsolate = () => Boolean(WRAPPER && UID && process.getuid?.() === 0
  && spawnSync(WRAPPER, ['--check'], { timeout: 5000 }).status === 0);

export const browserPath = () => PATHS.find((p) => p && existsSync(p));

let isolated;

/** פותח דפדפן בלי הסודות של השרת ועם פרופיל זמני שנמחק בסיום. מחזיר null אם אין דפדפן. */
export async function openBrowser() {
  const chromium = browserPath();
  if (!chromium) return null;
  isolated ??= canIsolate();
  // בשרת בענן לא מתפשרים: בלי בידוד לא מייבאים
  if (WRAPPER && !isolated) throw Object.assign(new Error('אי אפשר לבודד את הדפדפן'), { code: 'NOT_ISOLATED' });
  const { default: puppeteer } = await import('puppeteer-core');
  const profile = mkdtempSync(join(tmpdir(), 'browser-'));
  if (isolated) chownSync(profile, UID, UID);
  const cleanup = () => rmSync(profile, { recursive: true, force: true, maxRetries: 3 });
  // רק מה שהדפדפן צריך. בלי זה הוא יורש את APP_PASSWORD ואת ENCRYPTION_KEY
  const env = Object.fromEntries(['PATH', 'TZ', 'LANG', 'BROWSER_UID', 'SYSTEMROOT', 'WINDIR'].filter((k) => process.env[k]).map((k) => [k, process.env[k]]));
  try {
    const browser = await puppeteer.launch({
      executablePath: isolated ? WRAPPER : chromium,
      userDataDir: profile,
      env: { ...env, HOME: profile, TMPDIR: profile, XDG_CONFIG_HOME: profile, XDG_CACHE_HOME: profile },
      args: process.env.CHROMIUM_NO_SANDBOX === '1' ? ['--no-sandbox', '--disable-dev-shm-usage'] : [],
    });
    return { browser, close: async () => { await browser.close().catch(() => {}); cleanup(); } };
  } catch (e) {
    cleanup();
    throw e;
  }
}
