// WhatsApp oficial por la Cloud API de Meta (la misma línea que usa ZommIA). Solo transporte: no hay IA.
//   META_WHATSAPP_PHONE_ID  Phone Number ID de la línea (Meta for Developers › WhatsApp › Configuración de la API)
//   META_WHATSAPP_TOKEN     token de acceso (de sistema, permanente) con whatsapp_business_messaging
//   META_GRAPH_VERSION      opcional, por defecto v27.0
// Sin plantilla (NOTIF_WHATSAPP_PLANTILLA vacía) envía texto libre: Meta solo lo entrega dentro de las 24 h siguientes
// al último mensaje del ciudadano a la línea. Con plantilla «nombre:idioma» envía la plantilla con el aviso como {{1}}.
import { solicitar } from './http.js';

export function configuracionMeta(env = process.env) {
  const v = env.META_GRAPH_VERSION?.trim();
  return {
    telefono: env.META_WHATSAPP_PHONE_ID?.trim() || '',
    token: env.META_WHATSAPP_TOKEN?.trim() || '',
    version: /^v\d{1,3}\.\d$/.test(v ?? '') ? v : 'v27.0',
  };
}

export async function enviarMeta({ destino, mensaje, plantilla }, config, fetchImpl) {
  const to = destino.replace(/^\+/, '');
  const [nombre, idioma] = (plantilla ?? '').split(':');
  const cuerpo = nombre && idioma
    ? { messaging_product: 'whatsapp', to, type: 'template',
      template: { name: nombre, language: { code: idioma }, components: [{ type: 'body', parameters: [{ type: 'text', text: mensaje.slice(0, 1000) }] }] } }
    : { messaging_product: 'whatsapp', recipient_type: 'individual', to, type: 'text', text: { preview_url: false, body: mensaje.slice(0, 4096) } };
  const url = new URL(`https://graph.facebook.com/${config.version}/${encodeURIComponent(config.telefono)}/messages`);
  const r = await solicitar(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${config.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(cuerpo),
  }, fetchImpl, 'WhatsApp (Meta)');
  const id = r.messages?.[0]?.id;
  if (typeof id !== 'string' || !/^[\w.=+/-]{1,256}$/.test(id)) throw new Error('Meta no devolvió el identificador del mensaje.');
  return { id, estado: 'aceptado' };
}
