import { deriveKey, exportKey, importKey, decryptWithKey, encryptWithKey, decryptBytesWithKey, chatToken, b64 } from './crypto.js';
import { CHAT_URL, VAPID_PUBLIC } from './chat-config.js';
import { loadBlob, hasFirebase, currentUser, signIn, signOut, saveBlob } from './store.js';

const KEY = 'italia27.key';
const $app = document.getElementById('app');
const TZ = 'Europe/Rome';

const S = { city: null, trip: null, blob: null, key: null, source: null, user: null, tab: 'hoy', day: null };

/* ---------- utilidades ---------- */
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const D = (iso) => new Date(iso + 'T12:00:00Z');
const fmt = (iso, opts) => D(iso).toLocaleDateString('es-AR', { timeZone: 'UTC', ...opts });
const dow = (iso) => fmt(iso, { weekday: 'short' }).replace('.', '');
const dayNum = (iso) => fmt(iso, { day: 'numeric' });
const longDate = (iso) => fmt(iso, { weekday: 'long', day: 'numeric', month: 'long' });
const todayRome = () => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const maps = (q) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;
const tel = (p) => `tel:${String(p).replace(/[^+\d]/g, '')}`;
const pend = (v, txt = 'a cargar') => (v ? esc(v) : `<span class="pending">${txt}</span>`);
const byId = (list, id) => (S.trip[list] || []).find((x) => x.id === id);
const find = (id) => ['flights', 'trains', 'hotels', 'restaurants', 'events', 'places'].map((l) => [l, byId(l, id)]).find(([, x]) => x) || [];

function toast(msg) {
  const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg;
  document.body.appendChild(t); setTimeout(() => t.remove(), 1800);
}
function statusBadge(st) {
  if (!st) return '';
  const ok = /^(comprad|reservad|pagad)/i.test(st), neutral = /no se reserva|en el momento|alternativa/i.test(st);
  return `<span class="badge ${ok ? 'ok' : neutral ? 'grey' : ''}">${esc(st)}</span>`;
}
function code(v) { return v ? `<span class="code" data-copy="${esc(v)}">${esc(v)}</span>` : '<span class="pending">a cargar</span>'; }
function field(label, value, wide) { return `<div class="field${wide ? ' wide' : ''}"><div class="l">${label}</div><div class="v">${value}</div></div>`; }
function mapBtn(name, addr) { return addr || name ? `<a class="btn" href="${maps([name, addr].filter(Boolean).join(', '))}" target="_blank" rel="noopener">📍 Mapa</a>` : ''; }
function telBtn(p) { return p ? `<a class="btn" href="${tel(p)}">📞 Llamar</a>` : ''; }
function linkBtns(o) {
  return (o.links || []).map((l) => `<a class="btn" href="${esc(l.url)}" target="_blank" rel="noopener">🔗 ${esc(l.label)}</a>`).join('');
}
function linkNote(o) { return o.linkNote ? `<div class="note">🔗 ${esc(o.linkNote)}</div>` : ''; }
function editBtn(id) { return S.user ? `<button class="btn edit" data-edit="${esc(id)}">Editar</button>` : ''; }

/* ---------- cronograma (qué planes están en Hoy) ---------- */
const SCHED = 'italia27.sched';
const localSched = () => JSON.parse(localStorage.getItem(SCHED) || '{}');
const sched = () => ({ ...(S.trip.sched || {}), ...localSched() });
const allActs = () => S.trip.days.flatMap((d) => d.items.filter((i) => i.type === 'activity').map((a) => ({ a, home: d.date })));
// Día en que el plan está en el cronograma ('' = no está). Por defecto: su día sugerido, salvo los opcionales.
function effDay(a, home) { const v = sched()[a.id]; return v !== undefined ? v : (a.optional ? '' : home); }
const tripNow = () => { const d = todayRome(); return d >= S.trip.start && d <= S.trip.end ? d : null; };
async function setSched(id, date) {
  if (S.user) {
    S.trip.sched = { ...(S.trip.sched || {}), [id]: date };
    try { S.blob = await saveBlob(await encryptWithKey(S.key, S.blob.salt, S.trip), whoName()); localStorage.removeItem(SCHED); }
    catch (err) { toast('No se pudo guardar: ' + (err.code || err.message)); }
  } else {
    localStorage.setItem(SCHED, JSON.stringify({ ...localSched(), [id]: date }));
  }
}
function schedCTA(a, home, where) {
  const eff = effDay(a, home);
  if (where === 'hoy') return `<div class="actions"><button class="btn ghost" data-unsched="${esc(a.id)}">Quitar de Hoy</button></div>`;
  const target = tripNow() || home;
  const opts = S.trip.days.map((d) => `<option value="${d.date}"${d.date === eff ? ' selected' : ''}>${dow(d.date)} ${dayNum(d.date)} · ${esc(d.city)}</option>`).join('');
  return eff
    ? `<div class="sched on"><span>✓ En Hoy · ${dow(eff)} ${dayNum(eff)}</span><select data-move="${esc(a.id)}" aria-label="Mover a otro día">${opts}</select><button class="btn ghost" data-unsched="${esc(a.id)}">Quitar</button></div>`
    : `<div class="sched"><button class="btn primary" data-sched="${esc(a.id)}" data-to="${target}">➕ Agregar a Hoy · ${dow(target)} ${dayNum(target)}</button><select data-move="${esc(a.id)}" aria-label="Agregar a otro día"><option value="">Otro día…</option>${opts}</select></div>`;
}

/* ---------- sugerencias de Félix (chat con Claude) ---------- */
// Lo que sugiere Félix se agrega directo. Sin Firebase queda en este celular (localStorage);
// con Firebase y sesión iniciada se guarda cifrado en el viaje y lo ven todos.
const SUG = 'italia27.sug';
const localSug = () => JSON.parse(localStorage.getItem(SUG) || '[]');
const fxBadge = (o) => (o.by ? ' <span class="badge fx">💡 Sugerido por Félix</span>' : '');
const fxDel = (o) => (o.by ? `<button class="btn ghost" data-delsug="${esc(o.id)}">Quitar sugerencia</button>` : '');

// Convierte una sugerencia del chat en un plan, comida o local dentro del viaje. Devuelve dónde quedó.
function materialize(trip, s, id) {
  const days = trip.days.filter((d) => d.city === s.ciudad);
  if (!days.length) return null; // ciudad que no está en el viaje
  const day = days.find((d) => d.date === s.dia);
  const links = /^https:\/\//.test(s.link || '') ? [{ label: 'Sitio oficial', url: s.link }] : [];
  const base = { id, by: 'Félix' };
  if (s.tipo === 'plan') {
    const home = day || days[0];
    if (!home) return null;
    home.items.push({ ...base, type: 'activity', title: s.nombre, detail: [s.detalle, s.direccion].filter(Boolean).join(' · '), cat: trip.planCats?.[s.categoria] ? s.categoria : 'paseo', links, optional: !day });
    return { tipo: 'plan', date: home.date, scheduled: !!day };
  }
  if (s.tipo === 'comida') {
    trip.restaurants.push({ ...base, city: s.ciudad, name: s.nombre, date: day ? day.date : null, meal: day ? 'Comida' : 'Sugerencia', why: s.detalle, address: s.direccion || null, status: null, booking: links.length ? '' : null, links });
    if (day) day.items.push({ type: 'meal', ref: id });
    return { tipo: 'comida', date: day?.date || null };
  }
  trip.places.push({ ...base, city: s.ciudad, cat: trip.placeCats[s.categoria] ? s.categoria : 'alpaso', name: s.nombre, address: s.direccion || '', why: s.detalle, tip: null, day: day ? day.date : null, links });
  return { tipo: 'local', city: s.ciudad, date: day?.date || null };
}
function unmaterialize(trip, id) {
  trip.days.forEach((d) => { d.items = d.items.filter((i) => i.id !== id && i.ref !== id); });
  trip.restaurants = trip.restaurants.filter((r) => r.id !== id);
  trip.places = trip.places.filter((p) => p.id !== id);
}
const canSave = () => hasFirebase() && S.user;
const whoName = () => (S.user?.displayName || 'editor').split(' ')[0];
async function persist() { S.blob = await saveBlob(await encryptWithKey(S.key, S.blob.salt, S.trip), whoName()); }

