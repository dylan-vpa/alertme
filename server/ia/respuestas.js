// Ejecuta una tarea de IA y la devuelve en NDJSON según el contrato:
//   {"tipo":"fuentes","fuentes":[{n,fuente}]} → {"tipo":"texto","t":"..."}… → {"tipo":"fin","ms":1234}
// Las respuestas de QVAC se guardan en disco (data/derivados/respuestas_ia.json): la segunda vez son instantáneas.
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import * as qvac from './qvac.js';
import { Cancelado, mensajeAmable } from './errores.js';
import { proveedor, aptaFabric, estadoFabric, modeloFabric } from './fabric.js';

/**
 * Ruta efectiva de una tarea. Con QVAC Fabric elegido, solo las tareas sin datos de un inmueble u hogar salen al
 * servidor del evento; el resto se responde con el modelo local (o con la plantilla si no hay modelo local).
 * El proveedor y el modelo entran en la clave de caché: una respuesta nunca queda atribuida a otro modelo.
 */
const rutaLocal = () => ({ proveedor: 'local', id: qvac.estado.llm_id, disponible: qvac.estado.llm === 'listo' && qvac.estado.llm_id !== 'fabric', modelo: () => qvac.MODELOS.llm });
function rutaDe(tarea) {
  if (proveedor() === 'fabric' && estadoFabric().listo && aptaFabric(tarea)) {
    const id = String(process.env.QVAC_FABRIC_MODELO || '').trim() || 'fabric';
    return { proveedor: 'fabric', id, disponible: true, modelo: () => `QVAC Fabric del evento · ${modeloFabric() || id}` };
  }
  return rutaLocal();
}

const ARCHIVO = path.join(qvac.DERIVADOS, 'respuestas_ia.json');
let cache = null;
let guardando = Promise.resolve();

async function cargarCache() {
  if (cache) return cache;
  try { cache = JSON.parse(await fs.readFile(ARCHIVO, 'utf8')); } catch { cache = {}; }
  // Respuestas guardadas a medias antes de corregir el tope de tokens: se descartan y se vuelven a generar.
  for (const [k, v] of Object.entries(cache)) if (pareceCortado(v?.texto)) delete cache[k];
  return cache;
}

/** Texto que terminó a mitad de frase (letra o cifra al final de una línea que no es viñeta ni tabla). */
export function pareceCortado(texto) {
  const t = String(texto ?? '').trimEnd();
  if (!t) return false;
  const ultima = t.slice(t.lastIndexOf('\n') + 1).trim();
  if (/^([-*•]\s|\d+[.)]\s|\|)/.test(ultima)) return false;
  return /[\p{L}\p{N},;(]$/u.test(t);
}
function guardarCache() {
  guardando = guardando.then(async () => {
    await fs.mkdir(qvac.DERIVADOS, { recursive: true });
    await fs.writeFile(ARCHIVO, JSON.stringify(cache, null, 1));
  }).catch((e) => console.warn('[ia] no se pudo guardar la caché', e.message));
}

// La clave incluye un hash del prompt: si cambian los datos o el modelo de riesgo, la caché se invalida sola.
const claveDe = (t, ruta) => `${ruta.proveedor}:${ruta.id}:${t.tipo}:${t.id}:${crypto.createHash('sha1').update(t.sistema + '\n' + t.usuario).digest('hex').slice(0, 12)}`;

/** Corre la tarea sin HTTP (para precalentar la caché). */
export async function ejecutar(tarea) {
  await cargarCache();
  const ruta = rutaDe(tarea);
  const k = claveDe(tarea, ruta);
  if (cache[k]) return { texto: cache[k].texto, origen: 'cache' };
  if (!ruta.disponible) return { texto: tarea.plantilla(), origen: 'plantilla' };
  const t0 = Date.now();
  const texto = await qvac.generar({ sistema: tarea.sistema, usuario: tarea.usuario, predict: tarea.predict, remoto: ruta.proveedor === 'fabric' });
  cache[k] = { texto, ms: Date.now() - t0, fecha: new Date().toISOString(), proveedor: ruta.proveedor, modelo: ruta.modelo() };
  guardarCache();
  return { texto, origen: 'qvac', ms: Date.now() - t0 };
}

