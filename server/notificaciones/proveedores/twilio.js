// Twilio queda solo como respaldo opcional para SMS (NOTIF_PROVEEDOR_SMS=twilio).
import { identificador, solicitar } from './http.js';

export function configuracionTwilio(env = process.env) {
  const sid = env.TWILIO_ACCOUNT_SID?.trim();
  const token = env.TWILIO_AUTH_TOKEN?.trim();
  return { sid, token, cuenta: /^AC[0-9a-f]{32}$/i.test(sid) && Boolean(token), remitente: env.TWILIO_FROM_SMS?.trim() };
}

export async function enviarTwilio({ destino, mensaje }, config, fetchImpl) {
  const url = new URL(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(config.sid)}/Messages.json`);
  const r = await solicitar(url, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${Buffer.from(`${config.sid}:${config.token}`).toString('base64')}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({ From: config.remitente, To: destino, Body: mensaje }),
  }, fetchImpl, 'Twilio', 201);
  const id = identificador(r.sid);
  if (!id) throw new Error('Twilio no devolvió un identificador de mensaje.');
  const estados = { failed: 'error', undelivered: 'error', canceled: 'rechazado', sent: 'enviado', delivered: 'entregado' };
  return { id, estado: Object.hasOwn(estados, r.status) ? estados[r.status] : 'aceptado' };
}
