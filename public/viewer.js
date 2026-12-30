// צפייה מהטלפון: מוריד עותק מוצפן ומפענח אותו כאן. המפתח לא נשלח לשרת.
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

export async function pair(key) {
  const base = await crypto.subtle.importKey('raw', unb64(key), 'HKDF', false, ['deriveBits', 'deriveKey']);
  const hkdf = (purpose) => ({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(), info: bytes.encode(`household-expenses/${purpose}`) });
  const read = b64(new Uint8Array(await crypto.subtle.deriveBits(hkdf('read'), base, 256)));
  // המפתח נשמר כך שגם קוד שרץ בדף לא יכול לייצא אותו
  const data = await crypto.subtle.deriveKey(hkdf('data'), base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
  await store('readwrite', (s) => s.put({ read, data }, 'main'));
}
// נשאר סימן שהטלפון נותק, כדי שאייקון במסך הבית לא יחבר אותו מחדש
export const forget = () => store('readwrite', (s) => s.put(null, 'main'));
export const known = async () => (await store('readonly', (s) => s.get('main'))) !== undefined;

export async function snapshot() {
  const denied = (message) => Object.assign(new Error(message), { status: 401 });
  const keys = await store('readonly', (s) => s.get('main'));
  if (!keys) throw denied('');
  let res;
  try { res = await fetch('/api/snapshot', { headers: { Authorization: `Bearer ${keys.read}` }, cache: 'no-store' }); } catch { throw new Error('אין חיבור לשרת. בדקו את האינטרנט ונסו שוב.'); }
  if (res.status === 401) throw denied('החיבור של הטלפון הזה בוטל, או שעוד לא הועלו נתונים. סרקו שוב את הקוד מהמחשב.');
  if (!res.ok) throw new Error('משהו השתבש בשרת');
  const raw = new Uint8Array(await res.arrayBuffer());
  let plain;
  try { plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: raw.subarray(0, 12), additionalData: AAD }, keys.data, raw.subarray(12)); } catch { throw denied('הנתונים לא נפתחו עם המפתח של הטלפון הזה. סרקו שוב את הקוד מהמחשב.'); }
  return new Response(new Blob([plain]).stream().pipeThrough(new DecompressionStream('gzip'))).json();
}
