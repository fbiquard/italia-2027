// Cifra private/trip.json → data.enc.json.
// Uso: TRIP_PASS='la clave' node scripts/encrypt.mjs   (agregar --new-salt solo para cambiar la clave)
import { readFile, writeFile } from 'node:fs/promises';
import { deriveKey, encryptWithKey, newSalt } from '../crypto.js';

const pass = process.env.TRIP_PASS;
if (!pass) { console.error('Falta TRIP_PASS'); process.exit(1); }
const trip = JSON.parse(await readFile(new URL('../private/trip.json', import.meta.url), 'utf8'));
let salt;
try { salt = JSON.parse(await readFile(new URL('../data.enc.json', import.meta.url), 'utf8')).salt; } catch {}
if (!salt || process.argv.includes('--new-salt')) salt = newSalt();
const key = await deriveKey(pass, salt);
const blob = { ...(await encryptWithKey(key, salt, trip)), updatedAt: new Date().toISOString() };
await writeFile(new URL('../data.enc.json', import.meta.url), JSON.stringify(blob) + '\n');
console.log('data.enc.json listo');
