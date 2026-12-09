// Ejecuta una tarea de IA y la devuelve en NDJSON según el contrato:
//   {"tipo":"fuentes","fuentes":[{n,fuente}]} → {"tipo":"texto","t":"..."}… → {"tipo":"fin","ms":1234}
// Las respuestas de QVAC se guardan en disco (data/derivados/respuestas_ia.json): la segunda vez son instantáneas.
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import * as qvac from './qvac.js';
import { Cancelado, mensajeAmable } from './errores.js';
import { proveedor, aptaFabric } from './fabric.js';

// Con QVAC Fabric, una tarea con datos de un inmueble u hogar no sale del equipo: se responde con la plantilla.
const permitidaRemota = (tarea) => proveedor() !== 'fabric' || aptaFabric(tarea);

const ARCHIVO = path.join(qvac.DERIVADOS, 'respuestas_ia.json');
let cache = null;
let guardando = Promise.resolve();

async function cargarCache() {
  if (cache) return cache;
  try { cache = JSON.parse(await fs.readFile(ARCHIVO, 'utf8')); } catch { cache = {}; }
  return cache;
}
function guardarCache() {
  guardando = guardando.then(async () => {
    await fs.mkdir(qvac.DERIVADOS, { recursive: true });
    await fs.writeFile(ARCHIVO, JSON.stringify(cache, null, 1));
  }).catch((e) => console.warn('[ia] no se pudo guardar la caché', e.message));
}

// La clave incluye un hash del prompt: si cambian los datos o el modelo de riesgo, la caché se invalida sola.
const claveDe = (t) => `${t.tipo}:${t.id}:${crypto.createHash('sha1').update(t.sistema + '\n' + t.usuario).digest('hex').slice(0, 12)}`;

/** Corre la tarea sin HTTP (para precalentar la caché). */
export async function ejecutar(tarea) {
  await cargarCache();
  const k = claveDe(tarea);
  if (cache[k]) return { texto: cache[k].texto, origen: 'cache' };
  if (!qvac.llmListo() || !permitidaRemota(tarea)) return { texto: tarea.plantilla(), origen: 'plantilla' };
  const t0 = Date.now();
  const texto = await qvac.generar({ sistema: tarea.sistema, usuario: tarea.usuario, predict: tarea.predict });
  cache[k] = { texto, ms: Date.now() - t0, fecha: new Date().toISOString() };
  guardarCache();
  return { texto, origen: 'qvac', ms: Date.now() - t0 };
}

/**
 * Ejecuta la tarea y entrega el texto por fragmentos con `onTexto(t)` (caché → QVAC → plantilla).
 * Lo usan el NDJSON de /api/ia/* y el chat (/api/chat). Devuelve { origen, ms_ia, texto }.
 */
export async function transmitir(tarea, onTexto, { regenerar = false, signal } = {}) {
  await cargarCache();
  const k = claveDe(tarea);
  let origen, msIa = null, texto = '';
  const emitir = (t) => { texto += t; onTexto(t); };
  try {
    if (!regenerar && cache[k]) {
      origen = 'cache';
      const txt = cache[k].texto;
      for (let i = 0; i < txt.length; i += 48) emitir(txt.slice(i, i + 48));
      msIa = cache[k].ms;
    } else if (!qvac.llmListo() || !permitidaRemota(tarea)) {
      origen = 'plantilla';
      emitir(tarea.plantilla());
    } else {
      origen = 'qvac';
      const t1 = Date.now();
      const generado = await qvac.generar({ sistema: tarea.sistema, usuario: tarea.usuario, predict: tarea.predict, onToken: emitir, signal });
      msIa = Date.now() - t1;
      if (generado.trim()) { cache[k] = { texto: generado, ms: msIa, fecha: new Date().toISOString() }; guardarCache(); }
      else { origen = 'plantilla'; emitir(tarea.plantilla()); }
    }
  } catch (e) {
    if (e instanceof Cancelado) {
      // «Detener»: no se guarda en caché una respuesta a medias.
      console.log(`[ia] ${tarea.tipo} cancelada por el usuario`);
      return { origen: 'cancelado', ms_ia: null, texto, modelo: qvac.MODELOS.llm, cancelado: true };
    }
    console.error('[ia]', tarea.tipo, e);
    origen = 'plantilla';
    emitir(`${texto ? '\n\n' : ''}(${mensajeAmable(e)} Resumen con los datos del modelo:)\n${tarea.plantilla()}`);
  }
  return { origen, ms_ia: msIa, texto, modelo: origen === 'plantilla' ? null : qvac.MODELOS.llm };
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
  const { origen, ms_ia: msIa, modelo } = await transmitir(tarea, (t) => linea({ tipo: 'texto', t }), { regenerar, signal: ctl.signal });
  if (vivo()) res.end(JSON.stringify({ tipo: 'fin', ms: Date.now() - t0, origen, ms_ia: msIa, modelo }) + '\n');
  console.log(`[ia] ${tarea.tipo} ${tarea.id} → ${origen} en ${Date.now() - t0} ms`);
}
