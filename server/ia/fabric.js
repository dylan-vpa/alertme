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

export const proveedor = () => (String(process.env.QVAC_PROVEEDOR || 'local').toLowerCase() === 'fabric' ? 'fabric' : 'local');

export function estadoFabric() {
  const url = String(process.env.QVAC_FABRIC_URL || '').trim();
  return {
    proveedor: proveedor(),
    url_configurada: Boolean(url),
    token_configurado: Boolean(String(process.env.QVAC_FABRIC_TOKEN || '').trim()),
    listo: proveedor() === 'fabric' && Boolean(url),
  };
}

const endpoint = () => String(process.env.QVAC_FABRIC_URL || '').trim().replace(/\/+$/, '') + '/v1/chat/completions';

/**
 * Misma forma que qvac.generar: { history, predict, signal, onDelta(texto) } → texto completo.
 * Lanza un Error con name 'FabricError' (mensaje sin el token) si el servidor responde mal.
 */
export async function generarFabric({ history, predict = 320, signal, onDelta = () => {} }) {
  if (!estadoFabric().listo) throw Object.assign(new Error('QVAC Fabric no está configurado (QVAC_FABRIC_URL).'), { name: 'FabricError' });
  const token = String(process.env.QVAC_FABRIC_TOKEN || '').trim();
  const r = await fetch(endpoint(), {
    method: 'POST',
    signal,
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