// Al abrir: suma las sugerencias guardadas en este celular. Si hay sesión de Firebase, las pasa al viaje.
async function loadLocalSug() {
  const list = localSug().filter((x) => !find(x.id)[1]);
  list.forEach((x) => materialize(S.trip, x.s, x.id));
  if (list.length && canSave()) {
    try { await persist(); localStorage.removeItem(SUG); } catch (err) { console.warn(err); }
  }
}
async function addSuggestions(sugs) {
  const added = [];
  for (const s of sugs) {
    const id = 'fx-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    const where = materialize(S.trip, s, id);
    if (!where) continue;
    added.push({ id, name: s.nombre, ...where });
    if (!canSave()) localStorage.setItem(SUG, JSON.stringify([...localSug(), { id, s, at: new Date().toISOString() }]));
  }
  if (added.length && canSave()) { try { await persist(); } catch (err) { toast('Quedó solo en este celular: ' + (err.code || err.message)); } }
  return added;
}
async function delSuggestion(id) {
  unmaterialize(S.trip, id);
  localStorage.setItem(SUG, JSON.stringify(localSug().filter((x) => x.id !== id)));
  if (canSave()) { try { await persist(); } catch (err) { toast('No se pudo guardar: ' + (err.code || err.message)); } }
}

// Resumen de lo que ya está cargado, para que Claude no repita y elija bien el día.
function tripContext() {
  const t = S.trip;
  const name = (i) => i.type === 'activity' ? i.title : i.type === 'meal' ? 'comida: ' + (byId('restaurants', i.ref)?.name || '') : i.type === 'event' ? (byId('events', i.ref)?.title || 'rugby') : i.type === 'train' ? 'tren ' + (byId('trains', i.ref)?.label || '') : i.type === 'checkin' ? 'check-in ' + (byId('hotels', i.ref)?.name || '') : i.type;
  const days = t.days.map((d) => `${d.date} (${dow(d.date)}) ${d.city}: ${d.items.map(name).join('; ')}`).join('\n');
  const alts = t.restaurants.filter((r) => !r.date).map((r) => `${r.name} (${r.city})`).join('; ');
  const places = t.places.map((p) => `${p.name} (${p.city})`).join('; ');
  return `${days}\n\nRestaurantes de reserva/plan B: ${alts}\nLocales ya cargados: ${places}`;
}

/* ---------- tarjetas ---------- */
function flightCard(f, mode) {
  const arr = mode === 'arrival';
  return `<div class="card">
    <div class="kicker">✈️ ${arr ? 'Llegada' : 'Vuelo de ' + esc(f.label.toLowerCase())} · ${esc(f.airline)}</div>
    <h3>${esc(f.from.code)} → ${esc(f.to.code)}</h3>
    <div class="meta">${f.flightNo ? esc(f.flightNo) + ' · ' : ''}Reserva ${code(f.ref)}</div>
    <div class="times">
      <div><div class="hh">${pend(f.depart, '--:--')}</div><div class="pl">${esc(f.from.code)} · ${fmt(f.date, { day: 'numeric', month: 'short' })}</div></div>
      <div class="arrow">→</div>
      <div class="end"><div class="hh">${pend(f.arrive, '--:--')}</div><div class="pl">${esc(f.to.code)}${f.arriveDate ? ' · ' + fmt(f.arriveDate, { day: 'numeric', month: 'short' }) : ''}</div></div>
    </div>
    <div class="grid2">
      ${field('Sale de', esc(f.from.name) + (f.fromTerminal ? ' · ' + esc(f.fromTerminal) : ''), true)}
      ${f.toTerminal ? field('Llega a', esc(f.to.name) + ' · ' + esc(f.toTerminal), true) : ''}
      ${f.cabin ? field('Clase', esc(f.cabin), true) : ''}
      ${f.bags ? field('Equipaje', esc(f.bags), true) : ''}
      ${field('Asientos', f.seats ? esc(f.seats) : '<span class="pending">sin elegir</span>')}
      ${f.price ? field('Precio', esc(f.price), true) : ''}
    </div>
    ${f.notes ? `<div class="note">${esc(f.notes)}</div>` : ''}
    ${linkNote(f)}
    <div class="actions">${linkBtns(f)}${mapBtn(f.from.name, f.from.address)}${editBtn(f.id)}</div>
  </div>`;
}

function trainCard(t) {
  return `<div class="card">
    <div class="kicker">🚆 Tren${t.trainNo ? ' · ' + esc(t.trainNo) : ''} ${statusBadge(t.status)}</div>
    ${t.company ? `<div class="meta">${esc(t.company)}</div>` : ''}
    <h3>${esc(t.label)}</h3>
    <div class="times">
      <div><div class="hh">${pend(t.depart, '--:--')}</div><div class="pl">Salida</div></div>
      <div class="arrow">→</div>
      <div class="end"><div class="hh">${pend(t.arrive, '--:--')}</div><div class="pl">Llegada</div></div>
    </div>
    <div class="grid2">
      ${field('Me lo tomo en', `${esc(t.from.name)}<div class="meta">${esc(t.from.address || '')}</div>`, true)}
      ${field('Bajo en', esc(t.to.name), true)}
      ${field('Reserva', code(t.ref))}
      ${field('Coche / asientos', t.coach || t.seats ? esc([t.coach && 'Coche ' + t.coach, t.seats].filter(Boolean).join(' · ')) : '<span class="pending">a cargar</span>')}
      ${t.price ? field('Precio', esc(t.price), true) : ''}
    </div>
    ${(t.legs || []).map((l, i) => `<div class="leg"><div class="kicker">Tramo ${i + 1} · ${esc(l.train)}</div>
      <div class="meta"><b>${esc(l.depart)}</b> ${esc(l.from)} → <b>${esc(l.arrive)}</b> ${esc(l.to)}</div>
      <div class="meta">${esc(l.cls)}${l.seats ? ' · ' + esc(l.seats) : ''}</div>
      <div class="meta">${l.codes.map(([n, c]) => `${esc(n)} ${code(c)}`).join(' &nbsp; ')}</div></div>`).join('')}
    ${t.notes ? `<div class="note">${esc(t.notes)}</div>` : ''}
    <div class="actions">${(t.files || []).map((f, i) => `<button class="btn primary" data-file="${esc(t.id)}:${i}">🎫 ${esc(f.label)}</button>`).join('')}${mapBtn(t.from.name, t.from.address)}${editBtn(t.id)}</div>
  </div>`;
}

function hotelCard(h, mode) {
  const k = mode === 'checkin' ? 'Check-in' : mode === 'checkout' ? 'Check-out' : `${esc(h.city)} · ${h.nights} noches`;
  const addr = h.address || h.addressHint;
  const short = mode === 'checkout';
  return `<div class="card">
    <div class="kicker">🏨 ${k}</div>
    <h3>${esc(h.name)}</h3>
    <div class="meta">${fmt(h.checkIn, { day: 'numeric', month: 'short' })} → ${fmt(h.checkOut, { day: 'numeric', month: 'short' })}${h.room ? ' · ' + esc(h.room) : ''}</div>
    <div class="grid2">
      ${short ? field('Check-out', esc(h.checkOutTime)) : field('Check-in', esc(h.checkInTime)) + field('Check-out', esc(h.checkOutTime))}
      ${short ? '' : field('Reserva', h.ref ? code(h.ref) : `<span class="pending">${h.via === 'Booking' ? 'ver app de Booking' : 'a cargar'}</span>`)}
      ${short ? '' : field('Precio', esc(h.price) + (h.payment ? `<div class="meta">${esc(h.payment)}</div>` : ''))}
      ${short ? '' : field('Reservado en', esc(h.via || ''))}
      ${short || !h.cancel ? '' : field('Cancelación', esc(h.cancel), true)}
      ${short ? '' : field('Dirección', h.address ? esc(h.address) : `<span class="pending">${esc(h.addressHint || 'a cargar')}</span>`, true)}
    </div>
    ${!short && h.notes ? `<div class="note">${esc(h.notes)}</div>` : ''}
    ${!short ? linkNote(h) : ''}
    <div class="actions">${short ? '' : linkBtns(h)}${mapBtn(h.name + ' ' + h.city, h.address)}${telBtn(h.phone)}${!short && h.email ? `<a class="btn" href="mailto:${esc(h.email)}">✉️ Mail</a>` : ''}${editBtn(h.id)}</div>
  </div>`;
}

