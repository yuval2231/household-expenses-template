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
// loose נמצא גם בתוך מילה, strict רק כמילה שלמה
const re = (loose, strict) => new RegExp([loose, strict && word(strict)].filter(Boolean).join('|'), 'iu');

// שם מותג תמיד מתחיל מילה: "avis" לא נמצא בתוך "davis"
const brand = (names, strict) => re(`(?<![\\p{L}\\p{N}])(?:${names})`, strict);

// שמות מוכרים. הסדר חשוב: מהספציפי לכללי (למשל סופר-פארם לפני סופר, yes planet לפני yes)
const BRANDS = [
  ['health', brand('סופר ?פארם|super ?pharm|good ?pharm|גוד פארם|ניו פארם|קופת חולים|קופח|מכבי שירותי|מכבידנט|כללית סמייל|אופטיקנה|אופטיקה הלפרין|ארוקה|iherb|איכילוב|אסותא|שיבא|מגן דוד אדום', 'be|כללית|מאוחדת|לאומית|אסף הרופא|מדא')],
  ['insurance', brand('הפניקס|מנורה מבטחים|ליברה|איי ?די ?איי|ביטוח ישיר|ביטוח 9|פספורטכארד|passportcard|שירביט|wesure|ווישור|wobi|הכשרה ביטוח', 'הראל|מגדל|איילון|aig|איי אי גי|lemonade')],
  ['subscriptions', brand('netflix|נטפליקס|spotify|ספוטיפיי|apple\\.?com|apple com|itunes|icloud|google ?\\*? ?(?:one|play|storage|youtube|workspace|cloud|gsuite)|youtube|disney|prime video|amazon ?prime|openai|chatgpt|anthropic|claude|midjourney|dropbox|adobe|patreon|microsoft|github|linkedin|amazon web services|railway|vercel|cloudflare|godaddy|namecheap|audible|storytel|duolingo|nordvpn|expressvpn|הארץ|ynet\\+|כלכליסט|דה ?מרקר|סלקום tv|פרטנר tv|sting ?tv|סטינגטיוי', 'aws|zoom|hbo|google|canva|notion|wix')],
  ['leisure', brand('סינמה|cinema|יס פלנט|yes planet|רב.?חן|הוט סינמה|לב סמדר|סינמטק|הולמס|holmes|go ?active|גו אקטיב|אייקון פיטנס|space ?גים|קאנטרי|סטימצקי|צומת ספרים|eventim|איוונטים|לאן ?טיקטס|tickchak|טיקצק|ticketmaster|playstation|nintendo|xbox|מפעל הפיס|טוטו|ווינר|ספארי|לונה פארק|סופרלנד|מימדיון|הבימה|הקאמרי|בית לסין|גשר תיאטרון|פארק הירקון|רשות הטבע', 'zappa|זאפה|לאן|leaan|פיס|steam')],
  ['groceries', brand('שופרסל|shufersal|רמי לוי|יוחננוף|ויקטורי|טיב טעם|am ?pm|קרפור|carrefour|אושר עד|חצי חינם|יינות ביתן|מחסני השוק|מחסני להב|סופר יודה|סטופ ?מרקט|קינג סטור|פרשמרקט|fresh ?market|יש חסד|יש בשכונה|סופר דוש|סופר ברקת|נתיב החסד|ברכל|זול ובגדול|מיני סופר|wolt ?market|וולט מרקט|ניצת הדובדבן|עדן טבע|קשת טעמים|פרש ?מרקט|דוכן השוק|קוויק ?קופ|נטו ח?יסכון|בר כל|שוק העיר|סופר ספיר|סיטי ?מרקט|city ?market', 'מגה|quik|קוויק|yango deli|רוסמן')],
  ['dining', brand('wolt|וולט|תן ?ביס|ten ?bis|10bis|סיבוס|cibus|pluxee|משלוחה|mishloha|uber ?eats|מקדונלד|mcdonald|burger|ארומה|aroma|קפה קפה|קופיקס|cofix|רולדין|לחם ארז|לחמים|קפה גרג|קפה לואיז|קפה נמרוד|לנדוור|landwer|ארקפה|arcaffe|רי ?בר|rebar|גולדה|ונילה|מקס ברנר|דומינו|domino|פיצה האט|pizza hut|פאפא ג|papa john|אגאדיר|מוזס|bbb|ג.?פניקה|japanika|ג.?ירף|giraffe|גירף|פרש קיטשן|fresh kitchen|סושי|בורגר|בורגראנץ|kfc|סאבוויי|subway|נאפיס|אילנס|סאבווי|בית הפנקייק|בנדיקט|benedict|קפולסקי|נספרסו קפה|אנגוס|גרקו|מאפיית', 'גרג|bbb|joe|humongous|אוזן|שווארמה|biga')],
  ['transport', brand('סונול|sonol|דור ?אלון|אלונית|פז אפליקצי|פז חברת|yellow|יילו|דלק מוטורס|מנטה|רכבת|רב ?קו|ravkav|הופ ?און|hop ?on|גט טקסי|yango|יאנגו|פנגו|pango|סלו ?פארק|cello ?park|אחוזות? ה?חוף|כביש 6|כביש שש|דרך ארץ|מנהרות הכרמל|הנתיב המהיר|נתיבי איילון|מוביט|moovit|סיטי ?קאר|אוטותל|autotel|car2go|קאר ?2 ?גו|שלמה סיקסט|hertz|אלדן|eldan|אוויס|באדג.?ט|מטרופולין|נתיב אקספרס|סופרבוס|egged|דרגון ?צמיג|צמיגי|משרד הרישוי|רשות הרישוי|אגרת רישוי|משרד התחבורה|afcon|אפקון|ev ?edge|גרינספוט|evcar|tesla|טסלה|איתוראן|פוינטר', 'פז|paz|אגד|avis|sixt|gett|budget|קווים|bird|lime|uber|dott|ten')],
  ['bills', brand('בזק|bezeq|פרטנר|סלקום|cellcom|פלאפון|pelephone|גולן טלקום|הוט מובייל|hot ?mobile|רמי לוי תקשורת|019 ?מובייל|we4g|חברת ה?חשמל|חברת חשמל|סופר ?גז|פזגז|אמישרא ?גז|דורגז|אלקטרה פאוור|הגיחון|מי אביבים|מיתב|מניב ראשון|תאגיד|ארנונה|עיריי?ת|מועצה (?:מקומית|אזורית)|xfone|אקספון|טריפל ?סי|triple ?c|רשות המי?סים|רשות המים', 'סלקום|yes|yes tv|partner|hot|הוט|012|013|014|018|019')],
  ['travel', brand('booking\\.?com|booking com|airbnb|אל על|ישראייר|israir|ארקיע|arkia|wizz|ryanair|easyjet|lufthansa|air ?france|british airways|turkish air|emirates|united air|פגסוס|expedia|agoda|hotels ?com|trip ?com|kiwi ?com|skyscanner|פתאל|ישרוטל|isrotel|מלונות דן|דיוטי|duty ?free|איסתא|גוליבר|אשת טורס|דקה ?90|השטיח המעופף|airalo|esim|holafly|hostel|אכסניית', 'el ?al|hilton|marriott|ihg|klm|booking|issta|fattal|רשות שדות התעופה')],
  ['shopping', brand('amazon|אמזון|amzn|ali ?express|עלי ?אקספרס|ebay|shein|שיאין|temu|טמו|iherb|asos|זארה|קסטרו|castro|פוקס|רנואר|renuar|גולברי|golbary|תמנון|אמריקן איגל|american eagle|פול ?אנד ?בר|pull ?& ?bear|bershka|ברשקה|מנגו|stradivarius|סטרדיווריוס|מנגו|adidas|אדידס|נייקי|טימברלנד|דלתא|אינטימה|אינטרפוטו|uniqlo|יוניקלו|איקאה|ikea|הום ?סנטר|home ?center|ksp|קי ?אס ?פי|מחסני חשמל|ivory|אייבורי|אלקטרה סייל|שקם אלקטריק|טרקלין חשמל|באג מולטי|idigital|איי ?דיגיטל|istore|דקתלון|decathlon|terminal ?x|טרמינל|adika|עדיקה|מקס סטוק|max ?stock|המשביר|כיתן|ורדינון|סולתם|פוקס הום|גולף|קופיקס הום|זול סטוק|דיינמיקה|מגה ספורט|אינטרספורט|טויס|toys|כפר השעשועים|אופיס דיפו|office depot|קרביץ|גרפיטי|נעלי|h&o|משקפי|etsy|next ?direct|ace ?הארדוור|פנדורה|מיננה|minene|בייבי סטאר|לילה לוב|ללין|sabon|סבון של|מיניסו|miniso|flying tiger', 'golf|ace|h ?& ?m|nike|zara|אייס|fox|next|באג|bug|mango|lush|מאסטר|bath|delta|apple')],
  ['other', brand('דמי כרטיס|עמלת|דואר ישראל|בנק הדואר|תרומה|תרומות|עיגול לטובה|round ?up')],
];

