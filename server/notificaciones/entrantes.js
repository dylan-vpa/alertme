import { createHmac, timingSafeEqual } from 'node:crypto';
import { ErrorHttp, leerBinario } from '../api/http.js';
import { exigir } from '../api/permisos.js';
import { enmascararTelefono } from '../api/privacidad.js';
import { E164 } from './proveedores.js';
import { configuracionTwilio } from './proveedores/twilio.js';

export function firmaValida(url, campos, firma, token) {
  if (typeof firma !== 'string' || !/^[A-Za-z0-9+/]{27}=$/.test(firma)) return false;
  const hmac = createHmac('sha1', token).update(url);
  for (const clave of [...new Set(campos.keys())].sort()) {
    for (const valor of [...new Set(campos.getAll(clave))].sort()) hmac.update(clave).update(valor);
  }
  return timingSafeEqual(hmac.digest(), Buffer.from(firma, 'base64'));
}

const escaparXml = (t) => String(t).replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' }[c]));

/**
 * SMS y WhatsApp entrantes de Twilio (el remitente de WhatsApp llega como «whatsapp:+57…»). Se registran enmascarados
 * y, si se pasa `agente`, la respuesta del agente ciudadano vuelve en el TwiML (<Message>). El texto de la persona no
 * se guarda.
 */
export async function recibirSms(ctx, env, obtenerBitacora, agente = null) {
  if (env.NOTIF_ENTRANTES !== '1') throw new ErrorHttp(404, 'La recepción de SMS está desactivada.');
  const url = URL.parse(env.NOTIF_ENTRANTE_URL ?? '');
  const config = configuracionTwilio(env);
  if (!config.cuenta || url?.protocol !== 'https:' || url.pathname !== '/api/notificaciones/entrante'
    || url.username || url.password || url.hash) {
    throw new ErrorHttp(503, 'La recepción de SMS requiere una cuenta de Twilio y una URL pública HTTPS.');
  }
  // La URL pública se toma de la configuración y conserva los parámetros del webhook.
  if (ctx.req.url !== url.pathname + url.search) throw new ErrorHttp(403, 'URL del webhook inválida.');
  if (!/^application\/x-www-form-urlencoded(?:\s*;|$)/i.test(ctx.req.headers['content-type'] ?? '')) {
    throw new ErrorHttp(415, 'Se esperaba un formulario de Twilio.');
  }
  const campos = new URLSearchParams((await leerBinario(ctx.req, 16 * 1024)).toString('utf8'));
  const autenticado = firmaValida(env.NOTIF_ENTRANTE_URL, campos, ctx.req.headers['x-twilio-signature'], config.token);
  exigir({ rol: autenticado && campos.get('AccountSid') === config.sid ? 'twilio' : ctx.rol }, 'notificaciones_entrantes');
  const sid = campos.get('MessageSid');
  const de = campos.get('From') ?? '';
  const canal = de.startsWith('whatsapp:') ? 'whatsapp' : 'sms';
  const telefono = de.replace(/^whatsapp:/, '');
  if (!/^(SM|MM)[0-9a-f]{32}$/i.test(sid) || !E164.test(telefono) || !E164.test((campos.get('To') ?? '').replace(/^whatsapp:/, ''))) {
    throw new ErrorHttp(400, 'El formulario debe corresponder a un SMS o un WhatsApp.');
  }
  obtenerBitacora().recibir(sid, new Date().toISOString(), enmascararTelefono(telefono));
  let respuesta = null;
  if (agente) {
    try { respuesta = await agente({ texto: campos.get('Body') ?? '', canal, telefono }); } catch (e) {
      console.error('[agente ciudadano] No se pudo responder un mensaje entrante:', e?.message);
      respuesta = 'AlertMe: no pudimos responder en este momento. Si hay peligro, llame al 123.';
    }
  }
  ctx.res.writeHead(200, { 'Content-Type': 'text/xml; charset=utf-8' });
  ctx.res.end(`<?xml version="1.0" encoding="UTF-8"?><Response>${respuesta ? `<Message>${escaparXml(respuesta)}</Message>` : ''}</Response>`);
}
