// Recursos del equipo y elección del modelo de lenguaje según la RAM.
//   IA_LLM=auto (por defecto) | 1.7b | 4b
//   auto: Qwen3 4B solo si ya está descargado Y assessModelFit de QVAC dice que cabe en CPU con 8192 de contexto;
//         en cualquier otro caso, Qwen3 1.7B (el de siempre). Nunca se descarga un modelo para elegirlo.
import os from 'node:os';
import { getSystemResources, assessModelFit } from '@qvac/sdk';
import { CATALOGO, enCache, descargaPermitida, iaApagada } from './catalogo.js';

const GB = (b) => (b == null ? null : +(b / 1024 ** 3).toFixed(1));
const valor = (m) => (m && m.status === 'supported' ? m.value : null);
const conTiempo = (p, ms) => Promise.race([p, new Promise((_, mal) => setTimeout(() => mal(new Error(`sin respuesta en ${ms} ms`)), ms).unref?.())]);

export const recursos = {
  fuente: 'os', ram_total_gb: GB(os.totalmem()), ram_libre_gb: GB(os.freemem()), cpu: os.cpus()?.[0]?.model?.trim() ?? null,
  nucleos: os.cpus()?.length ?? null, actualizado: null, error: null,
};

/** Lee RAM y CPU con getSystemResources de QVAC (con IA=off usa solo node:os, sin arrancar el worker). */
export async function actualizarRecursos() {
  recursos.ram_libre_gb = GB(os.freemem());
  recursos.actualizado = new Date().toISOString();
  if (iaApagada()) return recursos;
  try {
    const r = await conTiempo(getSystemResources({ sample: true }), 8000);
    const total = valor(r.capabilities?.memory?.totalBytes);
    const cpu = valor(r.capabilities?.cpu);
    const usada = r.sample ? valor(r.sample.memory?.usedBytes) : null;
    Object.assign(recursos, {
      fuente: 'qvac',
      ram_total_gb: GB(total) ?? recursos.ram_total_gb,
      // RAM libre: la de node:os, que se lee en cada consulta (la muestra de QVAC es de un solo momento).
      ram_libre_gb: GB(os.freemem()) ?? (total && usada != null ? GB(total - usada) : recursos.ram_libre_gb),
      cpu: valor(cpu?.name)?.trim() ?? recursos.cpu,
      nucleos: valor(cpu?.logicalCores) ?? recursos.nucleos,
      error: null,
    });
  } catch (e) {
    recursos.error = 'getSystemResources: ' + String(e?.message || e).slice(0, 160);
  }
  return recursos;
}

export const eleccion = { id: 'qwen3_1_7b', motivo: 'Por defecto', ajuste_4b: null };

/** Decide qué LLM cargar. Devuelve el id del catálogo ('qwen3_1_7b' | 'qwen3_4b'). */
export async function elegirLLM({ ctxSize = 8192 } = {}) {
  const pedido = String(process.env.IA_LLM || 'auto').toLowerCase().replace(/\s/g, '');
  const hay4b = enCache(CATALOGO.qwen3_4b.archivos);
  const fija = (id, motivo, ajuste = eleccion.ajuste_4b) => { Object.assign(eleccion, { id, motivo, ajuste_4b: ajuste }); return id; };

  if (['1.7b', '1_7b', 'qwen3_1_7b', 'pequeno'].includes(pedido)) return fija('qwen3_1_7b', 'IA_LLM=1.7b');
  if (['4b', 'qwen3_4b'].includes(pedido)) {
    if (hay4b || descargaPermitida()) return fija('qwen3_4b', 'IA_LLM=4b');
    return fija('qwen3_1_7b', `IA_LLM=4b, pero Qwen3 4B (${Math.round(CATALOGO.qwen3_4b.bytes / 1e6)} MB) no está descargado: se usa 1.7B`);
  }
  // auto
  if (!hay4b) return fija('qwen3_1_7b', 'Automático: Qwen3 4B no está descargado');
  try {
    const r = await conTiempo(assessModelFit({ models: [{ modelSrc: CATALOGO.qwen3_4b.archivos[0], modelType: 'llamacpp-completion', modelConfig: { ctxSize, device: 'cpu', gpuLayers: 0 } }] }), 15000);
    const v = r.models?.[0]?.status ?? r.verdict ?? 'unknown';
    if (v === 'fits') return fija('qwen3_4b', 'Automático: Qwen3 4B cabe en la RAM (assessModelFit)', v);
    return fija('qwen3_1_7b', v === 'does-not-fit' ? 'Automático: Qwen3 4B no cabe en la RAM (assessModelFit)' : 'Automático: QVAC no pudo confirmar que 4B quepa', v);
  } catch (e) {
    return fija('qwen3_1_7b', 'Automático: no se pudo evaluar 4B (' + String(e?.message || e).slice(0, 80) + ')', 'error');
  }
}