function mealCard(r) {
  return `<div class="card">
    <div class="kicker">🍝 ${esc(r.meal)}${r.time ? ' ' + esc(r.time) : ''} · ${esc(r.city)} ${r.status ? statusBadge(r.status) : ''}${fxBadge(r)}</div>
    <h3>${esc(r.name)}</h3>
    <div class="meta">${esc(r.address)}</div>
    <p>${esc(r.why)}</p>
    <div class="grid2">
      ${r.order && r.order !== '—' ? field('Qué pedir', esc(r.order), true) : ''}
      ${r.time ? field('Hora', esc(r.time)) : ''}
      ${r.resRef ? field('Reserva', code(r.resRef)) : ''}
    </div>
    ${r.booking ? `<div class="note">${esc(r.booking)}</div>` : ''}
    <div class="actions">${r.links?.length ? linkBtns(r) : ''}${mapBtn(r.name, r.address)}${telBtn(r.phone)}${r.email ? `<a class="btn" href="mailto:${esc(r.email)}">✉️ Mail</a>` : ''}${editBtn(r.id)}${fxDel(r)}</div>
  </div>`;
}

function eventCard(e) {
  const ok = e.status === 'entradas compradas';
  return `<div class="card">
    <div class="kicker">🏉 ${esc(e.time)} · ${esc(e.place)} <span class="badge ${ok ? 'ok' : 'red'}">${esc(e.status)}</span></div>
    <h3>${esc(e.title)}</h3>
    <div class="grid2">
      ${field('Sector / asientos', e.sector || e.seats ? esc([e.sector, e.seats].filter(Boolean).join(' · ')) : '<span class="pending">a cargar</span>', true)}
      ${field('Entradas', e.tickets ? esc(e.tickets) : '<span class="pending">a cargar</span>', true)}
      ${e.price ? field('Precio', esc(e.price), true) : ''}
      ${field('Dirección', esc(e.address), true)}
    </div>
    ${e.notes ? `<div class="note">${esc(e.notes)}</div>` : ''}
    ${linkNote(e)}
    <div class="actions">${linkBtns(e)}${(e.files || []).map((f, i) => `<button class="btn primary" data-file="${esc(e.id)}:${i}">🎟️ ${esc(f.label)}</button>`).join('')}${mapBtn(e.place + ' Roma', e.address)}${editBtn(e.id)}</div>
  </div>`;
}

function activityCard(a, home, where) {
  return `<div class="card${home && !effDay(a, home) ? ' off' : ''}">
    <div class="kicker">${(S.trip.planCats?.[a.cat] || ['📌'])[0]} ${a.kind === 'local' ? 'Fuera de lo turístico' : (a.optional ? 'Opcional' : (S.trip.planCats?.[a.cat] || ['', 'Plan'])[1])}${a.when ? ' · ' + esc(a.when) : ''} ${a.status ? statusBadge(a.status) : ''} ${a.booking && !a.status ? `<span class="badge${a.done ? ' ok' : ''}">${esc(a.done || a.booking)}</span>` : ''}${fxBadge(a)}</div>
    <h3>${esc(a.title)}</h3>
    ${a.detail ? `<div class="meta">${esc(a.detail)}</div>` : ''}
    ${(a.links && a.links.length) || a.by ? `<div class="actions">${linkBtns(a)}${fxDel(a)}</div>` : ''}
    ${home ? schedCTA(a, home, where) : ''}
  </div>`;
}

function placeCard(p, compact) {
  const [ic, cat] = S.trip.placeCats[p.cat] || ['📍', p.cat];
  if (compact) return `<a class="mini" href="${maps(p.name + ', ' + p.address)}" target="_blank" rel="noopener"><span>${ic}</span><span><b>${esc(p.name)}</b><small>${esc(cat)}${p.tip ? ' · ' + esc(p.tip) : ''}</small></span></a>`;
  return `<div class="card">
    <div class="kicker">${ic} ${esc(cat)}${p.day ? ` <span class="badge ok">${dow(p.day)} ${dayNum(p.day)}</span>` : ''}${fxBadge(p)}</div>
    <h3>${esc(p.name)}</h3>
    ${p.address ? `<div class="meta">${esc(p.address)}</div>` : ''}
    <p>${esc(p.why)}</p>
    ${p.tip ? `<div class="note">💡 ${esc(p.tip)}</div>` : ''}
    <div class="actions">${p.links?.length ? linkBtns(p) : ''}${mapBtn(p.name, p.address)}${editBtn(p.id)}${fxDel(p)}</div>
  </div>`;
}

function cardOf(it) {
  if (it.type === 'flight' || it.type === 'arrival') return flightCard(byId('flights', it.ref), it.type);
  if (it.type === 'train') return trainCard(byId('trains', it.ref));
  if (it.type === 'checkin' || it.type === 'checkout') return hotelCard(byId('hotels', it.ref), it.type);
  if (it.type === 'meal') return mealCard(byId('restaurants', it.ref));
  if (it.type === 'event') return eventCard(byId('events', it.ref));
  return activityCard(it);
}
function itemHTML(it) {
  const icons = { flight: '✈️', arrival: '🛬', train: '🚆', checkin: '🔑', checkout: '🧳', meal: '🍝', event: '🏉', activity: '📌' };
  let body = '';
  if (it.type === 'flight' || it.type === 'arrival') body = flightCard(byId('flights', it.ref), it.type);
  else if (it.type === 'train') body = trainCard(byId('trains', it.ref));
  else if (it.type === 'checkin' || it.type === 'checkout') body = hotelCard(byId('hotels', it.ref), it.type);
  else if (it.type === 'meal') body = mealCard(byId('restaurants', it.ref));
  else if (it.type === 'event') body = eventCard(byId('events', it.ref));
  else body = activityCard(it, it.__home || S.day, 'hoy');
  return `<div class="tl t-${it.type}"><div style="position:relative"><span class="node">${icons[it.type] || '•'}</span>${body}</div></div>`;
}

/* ---------- vistas ---------- */
/* ---------- Hoy: línea de tiempo resumida ---------- */
const hm = (v) => { const m = String(v || '').match(/(\d{1,2})[:.](\d{2})/); return m ? m[1].padStart(2, '0') + ':' + m[2] : null; };
const itemKey = (it) => it.id || `${it.type}:${it.ref}`;
const customs = () => Object.entries(sched()).filter(([k, v]) => k.startsWith('c:') && v).map(([k, v]) => ({ ...JSON.parse(v), id: k, type: 'custom' }));
const slot = (t) => (t < '12:00' ? 'Mañana' : t < '19:00' ? 'Tarde' : 'Noche');

