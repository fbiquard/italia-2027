# Proxy del chat (Cloudflare Worker)

La app está en GitHub Pages (pública), así que la API key de Claude **no puede** estar en el código.
Este Worker la guarda como secreto de Cloudflare y es lo único que habla con la API.

Protecciones:
- Solo acepta pedidos desde `https://fbiquard.github.io` (`ALLOWED_ORIGIN` en `wrangler.toml`).
- Pide un token (`APP_TOKEN`) que la app calcula a partir de la clave del viaje: sin la clave no se puede usar.
- Limita el largo de los mensajes y de la charla. Modelo: Claude Opus 5.5 con esfuerzo bajo.

## Publicarlo (lo hace Fede, una sola vez)

1. Crear una cuenta gratis en Cloudflare.
2. En console.anthropic.com → **API keys**, crear una key para esto. Conviene ponerle un límite de gasto mensual
   (Settings → Limits).
3. En una terminal, dentro de esta carpeta:

```bash
npm install
npx wrangler login                                   # abre el navegador para entrar a Cloudflare
npx wrangler secret put ANTHROPIC_API_KEY            # pegá la key cuando la pida (queda solo en Cloudflare)
TRIP_PASS='la clave del viaje' node ../scripts/chat-token.mjs | npx wrangler secret put APP_TOKEN
npx wrangler deploy                                  # imprime la URL: https://italia27-chat.<algo>.workers.dev
```

4. Poner esa URL en `chat-config.js` (`CHAT_URL`). La URL no es secreta.

La key nunca se pega en un chat, en un mail ni en el repo. Para cambiarla: repetir el `secret put`.
Si alguna vez cambia la clave del viaje, hay que volver a cargar `APP_TOKEN`.
