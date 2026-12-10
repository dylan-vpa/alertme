// Telegram: alertas y chat con el agente ciudadano de AlertMe (QVAC: Fabric o el modelo local).
//   TELEGRAM_BOT_TOKEN     token del bot (@BotFather)
//   TELEGRAM_CHATS_PRUEBA  ids de chat autorizados en modo prueba (separados por coma). En modo prueba el bot solo
//                          contesta y solo envía alertas a esos chats; a otro chat solo le dice su id al escribir /start.
// Recibe con long polling (getUpdates): no necesita URL pública ni túnel. El texto no se guarda.
import { configurarNotificaciones } from '../notificaciones/proveedores.js';
import { anotar, historial } from './conversaciones.js';

const API = 'https://api.telegram.org';
const TOKEN = /^\d{5,12}:[\w-]{30,}$/;

export function configuracionTelegram(env = process.env) {
  const token = env.TELEGRAM_BOT_TOKEN?.trim() ?? '';
  const chats = new Set((env.TELEGRAM_CHATS_PRUEBA ?? '').split(',').map((x) => x.trim()).filter((x) => /^-?\d{1,20}$/.test(x)));
  const modo = configurarNotificaciones(env).modo;
  return { activo: TOKEN.test(token), token, chats, modo };
}

const permitido = (c, chat) => c.modo === 'real' || c.chats.has(String(chat));

async function llamar(c, metodo, cuerpo, fetchImpl = globalThis.fetch, ms = 10_000) {
  const r = await fetchImpl(`${API}/bot${c.token}/${metodo}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo), signal: AbortSignal.timeout(ms),
  });
  const j = await r.json().catch(() => null);
  if (!j?.ok) throw new Error(`Telegram rechazó ${metodo} (HTTP ${r.status}).`);
  return j.result;
}

export const enviarTelegram = (c, chat, texto, fetchImpl) =>
  llamar(c, 'sendMessage', { chat_id: chat, text: String(texto).slice(0, 4000), disable_web_page_preview: true }, fetchImpl);

/** Alerta a los chats autorizados (en modo prueba). Devuelve cuántos la aceptaron. */
export async function alertaTelegram(texto, { env = process.env, fetchImpl } = {}) {
  const c = configuracionTelegram(env);
  if (!c.activo || c.modo !== 'prueba' || !c.chats.size) return 0;
  let n = 0;
  for (const chat of c.chats) {
    try { await enviarTelegram(c, chat, texto, fetchImpl); anotar(`tg:${chat}`, 'alerta', texto); n += 1; } catch (e) { console.error('[telegram]', e.message); }
  }
  return n;
}

/** Atiende un update de Telegram. Exportado para las pruebas. */
export async function atenderTelegram(u, { c, agente, fetchImpl }) {
  const m = u.message ?? u.edited_message;
  const chat = m?.chat?.id;
  const texto = String(m?.text ?? '').trim();
  if (!chat || m.chat.type !== 'private') return null;
  if (!permitido(c, chat)) {
    if (/^\/start\b/.test(texto)) await enviarTelegram(c, chat, `Hola. Este bot de AlertMe está en modo de prueba. Tu id de chat es ${chat}.`, fetchImpl);
    return null;
  }
  const clave = `tg:${chat}`;
  const turnos = historial(clave);
  const pregunta = texto.replace(/^\/start\b/, 'hola') || '(envió un archivo)';
  anotar(clave, 'ciudadano', pregunta);
  llamar(c, 'sendChatAction', { chat_id: chat, action: 'typing' }, fetchImpl).catch(() => {});
  let respuesta = null;
  try { respuesta = texto ? await agente?.({ texto: pregunta, canal: 'telegram', telefono: clave, turnos, ms: 25_000, conversar: true }) : null; } catch (e) {
    console.error('[telegram] El agente ciudadano no respondió:', e?.message);
  }
  respuesta ||= texto ? 'No pude responder en este momento. Si hay peligro, llama al 123.' : 'Por ahora solo leo mensajes de texto. Escríbeme tu pregunta.';
  await enviarTelegram(c, chat, respuesta, fetchImpl);
  anotar(clave, 'agente', respuesta);
  return respuesta;
}

/** Long polling en segundo plano. Devuelve una función para detenerlo. */
export function iniciarTelegram({ env = process.env, agente, fetchImpl = globalThis.fetch } = {}) {
  const c = configuracionTelegram(env);
  if (!c.activo) return () => {};
  let vivo = true, offset = 0, espera = 1000;
  console.log(`[telegram] bot activo (modo ${c.modo}${c.modo === 'prueba' ? `, ${c.chats.size} chat(s) autorizados` : ''})`);
  (async () => {
    await llamar(c, 'deleteWebhook', {}, fetchImpl).catch(() => {});
    while (vivo) {
      try {
        const updates = await llamar(c, 'getUpdates', { offset, timeout: 25, allowed_updates: ['message'] }, fetchImpl, 35_000);
        espera = 1000;
        for (const u of updates) {
          offset = u.update_id + 1;
          atenderTelegram(u, { c, agente, fetchImpl }).catch((e) => console.error('[telegram]', e.message));
        }
      } catch (e) {
        if (!vivo) break;
        console.error('[telegram] sin conexión, reintento:', e.message);
        await new Promise((r) => setTimeout(r, espera));
        espera = Math.min(espera * 2, 60_000);
      }
    }
  })();
  return () => { vivo = false; };
}
