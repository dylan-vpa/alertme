import { ErrorHttp } from '../../api/http.js';
import { peticionMensaje } from './http.js';

export const ORIGEN_TWILIO = 'https://api.twilio.com';

export async function enviarTwilio({ destino, mensaje }, env, pedir) {
  const sid = env.TWILIO_ACCOUNT_SID.trim();
  const r = await peticionMensaje(ORIGEN_TWILIO + '/2010-04-01/Accounts/' + encodeURIComponent(sid) + '/Messages.json', {
    method: 'POST',
    headers: { Authorization: 'Basic ' + Buffer.from(sid + ':' + env.TWILIO_AUTH_TOKEN.trim()).toString('base64'),
      'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ To: destino, From: env.TWILIO_FROM_NUMBER.trim(), Body: mensaje }),
  }, 'twilio', pedir);
  if (!/^SM[\da-f]+$/i.test(r.sid ?? ''))
    throw new ErrorHttp(502, 'Twilio no confirmó el mensaje.', { codigo: 'MENSAJERIA_RESPUESTA_INCIERTA' });
  const estado = { failed: 'fallido', undelivered: 'fallido', sent: 'enviado', delivered: 'entregado' }[r.status] ?? 'aceptado_proveedor';
  return { id: r.sid, estado };
}
