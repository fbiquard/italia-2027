// Cifrado de los datos del viaje: AES-GCM 256 con clave derivada de la frase (PBKDF2-SHA256).
// Funciona igual en el navegador y en Node 18+ (globalThis.crypto).
const ITER = 310000;
const enc = new TextEncoder();
const dec = new TextDecoder();

export const b64 = (buf) => {
  const bytes = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s);
};
export const unb64 = (str) => Uint8Array.from(atob(str), (c) => c.charCodeAt(0));

export const normalize = (pass) => pass.trim().toLowerCase().replace(/\s+/g, ' ');

export async function deriveKey(pass, saltB64) {
  const base = await crypto.subtle.importKey('raw', enc.encode(normalize(pass)), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: unb64(saltB64), iterations: ITER, hash: 'SHA-256' },
    base, { name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']
  );
}

export async function exportKey(key) { return b64(await crypto.subtle.exportKey('raw', key)); }
export async function importKey(rawB64) {
  return crypto.subtle.importKey('raw', unb64(rawB64), { name: 'AES-GCM' }, true, ['encrypt', 'decrypt']);
}

export async function encryptWithKey(key, saltB64, obj) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(JSON.stringify(obj)));
  return { v: 1, kdf: 'PBKDF2-SHA256', iter: ITER, salt: saltB64, iv: b64(iv), ct: b64(ct) };
}

export async function decryptWithKey(key, blob) {
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(blob.iv) }, key, unb64(blob.ct));
  return JSON.parse(dec.decode(pt));
}

export function newSalt() { return b64(crypto.getRandomValues(new Uint8Array(16))); }

// Archivos (PDF de entradas, etc.): mismo esquema, bytes en vez de JSON.
export async function encryptBytesWithKey(key, bytes) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, bytes));
  const out = new Uint8Array(12 + ct.length); out.set(iv); out.set(ct, 12);
  return out; // iv (12 bytes) + texto cifrado
}
export async function decryptBytesWithKey(key, buf) {
  const u = new Uint8Array(buf);
  return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: u.slice(0, 12) }, key, u.slice(12)));
}

// Token para el proxy del chat: SHA-256 de la clave derivada (no permite volver a la clave).
export async function chatToken(rawKeyB64) {
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('italia27-chat|' + rawKeyB64));
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