// Resumen de una línea por ítem: hora, ícono, título, detalle corto, y a qué sección lleva.
function rowOf(it, date) {
  const r = { it, key: itemKey(it), date };
  if (it.type === 'flight' || it.type === 'arrival') {
    const f = byId('flights', it.ref), arr = it.type === 'arrival';
    Object.assign(r, { ic: arr ? '🛬' : '✈️', time: arr ? f.arrive : f.depart, title: arr ? `Llegada a ${f.to.code}` : `Vuelo ${f.flightNo || ''} ${f.from.code} → ${f.to.code}`, sub: arr ? [f.toTerminal, f.flightNo].filter(Boolean).join(' · ') : [f.fromTerminal, 'llega ' + f.arrive].filter(Boolean).join(' · '), tab: 'traslados', badge: f.seats ? '' : 'asientos sin elegir' });
  } else if (it.type === 'train') {
    const t = byId('trains', it.ref);
    Object.assign(r, { ic: '🚆', time: t.depart, title: t.label, sub: [t.trainNo, t.arrive && 'llega ' + t.arrive, t.coach && 'coche ' + t.coach, t.seats].filter(Boolean).join(' · '), tab: 'traslados', badge: /sin comprar/.test(t.status || '') ? 'sin comprar' : '' });
  } else if (it.type === 'checkin' || it.type === 'checkout') {
    const h = byId('hotels', it.ref), inn = it.type === 'checkin';
    Object.assign(r, { ic: inn ? '🔑' : '🧳', time: hm(inn ? h.checkInTime : h.checkOutTime), title: `${inn ? 'Check-in' : 'Check-out'} · ${h.name}`, sub: inn ? h.address : '', tab: 'hoteles' });
    if (!inn && !r.time) r.time = '08:00';
  } else if (it.type === 'meal') {
    const m = byId('restaurants', it.ref), lunch = /almuerzo|mediod|cicchetti/i.test(m.meal || '');
    Object.assign(r, { ic: '🍝', time: m.time, approx: !m.time, title: m.name, sub: m.meal, tab: 'comidas', badge: m.status === 'a reservar' ? 'a reservar' : '' });
    if (!r.time) r.time = /cicchetti/i.test(m.meal || '') ? '12:00' : lunch ? '13:30' : '20:30';
  } else if (it.type === 'event') {
    const e = byId('events', it.ref);
    Object.assign(r, { ic: '🏉', time: hm(e.time), title: e.title, sub: e.place, tab: 'planes', badge: /sin comprar/.test(e.status || '') ? 'sin comprar' : '' });
  } else if (it.type === 'custom') {
    Object.assign(r, { ic: '📝', time: it.time, title: it.title, sub: 'Agregado por vos' });
  } else {
    Object.assign(r, { ic: (S.trip.planCats?.[it.cat] || ['📌'])[0], time: hm(it.time) || hm(it.when), title: it.title, sub: it.when && !hm(it.when) ? it.when : '', tab: 'planes', badge: it.booking && !it.done && !/opcional/i.test(it.booking) ? (it.status || 'reservar') : '' });
  }
  const own = sched()['t:' + date + ':' + r.key];
  if (own) { r.time = own; r.approx = false; }
  return r;
}

// Los ítems del día en orden de horario. Los que no tienen hora quedan donde estaban en el plan.
function dayRows(d) {
  const S_ = sched();
  const shown = d.items.filter((i) => i.type !== 'activity' || effDay(i, d.date) === d.date);
  const moved = allActs().filter(({ a, home }) => home !== d.date && effDay(a, home) === d.date).map(({ a }) => a);
  const custom = customs().filter((c) => c.date === d.date);
  let prev = '08:00';
  const rows = [...shown, ...moved, ...custom].map((it, n) => {
    const r = rowOf(it, d.date);
    r.sort = (r.time || prev) + String(n).padStart(3, '0'); if (r.time) prev = r.time;
    r.hidden = it.type !== 'activity' && it.type !== 'custom' && S_['h:' + d.date + ':' + r.key];
    return r;
  });
  return rows.sort((a, b) => a.sort.localeCompare(b.sort));
}

function rowHTML(r) {
  const t = r.time ? `<b${r.approx ? ' class="ap"' : ''}>${r.approx ? '~' : ''}${esc(r.time)}</b>` : `<small>${slot(r.sort.slice(0, 5))}</small>`;
  return `<button class="tlr t-${r.it.type}" data-open="${esc(r.key)}"><span class="tt">${t}</span><span class="dot">${r.ic}</span>
    <span class="tx"><b>${esc(r.title)}</b>${r.sub ? `<small>${esc(r.sub)}</small>` : ''}${r.badge ? ` <span class="badge">${esc(r.badge)}</span>` : ''}${r.it.by ? ' <span class="badge fx">💡 Félix</span>' : ''}</span><span class="go">›</span></button>`;
}

function viewHoy() {
  const t = S.trip, today = todayRome();
  const before = today < t.start, after = today > t.end;
  if (!S.day) S.day = t.days.find((d) => d.date === today) ? today : t.days[0].date;
  const idx = t.days.findIndex((d) => d.date === S.day);
  const d = t.days[idx];
  const daysLeft = Math.round((D(t.start) - D(today)) / 864e5);
  const sleep = t.hotels.find((h) => h.checkIn <= d.date && d.date < h.checkOut);
  const rows = dayRows(d), vis = rows.filter((r) => !r.hidden), hid = rows.filter((r) => r.hidden);
  const ps = (t.places || []).filter((p) => p.day === d.date);
  return `${before ? `<div class="countdown">Faltan <b>${daysLeft} días</b> · sale el ${longDate(t.start)}</div>` : ''}
    <div class="chips" id="chips">${t.days.map((x) => `<button class="chip${x.date === S.day ? ' on' : ''}${x.date === today ? ' today' : ''}" data-day="${x.date}"><div class="d">${dow(x.date)}</div><div class="n">${dayNum(x.date)}</div><div class="c">${esc(x.city)}</div></button>`).join('')}</div>
    <div class="dayhead"><h2>${esc(d.title)}</h2></div>
    <div class="meta" style="margin:-8px 0 12px">Día ${idx + 1} de ${t.days.length} · ${longDate(d.date)}${sleep ? ` · 🛏️ ${esc(sleep.name)}` : ''}</div>
    <div class="timeline">${vis.map(rowHTML).join('') || '<p class="empty">Nada en el cronograma de este día.</p>'}</div>
    <div class="tlfoot"><button class="btn primary" data-addto="${d.date}">➕ Agregar al día</button>
    ${hid.length ? `<button class="btn ghost" data-showhid>Quitados (${hid.length})</button>` : ''}</div>
    ${hid.length && S.showHid ? `<div class="card minis">${hid.map((r) => `<div class="mini"><span>${r.ic}</span><span><b>${esc(r.title)}</b><small>${esc(r.time || '')}</small></span><button class="btn add" data-unhide="${esc(r.key)}">Volver</button></div>`).join('')}</div>` : ''}
    ${ps.length ? `<div class="group">Para pasar hoy</div><div class="card minis">${ps.map((p) => placeCard(p, true)).join('')}</div>` : ''}`;
}

// Detalle de un ítem: la tarjeta completa, más cambiar la hora o quitarlo del día.
function openItem(key) {
  const d = S.trip.days.find((x) => x.date === S.day);
  const r = dayRows(d).find((x) => x.key === key);
  if (!r) return;
  const it = r.it;
  const card = it.type === 'custom' ? '' : it.type === 'activity' ? activityCard(it) : cardOf(it);
  const bd = document.createElement('div'); bd.className = 'backdrop';
  bd.innerHTML = `<div class="sheet"><div class="chathead"><h3>${r.ic} ${esc(r.title)}</h3><button class="btn ghost" data-x>Cerrar</button></div>
    <div class="sheetrow"><label>Hora <input type="time" value="${esc(r.time || '')}" data-time></label>
    <button class="btn ghost" data-rm>🗑️ Quitar del día</button></div>
    ${r.tab ? `<button class="btn" data-x data-tab="${r.tab}">Ver en ${({ traslados: 'Traslados', hoteles: 'Hoteles', comidas: 'Comidas', planes: 'Planes' })[r.tab]} ›</button>` : ''}
    <div class="sheetcard">${card}</div></div>`;
  document.body.appendChild(bd);
  bd.addEventListener('click', async (e) => {
    if (e.target === bd || e.target.closest('[data-x]')) { bd.remove(); return; }
    if (e.target.closest('[data-rm]')) {
      if (it.type === 'activity') await setSched(it.id, '');
      else if (it.type === 'custom') await setSched(it.id, '');
      else await setSched('h:' + d.date + ':' + key, '1');
      bd.remove(); toast('Quitado del día'); render();
    }
  });
  bd.querySelector('[data-time]').addEventListener('change', async (e) => {
    const v = e.target.value;
    if (it.type === 'custom') await setSched(it.id, JSON.stringify({ date: it.date, time: v, title: it.title }));
    else await setSched('t:' + d.date + ':' + key, v);
    toast(v ? 'Hora: ' + v : 'Hora borrada'); render();
  });
}