// הענף שחברת האשראי שולחת. אמין יותר ממילה כללית בשם, ופחות מרשת מוכרת
const HINTS = [
  ['travel', /טיס|תייר|מלונ|מלון|נופש|נסיעות|travel/iu],
  ['dining', /מסעד|קפה|ברים|מזון מהיר|אוכל מוכן|restaurant/iu],
  ['subscriptions', /מנויים|תוכנה|שירותים דיגיטליים/iu],
  ['groceries', /מזון|סופר|צריכה|מכולת|משקאות|grocer/iu],
  ['health', /רפוא|בריאות|מרקח|פארם|קוסמטיק|טיפוח|אופטיק|health/iu],
  ['insurance', /ביטוח|insurance/iu],
  ['bills', /תקשורת|עיריי?ה|עיריות|ממשל|רשויות|מוסדות עירוניים|^חשמל וגז|מים/iu],
  ['transport', /דלק|תחבורה|רכב|חני|אנרגיה|תחנות|מוסכ/iu],
  ['leisure', /פנאי|בידור|בילוי|ספורט|תרבות|ספרים|תחביב/iu],
  ['shopping', /אופנה|הלבשה|ביגוד|הנעלה|עיצוב|ריהוט|לבית|אלקטרוניקה|חשמל|מחשב|צעצוע|תכשיט|כלבו|מתנות|קניות/iu],
  ['other', /חיות|חינוך|לימוד|תרומ|מזומן|עמל/iu],
];
// ענף שמערבב כמה קטגוריות: מילה בשם עדיפה עליו
const MIXED_HINT = /דלק.*(?:חשמל|גז)|תקשורת ו?מחשב|מוסדות$/iu;

