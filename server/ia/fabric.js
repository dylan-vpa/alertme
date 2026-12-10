// Proveedor opcional: el servidor QVAC Fabric de los organizadores (QVAC_PROVEEDOR=fabric).
// Por defecto (QVAC_PROVEEDOR=local) todo corre en este equipo y este módulo no hace nada.
//
// Solo cambia el modelo de lenguaje (texto del chat y de las explicaciones). Embeddings, voz, OCR y reranking
// siguen locales. Es un fetch a QVAC_FABRIC_URL, nunca un proveedor de nube ni un paquete @ai-sdk/*.
// El token (QVAC_FABRIC_TOKEN) se envía solo en la cabecera Authorization y nunca se muestra ni se registra.
//
// Protocolo SUPUESTO, sin verificar contra el servidor real: el de llama-server de qvac-fabric (fork de llama.cpp),
// compatible con POST /v1/chat/completions y streaming SSE ("data: {choices:[{delta:{content}}]}"). Si los
// organizadores publican otro, solo cambia `generarFabric`.

// Solo el servidor QVAC Fabric del evento y solo por HTTPS: cualquier otro destino (una API de nube, por error o a
// propósito) se rechaza, porque enviar inferencia a una API cerrada descalifica y saca datos del equipo.
import fs from 'node:fs';
import https from 'node:https';
import tls from 'node:tls';
import { X509Certificate } from 'node:crypto';
import { Readable } from 'node:stream';

export const HOSTS_FABRIC = new Set(['64.226.114.64']);
const TIEMPO_MAX_MS = () => Number(process.env.QVAC_FABRIC_TIMEOUT_MS) || 90_000;

// Solo para pruebas: permite un servidor falso en loopback. No se puede activar por variable de entorno.
let destinoPrueba = null;
export function _permitirDestinoPrueba(url) { destinoPrueba = url ? new URL(url).origin : null; }

/** Valida QVAC_FABRIC_URL: { ok, motivo, url }. */
export function destinoFabric(valor = process.env.QVAC_FABRIC_URL) {
  const crudo = String(valor || '').trim();
  if (!crudo) return { ok: false, motivo: 'QVAC_FABRIC_URL vacío' };
  let u;
  try { u = new URL(crudo); } catch { return { ok: false, motivo: 'QVAC_FABRIC_URL no es una URL válida' }; }
  if (destinoPrueba && u.origin === destinoPrueba && ['127.0.0.1', '[::1]'].includes(u.hostname)) return { ok: true, motivo: null, url: u.href.replace(/\/+$/, '') };
  if (u.protocol !== 'https:') return { ok: false, motivo: 'QVAC_FABRIC_URL debe usar https' };
  if (u.username || u.password) return { ok: false, motivo: 'QVAC_FABRIC_URL no debe llevar credenciales (use QVAC_FABRIC_TOKEN)' };
  if (!HOSTS_FABRIC.has(u.hostname)) return { ok: false, motivo: `QVAC_FABRIC_URL solo puede apuntar al servidor del evento (${[...HOSTS_FABRIC].join(', ')})` };
  return { ok: true, motivo: null, url: u.href.replace(/\/+$/, '') };
}