// Agregar: planes guardados (primero los de este día y su ciudad) o algo propio con hora.
function openAdd(date) {
  const d = S.trip.days.find((x) => x.date === date);
  const avail = allActs().filter(({ a, home }) => effDay(a, home) !== date);
  const here = avail.filter(({ home }) => home === date), city = avail.filter(({ home }) => home !== date && S.trip.days.find((x) => x.date === home)?.city === d.city);
  const li = ({ a, home }) => `<div class="mini"><span>${(S.trip.planCats?.[a.cat] || ['📌'])[0]}</span><span><b>${esc(a.title)}</b><small>${effDay(a, home) ? 'Ahora el ' + dow(effDay(a, home)) + ' ' + dayNum(effDay(a, home)) : home === date ? 'Sugerido para este día' : 'Sugerido para el ' + dow(home) + ' ' + dayNum(home)}</small></span><button class="btn add" data-pick="${esc(a.id)}">➕</button></div>`;
  const bd = document.createElement('div'); bd.className = 'backdrop';
  bd.innerHTML = `<div class="sheet"><div class="chathead"><h3>Agregar al ${dow(date)} ${dayNum(date)}</h3><button class="btn ghost" data-x>Cerrar</button></div>
    <form class="own"><label>Algo propio</label><div class="sheetrow"><input name="time" type="time" aria-label="Hora"><input name="title" placeholder="Ej: Siesta, comprar SIM, llamar a casa" required></div><button class="btn primary">Agregar</button></form>
    ${here.length ? `<div class="group">Para este día</div><div class="card minis">${here.map(li).join('')}</div>` : ''}
    ${city.length ? `<div class="group">Otros planes en ${esc(d.city)}</div><div class="card minis">${city.map(li).join('')}</div>` : ''}</div>`;
  document.body.appendChild(bd);
  bd.addEventListener('click', async (e) => {
    if (e.target === bd || e.target.closest('[data-x]')) { bd.remove(); return; }
    const b = e.target.closest('[data-pick]');
    if (b) { await setSched(b.dataset.pick, date); bd.remove(); toast('Agregado'); render(); }
  });
  bd.querySelector('form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target, id = 'c:' + Date.now().toString(36);
    await setSched(id, JSON.stringify({ date, time: f.time.value, title: f.title.value.trim() }));
    bd.remove(); toast('Agregado'); render();
  });
}

function viewTraslados() {
  const t = S.trip;
  const all = [
    ...t.flights.map((f) => ({ date: f.date, html: flightCard(f) })),
    ...t.trains.map((x) => ({ date: x.date, html: trainCard(x) })),
  ].sort((a, b) => a.date.localeCompare(b.date));
  let last = '';
  return `<h1 class="section">Traslados</h1><p class="lead">Vuelos y trenes, con la estación de donde sale cada uno.</p>
    ${all.map((x) => { const g = x.date !== last ? `<div class="group">${longDate(x.date)}</div>` : ''; last = x.date; return g + x.html; }).join('')}`;
}

function viewHoteles() {
  const t = S.trip;
  const total = t.hotels.reduce((s, h) => s + h.nights, 0);
  return `<h1 class="section">Hoteles</h1><p class="lead">${t.hotels.length} hoteles · ${total} noches. Tocá un código para copiarlo.</p>
    ${t.hotels.map((h) => hotelCard(h)).join('')}`;
}

function viewComidas() {
  const t = S.trip;
  const byCity = {};
  const planned = t.restaurants.filter((r) => r.date), alts = t.restaurants.filter((r) => !r.date);
  planned.sort((a, b) => a.date.localeCompare(b.date)).forEach((r) => (byCity[r.city] ||= []).push(r));
  return `<h1 class="section">Comidas</h1><p class="lead">Dónde comemos en cada ciudad.</p>
    ${Object.entries(byCity).map(([c, rs]) => `<div class="group">${esc(c)}</div>` + rs.map((r) => `<div class="meta" style="margin:0 0 6px">${longDate(r.date)}</div>${mealCard(r)}`).join('')).join('')}
    ${alts.length ? `<div class="group">Alternativas y plan B</div>${alts.map((r) => mealCard(r)).join('')}` : ''}`;
}

function viewLocales() {
  const t = S.trip, cities = [...new Set(t.places.map((p) => p.city))];
  if (!S.city) { const d = t.days.find((x) => x.date === todayRome()); S.city = d && cities.includes(d.city) ? d.city : cities[0]; }
  const list = t.places.filter((p) => p.city === S.city);
  return `<h1 class="section">Locales</h1><p class="lead">Mercados, fiambrerías, helado, café, vino y regalos. Los horarios son aproximados: confirmalos en el mapa antes de ir.</p>
    <div class="seg">${cities.map((c) => `<button data-city="${esc(c)}" class="${c === S.city ? 'on' : ''}">${esc(c)}</button>`).join('')}</div>
    ${Object.keys(t.placeCats).map((k) => { const ps = list.filter((p) => p.cat === k); return ps.length ? `<div class="group">${t.placeCats[k][0]} ${esc(t.placeCats[k][1])}</div>${ps.map((p) => placeCard(p)).join('')}` : ''; }).join('')}`;
}

function viewPlanes() {
  const t = S.trip, cats = t.planCats || {};
  const cityOf = (date) => (t.days.find((d) => d.date === date) || {}).city;
  const pc = S.pCity || '', pk = S.pCat || '';
  const okCity = (date) => !pc || cityOf(date) === pc;
  const okAct = (a, home) => okCity(home) && (!pk || a.cat === pk);
  const pend = [];
  allActs().forEach(({ a, home }) => {
    const eff = effDay(a, home);
    if (eff && a.booking && !a.done && !/opcional/i.test(a.booking) && okAct(a, home)) pend.push([eff, '🎟️', a.title, a.booking]);
  });
  if (!pk) {
    t.restaurants.filter((r) => r.date && r.status === 'a reservar' && okCity(r.date)).forEach((r) => pend.push([r.date, '🍝', r.name, r.meal]));
    t.trains.filter((x) => x.status === 'sin comprar' && okCity(x.date)).forEach((x) => pend.push([x.date, '🚆', x.label, x.trainNo || 'tren']));
  }
  pend.sort((a, b) => a[0].localeCompare(b[0]));
  const cities = [...new Set(t.days.filter((d) => t.hotels.some((h) => h.city === d.city)).map((d) => d.city))];
  const nActs = allActs().filter(({ a, home }) => okAct(a, home)).length;
  const events = t.events.filter((e) => okCity(e.date) && (!pk || e.cat === pk));
  const filtered = pc || pk;
  const b = t.budget;
  return `<h1 class="section">Planes</h1><p class="lead">Todos los planes, con sus links para reservar o comprar. Tocá <b>Agregar a Hoy</b> para sumarlo al cronograma del día, o elegí otro día.</p>
    <div class="filters">
      <div class="seg">${[['', 'Todas'], ...cities.map((c) => [c, c])].map(([v, l]) => `<button data-pcity="${esc(v)}" class="${v === pc ? 'on' : ''}">${esc(l)}</button>`).join('')}</div>
      <div class="seg">${[['', 'Todo'], ...Object.entries(cats).map(([k, [ic, l]]) => [k, ic + ' ' + l])].map(([v, l]) => `<button data-pcat="${esc(v)}" class="${v === pk ? 'on' : ''}">${esc(l)}</button>`).join('')}</div>
      <div class="meta">${nActs + events.length} ${nActs + events.length === 1 ? "plan" : "planes"}${filtered ? ` · <a href="#" data-pclear>Sacar filtros</a>` : ''}</div>
    </div>
    ${pend.length ? `<div class="group">Falta reservar o comprar (${pend.length})</div>
    <div class="card minis">${pend.map(([d, ic, ti, sub]) => `<button class="mini" data-goto="${d}"><span>${ic}</span><span><b>${esc(ti)}</b><small>${dow(d)} ${dayNum(d)} · ${esc(sub)}</small></span><span class="go">›</span></button>`).join('')}</div>` : ''}
    ${events.length ? `<div class="group">Evento</div>${events.map(eventCard).join('')}` : ''}
    ${t.days.map((d) => {
      const acts = d.items.filter((i) => i.type === 'activity' && okAct(i, d.date));
      return acts.length ? `<div class="group">${dow(d.date)} ${dayNum(d.date)} · ${esc(d.city)}</div>${acts.map((a) => activityCard(a, d.date, 'planes')).join('')}` : '';
    }).join('')}
    ${!nActs && !events.length ? '<p class="empty">No hay planes con esos filtros.</p>' : ''}
    ${b && !filtered ? `<div class="group">Presupuesto (USD, 2 personas)</div><div class="card"><table class="budget">${b.rows.map(([c, v, n]) => `<tr${c === 'TOTAL' ? ' class="tot"' : ''}><td>${esc(c)}${n ? `<small>${esc(n)}</small>` : ''}</td><td>${esc(v)}</td></tr>`).join('')}</table><div class="note">Objetivo: ${esc(b.target)} · ${esc(b.rate)}</div></div>` : ''}`;
}

