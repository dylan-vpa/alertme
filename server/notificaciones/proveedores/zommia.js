// Adaptador de ZommIA (Voice API externa). Contrato confirmado:
//   POST /message-campaigns  { name, channel:'sms'|'whatsapp', body | contentSid+contentVars, perMinute, contacts } → 201 { campaignId:'mcp_…' }
//   POST /call-campaigns     { name, agentId, attempts, spacingSeconds, contacts:[{ nombre, telefono, mensaje }] } → 201 { campaignId:'vcp_…' }
//   GET  /campaigns/:cid y GET /calls/:id para el estado (no hay webhooks).
// Auth: Authorization: Bearer ${ZOMMIA_API_KEY} (empieza por zk_ y nunca se imprime).
// Límites de ZommIA: 1.500 peticiones cada 15 min, ≤6.000 contactos por campaña, perMinute de 1 a 120.
import { identificador, solicitar } from './http.js';

const BASE = 'https://sales.ikoodi.com/api/ext/v1';
export const LLAVE_ZOMMIA = /^zk_\S+$/;
// El agente de voz lee {{mensaje}} en su primer turno; ZommIA admite hasta 300 caracteres en esa columna.
export const MAX_MENSAJE_LLAMADA = 300;
const VENTANA_MS = 15 * 60_000;
const peticiones = [];

export function baseZommia(env) {
  const url = URL.parse(env.ZOMMIA_API_URL?.trim() || BASE);
  if (url?.protocol !== 'https:' || url.username || url.password || url.search || url.hash) return null;
  return url.href.replace(/\/+$/, '');
}

function recortar(texto, max) {
  const limpio = String(texto ?? '').replace(/\s+/g, ' ').trim();
  return limpio.length <= max ? limpio : `${limpio.slice(0, max - 1).trimEnd()}…`;
}

export function construirPeticionZommia(canal, { destino, mensaje, plantilla, variables, config }) {
  const contacto = { nombre: 'Destinatario', telefono: destino };
  const name = 'Aviso de Gestión del Riesgo';
  if (canal === 'llamada') return {
    ruta: '/call-campaigns',
    cuerpo: {
      name, agentId: config.agente, attempts: 1, spacingSeconds: 60,
      contacts: [{ ...contacto, mensaje: recortar(mensaje, MAX_MENSAJE_LLAMADA) }],
    },
  };
  const perMinute = 20;
  return {
    ruta: '/message-campaigns',
    cuerpo: canal === 'whatsapp'
      ? { name, channel: canal, contentSid: plantilla, contentVars: variables ?? {}, perMinute, contacts: [contacto] }
      : { name, channel: 'sms', body: '{{mensaje}}', perMinute, contacts: [{ ...contacto, mensaje }] },
  };
}

function solicitarZommia(config, ruta, fetchImpl, cuerpo) {
  const ahora = Date.now();
  while (peticiones.length && peticiones[0] <= ahora - VENTANA_MS) peticiones.shift();
  if (peticiones.length >= 1500) throw new Error('ZommIA alcanzó el límite de peticiones de AlertMe.');
  peticiones.push(ahora);
  return solicitar(new URL(config.base + ruta), {
    method: cuerpo ? 'POST' : 'GET',
    headers: { Authorization: `Bearer ${config.llave}`, ...(cuerpo && { 'Content-Type': 'application/json' }) },
    body: cuerpo && JSON.stringify(cuerpo),
  }, fetchImpl, 'ZommIA', cuerpo ? 201 : undefined);
}

export async function enviarZommia(datos, config, fetchImpl) {
  const { ruta, cuerpo } = construirPeticionZommia(datos.canal, { ...datos, config });
  const r = await solicitarZommia(config, ruta, fetchImpl, cuerpo);
  const id = identificador(r.campaignId);
  if (!id) throw new Error('ZommIA no devolvió un identificador de campaña.');
  if (datos.canal !== 'llamada' && (r.queued === 0 || r.skipped?.length)) return { id, estado: 'rechazado' };
  return { id, estado: 'en_cola' };
}

const ESTADOS = new Map([
  ...['sent', 'enviado'].map((e) => [e, 'enviado']),
  ...['delivered', 'entregado'].map((e) => [e, 'entregado']),
  ...['answered', 'respondida', 'completed', 'completada'].map((e) => [e, 'completado']),
  ...['failed', 'error', 'undelivered', 'no_answer', 'busy', 'fallido'].map((e) => [e, 'error']),
  ...['cancelled', 'canceled', 'skipped', 'rejected', 'cancelado'].map((e) => [e, 'rechazado']),
]);
const estado = (fila) => ESTADOS.get(String(fila?.status ?? fila?.estado ?? '').toLowerCase().replace(/-/g, '_'));

export async function consultarZommia({ id, canal }, config, fetchImpl) {
  const campana = await solicitarZommia(config, `/campaigns/${encodeURIComponent(id)}`, fetchImpl);
  const detalle = campana.data ?? campana;
  const contacto = Array.isArray(detalle.contacts) ? detalle.contacts[0] : null;
  const idLlamada = identificador(contacto?.callId ?? detalle.callId);
  if (canal === 'llamada' && idLlamada) {
    const llamada = await solicitarZommia(config, `/calls/${encodeURIComponent(idLlamada)}`, fetchImpl);
    return estado(llamada.data ?? llamada) ?? 'en_cola';
  }
  const resultado = estado(contacto);
  if (resultado) return resultado;
  const estadoCampana = estado(detalle);
  // Una campaña completada no acredita la entrega ni prueba que se contestó.
  return estadoCampana === 'error' || estadoCampana === 'rechazado' ? estadoCampana : 'en_cola';
}
