import { ErrorHttp } from '../../api/http.js';
import { peticionMensaje } from './http.js';

export const BASE_ZOMMIA = 'https://sales.ikoodi.com/api/ext/v1';
export const PLANTILLA_ZOMMIA = /^[a-z0-9_]+:[a-z]{2,3}(?:_[A-Z]{2})?$/;
const VENTANA = 15 * 60000;
const solicitudes = [];

export function baseZommia(env = process.env) {
  try {
    const url = new URL(env.ZOMMIA_API_URL?.trim() || BASE_ZOMMIA);
    if (url.protocol === 'https:' && !url.username && !url.password && !url.search && !url.hash)
      return url.href.replace(/\/+$/, '');
  } catch { /* La configuración se valida antes de enviar. */ }
  return null;
}

export function construirPeticionZommia(canal, { destino, mensaje, plantilla, variables }, env = process.env) {
  const nombre = 'Residente';
  const contacto = { nombre, telefono: destino };
  const name = 'Aviso de Gestión del Riesgo';
  if (canal === 'llamada') return {
    ruta: '/call-campaigns',
    cuerpo: { name, agentId: env.ZOMMIA_AGENTE_AVISO_ID?.trim(), attempts: 1, spacingSeconds: 60,
      contacts: [{ ...contacto, mensaje }] },
  };
  const whatsapp = canal === 'whatsapp';
  return {
    ruta: '/message-campaigns',
    cuerpo: { name, channel: canal, perMinute: 20,
      ...(whatsapp ? { contentSid: plantilla, contentVars: variables ?? {} } : { body: '{{mensaje}}' }),
      contacts: [whatsapp ? contacto : { ...contacto, mensaje }],
    },
  };
}

async function pedirZommia(ruta, env, pedir, cuerpo) {
  const base = baseZommia(env);
  if (!base || !env.ZOMMIA_API_KEY?.trim().startsWith('zk_'))
    throw new ErrorHttp(503, 'Falta configurar ZommIA', { codigo: 'MENSAJERIA_SIN_CONFIGURAR' });
  const ahora = Date.now();
  while (solicitudes.length && ahora - solicitudes[0] >= VENTANA) solicitudes.shift();
  if (solicitudes.length >= 1500)
    throw new ErrorHttp(429, 'ZommIA alcanzó el límite de peticiones de 15 minutos.', { codigo: 'MENSAJERIA_LIMITE_PROVEEDOR' });
  solicitudes.push(ahora);
  return peticionMensaje(base + ruta, {
    method: cuerpo ? 'POST' : 'GET',
    headers: { Authorization: 'Bearer ' + env.ZOMMIA_API_KEY.trim(), ...(cuerpo ? { 'Content-Type': 'application/json' } : {}) },
    ...(cuerpo ? { body: JSON.stringify(cuerpo) } : {}),
  }, 'zommia', pedir);
}

const fallo = () => new ErrorHttp(502, 'ZommIA no confirmó la campaña.', { codigo: 'MENSAJERIA_RESPUESTA_INCIERTA' });

export async function enviarZommia(datos, env, pedir) {
  const { ruta, cuerpo } = construirPeticionZommia(datos.canal, datos, env);
  const r = await pedirZommia(ruta, env, pedir, cuerpo);
  if (!/^(mcp|vcp)_[\w-]+$/.test(r.campaignId ?? '')) throw fallo();
  if (datos.canal !== 'llamada' && r.queued !== 1 && r.queued !== 0) throw fallo();
  return { id: r.campaignId, estado: r.queued === 0 ? 'omitido_proveedor' : 'en_cola' };
}

export const listarPlantillasZommia = (env = process.env, pedir = fetch) => pedirZommia('/whatsapp/templates', env, pedir);

const finales = new Map(Object.entries({
  delivered: 'entregado', read: 'entregado', answered: 'atendida', sent: 'enviado',
  failed: 'fallido', error: 'fallido', undelivered: 'fallido', rejected: 'fallido', skipped: 'omitido_proveedor',
  cancelled: 'cancelado', canceled: 'cancelado', no_answer: 'sin_respuesta', busy: 'sin_respuesta',
  completed: 'finalizado', finished: 'finalizado', done: 'finalizado',
}));
const normalizar = (s) => String(s ?? '').trim().toLowerCase().replace(/[ -]/g, '_');
const estado = (registro) => finales.get(normalizar(registro?.status ?? registro?.state ?? registro?.estado));

export async function consultarZommia({ id, canal }, env = process.env, pedir = fetch) {
  const campaña = await pedirZommia('/campaigns/' + encodeURIComponent(id), env, pedir);
  const datos = campaña.data ?? campaña.campaign ?? campaña;
  const contacto = datos.contacts?.[0] ?? datos.progress?.contacts?.[0];
  if (canal === 'llamada') {
    const idLlamada = contacto?.callId ?? contacto?.call_id ?? contacto?.calls?.at(-1)?.id;
    if (typeof idLlamada === 'string' && /^[\w-]+$/.test(idLlamada)) {
      const llamada = await pedirZommia('/calls/' + encodeURIComponent(idLlamada), env, pedir);
      return { id_llamada: idLlamada, estado: estado(llamada.data ?? llamada.call ?? llamada) ?? 'en_cola' };
    }
  }
  return { estado: estado(contacto) ?? estado(datos) ?? 'en_cola' };
}