/**
 * Ejecuta la tarea y entrega el texto por fragmentos con `onTexto(t)` (caché → QVAC → plantilla).
 * Lo usan el NDJSON de /api/ia/* y el chat (/api/chat). Devuelve { origen, ms_ia, texto }.
 */
export async function transmitir(tarea, onTexto, { regenerar = false, signal } = {}) {
  await cargarCache();
  let ruta = rutaDe(tarea);
  let k = claveDe(tarea, ruta);
  let origen, msIa = null, texto = '', modelo = null;
  const emitir = (t) => { texto += t; onTexto(t); };
  try {
    if (!regenerar && cache[k]) {
      origen = 'cache';
      const txt = cache[k].texto;
      for (let i = 0; i < txt.length; i += 48) emitir(txt.slice(i, i + 48));
      msIa = cache[k].ms;
      modelo = cache[k].modelo ?? ruta.modelo();
    } else if (!ruta.disponible) {
      origen = 'plantilla';
      emitir(tarea.plantilla());
    } else {
      origen = 'qvac';
      const t1 = Date.now();
      let generado;
      try {
        generado = await qvac.generar({ sistema: tarea.sistema, usuario: tarea.usuario, predict: tarea.predict, onToken: emitir, signal, remoto: ruta.proveedor === 'fabric' });
      } catch (e) {
        // Fabric no respondió antes de mostrar texto: responde el modelo local de este equipo (si está cargado).
        if (ruta.proveedor !== 'fabric' || e instanceof Cancelado || signal?.aborted || texto || !rutaLocal().disponible) throw e;
        console.warn(`[ia] Fabric no respondió (${e.message}); responde el modelo local`);
        ruta = rutaLocal(); k = claveDe(tarea, ruta);
        generado = await qvac.generar({ sistema: tarea.sistema, usuario: tarea.usuario, predict: tarea.predict, onToken: emitir, signal, remoto: false });
      }
      msIa = Date.now() - t1;
      modelo = ruta.modelo();
      if (generado.trim()) { cache[k] = { texto: generado, ms: msIa, fecha: new Date().toISOString(), proveedor: ruta.proveedor, modelo }; guardarCache(); }
      else { origen = 'plantilla'; emitir(tarea.plantilla()); }
    }
  } catch (e) {
    if (e instanceof Cancelado) {
      // «Detener»: no se guarda en caché una respuesta a medias.
      console.log(`[ia] ${tarea.tipo} cancelada por el usuario`);
      return { origen: 'cancelado', ms_ia: null, texto, modelo: ruta.modelo(), proveedor: ruta.proveedor, cancelado: true };
    }
    console.error('[ia]', tarea.tipo, e);
    origen = 'plantilla';
    emitir(`${texto ? '\n\n' : ''}(${mensajeAmable(e)} Resumen con los datos del modelo:)\n${tarea.plantilla()}`);
  }
  return { origen, ms_ia: msIa, texto, modelo: origen === 'plantilla' ? null : modelo, proveedor: origen === 'plantilla' ? null : ruta.proveedor };
}

/** Responde la tarea en streaming NDJSON. `regenerar` ignora la caché. */
export async function responder(res, tarea, { regenerar = false, extra = {} } = {}) {
  const t0 = Date.now();
  const vivo = () => !res.destroyed && !res.writableEnded;
  const linea = (o) => { if (vivo()) res.write(JSON.stringify(o) + '\n'); };
  res.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-cache', 'X-Accel-Buffering': 'no' });
  linea({ tipo: 'fuentes', fuentes: tarea.fuentes, ...extra });
  // Si el cliente cierra la conexión (botón «Detener»), se cancela la generación en QVAC.
  const ctl = new AbortController();
  res.on('close', () => { if (!res.writableFinished) ctl.abort(); });
  const { origen, ms_ia: msIa, modelo, proveedor: prov } = await transmitir(tarea, (t) => linea({ tipo: 'texto', t }), { regenerar, signal: ctl.signal });
  if (vivo()) res.end(JSON.stringify({ tipo: 'fin', ms: Date.now() - t0, origen, ms_ia: msIa, modelo, proveedor: prov }) + '\n');
  console.log(`[ia] ${tarea.tipo} ${tarea.id} → ${origen} en ${Date.now() - t0} ms`);
}