const TABS = [
  ['hoy', '📅', 'Hoy', viewHoy],
  ['traslados', '🚆', 'Traslados', viewTraslados],
  ['hoteles', '🏨', 'Hoteles', viewHoteles],
  ['comidas', '🍝', 'Comidas', viewComidas],
  ['planes', '📌', 'Planes', viewPlanes],
  ['locales', '🧺', 'Locales', viewLocales],
];

function render() {
  const tab = TABS.find((x) => x[0] === S.tab);
  const authBtn = `<button class="iconbtn" id="bell" aria-label="Avisos">🔔</button>` + (hasFirebase() ? (S.user ? `<button class="iconbtn" id="out">Salir</button>` : `<button class="iconbtn" id="in">Editar</button>`) : '');
  $app.innerHTML = `
    <header class="top"><div class="wrap">
      <div class="brand"><span class="flag"><i></i><i></i><i></i></span>${esc(S.trip.title)}<small>${esc(S.trip.travelers)} · 25 feb – 9 mar</small></div>
      ${authBtn}
    </div></header>
    <main class="wrap">${tab[3]()}
      <div class="foot">Actualizado ${esc((S.blob.updatedAt || S.trip.updated || '').slice(0, 10))}${S.source === 'cache' ? ' · sin conexión, copia guardada' : ''}${S.user ? ' · editando como ' + esc(S.user.displayName || S.user.email || '') : ''}<br><a href="#" id="lock">Bloquear en este celular</a></div>
    </main>
    <button id="chatbtn" aria-label="Chat de sugerencias">💬</button>
    <nav class="tabs"><div class="wrap">${TABS.map(([id, i, l]) => `<button data-tab="${id}" class="${id === S.tab ? 'on' : ''}"><span class="i">${i}</span>${l}</button>`).join('')}</div></nav>`;
  document.querySelectorAll('.filters .seg button.on').forEach((b) => { b.parentElement.scrollLeft = b.offsetLeft - b.parentElement.offsetLeft - 16; });
  const on = document.querySelector('.chip.on');
  if (on) on.scrollIntoView({ inline: 'center', block: 'nearest' });
  queuePushSync();
}

/* ---------- edición ---------- */
const FORMS = {
  flights: [['flightNo', 'Nº de vuelo'], ['seats', 'Asientos'], ['fromTerminal', 'Terminal de salida'], ['toTerminal', 'Terminal de llegada'], ['depart', 'Sale (hora local)', 'time'], ['arrive', 'Llega (hora local)', 'time'], ['ref', 'Reserva'], ['notes', 'Notas', 'area']],
  trains: [['status', 'Estado (sin comprar / comprado)'], ['price', 'Precio'], ['depart', 'Sale', 'time'], ['arrive', 'Llega', 'time'], ['company', 'Compañía (Trenitalia / Italo)'], ['trainNo', 'Nº de tren'], ['ref', 'Código de reserva'], ['coach', 'Coche'], ['seats', 'Asientos'], ['from.name', 'Estación de salida'], ['from.address', 'Dirección de la estación'], ['notes', 'Notas', 'area']],
  hotels: [['ref', 'Nº de reserva'], ['cancel', 'Cancelación'], ['checkInTime', 'Check-in'], ['checkOutTime', 'Check-out'], ['address', 'Dirección'], ['phone', 'Teléfono'], ['room', 'Habitación'], ['notes', 'Notas', 'area']],
  restaurants: [['status', 'Estado (a reservar / reservado / sin reserva)'], ['date', 'Fecha', 'date'], ['time', 'Hora', 'time'], ['meal', 'Comida'], ['resRef', 'Código de reserva'], ['booking', 'Notas de reserva', 'area']],
  places: [['name', 'Nombre'], ['address', 'Dirección'], ['day', 'Día sugerido', 'date'], ['why', 'Por qué ir', 'area'], ['tip', 'Dato', 'area']],
  events: [['status', 'Estado (entradas sin comprar / entradas compradas)'], ['time', 'Hora', 'time'], ['tickets', 'Entradas (dónde están / código)'], ['sector', 'Sector'], ['seats', 'Asientos'], ['price', 'Precio'], ['notes', 'Notas', 'area']],
};
const getP = (o, p) => p.split('.').reduce((a, k) => a?.[k], o);
const setP = (o, p, v) => { const ks = p.split('.'); const last = ks.pop(); ks.reduce((a, k) => (a[k] ||= {}), o)[last] = v; };

function openEdit(id) {
  const [list, obj] = find(id);
  if (!obj) return;
  const title = obj.name || obj.label || obj.title;
  const bd = document.createElement('div'); bd.className = 'backdrop';
  bd.innerHTML = `<form class="sheet"><h3>${esc(title)}</h3>
    ${FORMS[list].map(([p, l, t]) => `<label>${esc(l)}</label>${t === 'area' ? `<textarea name="${p}" rows="3">${esc(getP(obj, p))}</textarea>` : `<input name="${p}" type="${t || 'text'}" value="${esc(getP(obj, p))}">`}`).join('')}
    <div class="actions"><button type="button" class="btn" data-x>Cancelar</button><button class="btn primary">Guardar</button></div></form>`;
  document.body.appendChild(bd);
  bd.addEventListener('click', (e) => { if (e.target === bd || e.target.hasAttribute('data-x')) bd.remove(); });
  bd.querySelector('form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    for (const [p, v] of fd.entries()) setP(obj, p, String(v).trim() || null);
    try {
      const blob = await encryptWithKey(S.key, S.blob.salt, S.trip);
      S.blob = await saveBlob(blob, whoName());
      bd.remove(); toast('Guardado'); render();
    } catch (err) { console.error(err); toast('No se pudo guardar: ' + (err.code || err.message)); }
  });
}

/* ---------- archivos cifrados (entradas) ---------- */
async function openFile(btn) {
  const [id, i] = btn.dataset.file.split(':');
  const f = find(id)[1].files[+i];
  const label = btn.textContent;
  btn.textContent = 'Abriendo…';
  try {
    const r = await fetch(f.file);
    if (!r.ok) throw new Error('no se pudo bajar');
    const bytes = await decryptBytesWithKey(S.key, await r.arrayBuffer());
    const url = URL.createObjectURL(new Blob([bytes], { type: f.type }));
    const a = document.createElement('a');
    a.href = url; a.target = '_blank'; a.rel = 'noopener';
    if (navigator.standalone || matchMedia('(display-mode: standalone)').matches) a.download = f.name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  } catch (err) { toast('No se pudo abrir: ' + err.message); }
  btn.textContent = label;
}

/* ---------- chat ---------- */
const CHAT = 'italia27.chat';
const chatLog = () => JSON.parse(localStorage.getItem(CHAT) || '[]');
const saveLog = (l) => localStorage.setItem(CHAT, JSON.stringify(l.slice(-30)));