const PREPARED = /גליד|גלטו|gelato|מזנון|פיצה|שווארמ|פלאפל|בורקס|קפה|cafe|מסעד/iu;

const WORDS = [
  ['other', re('וטרינר')],
  ['health', re('בית מרקחת|מרקחת|מרפא|רופא|אופטיק|אופטומטר|פארם|pharm|דנטל|dental|שיניים|פיזיותרפ|מעבדות|קליניק|clinic|רפואי|בריאות|פסיכולוג|תזונאי|קוסמטיק|מספר(?:ה|ת)|ברבר|barber|מניקור|ציפורניים|טיפוח', 'ספר|דר|מכבי')],
  ['insurance', re('ביטוח|insurance|פוליסה')],
  ['subscriptions', re('subscription|מנוי')],
  ['travel', re('מלון|hotel|נופש|תיירות|טיסות|נסיעות|צימר|airlines?|airways|resort|travel')],
  ['dining', re('מסעד|פיצה|פיצרי|pizz|המבורגר|קפה|cafe|café|coffee|גליד|גלטו|gelato|בורקס|שווארמ|פלאפל|sushi|מאפי|מאפה|קונדיטורי|ביסטרו|bistro|שניצל|חומוס|סביח|פאסטה|פסטה|pasta|ראמן|ramen|נודלס|noodle|בשרים על|גריל|grill|קייטרינג|restaurant|kitchen|בייקרי|bakery|טאבון|פלאפל|מזנון|קיוסק|יוגורט|קינוחים|שיפודי|בירה|brew|ארוחות', 'בר|פאב|pub|bar|food|אוכל')],
  ['groceries', re('סופרמרקט|supermarket|מינימרקט|מיני ?מרקט|minimarket|מרקט|מכולת|קצביי|קצב|אי?טליז|ירקות|פירות|ירקן|מזון ומשקאות|רשתות שיווק|מעדני|דגים|שוק ה|תבלינ|פיצוחי|יקב|יינות|משקאות|טבע ו|מרכול', 'סופר|market|שוק|מזון')],
  ['transport', re('מוניות|מונית|taxi|חניה|חניון|חנייה|parking|מוסך|דלק|תחנת|אוטובוס|תחבורה|צמיג|שטיפת רכב|רחיצת רכב|מכון רישוי|טסט|קורקינט|אופנוע|תדלוק|השכרת רכב|כביש אגרה|חלפים|פנצ.?ר', 'רכב|דן|fuel')],
  ['housing', re('שכר דירה|שכירות|משכנתא|ועד ה?בית|ניהול מבנ|אינסטלט|אינסטלצ|שיפוצ|מנעול|הדברה|חשמלאי|נקיון|ניקיון', 'שכד|ועד')],
  ['bills', re('חשמל לבית|תקשורת|telecom|מים וביוב|עיריי?ה|אגרה', 'מי|גז|אגרות')],
  ['leisure', re('קולנוע|תיאטר|הופעה|מוזיאון|museum|כושר|fitness|פילאטיס|pilates|יוגה|yoga|קרוספיט|crossfit|בילוי|פנאי|תרבות|כרטיסים|tickets?|ספורט|בריכ[הת]|באולינג|bowling|חדר בריחה|escape|ספרים|games?|חוגים|סטודיו|אטרקצי', 'gym|ספא|spa')],
  ['shopping', re('אופנה|הלבשה|הנעלה|fashion|ריהוט|רהיט|אלקטרוניקה|electronics|מחשבים|תכשיט|jewel|צעצוע|כלי בית|לבית|טקסטיל|מתנות|פרחי|flowers|משתלה|בגדי|בוטיק|boutique|חומרי בניין|טמבור|כלי עבודה|סטוק|outlet|אאוטלט|קניון|עזריאלי|store|shop', 'חשמל|פרח')],
  ['other', re('תרומ|עמותת|עמלה|כספומט|משיכת מזומן|וטרינר|חיות מחמד|petshop|pet ?shop|מכבסה|משרד עורכי|דואר|צהרון|מעון|גן ילדים|בית ספר|אוניברסיט|מכללה|מכללת|קורס|לימוד', 'דפוס')],
];

