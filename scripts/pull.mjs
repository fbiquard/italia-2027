// Baja el viaje de Firestore (lectura pública, viene cifrado) y lo guarda en firestore.enc.json
// para descifrarlo con: TRIP_PASS='…' node scripts/decrypt.mjs firestore.enc.json
import { writeFile } from 'node:fs/promises';
import { firebaseConfig, TRIP_DOC } from '../firebase-config.js';

const url = `https://firestore.googleapis.com/v1/projects/${firebaseConfig.projectId}/databases/(default)/documents/${TRIP_DOC.join('/')}?key=${firebaseConfig.apiKey}`;
const r = await fetch(url);
if (!r.ok) { console.error('No pude leer Firestore', r.status); process.exit(1); }
const { fields } = await r.json();
const val = (f) => f.stringValue ?? (f.integerValue !== undefined ? Number(f.integerValue) : f.doubleValue ?? f.nullValue ?? f.booleanValue);
const blob = Object.fromEntries(Object.entries(fields).map(([k, f]) => [k, val(f)]));
await writeFile(new URL('../private/firestore.enc.json', import.meta.url), JSON.stringify(blob) + '\n');
console.log('private/firestore.enc.json listo, actualizado', blob.updatedAt);
