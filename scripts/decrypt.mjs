// Descifra data.enc.json → private/trip.json (para editar a mano y volver a cifrar).
// Uso: TRIP_PASS='la clave' node scripts/decrypt.mjs [archivo.json]
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { deriveKey, decryptWithKey } from '../crypto.js';

const pass = process.env.TRIP_PASS;
if (!pass) { console.error('Falta TRIP_PASS'); process.exit(1); }
const src = process.argv[2] || new URL('../data.enc.json', import.meta.url);
const blob = JSON.parse(await readFile(src, 'utf8'));
const trip = await decryptWithKey(await deriveKey(pass, blob.salt), blob);
await mkdir(new URL('../private/', import.meta.url), { recursive: true });
await writeFile(new URL('../private/trip.json', import.meta.url), JSON.stringify(trip, null, 2) + '\n');
console.log('private/trip.json listo');