// "ד״ר" ו"ד"ר" זהים, מקף הוא רווח, ואין ניקוד
const clean = (s) => s.normalize('NFKC').replace(/\u05BE/g, ' ').replace(/[\u0591-\u05C7]/g, '')
  .replace(/(?<=\p{L})["'`״׳’”](?=\p{L})/gu, '').replace(/[^\p{L}\p{N}&]+/gu, ' ').trim();

const find = (list, text) => {
  const plain = clean(text);
  return list.find(([, pattern]) => pattern.test(plain) || pattern.test(text))?.[0] ?? null;
};

/** רשת מוכרת, אחר כך הענף מחברת האשראי, ולבסוף מילים כלליות בשם. */
export function guessKey(description, hint = '') {
  const brand = find(BRANDS, description);
  const sector = hint ? find(HINTS, hint) : null;
  // בית קפה בתחנת רכבת או חנות נוחות בתחנת דלק: הענף קובע, לא המקום
  if (brand === 'transport' && (sector === 'dining' || sector === 'groceries')) return sector;
  if (brand) return brand;
  // חברות האשראי מסווגות גלידריות ומזנונים כ"מזון"
  if (sector === 'groceries' && PREPARED.test(clean(description))) return 'dining';
  if (sector && !MIXED_HINT.test(clean(hint))) return sector;
  return find(WORDS, description) ?? sector;
}

// "הפניקס ביטוח 1234567" ו"הפניקס ביטוח 7654321" הם אותו בית עסק
export function normalizeMerchant(description) {
  const base = description.normalize('NFKC').toUpperCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const cleaned = base.split(' ').filter((t) => !/^\d{3,}$/.test(t)).join(' ');
  return cleaned || base;
}

// פרמיות וחשבונות זזים מעט מחודש לחודש, ולכן "סכום דומה" הוא עד 10%
export const similarAmount = (a, b) => Math.abs(Math.abs(a) - Math.abs(b)) <= Math.abs(b) * 0.1 + 0.005;

// מילים שלא מזהות בית עסק: ערים, סוגי עסק ואמצעי תשלום
const COMMON = new Set(('תל אביב יפו רמת גן קרית קריית באר שבע כפר סבא ראש העין פתח תקווה תקוה ראשון לציון בני ברק גבעת גבעתיים נס ציונה הוד השרון '
  + 'ירושלים חיפה נתניה הרצליה רעננה חולון אשדוד אשקלון רחובות מודיעין אילת בית מרכז חברת חנות רשת קבוצת סניף אתר בעמ בע מ '
  + 'סופר קפה פיצה מסעדת מסעדה מאפיית מלון מוסך חניון תחנת דלק שוק מרקט ישראל עיריית '
  + 'PAYPAL PAYBOX PAYME BIT ביט פייבוקס GOOGLE APPLE AMAZON THE SHOP STORE ISRAEL IL TEL AVIV').split(' '));

/** כמה מילים ראשונות משותפות לשני סניפים של אותו בית עסק. 0 אם לא נראה שזה אותו עסק. */
function sameBusiness(a, b) {
  const x = a.split(' '), y = b.split(' ');
  let n = 0;
  while (n < x.length && n < y.length && x[n] === y[n]) n++;
  const telling = x.slice(0, n).some((t) => t.length >= 3 && !COMMON.has(t));
  if (!telling) return 0;
  // מילה אחת מספיקה רק אם היא כל השם באחד מהם, למשל "רשת" מול "רשת חיפה"
  return n >= 2 || (Math.min(x.length, y.length) === 1 && x[0].length >= 4) ? n : 0;
}

/** מה שנבחר לסניף אחד חל על הסניפים האחרים, אלא אם הבחירות סותרות. */
function learn(merchant, rules) {
  let best = 0, ids = new Set();
  for (const r of rules) {
    if (r.amount !== null) continue;
    const n = sameBusiness(r.merchant, merchant);
    if (n > best) [best, ids] = [n, new Set()];
    if (n && n === best) ids.add(r.category_id);
  }
  return ids.size === 1 ? [...ids][0] : null;
}

/** כלל עם סכום גובר על כלל כללי, אחריו מה שנלמד מסניף אחר, ולבסוף הזיהוי האוטומטי. */
export function pickCategory({ merchant, description, amount, hint }, rules, keyToId) {
  const mine = rules.filter((r) => r.merchant === merchant);
  const byAmount = mine
    .filter((r) => r.amount !== null && amount !== null && similarAmount(amount, r.amount))
    .sort((a, b) => Math.abs(Math.abs(amount) - a.amount) - Math.abs(Math.abs(amount) - b.amount))[0];
  const rule = byAmount || mine.find((r) => r.amount === null);
  if (rule) return { categoryId: rule.category_id, by: 'rule' };
  return { categoryId: learn(merchant, rules) ?? keyToId.get(guessKey(description, hint)) ?? null, by: 'auto' };
}
