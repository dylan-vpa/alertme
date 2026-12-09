import { ErrorHttp } from '../../api/http.js';
import { peticionMensaje } from './http.js';

export const URL_SENDBLUE = 'https://api.sendblue.co/api/send-message';

export async function enviarSendblue({ destino, mensaje, send_style }, env, pedir) {
  const r = await peticionMensaje(URL_SENDBLUE, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'sb-api-key-id': env.SENDBLUE_API_KEY_ID.trim(),
      'sb-api-secret-key': env.SENDBLUE_API_SECRET.trim() },
    body: JSON.stringify({ number: destino, content: mensaje, ...(send_style ? { send_style } : {}) }),
  }, 'sendblue', pedir);
  const estado = String(r.status ?? '').toUpperCase();
  if (['DECLINED', 'ERROR'].includes(estado))
    throw new ErrorHttp(502, 'Sendblue rechazó el mensaje.', { codigo: 'MENSAJERIA_RECHAZADA' });
  if (typeof r.message_handle !== 'string' || !/^[\w-]+$/.test(r.message_handle))
    throw new ErrorHttp(502, 'Sendblue no confirmó el mensaje.', { codigo: 'MENSAJERIA_RESPUESTA_INCIERTA' });
  return { id: r.message_handle, estado: ['DELIVERED', 'READ'].includes(estado) ? 'entregado' : estado === 'SENT' ? 'enviado' : 'aceptado_proveedor' };
}
