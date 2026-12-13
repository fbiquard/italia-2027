// Dónde viven los datos: Firestore si hay config de Firebase; si no, la copia cifrada data.enc.json.
// En los dos casos lo que se guarda es el blob cifrado: ni Firebase ni GitHub ven el contenido.
import { firebaseConfig, TRIP_DOC } from './firebase-config.js';

const SDK = 'https://www.gstatic.com/firebasejs/10.12.5';
const CACHE = 'italia27.blob';
let fb = null; // { db, auth, fs, au }

export const hasFirebase = () => !!(firebaseConfig && firebaseConfig.apiKey);

async function firebase() {
  if (fb) return fb;
  const [{ initializeApp }, fs, au] = await Promise.all([
    import(`${SDK}/firebase-app.js`),
    import(`${SDK}/firebase-firestore.js`),
    import(`${SDK}/firebase-auth.js`),
  ]);
  const app = initializeApp(firebaseConfig);
  fb = { db: fs.getFirestore(app), auth: au.getAuth(app), fs, au };
  return fb;
}

export async function loadBlob() {
  if (hasFirebase()) {
    try {
      const { db, fs } = await firebase();
      const snap = await fs.getDoc(fs.doc(db, ...TRIP_DOC));
      if (snap.exists()) {
        let blob = snap.data(), source = 'firebase';
        // Si la copia publicada (data.enc.json) es más nueva —cambios cargados a mano—, gana esa;
        // el próximo Guardar desde la app la sube a Firestore.
        try {
          const r = await fetch('./data.enc.json', { cache: 'no-cache' });
          if (r.ok) { const st = await r.json(); if ((st.updatedAt || '') > (blob.updatedAt || '')) { blob = st; source = 'static'; } }
        } catch { /* sin conexión: queda la de Firestore */ }
        localStorage.setItem(CACHE, JSON.stringify(blob));
        return { blob, source };
      }
    } catch (e) { console.warn('Firestore no disponible, sigo con la copia', e); }
  }
  try {
    const r = await fetch('./data.enc.json', { cache: 'no-cache' });
    if (r.ok) {
      const blob = await r.json();
      const cached = JSON.parse(localStorage.getItem(CACHE) || 'null');
      // Si en este celular hay una versión más nueva (guardada desde la app), gana esa.
      if (cached && (cached.updatedAt || '') > (blob.updatedAt || '')) return { blob: cached, source: 'cache' };
      localStorage.setItem(CACHE, JSON.stringify(blob));
      return { blob, source: 'static' };
    }
  } catch (e) { /* sin conexión */ }
  const cached = localStorage.getItem(CACHE);
  if (cached) return { blob: JSON.parse(cached), source: 'cache' };
  throw new Error('No pude cargar los datos del viaje (¿sin conexión?).');
}

export async function currentUser() {
  if (!hasFirebase()) return null;
  const { auth, au } = await firebase();
  await auth.authStateReady();
  return auth.currentUser;
}

export async function signIn() {
  const { auth, au } = await firebase();
  const provider = new au.GoogleAuthProvider();
  try { return (await au.signInWithPopup(auth, provider)).user; }
  catch (e) {
    if (String(e.code).includes('popup')) { await au.signInWithRedirect(auth, provider); return null; }
    throw e;
  }
}

export async function signOut() { const { auth, au } = await firebase(); await au.signOut(auth); }

export async function saveBlob(blob, who) {
  const { db, fs } = await firebase();
  const data = { ...blob, updatedAt: new Date().toISOString(), updatedBy: who && !String(who).includes('@') ? who : null };
  await fs.setDoc(fs.doc(db, ...TRIP_DOC), data);
  localStorage.setItem(CACHE, JSON.stringify(data));
  return data;
}
