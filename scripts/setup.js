// יוצר קובץ .env עם סיסמה ומפתח הצפנה אקראיים. לא דורס קובץ קיים.
import { existsSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';

if (existsSync('.env')) {
  console.log('קובץ .env כבר קיים, ולא שונה.');
  process.exit(0);
}
const text = `APP_PASSWORD=${randomBytes(9).toString('base64url')}\nENCRYPTION_KEY=${randomBytes(32).toString('hex')}\n`;
writeFileSync('.env', text, { mode: 0o600 });
console.log('נוצר קובץ .env עם סיסמת כניסה ומפתח הצפנה.');
console.log('פתחו אותו כדי לראות את הסיסמה או להחליף אותה, ושמרו עותק של המפתח במנהל סיסמאות.');
