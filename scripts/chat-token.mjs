// Imprime el token que la app manda al proxy del chat (se deriva de la clave del viaje).
// Uso: TRIP_PASS='la clave' node scripts/chat-token.mjs | npx wrangler secret put APP_TOKEN
import { readFile } from 'node:fs/promises';
import { deriveKey, exportKey, chatToken } from '../crypto.js';

const pass = process.env.TRIP_PASS;
if (!pass) { console.error('Falta TRIP_PASS'); process.exit(1); }
const { salt } = JSON.parse(await readFile(new URL('../data.enc.json', import.meta.url), 'utf8'));
process.stdout.write(await chatToken(await exportKey(await deriveKey(pass, salt))));
