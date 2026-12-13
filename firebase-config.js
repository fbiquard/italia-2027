// Pegá acá la config web de tu proyecto de Firebase
// (Consola de Firebase → Configuración del proyecto → Tus apps → App web → firebaseConfig).
// Estos valores no son secretos: la seguridad la dan las reglas de Firestore y el cifrado.
// Mientras esté en null, la app usa la copia cifrada data.enc.json y no permite editar.
export const firebaseConfig = {
  apiKey: 'AIzaSyDWV5kYvgsGQlO11r7ZMFk_jcpZBknGIW0',
  authDomain: 'italia27.firebaseapp.com',
  projectId: 'italia27',
  storageBucket: 'italia27.firebasestorage.app',
  messagingSenderId: '662480100663',
  appId: '1:662480100663:web:e60c39b16ddd03cc054eb2',
};

// Documento de Firestore donde vive el viaje (colección, id).
export const TRIP_DOC = ['trips', 'italia-2027'];
