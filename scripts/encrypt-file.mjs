// Cifra un archivo con la clave del viaje (misma sal que data.enc.json).
// Uso: TRIP_PASS='…' node scripts/encrypt-file.mjs entrada.pdf files/salida.enc
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';
import { deriveKey, encryptBytesWithKey } from '../crypto.js';

const [src, dst] = process.argv.slice(2);
const pass = process.env.TRIP_PASS;
if (!pass || !src || !dst) { console.error('Uso: TRIP_PASS=… node scripts/encrypt-file.mjs entrada salida.enc'); process.exit(1); }
const { salt } = JSON.parse(await readFile(new URL('../data.enc.json', import.meta.url), 'utf8'));
const out = await encryptBytesWithKey(await deriveKey(pass, salt), await readFile(src));
await mkdir(dirname(dst), { recursive: true });
await writeFile(dst, out);
console.log(`${dst} listo (${out.length} bytes)`);
