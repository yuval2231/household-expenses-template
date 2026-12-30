// key מאפשר לזיהוי האוטומטי לעבוד גם אחרי ששם הקטגוריה הוחלף
export const DEFAULT_CATEGORIES = [
  ['housing', 'דיור', '#1C9C8F'],
  ['groceries', 'סופר', '#6E8CE0'],
  ['dining', 'מסעדות ומשלוחים', '#E8945A'],
  ['transport', 'תחבורה ורכב', '#A47AD4'],
  ['shopping', 'קניות', '#E26F90'],
  ['leisure', 'בילויים ופנאי', '#DDB02F'],
  ['insurance', 'ביטוחים', '#2F9FD0'],
  ['health', 'בריאות ופארם', '#85A53F'],
  ['bills', 'חשבונות ותקשורת', '#4C5FA8'],
  ['subscriptions', 'מנויים', '#B5552F'],
  ['travel', 'חופשות וטיסות', '#0B6B78'],
  ['other', 'אחר', '#7F95A6'],
];

const word = (s) => `(?<![\\p{L}\\p{N}])(?:${s})(?![\\p{L}\\p{N}])`;
const re = (loose, strict) => new RegExp([loose, strict && word(strict)].filter(Boolean).join('|'), 'iu');

// הסדר חשוב: מהספציפי לכללי (למשל סופר-פארם לפני סופר)
const KEYWORDS = [
  ['health', re('סופר.?פארם|super.?pharm|בית מרקחת|מרקחת|קופת חולים|מרפא|רופא|אופטיק|good.?pharm|פארם', 'מכבי|כללית|מאוחדת|לאומית|be')],
  ['insurance', re('ביטוח|הפניקס|הראל|insurance|מנורה מבטחים|ליברה', 'מגדל|איילון|הכשרה|ווישור|wesure')],
  ['subscriptions', re('netflix|נטפליקס|spotify|ספוטיפיי|apple\\.com|itunes|google \\*|youtube|disney|openai|anthropic|claude|icloud|מנוי|dropbox|adobe|patreon')],
  ['dining', re('wolt|וולט|תן ביס|10bis|סיבוס|cibus|משלוחה|מסעד|פיצה|pizza|המבורגר|burger|מקדונלד|mcdonald|ארומה|aroma|קפה|cafe|coffee|קופיקס|רולדין|גלידה|שווארמה|פלאפל|סושי|sushi|מאפי|בית קפה|ביסטרו', 'בר|פאב|גרג|לנדוור')],
  ['groceries', re('שופרסל|shufersal|רמי לוי|יוחננוף|ויקטורי|טיב טעם|am.?pm|קרפור|carrefour|אושר עד|חצי חינם|יינות ביתן|מחסני השוק|סופרמרקט|מינימרקט|מכולת|קצביי|ירקות|פירות|סופר יודה|מזון ומשקאות|רשתות שיווק', 'סופר|מגה')],
  ['transport', re('סונול|דור אלון|רכבת|רב.?קו|מוניות|gett|yango|פנגו|pango|סלופארק|cellopark|חני|אחוזות החוף|כביש 6|דרך ארץ|מנהרות הכרמל|מוסך|דלק|תחנת|אוטובוס|מטרופולין|תחבורה|מוביט|moovit|סיטי.?קאר|אוטותל', 'רכב|פז|דן|אגד|ten|bird|lime|uber')],
  ['bills', re('בזק|bezeq|פרטנר|partner|סלקום|cellcom|פלאפון|גולן טלקום|הוט מובייל|חברת ה?חשמל|תאגיד|ארנונה|עיריי?ת|סופרגז|פזגז|אמישראגז|תקשורת', 'מי|הוט|hot|yes|012|019')],
  ['housing', re('שכר דירה|שכירות|משכנתא|ועד בית|ועד הבית', 'שכד')],
  ['travel', re('booking|airbnb|אל על|el al|ישראייר|ארקיע|arkia|wizz|ryanair|easyjet|מלון|hotel|נופש|תיירות|טיסות|נסיעות|expedia|agoda|דיוטי|duty.?free')],
  ['leisure', re('סינמה|cinema|יס פלנט|planet|קולנוע|תיאטרון|הופעה|מוזיאון|eventim|איוונטים|כושר|פילאטיס|יוגה|חדר כושר|הולמס|סטימצקי|צומת ספרים|steam|playstation|בילוי|פנאי|תרבות', 'לב')],
  ['shopping', re('amazon|אמזון|aliexpress|עלי אקספרס|ebay|shein|zara|זארה|h&m|קסטרו|castro|פוקס|איקאה|ikea|הום סנטר|ksp|מחסני חשמל|ivory|asos|דקתלון|decathlon|temu|אופנה|הלבשה|ריהוט|מקס סטוק|נעלי|עזריאלי|רהיט|אלקטרוניקה', 'golf|גולף|ace|אייס|fox|next|באג|terminal x')],
];

export function guessKey(description, hint = '') {
  for (const text of [description, hint]) {
    if (!text) continue;
    for (const [key, pattern] of KEYWORDS) if (pattern.test(text)) return key;
  }
  return null;
}

// "הפניקס ביטוח 1234567" ו"הפניקס ביטוח 7654321" הם אותו בית עסק
export function normalizeMerchant(description) {
  const base = description.normalize('NFKC').toUpperCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const cleaned = base.split(' ').filter((t) => !/^\d{3,}$/.test(t)).join(' ');
  return cleaned || base;
}

// פרמיות וחשבונות זזים מעט מחודש לחודש, ולכן "סכום דומה" הוא עד 10%
export const similarAmount = (a, b) => Math.abs(Math.abs(a) - Math.abs(b)) <= Math.abs(b) * 0.1 + 0.005;

/** כלל עם סכום גובר על כלל כללי, והוא גובר על הזיהוי האוטומטי. */
export function pickCategory({ merchant, description, amount, hint }, rules, keyToId) {
  const mine = rules.filter((r) => r.merchant === merchant);
  const byAmount = mine
    .filter((r) => r.amount !== null && amount !== null && similarAmount(amount, r.amount))
    .sort((a, b) => Math.abs(Math.abs(amount) - a.amount) - Math.abs(Math.abs(amount) - b.amount))[0];
  const rule = byAmount || mine.find((r) => r.amount === null);
  if (rule) return { categoryId: rule.category_id, by: 'rule' };
  return { categoryId: keyToId.get(guessKey(description, hint)) ?? null, by: 'auto' };
}
