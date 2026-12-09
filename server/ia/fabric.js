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
const TAREAS_FABRIC = new Set(['plan-zona', 'chat-zonas', 'chat-indicadores', 'chat-propagacion', 'preguntar']);
export function aptaFabric(tarea) {
  if (!TAREAS_FABRIC.has(tarea?.tipo)) return false;
  return !/INM-\d|id_hogar|tel[eé]fono|direcci[oó]n|c[eé]dula/i.test(`${tarea.sistema}
${tarea.usuario}`);
}

export const proveedor = () => (String(process.env.QVAC_PROVEEDOR || 'local').toLowerCase() === 'fabric' ? 'fabric' : 'local');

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
export async function generarFabric({ history, predict = 320, signal, onDelta = () => {} }) {
  const d = destinoFabric();
  if (proveedor() !== 'fabric' || !d.ok) throw Object.assign(new Error(`QVAC Fabric no disponible: ${d.motivo || 'QVAC_PROVEEDOR no es fabric'}`), { name: 'FabricError' });
  // Tope de tiempo: una respuesta que no termina no puede bloquear la cola del modelo.
  signal = signal ? AbortSignal.any([signal, AbortSignal.timeout(TIEMPO_MAX_MS())]) : AbortSignal.timeout(TIEMPO_MAX_MS());
  const token = String(process.env.QVAC_FABRIC_TOKEN || '').trim();
  const r = await fetch(endpoint(), {
    method: 'POST',
    signal,
    redirect: 'error',
    headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify({
      ...(process.env.QVAC_FABRIC_MODELO ? { model: process.env.QVAC_FABRIC_MODELO } : {}),
      messages: history, stream: true, temperature: 0.2, max_tokens: predict,
    }),
  });
  if (!r.ok || !r.body) throw Object.assign(new Error(`QVAC Fabric respondió HTTP ${r.status}`), { name: 'FabricError' });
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
        const d = JSON.parse(m[1]).choices?.[0]?.delta?.content;
        if (d) { texto += d; onDelta(d); }
      } catch { /* línea parcial o de control */ }
    }
  }
  return texto;
}