function addedHTML(list) {
  return list.map((x) => {
    const go = x.date ? `data-goto="${x.date}"` : x.tipo === 'local' ? `data-gocity="${esc(x.city)}"` : 'data-tab="comidas"';
    const where = x.tipo === 'local' ? `Locales · ${esc(x.city)}` : x.date ? `${x.tipo === 'plan' && !x.scheduled ? 'Sugerencia del ' : ''}${dow(x.date)} ${dayNum(x.date)}` : 'Comidas · plan B';
    return `<button class="added" ${go} data-close><b>✓ ${esc(x.name)}</b><small>${where} ›</small></button>`;
  }).join('');
}
function chatMsgs() {
  const log = chatLog();
  if (!log.length) return `<div class="bubble a">¡Hola Félix! Contame qué te gustaría hacer o conocer en Italia (un lugar, una comida, un partido…) y lo agrego a la app.</div>`;
  return log.map((m) => `<div class="bubble ${m.role === 'user' ? 'u' : 'a'}">${esc(m.content)}${m.added?.length ? `<div class="addlist">${addedHTML(m.added)}</div>` : ''}</div>`).join('');
}
function openChat() {
  const bd = document.createElement('div'); bd.className = 'backdrop'; bd.id = 'chat';
  bd.innerHTML = `<div class="sheet chat"><div class="chathead"><h3>💬 Sugerencias de Félix</h3><button class="btn ghost" data-x>Cerrar</button></div>
    <div class="msgs">${CHAT_URL ? chatMsgs() : '<div class="bubble a">El chat todavía no está conectado: falta que Fede publique el proxy (ver worker/README.md en el repo).</div>'}</div>
    ${CHAT_URL ? `<form class="ask"><input name="q" autocomplete="off" placeholder="Ej: quiero ver un partido de la Roma" maxlength="1500"><button class="btn primary">Enviar</button></form>
    <div class="meta">Lo que sugieras se agrega directo, marcado “Sugerido por Félix”.${hasFirebase() ? '' : ' Por ahora queda solo en este celular.'} <a href="#" data-clearchat>Borrar charla</a></div>` : ''}</div>`;
  document.body.appendChild(bd);
  const box = bd.querySelector('.msgs'); box.scrollTop = box.scrollHeight;
  bd.addEventListener('click', (e) => {
    if (e.target === bd || e.target.closest('[data-x],[data-close]')) bd.remove();
    if (e.target.closest('[data-clearchat]')) { e.preventDefault(); saveLog([]); box.innerHTML = chatMsgs(); }
  });
  bd.querySelector('form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const q = e.target.q.value.trim(); if (!q) return;
    const btn = e.target.querySelector('button'); e.target.q.value = ''; btn.disabled = true;
    const log = [...chatLog(), { role: 'user', content: q }]; saveLog(log);
    box.innerHTML = chatMsgs() + '<div class="bubble a typing">Pensando…</div>'; box.scrollTop = box.scrollHeight;
    try {
      const r = await fetch(CHAT_URL, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-app-token': await chatToken(await exportKey(S.key)) },
        body: JSON.stringify({ messages: log.map(({ role, content }) => ({ role, content })), context: tripContext() }),
      });
      const out = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(out.error || `error ${r.status}`);
      const added = await addSuggestions(out.suggestions || []);
      saveLog([...log, { role: 'assistant', content: out.reply || 'Listo.', added }]);
      if (added.length) render();
    } catch (err) {
      saveLog(log.slice(0, -1)); e.target.q.value = q;
      toast('No pude hablar con Claude: ' + err.message);
    }
    box.innerHTML = chatMsgs(); box.scrollTop = box.scrollHeight; btn.disabled = false;
  });
}


/* ---------- Avisos (notificaciones) ----------
   El celular arma la lista de avisos (hora + texto) y se la manda al Worker, que los envía a la hora justa. */
const PUSH = 'italia27.push', PUSHSIG = 'italia27.pushsig';
const AR = 'America/Argentina/Buenos_Aires', IT = 'Europe/Rome';
function tzOff(ms, tz) {
  const p = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date(ms));
  const g = (k) => +p.find((x) => x.type === k).value;
  return Date.UTC(g('year'), g('month') - 1, g('day'), g('hour'), g('minute'), g('second')) - ms;
}
function atUTC(date, time, tz = IT) {
  const [y, m, d] = date.split('-').map(Number), [h, mi] = time.split(':').map(Number);
  const naive = Date.UTC(y, m - 1, d, h, mi);
  return naive - tzOff(naive - tzOff(naive, tz), tz);
}
const localHour = (ms, tz) => new Date(ms + tzOff(ms, tz)).getUTCHours();
const isFromEZE = (r) => r.it.type === 'flight' && byId('flights', r.it.ref)?.from?.code === 'EZE';

function reminders() {
  const out = [], now = Date.now(), days = S.trip.days;
  const add = (at, title, body, tag) => { if (at > now) out.push({ at, title, body, tag }); };
  const rowsOf = days.map((d) => dayRows(d).filter((r) => !r.hidden));
  days.forEach((d, i) => {
    const rows = rowsOf[i];
    if (!rows.length) return;
    const tz = rows.some(isFromEZE) ? AR : IT;
    // Resumen del día: a las 8; si arrancan antes de las 9:30, la noche anterior a las 21
    // (salvo que la noche anterior estén volando: ahí, 90 min antes de lo primero).
    const lines = rows.map((r) => `${r.time ? (r.approx ? '~' : '') + r.time + ' ' : ''}${r.title}`);
    const body = lines.slice(0, 6).join('\n') + (lines.length > 6 ? `\n+${lines.length - 6} más` : '');
    const first = rows.find((r) => r.time && !r.approx && !['checkin', 'checkout', 'arrival'].includes(r.it.type))?.time;
    if (first && first < '09:30' && i > 0) {
      if (rowsOf[i - 1].some(isFromEZE)) add(atUTC(d.date, first, tz) - 90 * 60000, `☀️ Hoy · ${d.title}`, body, 'dia-' + d.date);
      else add(atUTC(days[i - 1].date, '21:00', IT), `🌙 Mañana · ${d.title}`, body, 'dia-' + d.date);
    } else add(atUTC(d.date, '08:00', tz), `☀️ Hoy · ${d.title}`, body, 'dia-' + d.date);
    rows.forEach((r) => {
      const t = r.it.type;
      if (!r.time || r.approx) return;
      if (t === 'train' || t === 'flight') {
        const x = t === 'train' ? byId('trains', r.it.ref) : byId('flights', r.it.ref);
        const rtz = isFromEZE(r) ? AR : IT, at = atUTC(d.date, r.time, rtz);
        const txt = [`Sale ${r.time}${x.from?.name ? ' de ' + x.from.name : ''}`, r.sub].filter(Boolean).join('\n');
        (t === 'flight' ? [180, 60] : [120, 30]).forEach((min, k) => {
          const w = at - min * 60000;
          if (k === 0 && localHour(w, rtz) < 6) return; // no despertar a nadie por el primer aviso
          add(w, `${r.ic} En ${min >= 60 ? min / 60 + ' h' : min + ' min'}: ${r.title}`, txt, `${r.key}-${min}`);
        });
      } else if (['meal', 'event', 'activity', 'custom'].includes(t)) {
        const min = t === 'event' ? 120 : 60;
        add(atUTC(d.date, r.time, tz) - min * 60000, `${r.ic} En ${min / 60} h: ${r.title}`, [r.time, r.sub].filter(Boolean).join(' · '), `${r.key}-${min}`);
      }
    });
  });
  return out.sort((a, b) => a.at - b.at);
}

const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent);
const isStandalone = () => navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
const pushOK = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const pushOn = () => pushOK() && localStorage.getItem(PUSH) === '1' && Notification.permission === 'granted';
const b64u = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4)), (c) => c.charCodeAt(0));
async function pushCall(body) {
  const r = await fetch(CHAT_URL + '/push', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-app-token': await chatToken(await exportKey(S.key)) },
    body: JSON.stringify(body),
  });
  const out = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(out.error || `error ${r.status}`);
  return out;
}
async function pushSub() { return (await navigator.serviceWorker.ready).pushManager.getSubscription(); }
async function syncPush(force) {
  if (!CHAT_URL || !pushOn()) return;
  const sub = await pushSub(); if (!sub) return;
  const rem = reminders();
  const sig = b64(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify([sub.endpoint, rem]))));
  if (!force && localStorage.getItem(PUSHSIG) === sig) return;
  await pushCall({ sub: sub.toJSON(), rem });
  localStorage.setItem(PUSHSIG, sig);
}
let pushTimer;
const queuePushSync = () => { clearTimeout(pushTimer); pushTimer = setTimeout(() => syncPush().catch(() => {}), 2000); };

async function enablePush() {
  if (Notification.permission !== 'granted' && (await Notification.requestPermission()) !== 'granted') throw new Error('No diste permiso. Se cambia en Ajustes → Notificaciones.');
  const reg = await navigator.serviceWorker.ready;
  const sub = (await reg.pushManager.getSubscription()) || (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64u(VAPID_PUBLIC) }));
  localStorage.setItem(PUSH, '1');
  await syncPush(true);
  await pushCall({ sub: sub.toJSON(), test: true });
}
async function disablePush() {
  const sub = await pushSub().catch(() => null);
  if (sub) { await pushCall({ sub: sub.toJSON(), off: true }).catch(() => {}); await sub.unsubscribe().catch(() => {}); }
  localStorage.removeItem(PUSH); localStorage.removeItem(PUSHSIG);
}

