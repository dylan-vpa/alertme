// Adaptador de Sendblue (iMessage, con respaldo SMS si el destino no tiene iMessage). Contrato público
// (https://docs.sendblue.com/api/resources/messages/methods/send/):
//   POST https://api.sendblue.co/api/send-message con headers sb-api-key-id y sb-api-secret-key,
//   cuerpo { number, content, from_number? } → { message_handle, status, service, was_downgraded }.
// from_number (SENDBLUE_FROM_NUMBER) es obligatorio en el plan gratis de línea compartida; en ese plan el destino
// además debe estar agregado como contacto y haber escrito primero a la línea.
import { identificador, solicitar } from './http.js';

const BASE = 'https://api.sendblue.co';
export const ESTADOS_SENDBLUE = {
  REGISTERED: 'en_cola', PENDING: 'en_cola', QUEUED: 'en_cola', ACCEPTED: 'en_cola',
  SENT: 'enviado', DELIVERED: 'entregado', READ: 'entregado', ERROR: 'error', DECLINED: 'rechazado', SUCCESS: 'aceptado',
};

export function baseSendblue(env = process.env) {
  const url = URL.parse(env.SENDBLUE_API_URL?.trim() || BASE);
  if (url?.protocol !== 'https:' || !/(^|\.)sendblue\.(co|com)$/.test(url.hostname) || url.username || url.password || url.search || url.hash) return null;
  return url.origin;
}

export async function enviarSendblue({ destino, mensaje }, config, fetchImpl) {
  const r = await solicitar(new URL('/api/send-message', config.base ?? BASE), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json', 'sb-api-key-id': config.id, 'sb-api-secret-key': config.secreto,
    },
    body: JSON.stringify({ number: destino, content: mensaje, ...(config.remitente && { from_number: config.remitente }) }),
  }, fetchImpl, 'Sendblue');
  const id = identificador(r.message_handle);
  if (!id || !Object.hasOwn(ESTADOS_SENDBLUE, r.status)) throw new Error('Sendblue no confirmó el estado del mensaje.');
  return { id, estado: ESTADOS_SENDBLUE[r.status], ...(r.service && { servicio: String(r.service).slice(0, 20) }) };
}