// Nunca salen del equipo los datos de un inmueble u hogar: explicaciones y fichas siempre locales (o plantilla).
const TAREAS_FABRIC = new Set(['plan-zona', 'analisis-barrio', 'analisis-escenario', 'chat-zonas', 'chat-indicadores', 'chat-propagacion', 'preguntar']);
// Dirección con nomenclatura colombiana («Calle 52 # 28-26», «cra 43 no 70-12») y celulares o fijos de Colombia
// (3XX XXX XXXX, 60X XXX XXXX, con o sin +57): lo que escribe una persona por SMS o WhatsApp tampoco sale del equipo.
const DIRECCION = /\b(calle|cll?|carrera|cra|kr|cr|diagonal|dg|transversal|tv|avenida|av)\.?\s*\d+\s*[a-z]?\s*(#|n[o°º]\.?)\s*\d+/i;
const TELEFONO = /(?<!\d)(\+?57[\s-]?)?(3\d{2}|60\d)[\s-]?\d{3}[\s-]?\d{4}(?!\d)/;
export function aptaFabric(tarea) {
  if (!TAREAS_FABRIC.has(tarea?.tipo)) return false;
  const texto = `${tarea.sistema}
${tarea.usuario}`;
  return !/INM-\d|id_hogar|tel[eé]fono|direcci[oó]n|c[eé]dula/i.test(texto) && !DIRECCION.test(texto) && !TELEFONO.test(texto);
}

// Por defecto, QVAC_PROVEEDOR (local). Prevención puede cambiarlo en vivo desde Configuración (solo en memoria:
// al reiniciar vuelve al valor de .env).
let proveedorElegido = null;
export const proveedor = () => proveedorElegido ?? (String(process.env.QVAC_PROVEEDOR || 'local').toLowerCase() === 'fabric' ? 'fabric' : 'local');
export function elegirProveedor(p) {
  if (p === null) { proveedorElegido = null; return proveedor(); }
  if (!['local', 'fabric'].includes(p)) throw Object.assign(new Error('Proveedor inválido: use "local" o "fabric".'), { status: 400 });
  if (p === 'fabric') {
    const d = destinoFabric();
    if (!d.ok) throw Object.assign(new Error(`QVAC Fabric no está listo: ${d.motivo}`), { status: 409 });
    if (!String(process.env.QVAC_FABRIC_TOKEN || '').trim()) throw Object.assign(new Error('QVAC Fabric no está listo: falta QVAC_FABRIC_TOKEN en .env'), { status: 409 });
  }
  proveedorElegido = p;
  return proveedor();
}

/**
 * Certificado del servidor del evento. Si es autofirmado, QVAC_FABRIC_CA apunta a su PEM: se confía SOLO en ese
 * certificado y SOLO en esta conexión (agente propio), sin tocar la verificación TLS del resto del proceso.
 * Como el servidor se llama por IP, si el certificado no trae esa IP se acepta únicamente si su huella SHA-256
 * es la del PEM fijado.
 */
function agenteFijado() {
  const ruta = String(process.env.QVAC_FABRIC_CA || '').trim();
  if (!ruta) return null;
  const pem = fs.readFileSync(ruta, 'utf8');
  const huella = new X509Certificate(pem).fingerprint256;
  return new https.Agent({
    ca: pem, keepAlive: false,
    checkServerIdentity: (host, cert) => (cert.fingerprint256 === huella ? undefined : tls.checkServerIdentity(host, cert)),
  });
}

/** POST con el agente fijado (https.request), con la misma forma mínima que fetch: { ok, status, body }. */
function postFijado(url, { headers, body, signal }, agent) {
  return new Promise((ok, mal) => {
    const req = https.request(url, { method: 'POST', headers, agent, signal }, (res) =>
      ok({ ok: res.statusCode >= 200 && res.statusCode < 300 && !res.headers.location, status: res.statusCode, body: Readable.toWeb(res) }));
    req.on('error', mal);
    req.end(body);
  });
}

export function estadoFabric() {
  const url = String(process.env.QVAC_FABRIC_URL || '').trim();
  const d = destinoFabric(url);
  return {
    proveedor: proveedor(),
    url_configurada: Boolean(url),
    url_valida: d.ok,
    motivo: url && !d.ok ? d.motivo : null,
    token_configurado: Boolean(String(process.env.QVAC_FABRIC_TOKEN || '').trim()),
    listo: proveedor() === 'fabric' && d.ok,
  };
}

const endpoint = () => destinoFabric().url + '/v1/chat/completions';

/**
 * Misma forma que qvac.generar: { history, predict, signal, onDelta(texto) } → texto completo.
 * Lanza un Error con name 'FabricError' (mensaje sin el token) si el servidor responde mal.
 */
// Modelo que reportó el servidor en la última respuesta (para atribuir cada respuesta del chat).
let ultimoModelo = null;
export const modeloFabric = () => ultimoModelo;

export async function generarFabric({ history, predict = 320, signal, onDelta = () => {}, onFin = () => {} }) {
  const d = destinoFabric();
  if (proveedor() !== 'fabric' || !d.ok) throw Object.assign(new Error(`QVAC Fabric no disponible: ${d.motivo || 'QVAC_PROVEEDOR no es fabric'}`), { name: 'FabricError' });
  // Tope de tiempo: una respuesta que no termina no puede bloquear la cola del modelo.
  signal = signal ? AbortSignal.any([signal, AbortSignal.timeout(TIEMPO_MAX_MS())]) : AbortSignal.timeout(TIEMPO_MAX_MS());
  const token = String(process.env.QVAC_FABRIC_TOKEN || '').trim();
  const headers = { 'Content-Type': 'application/json', Accept: 'text/event-stream', ...(token ? { Authorization: `Bearer ${token}` } : {}) };
  const body = JSON.stringify({
    ...(process.env.QVAC_FABRIC_MODELO ? { model: process.env.QVAC_FABRIC_MODELO } : {}),
    // Formato OpenAI-compatible del reto. El razonamiento (reasoning_content) se descarta; se pide apagarlo.
    messages: history, stream: true, temperature: 0.2, max_tokens: predict, chat_template_kwargs: { enable_thinking: false },
  });
  const agente = agenteFijado();
  const r = agente
    ? await postFijado(endpoint(), { headers, body, signal }, agente)
    : await fetch(endpoint(), { method: 'POST', signal, redirect: 'error', headers, body });
  if (!r.ok || !r.body) {
    // El motivo del servidor (p. ej. «sin capacidad») ayuda a diagnosticar; se recorta y nunca incluye el token.
    let detalle = '';
    try { for await (const t of r.body ?? []) { detalle += Buffer.from(t).toString('utf8'); if (detalle.length > 300) break; } } catch { /* sin cuerpo */ }
    detalle = detalle.replace(/\s+/g, ' ').slice(0, 200).trim();
    throw Object.assign(new Error(`QVAC Fabric respondió HTTP ${r.status}${detalle ? `: ${detalle}` : ''}`), { name: 'FabricError', status: r.status });
  }
  const dec = new TextDecoder();
  let resto = '', texto = '';
  for await (const trozo of r.body) {
    resto += dec.decode(trozo, { stream: true });
    const lineas = resto.split('\n');
    resto = lineas.pop();
    for (const l of lineas) {
      const m = l.match(/^data:\s*(.*)$/);
      if (!m || m[1] === '[DONE]') continue;
      try {
        const j = JSON.parse(m[1]);
        if (j.model) ultimoModelo = String(j.model);
        const d = j.choices?.[0]?.delta?.content;
        if (d) { texto += d; onDelta(d); }
        // «length»: se acabó max_tokens y la respuesta quedó a medias (qvac.generar la recorta a la última frase).
        if (j.choices?.[0]?.finish_reason) onFin(j.choices[0].finish_reason);
      } catch { /* línea parcial o de control */ }
    }
  }
  return texto;
}

/**
 * Decisión de herramienta con tools nativas (tool_choice auto), sin streaming: { tools, tool_choice } de
 * paraFabric(rol). Devuelve { tool_calls, texto, modelo }. La pregunta solo sale si aptaFabric la acepta
 * (sin códigos de inmueble ni datos de hogar): quien llama decide antes.
 */
export async function decidirFabric({ history, herramientas, signal, predict = 160 }) {
  const d = destinoFabric();
  if (proveedor() !== 'fabric' || !d.ok) throw Object.assign(new Error(`QVAC Fabric no disponible: ${d.motivo || 'QVAC_PROVEEDOR no es fabric'}`), { name: 'FabricError' });
  signal = signal ? AbortSignal.any([signal, AbortSignal.timeout(TIEMPO_MAX_MS())]) : AbortSignal.timeout(TIEMPO_MAX_MS());
  const token = String(process.env.QVAC_FABRIC_TOKEN || '').trim();
  const headers = { 'Content-Type': 'application/json', Accept: 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) };
  const body = JSON.stringify({
    ...(process.env.QVAC_FABRIC_MODELO ? { model: process.env.QVAC_FABRIC_MODELO } : {}),
    messages: history, stream: false, temperature: 0, max_tokens: predict, chat_template_kwargs: { enable_thinking: false },
    ...herramientas,
  });
  const agente = agenteFijado();
  const r = agente
    ? await postFijado(endpoint(), { headers, body, signal }, agente)
    : await fetch(endpoint(), { method: 'POST', signal, redirect: 'error', headers, body });
  let crudo = '';
  for await (const t of r.body ?? []) crudo += Buffer.from(t).toString('utf8');
  if (!r.ok) throw Object.assign(new Error(`QVAC Fabric respondió HTTP ${r.status}: ${crudo.replace(/\s+/g, ' ').slice(0, 200)}`), { name: 'FabricError', status: r.status });
  const j = JSON.parse(crudo);
  if (j.model) ultimoModelo = String(j.model);
  const m = j.choices?.[0]?.message ?? {};
  return { tool_calls: m.tool_calls ?? [], texto: m.content ?? '', modelo: j.model ?? null };
}