const whenFmt = new Intl.DateTimeFormat('es-AR', { weekday: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
function openNotif() {
  const bd = document.createElement('div'); bd.className = 'backdrop';
  const draw = () => {
    const on = pushOn(), next = reminders().slice(0, 5);
    let main;
    if (!CHAT_URL) main = '<p>Los avisos necesitan el proxy del chat conectado.</p>';
    else if (isIOS() && !isStandalone()) main = `<p>En el iPhone, los avisos solo andan si la app está en la pantalla de inicio:</p>
      <ol><li>Tocá <b>Compartir</b> (el cuadrado con la flecha).</li><li>Elegí <b>Agregar a inicio</b>.</li><li>Abrí la app desde el ícono nuevo (te pide la clave una vez) y tocá 🔔 de nuevo.</li></ol>`;
    else if (!pushOK()) main = '<p>Este navegador no permite avisos.</p>';
    else if (on) main = `<p>✅ Avisos activados en este celular.</p><div class="actions"><button class="btn" data-ntest>Mandar uno de prueba</button><button class="btn ghost" data-noff>Desactivar</button></div>`;
    else main = `<p>Te avisa antes de cada tren (2 h y 30 min) y vuelo (3 h y 1 h), 1 h antes de las reservas con horario (2 h antes del rugby) y te manda el resumen del día a las 8 (la noche anterior si arrancan temprano).</p>
      <div class="actions"><button class="btn primary" data-non>Activar avisos</button></div>`;
    bd.innerHTML = `<div class="sheet"><div class="chathead"><h3>🔔 Avisos</h3><button class="btn ghost" data-x>Cerrar</button></div>${main}
      ${next.length ? `<p class="meta">Próximos:</p><ul class="nlist">${next.map((r) => `<li><b>${esc(whenFmt.format(new Date(r.at)))}</b> ${esc(r.title)}</li>`).join('')}</ul>` : ''}
      <p class="meta">Cada celular se activa por separado. Se actualizan solos cuando cambia el plan.</p></div>`;
  };
  draw(); document.body.appendChild(bd);
  bd.addEventListener('click', async (e) => {
    if (e.target === bd || e.target.closest('[data-x]')) { bd.remove(); return; }
    const b = e.target.closest('[data-non],[data-noff],[data-ntest]'); if (!b) return;
    b.disabled = true;
    try {
      if (b.hasAttribute('data-non')) { await enablePush(); toast('Listo: te llegó uno de prueba'); }
      else if (b.hasAttribute('data-noff')) { await disablePush(); toast('Avisos desactivados'); }
      else { const sub = await pushSub(); await pushCall({ sub: sub.toJSON(), test: true }); toast('Enviado'); }
    } catch (err) { toast('No se pudo: ' + err.message); }
    draw();
  });
}

/* ---------- eventos ---------- */
document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-open],[data-addto],[data-showhid],[data-unhide],#chatbtn,#bell,[data-delsug],[data-gocity],[data-pcity],[data-pcat],[data-pclear],[data-goto],[data-sched],[data-unsched],[data-file],[data-tab],[data-day],[data-city],[data-copy],[data-edit],#in,#out,#lock');
  if (!el) return;
  if (el.id === 'chatbtn') { openChat(); return; }
  if (el.id === 'bell') { openNotif(); return; }
  if (el.dataset.open) { openItem(el.dataset.open); return; }
  if (el.dataset.addto) { openAdd(el.dataset.addto); return; }
  if (el.hasAttribute('data-showhid')) { S.showHid = !S.showHid; render(); return; }
  if (el.dataset.unhide) { await setSched('h:' + S.day + ':' + el.dataset.unhide, ''); render(); return; }
  if (el.dataset.delsug) { if (confirm('¿Quitar esta sugerencia de la app?')) { await delSuggestion(el.dataset.delsug); toast('Sugerencia quitada'); render(); } return; }
  if (el.dataset.gocity) { S.city = el.dataset.gocity; S.tab = 'locales'; render(); scrollTo(0, 0); return; }
  if (el.dataset.pcity !== undefined) { S.pCity = el.dataset.pcity; render(); }
  else if (el.dataset.pcat !== undefined) { S.pCat = el.dataset.pcat; render(); }
  else if (el.hasAttribute('data-pclear')) { e.preventDefault(); S.pCity = S.pCat = ''; render(); }
  else if (el.dataset.goto) { S.day = el.dataset.goto; S.tab = 'hoy'; render(); scrollTo(0, 0); }
  else if (el.dataset.sched) { await setSched(el.dataset.sched, el.dataset.to); S.day = el.dataset.to; toast(`Agregado al ${dow(el.dataset.to)} ${dayNum(el.dataset.to)} · está en Hoy`); render(); }
  else if (el.dataset.unsched) { await setSched(el.dataset.unsched, ''); toast('Quitado del cronograma'); render(); }
  else if (el.dataset.file) openFile(el);
  else if (el.dataset.tab) { S.tab = el.dataset.tab; render(); scrollTo(0, 0); }
  else if (el.dataset.city) { S.city = el.dataset.city; render(); }
  else if (el.dataset.day) { S.day = el.dataset.day; render(); }
  else if (el.dataset.copy) { e.preventDefault(); navigator.clipboard?.writeText(el.dataset.copy); el.classList.add('copied'); toast('Copiado'); }
  else if (el.dataset.edit) openEdit(el.dataset.edit);
  else if (el.id === 'in') { try { S.user = await signIn(); render(); if (S.user) toast('Listo: ya podés editar'); } catch (err) { toast('No se pudo entrar: ' + (err.code || err.message)); } }
  else if (el.id === 'out') { await signOut(); S.user = null; render(); }
  else if (el.id === 'lock') { e.preventDefault(); localStorage.removeItem(KEY); location.reload(); }
});

document.addEventListener('change', async (e) => {
  const el = e.target.closest('[data-move]');
  if (!el || !el.value) return;
  await setSched(el.dataset.move, el.value); S.day = el.value;
  toast(`En Hoy · ${dow(el.value)} ${dayNum(el.value)}`); render();
});

/* ---------- arranque ---------- */
function lockScreen(msg = '') {
  $app.innerHTML = `<div class="lock"><form class="box">
    <div style="font-size:44px">🇮🇹</div><h1>Italia 2027</h1><p>Escribí la clave del viaje. Queda guardada en este celular.</p>
    <input name="p" type="password" autocomplete="current-password" placeholder="Clave" autofocus>
    <button class="btn primary">Entrar</button><div class="err">${esc(msg)}</div></form></div>`;
  $app.querySelector('form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = e.target.querySelector('button'); btn.textContent = 'Abriendo…'; btn.disabled = true;
    try {
      const key = await deriveKey(e.target.p.value, S.blob.salt);
      S.trip = await decryptWithKey(key, S.blob);
      S.key = key; localStorage.setItem(KEY, await exportKey(key));
      start();
    } catch { lockScreen('Clave incorrecta.'); }
  });
}

async function start() {
  S.user = await currentUser().catch(() => null);
  await loadLocalSug();
  render();
}

(async function boot() {
  try {
    const { blob, source } = await loadBlob();
    S.blob = blob; S.source = source;
  } catch (e) { $app.innerHTML = `<div class="lock"><div class="box"><h1>Sin datos</h1><p>${esc(e.message)}</p></div></div>`; return; }
  const saved = localStorage.getItem(KEY);
  if (saved) {
    try { S.key = await importKey(saved); S.trip = await decryptWithKey(S.key, S.blob); return start(); }
    catch { localStorage.removeItem(KEY); }
  }
  lockScreen();
})();

if ('serviceWorker' in navigator) {
  // Cuando se instala una versión nueva de la app, recargar una vez para mostrarla.
  const had = !!navigator.serviceWorker.controller;
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (had && !reloaded) { reloaded = true; location.reload(); } });
  navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).then((r) => r.update()).catch(() => {});
}
