import { createHmac, timingSafeEqual } from 'node:crypto';
import { ErrorHttp, leerBinario } from '../api/http.js';
import { exigir } from '../api/permisos.js';
import { enmascararTelefono } from '../api/privacidad.js';
import { E164 } from './proveedores.js';
import { configuracionTwilio } from './proveedores/twilio.js';

function firmaValida(url, campos, firma, token) {
  if (typeof firma !== 'string' || !/^[A-Za-z0-9+/]{27}=$/.test(firma)) return false;
  const hmac = createHmac('sha1', token).update(url);
  for (const clave of [...new Set(campos.keys())].sort()) {
    for (const valor of [...new Set(campos.getAll(clave))].sort()) hmac.update(clave).update(valor);
  }
  return timingSafeEqual(hmac.digest(), Buffer.from(firma, 'base64'));
}

export async function recibirSms(ctx, env, obtenerBitacora) {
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
  const telefono = campos.get('From');
  if (!/^SM[0-9a-f]{32}$/i.test(sid) || !E164.test(telefono) || !E164.test(campos.get('To'))) {
    throw new ErrorHttp(400, 'El formulario debe corresponder a un SMS.');
  }
  obtenerBitacora().recibir(sid, new Date().toISOString(), enmascararTelefono(telefono));
  ctx.res.writeHead(200, { 'Content-Type': 'text/xml; charset=utf-8' });
  ctx.res.end('<?xml version="1.0" encoding="UTF-8"?><Response/>');
}
