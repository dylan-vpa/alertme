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

const MAX_MEDIO = 10 * 1024 * 1024;
/** Descarga una imagen que mandó la ciudadanía (id de medio de Meta). Solo JPEG, PNG o WebP de hasta 10 MB. */
export async function descargarMedioMeta(id, config, fetchImpl = globalThis.fetch) {
  if (!/^\d{5,25}$/.test(String(id ?? ''))) throw new Error('Id de medio inválido.');
  const info = await fetchImpl(`https://graph.facebook.com/${config.version}/${id}`, {
    headers: { Authorization: `Bearer ${config.token}` }, signal: AbortSignal.timeout(10_000),
  }).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`Meta respondió ${r.status} al pedir el medio.`))));
  if (!/^image\/(jpeg|png|webp)$/.test(info.mime_type ?? '')) throw new Error('El archivo no es una foto JPEG, PNG o WebP.');
  if (Number(info.file_size) > MAX_MEDIO) throw new Error('La foto supera los 10 MB.');
  const u = new URL(info.url);
  if (u.protocol !== 'https:' || !/(^|\.)(fbsbx|facebook|whatsapp)\.(com|net)$/.test(u.hostname)) throw new Error('Dirección de medio inesperada.');
  const r = await fetchImpl(u, { headers: { Authorization: `Bearer ${config.token}` }, signal: AbortSignal.timeout(20_000) });
  if (!r.ok) throw new Error(`Meta respondió ${r.status} al descargar la foto.`);
  const buf = Buffer.from(await r.arrayBuffer());
  if (buf.length > MAX_MEDIO) throw new Error('La foto supera los 10 MB.');
  return buf;
}
