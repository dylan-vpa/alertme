// Base de conocimiento del territorio: una sola instancia por proceso y su estado de índice.
// Carpeta: KB_DIR (pruebas) › "kb" del territorio (territorios/<id>.json) › data/kb.
import { crearBase, fragmentosDe } from './base.js';
import * as qvac from '../ia/qvac.js';

let base = null;
let docsCache = null; // documentos leídos en la última reindexación
let fragmentos = [];
export const estadoKb = { estado: 'sin_cargar', documentos: 0, activos: 0, fragmentos: 0, indexados: 0, ultima: null, cambios: null, error: null };

export function baseKb(datos) {
  if (!base) base = crearBase(process.env.KB_DIR || datos?.territorio?.kb || 'data/kb');
  return base;
}

/** Fragmentos actuales (para construir el corpus al arrancar). */
export async function fragmentosKb(datos) {
  docsCache = await baseKb(datos).listar();
  fragmentos = fragmentosDe(docsCache);
  resumir();
  return fragmentos;
}

function resumir() {
  estadoKb.documentos = docsCache?.length ?? 0;
  estadoKb.activos = docsCache?.filter((d) => d.meta.activo).length ?? 0;
  estadoKb.fragmentos = fragmentos.length;
  estadoKb.indexados = fragmentos.filter((f) => qvac.indexado(f)).length;
  estadoKb.estado = qvac.estado.embeddings === 'listo'
    ? (estadoKb.indexados === estadoKb.fragmentos ? 'al_dia' : 'indexando')
    : qvac.estado.embeddings === 'apagado' ? 'solo_palabras' : 'esperando_modelo';
}

/** Estado del índice de la base (para la vista y GET /api/kb/estado). */
export function estadoIndiceKb() {
  resumir();
  return { ...estadoKb, modelo: qvac.MODELOS.embeddings, embeddings: qvac.estado.embeddings };
}

/** ¿Están todos los fragmentos del documento en el índice de embeddings? (para la lista de la vista). */
export function indexadoDoc(id) {
  if (qvac.estado.embeddings === 'apagado') return null; // IA=off: no hay índice que esperar
  const fs = fragmentos.filter((f) => f.kb_id === id);
  return fs.length ? fs.every((f) => qvac.indexado(f)) : null;
}

// Una sola reindexación a la vez; si llega otro cambio mientras tanto, se repite al terminar.
let enCurso = null, otraVez = false;
/**
 * Relee la base y reemplaza sus fragmentos en el corpus del chat. Los embeddings se calculan
 * solo para el texto nuevo o cambiado (caché por hash del texto en qvac.js).
 */
export function reindexarKb(datos) {
  if (enCurso) { otraVez = true; return enCurso; }
  enCurso = (async () => {
    try {
      do {
        otraVez = false;
        await fragmentosKb(datos);
        estadoKb.estado = 'indexando';
        const r = await qvac.actualizarGrupo('kb:', fragmentos);
        estadoKb.cambios = { embeddings_nuevos: r.nuevos, reusados: r.reusados, pendiente: r.pendiente };
        estadoKb.ultima = new Date().toISOString();
        estadoKb.error = null;
        resumir();
      } while (otraVez);
    } catch (e) {
      estadoKb.error = e.message; estadoKb.estado = 'error';
      console.error('[kb] reindexar', e);
    } finally { enCurso = null; }
    return estadoIndiceKb();
  })();
  return enCurso;
}

/** Solo para pruebas: olvida la instancia (otra carpeta KB_DIR). */
export function _reiniciarKb() { base = null; docsCache = null; fragmentos = []; }
