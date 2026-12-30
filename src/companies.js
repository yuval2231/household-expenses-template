const user = { name: 'username', label: 'שם משתמש' };
const password = { name: 'password', label: 'סיסמה', secret: true };
const id = { name: 'id', label: 'תעודת זהות' };
const six = { name: 'card6Digits', label: '6 הספרות האחרונות של הכרטיס' };

// המזהים תואמים לספרייה israeli-bank-scrapers
export const COMPANIES = {
  max: { name: 'מקס', kind: 'card', fields: [user, password] },
  visaCal: { name: 'כאל', kind: 'card', fields: [user, password] },
  isracard: { name: 'ישראכרט', kind: 'card', fields: [id, six, password] },
  amex: { name: 'אמריקן אקספרס', kind: 'card', fields: [id, six, password] },
  hapoalim: { name: 'בנק הפועלים', kind: 'bank', fields: [{ name: 'userCode', label: 'קוד משתמש' }, password] },
  leumi: { name: 'בנק לאומי', kind: 'bank', fields: [user, password] },
  discount: { name: 'בנק דיסקונט', kind: 'bank', fields: [id, password, { name: 'num', label: 'קוד מזהה' }] },
  mizrahi: { name: 'מזרחי טפחות', kind: 'bank', fields: [user, password] },
  beinleumi: { name: 'הבינלאומי', kind: 'bank', fields: [user, password] },
  mercantile: { name: 'מרכנתיל', kind: 'bank', fields: [id, password, { name: 'num', label: 'קוד מזהה' }] },
  otsarHahayal: { name: 'אוצר החייל', kind: 'bank', fields: [user, password] },
  yahav: { name: 'בנק יהב', kind: 'bank', fields: [user, { name: 'nationalID', label: 'תעודת זהות' }, password] },
  massad: { name: 'בנק מסד', kind: 'bank', fields: [user, password] },
  pagi: { name: 'פאגי', kind: 'bank', fields: [user, password] },
};

// חיובי אשראי מרוכזים בחשבון הבנק. הרכישות עצמן כבר מגיעות מהכרטיס.
const CARD_BILL = /ישראכרט|מקס איט|(?:^|\s)מקס(?:\s|$)|(?:^|\s)כאל(?:\s|$)|כרטיסי אשראי|כרטיס אשראי|ויזה|מסטרקארד|אמריקן אקספרס|אמקס|לאומי קארד|isracard|max it|visa|mastercard|amex/i;

export const isCardBill = (description) => CARD_BILL.test(description);
