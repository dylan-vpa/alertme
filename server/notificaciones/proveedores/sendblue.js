// Adaptador de Sendblue (iMessage o SMS según la cobertura del destino). Contrato público:
// POST https://api.sendblue.co/api/send-message con headers sb-api-key-id y sb-api-secret-key y cuerpo { number, content }.
// Por verificar contra la documentación vigente antes del primer envío real.
import { identificador, solicitar } from './http.js';

export async function enviarSendblue({ destino, mensaje }, config, fetchImpl) {
  const r = await solicitar(new URL('https://api.sendblue.co/api/send-message'), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json', 'sb-api-key-id': config.id, 'sb-api-secret-key': config.secreto,
    },
    body: JSON.stringify({ number: destino, content: mensaje }),
  }, fetchImpl, 'Sendblue');
  const id = identificador(r.message_handle);
  const estados = {
    REGISTERED: 'en_cola', PENDING: 'en_cola', QUEUED: 'en_cola', ACCEPTED: 'en_cola',
    SENT: 'enviado', DELIVERED: 'entregado', ERROR: 'error', DECLINED: 'rechazado', SUCCESS: 'aceptado',
  };
  if (!id || !Object.hasOwn(estados, r.status)) throw new Error('Sendblue no confirmó el estado del mensaje.');
  return { id, estado: estados[r.status] };
}
