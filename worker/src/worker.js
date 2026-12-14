// Proxy del chat de sugerencias: la app (GitHub Pages) le habla a este Worker,
// y el Worker a la API de Claude con la key guardada como secreto de Cloudflare.
// La key nunca llega al navegador ni al repo.
import Anthropic from '@anthropic-ai/sdk';
import { buildPushPayload } from '@block65/webcrypto-web-push';

const MODEL = 'claude-opus-5-5';

const SYSTEM = `Sos el asistente de viaje de Fede y su hijo Félix, que viajan por Italia del 25 de febrero al 9 de marzo de 2027.
Las ciudades y lo que hay cada día están en el contexto de abajo. Le hablás a Félix, en castellano rioplatense, cálido y corto (2 a 5 oraciones).

Félix te cuenta lugares que quiere conocer o cosas que le gustan. Tu trabajo:
1. Si nombra un lugar concreto (o pide ideas y vos proponés), cargalo en "suggestions" para que se agregue a la app.
   - tipo "plan": algo para hacer (museo, paseo, partido, show, experiencia). Va al cronograma del día.
   - tipo "comida": restaurante, trattoria o pizzería para sentarse a comer.
   - tipo "local": mercado, heladería, café, fiambrería, tienda, bar de aperitivo; algo para pasar.
   - "ciudad": una de las ciudades del viaje, escrita igual que en el contexto (la más cercana si es una excursión).
   - "dia": fecha YYYY-MM-DD de un día del viaje en esa ciudad que tenga sentido (mirá el contexto: qué hay ese día y qué cierra); "" si no sabés.
   - "categoria": para plan, una de museo/paseo/deporte/musica/gastro; para local, una de mercado/deli/alpaso/gelato/cafe/vino/compras; para comida, "".
   - "link": solo la web oficial si la conocés con seguridad; si no, "". Nunca inventes URLs.
   - "direccion": solo si la sabés con seguridad; si no, "".
   - "detalle": 1–2 oraciones prácticas (horario aproximado, si hay que reservar, por qué vale la pena). Si no estás seguro de un dato, decilo.
2. No repitas lo que ya está en la app (lo ves en el contexto). Si ya está, decíselo.
3. Si Félix solo conversa o pregunta algo, respondé sin sugerencias (lista vacía).
4. Nunca reserves ni compres nada; solo sugerís.
Lo que cargás se agrega directo a la app, marcado "Sugerido por Félix". En "reply" contale qué agregaste y a qué día.`;

const S = { type: 'string' };
const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['reply', 'suggestions'],
  properties: {
    reply: S,
    suggestions: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['tipo', 'nombre', 'ciudad', 'dia', 'categoria', 'detalle', 'direccion', 'link'],
        properties: {
          tipo: { type: 'string', enum: ['plan', 'comida', 'local'] },
          nombre: S,
          ciudad: S,
          dia: S,
          categoria: S,
          detalle: S,
          direccion: S,
          link: S,
        },
      },
    },
  },
};

const cors = (origin) => ({
  'access-control-allow-origin': origin,
  'access-control-allow-methods': 'POST, OPTIONS',
  'access-control-allow-headers': 'content-type, x-app-token',
  'access-control-max-age': '86400',
  vary: 'origin',
});
const json = (body, status, origin) => new Response(JSON.stringify(body), {
  status,
  headers: {
    'content-type': 'application/json; charset=utf-8',
    'access-control-allow-origin': origin,
    'access-control-allow-methods': 'POST, OPTIONS',
    'access-control-allow-headers': 'content-type, x-app-token',
    'access-control-max-age': '86400',
    vary: 'origin',
  },
});

// Comparación en tiempo constante para el token de la app.
function same(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

/* ---------- Avisos (Web Push) ----------
   Cada celular manda su suscripción y la lista de avisos ya armada (hora + texto).
   Se guarda en KV y un cron cada 5 minutos manda los que tocan. El viaje completo nunca llega acá. */
const subKey = async (endpoint) => 'sub:' + [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(endpoint)))].slice(0, 12).map((b) => b.toString(16).padStart(2, '0')).join('');
const okSub = (s) => s && typeof s.endpoint === 'string' && /^https:\/\//.test(s.endpoint) && s.keys && typeof s.keys.p256dh === 'string' && typeof s.keys.auth === 'string';

async function sendPush(env, sub, payload) {
  const vapid = { subject: env.ALLOWED_ORIGIN + '/italia-2027/', publicKey: env.VAPID_PUBLIC, privateKey: env.VAPID_PRIVATE };
  const req = await buildPushPayload({ data: payload, options: { ttl: 3600, urgency: 'high' } }, { ...sub, expirationTime: null }, vapid);
  return fetch(sub.endpoint, req);
}

