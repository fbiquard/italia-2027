// Pegá acá la config web de tu proyecto de Firebase
// (Consola de Firebase → Configuración del proyecto → Tus apps → App web → firebaseConfig).
// Estos valores no son secretos: la seguridad la dan las reglas de Firestore y el cifrado.
// Mientras esté en null, la app usa la copia cifrada data.enc.json y no permite editar.
export const firebaseConfig = null;

// Documento de Firestore donde vive el viaje (colección, id).
export const TRIP_DOC = ['trips', 'italia-2027'];
