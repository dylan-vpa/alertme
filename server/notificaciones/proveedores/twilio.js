// Twilio: respaldo opcional para SMS (NOTIF_PROVEEDOR_SMS=twilio) y WhatsApp de prueba por el sandbox de Twilio
// (NOTIF_PROVEEDOR_WHATSAPP=twilio, remitente TWILIO_FROM_WHATSAPP, p. ej. +14155238886). En el sandbox solo reciben
// los números que enviaron «join <código>» al número del sandbox en los últimos 3 días.
// Llamada de alerta (NOTIF_PROVEEDOR_LLAMADA=twilio): Twilio llama desde TWILIO_FROM_LLAMADA (o TWILIO_FROM_SMS) y
// reproduce el aviso leído con la voz LOCAL de QVAC (Supertonic), servido en NOTIF_VOZ_URL/api/canales/voz/audio/:id.
// No hay IA en la nube: ni voz sintética ni reconocimiento de Twilio. Solo alerta, sin conversación.
import { identificador, solicitar } from './http.js';
import { nuevoAudio } from '../../canales/audios.js';
import { estadoHablar } from '../../ia/voz.js';

/** Origen público HTTPS de este servidor para que Twilio pida el audio (NOTIF_VOZ_URL), o null. */
export function origenVoz(env = process.env) {
  const u = URL.parse(env.NOTIF_VOZ_URL?.trim() ?? '');
  return u?.protocol === 'https:' && !u.username && !u.password && !u.search && !u.hash ? u.origin : null;
}

const escaparXml = (t) => String(t).replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' }[c]));

export function configuracionTwilio(env = process.env) {
  const sid = env.TWILIO_ACCOUNT_SID?.trim();
  const token = env.TWILIO_AUTH_TOKEN?.trim();
  return {
    sid, token, cuenta: /^AC[0-9a-f]{32}$/i.test(sid) && Boolean(token),
    remitente: env.TWILIO_FROM_SMS?.trim(), remitenteLlamada: (env.TWILIO_FROM_LLAMADA?.trim() || env.TWILIO_FROM_SMS?.trim()),
    vozUrl: origenVoz(env), remitenteWhatsapp: env.TWILIO_FROM_WHATSAPP?.trim().replace(/^whatsapp:/i, ''),
  };
}

export async function enviarTwilio({ canal, destino, mensaje }, config, fetchImpl) {
  if (canal === 'llamada') return llamarTwilio({ destino, mensaje }, config, fetchImpl);
  const url = new URL(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(config.sid)}/Messages.json`);
  const whatsapp = canal === 'whatsapp';
  const r = await solicitar(url, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${Buffer.from(`${config.sid}:${config.token}`).toString('base64')}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams(whatsapp
      ? { From: `whatsapp:${config.remitenteWhatsapp}`, To: `whatsapp:${destino}`, Body: mensaje }
      : { From: config.remitente, To: destino, Body: mensaje }),
  }, fetchImpl, 'Twilio', 201);
  const id = identificador(r.sid);
  if (!id) throw new Error('Twilio no devolvió un identificador de mensaje.');
  const estados = { failed: 'error', undelivered: 'error', canceled: 'rechazado', sent: 'enviado', delivered: 'entregado', read: 'entregado' };
  return { id, estado: Object.hasOwn(estados, r.status) ? estados[r.status] : 'aceptado' };
}

/** Llamada de alerta: lee el aviso dos veces con la voz local y cuelga. */
export async function llamarTwilio({ destino, mensaje }, config, fetchImpl, voz = { estadoHablar }) {
  const e = voz.estadoHablar();
  if (!e.disponible) throw new Error(`Falta la voz local para la llamada: ${e.motivo ?? 'el modelo de voz no está listo'}.`);
  const texto = String(mensaje).replace(/^PRUEBA\.\s*/, 'Mensaje de prueba. ');
  const audio = escaparXml(`${config.vozUrl}/api/canales/voz/audio/${nuevoAudio(texto)}`);
  const twiml = `<Response><Pause length="1"/><Play>${audio}</Play><Pause length="1"/><Play>${audio}</Play><Hangup/></Response>`;
  const url = new URL(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(config.sid)}/Calls.json`);
  const r = await solicitar(url, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${Buffer.from(`${config.sid}:${config.token}`).toString('base64')}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({ From: config.remitenteLlamada, To: destino, Twiml: twiml, Timeout: '30' }),
  }, fetchImpl, 'Twilio', 201);
  const id = identificador(r.sid);
  if (!id) throw new Error('Twilio no devolvió un identificador de llamada.');
  const estados = { queued: 'en_cola', initiated: 'en_cola', ringing: 'en_cola', 'in-progress': 'enviado', completed: 'completado', busy: 'error', failed: 'error', 'no-answer': 'error', canceled: 'rechazado' };
  return { id, estado: estados[r.status] ?? 'aceptado' };
}