async function handlePush(body, env, origin) {
  if (!env.NOTIF || !env.VAPID_PRIVATE) return json({ error: 'Los avisos no están configurados en el proxy.' }, 500, origin);
  const sub = body.sub;
  if (!okSub(sub)) return json({ error: 'suscripción inválida' }, 400, origin);
  const key = await subKey(sub.endpoint);
  if (body.off) { await env.NOTIF.delete(key); return json({ ok: true }, 200, origin); }
  if (body.test) {
    const r = await sendPush(env, sub, { title: '🔔 Avisos activados', body: 'Así te van a llegar los recordatorios del viaje.', tag: 'test' });
    return json({ ok: r.ok, status: r.status }, r.ok ? 200 : 502, origin);
  }
  const now = Date.now(), txt = (v, n) => String(v || '').slice(0, n);
  const rem = (Array.isArray(body.rem) ? body.rem : [])
    .filter((r) => r && Number.isFinite(r.at) && r.at > now - 600000 && r.at < now + 120 * 86400000)
    .slice(0, 300)
    .map((r) => ({ at: r.at, title: txt(r.title, 80), body: txt(r.body, 300), tag: txt(r.tag, 60) }));
  await env.NOTIF.put(key, JSON.stringify({ sub: { endpoint: sub.endpoint, keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth } }, rem, ts: now }));
  return json({ ok: true, count: rem.length }, 200, origin);
}

async function runCron(env) {
  if (!env.NOTIF || !env.VAPID_PRIVATE) return;
  const now = Date.now(), soon = now + 150000, stale = now - 20 * 60000;
  let cursor;
  do {
    const page = await env.NOTIF.list({ prefix: 'sub:', cursor });
    for (const { name } of page.keys) {
      const rec = await env.NOTIF.get(name, 'json');
      if (!rec) continue;
      const due = rec.rem.filter((r) => r.at <= soon);
      if (!due.length) continue;
      let gone = false;
      for (const r of due.filter((r) => r.at > stale)) {
        const res = await sendPush(env, rec.sub, { title: r.title, body: r.body, tag: r.tag }).catch(() => null);
        if (res && (res.status === 404 || res.status === 410)) { gone = true; break; }
      }
      if (gone) await env.NOTIF.delete(name);
      else await env.NOTIF.put(name, JSON.stringify({ ...rec, rem: rec.rem.filter((r) => r.at > soon) }));
    }
    cursor = page.list_complete ? null : page.cursor;
  } while (cursor);
}

export default {
  async scheduled(event, env, ctx) { ctx.waitUntil(runCron(env)); },

  async fetch(req, env) {
    const origin = env.ALLOWED_ORIGIN;
    if (req.headers.get('origin') !== origin) return new Response('forbidden', { status: 403 });
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(origin) }); // un 204 no puede llevar cuerpo
    if (req.method !== 'POST') return json({ error: 'método no permitido' }, 405, origin);
    if (!env.APP_TOKEN) return json({ error: 'El proxy no tiene cargados los secretos.' }, 500, origin);
    if (!same(req.headers.get('x-app-token'), env.APP_TOKEN)) return json({ error: 'token inválido' }, 401, origin);

    let body;
    try { body = await req.json(); } catch { return json({ error: 'JSON inválido' }, 400, origin); }
    if (new URL(req.url).pathname === '/push') return handlePush(body, env, origin);
    if (!env.ANTHROPIC_API_KEY) return json({ error: 'El proxy no tiene cargada la API key.' }, 500, origin);
    const msgs = Array.isArray(body.messages) ? body.messages.slice(-20) : [];
    const messages = msgs
      .filter((m) => (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim())
      .map((m) => ({ role: m.role, content: m.content.slice(0, 2000) }));
    if (!messages.length || messages[messages.length - 1].role !== 'user') return json({ error: 'falta el mensaje' }, 400, origin);
    if (messages[0].role !== 'user') messages.shift();
    const context = String(body.context || '').slice(0, 30000);

    const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY });
    try {
      const res = await client.beta.messages.create({
        model: MODEL,
        max_tokens: 8000,
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } },
        system: [
          { type: 'text', text: SYSTEM, cache_control: { type: 'ephemeral' } },
          { type: 'text', text: 'Lo que ya está en la app, día por día:\n' + context },
        ],
        messages,
      });
      if (res.stop_reason === 'refusal') return json({ reply: 'Eso no te lo puedo responder. ¿Probamos con otra cosa del viaje?', suggestions: [] }, 200, origin);
      if (res.stop_reason === 'max_tokens') return json({ error: 'La respuesta salió demasiado larga; probá pedir menos cosas a la vez.' }, 502, origin);
      const text = res.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
      let out;
      try { out = JSON.parse(text); } catch { return json({ error: 'respuesta ilegible' }, 502, origin); }
      const sugg = (Array.isArray(out.suggestions) ? out.suggestions : []).slice(0, 8).filter((s) => s && s.nombre && s.ciudad && s.tipo);
      return json({ reply: String(out.reply || ''), suggestions: sugg }, 200, origin);
    } catch (err) {
      if (err instanceof Anthropic.AuthenticationError) return json({ error: 'La API key del proxy no es válida.' }, 502, origin);
      if (err instanceof Anthropic.RateLimitError) return json({ error: 'Demasiados pedidos; esperá un minuto.' }, 429, origin);
      if (err instanceof Anthropic.APIError) return json({ error: `Error de la API (${err.status})` }, 502, origin);
      return json({ error: 'No pude conectar con Claude.' }, 502, origin);
    }
  },
};
