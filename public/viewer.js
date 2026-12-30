// הטלפון: מוריד עותק מוצפן ומפענח אותו כאן, ומצפין הוצאות חדשות לפני השליחה. המפתח לא נשלח לשרת.
// הערכים האלה זהים ל-src/publisher.js
const bytes = new TextEncoder();
const AAD = bytes.encode('household-expenses/1');
const b64 = (u8) => btoa(String.fromCharCode(...u8)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
const unb64 = (s) => Uint8Array.from(atob(s.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0));

const store = (mode, fn) => new Promise((resolve, reject) => {
  const open = indexedDB.open('viewer', 1);
  open.onupgradeneeded = () => open.result.createObjectStore('keys');
  open.onerror = () => reject(new Error('הדפדפן לא מאפשר לשמור את החיבור. בגלישה פרטית זה לא עובד.'));
  open.onsuccess = () => {
    const tx = open.result.transaction('keys', mode), req = fn(tx.objectStore('keys'));
    tx.oncomplete = () => { open.result.close(); resolve(req.result); };
    tx.onerror = () => reject(tx.error);
  };
});

/** מחלץ את המפתח מקישור או מקוד שהודבק. */
export const keyIn = (text) => /(?:#k=|^)([\w-]{43})$/.exec(text.trim())?.[1] || null;

async function deriveAll(key) {
  const base = await crypto.subtle.importKey('raw', unb64(key), 'HKDF', false, ['deriveBits', 'deriveKey']);
  const hkdf = (purpose) => ({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(), info: bytes.encode(`household-expenses/${purpose}`) });
  const read = b64(new Uint8Array(await crypto.subtle.deriveBits(hkdf('read'), base, 256)));
  // המפתח נשמר כך שגם קוד שרץ בדף לא יכול לייצא אותו
  const data = await crypto.subtle.deriveKey(hkdf('data'), base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
  const add = await crypto.subtle.deriveKey(hkdf('add'), base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  return { read, data, add };
}
export const pair = async (key) => { const keys = await deriveAll(key); await store('readwrite', (s) => s.put(keys, 'main')); };
const load = () => store('readonly', (s) => s.get('main'));
// נשאר סימן שהטלפון נותק, כדי שאייקון במסך הבית לא יחבר אותו מחדש
export const forget = () => store('readwrite', (s) => s.put(null, 'main'));
/** האם לקלוט את המפתח שבאייקון: בפתיחה הראשונה, או כשאותו חיבור נשמר בגרסה שעוד לא ידעה להוסיף הוצאות. */
export async function needs(key) {
  const keys = await load();
  return keys === undefined || Boolean(keys && !keys.add && keys.read === (await deriveAll(key)).read);
}

const denied = (message) => Object.assign(new Error(message), { status: 401 });
const REVOKED = 'החיבור של הטלפון הזה בוטל, או שעוד לא הועלו נתונים. סרקו שוב את הקוד מהמחשב.';
async function call(keys, path, method = 'GET', body) {
  let res;
  try { res = await fetch(`/api/${path}`, { method, body, headers: { Authorization: `Bearer ${keys.read}` }, cache: 'no-store' }); } catch { throw new Error('אין חיבור לשרת. בדקו את האינטרנט ונסו שוב.'); }
  if (res.status === 401) throw denied(REVOKED);
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'משהו השתבש בשרת');
  return res;
}

const sealing = (id, iv) => ({ name: 'AES-GCM', iv, additionalData: bytes.encode(`household-expenses/add/1/${id}`) });
/** שולח הוצאה מוצפנת. אותו מזהה בניסיון חוזר לא יוצר כפילות. */
export async function sendExpense(id, expense) {
  const keys = await load();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const sealed = new Uint8Array(await crypto.subtle.encrypt(sealing(id, iv), keys.add, bytes.encode(JSON.stringify(expense))));
  await call(keys, `inbox/${id}`, 'PUT', new Blob([iv, sealed]));
}
export const cancelExpense = async (id) => { await call(await load(), `inbox/${id}`, 'DELETE'); };

/** מה שהטלפונים של הבית הוסיפו והמחשב עוד לא קלט. */
async function waiting(keys) {
  if (!keys.add) return [];
  const list = await (await call(keys, 'inbox')).json();
  const open = async ({ id, data }) => {
    const raw = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
    try { return { id, ...JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt(sealing(id, raw.subarray(0, 12)), keys.add, raw.subarray(12)))) }; } catch { return null; }
  };
  return (await Promise.all(list.map(open))).filter(Boolean);
}

export async function snapshot() {
  const keys = await load();
  if (!keys) throw denied('');
  // קודם הממתינות: כך הוצאה שהמחשב קלט בדיוק עכשיו לא נעלמת לרגע
  const pending = await waiting(keys);
  const raw = new Uint8Array(await (await call(keys, 'snapshot')).arrayBuffer());
  let plain;
  try { plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: raw.subarray(0, 12), additionalData: AAD }, keys.data, raw.subarray(12)); } catch { throw denied('הנתונים לא נפתחו עם המפתח של הטלפון הזה. סרקו שוב את הקוד מהמחשב.'); }
  const state = await new Response(new Blob([plain]).stream().pipeThrough(new DecompressionStream('gzip'))).json();
  // מחשב עם גרסה קודמת לא יודע לקלוט הוצאות
  state.mustPair = !keys.add; // חובר בגרסה שעוד לא ידעה להוסיף
  state.canAdd = Array.isArray(state.received);
  const done = new Set(state.received);
  const added = pending.filter((p) => !done.has(p.id)).map((p, i) => ({
    id: -1 - i, pending: p.id, source: 'manual', card_id: null, date: p.date, description: p.description, amount: p.amount, category_id: p.categoryId,
    by_card: p.byCard ? 1 : 0, excluded: 0, own_owner: p.owner, owner: p.owner, note: null, memo: null,
  }));
  state.transactions = [...added, ...state.transactions].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  // כשהמחשב כבוי כמה ימים, "היום" בעותק ישן, וההוצאה החדשה הייתה נשארת מחוץ לתקופה
  state.today = [state.today, ...added.map((t) => t.date)].sort().at(-1);
  return state;
}
