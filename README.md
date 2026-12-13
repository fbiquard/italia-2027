# Italia 2027

App web del viaje de Félix y Fede a Italia (25 feb – 9 mar 2027), pensada para el celular: día por día, traslados, hoteles, comidas y planes.

**Los datos van cifrados.** `data.enc.json` (y el documento de Firestore) tienen todo el contenido cifrado con AES-GCM; la clave del viaje no está en este repo. Sin la clave, la página solo muestra la pantalla para escribirla.

## Cómo se edita

- **Desde el celular** (cuando Firebase esté conectado): botón *Editar* arriba a la derecha → entrar con Google → cada vuelo, tren, hotel, restaurante y el rugby tiene su botón *Editar*. Se guarda cifrado en Firestore.
- **A mano**: `TRIP_PASS='…' node scripts/decrypt.mjs` → editar `private/trip.json` (no se sube) → `TRIP_PASS='…' node scripts/encrypt.mjs` → commit de `data.enc.json`.

## Conectar Firebase

1. Crear un proyecto en la consola de Firebase, agregar una **app web** y copiar su `firebaseConfig` en `firebase-config.js`.
2. **Firestore Database** → crear base (modo producción) → pestaña *Reglas* → pegar `firestore.rules` → Publicar.
3. **Authentication** → *Sign-in method* → habilitar **Google**. En *Settings → Authorized domains* agregar `fbiquard.github.io`.
4. Abrir la app, tocar *Editar* y entrar con Google. Copiar tu UID (Authentication → Users).
5. En las reglas de Firestore poner tu UID (y el de Félix si va a editar) en la lista de `firestore.rules` y publicar.
6. El primer *Guardar* desde la app crea `trips/italia-2027` a partir de la copia de `data.enc.json`.

## Archivos

`index.html`, `app.js` (vistas), `store.js` (Firestore o copia estática), `crypto.js`, `sw.js` (uso sin señal), `firestore.rules`.

## Chat de sugerencias (Claude)

El botón 💬 abre un chat para que Félix sugiera lugares. Claude responde y lo que sugiere se agrega directo
a la app (Planes, Comidas o Locales), marcado “Sugerido por Félix” y con un botón para quitarlo.

- La app le habla a un Cloudflare Worker (`worker/`), que tiene la API key como secreto. Ver `worker/README.md`.
- La URL del Worker va en `chat-config.js`. Mientras sea `null`, el chat avisa que no está conectado.
- Sin Firebase, las sugerencias quedan solo en el celular donde se hicieron. Con Firebase y sesión iniciada
  se guardan cifradas en el viaje y las ven todos (la cuenta de Google de quien sugiere tiene que estar en
  la lista de UID de las reglas).
