// OCR local con QVAC (ggml-ocr) para imágenes y PDF escaneados. Todo en memoria: nada se guarda en disco.
//
// Firma (la usa server/kb/convertir.js cuando un PDF no trae texto o el archivo es una imagen):
//   import { extraerTextoOCR } from '../ia/ocr.js';
//   const r = await extraerTextoOCR(buffer, { tipo: 'pdf' | 'imagen', nombre?: 'archivo.png' });
//   r = { disponible: true, paginas: [{ n, texto }], motor, ms }      (texto por página; n empieza en 1)
//     | { disponible: false, motivo }                                 (modelo sin descargar o IA=off; no lanza)
// Un error real (archivo corrupto, formato que el motor no lee, worker caído) lanza Error con
// `code` = 'OCR_ERROR' o el nombre del error tipado de QVAC (p. ej. 'WorkerCrashedError'), y `.mensaje` en español.
//
// El motor de QVAC lee JPEG, PNG y BMP. Los PDF escaneados se pasan a imágenes por página con unpdf
// (extractImages → PNG en memoria). WEBP y TIFF no los lee el motor: lanzan OCR_ERROR con ese motivo.
// Motor: docTR por defecto (12,6 MB, Apache 2.0); IA_OCR_MODELO=easyocr usa EasyOCR latino (98,5 MB).
import { loadModel, ocr } from '@qvac/sdk';
import { CATALOGO, asegurar, disponibilidad, elegido, olvidar, usar } from './catalogo.js';
import { conReintento, NoDisponible, traducirError } from './errores.js';

const MAX_PAGINAS = Number(process.env.OCR_MAX_PAGINAS || 20);
const MAX_BYTES = 15 * 1024 * 1024;

let cola = Promise.resolve();
const enCola = (fn) => { const r = cola.then(fn, fn); cola = r.catch(() => {}); return r; };

/** Formato real por los primeros bytes (no se confía solo en la extensión). */
export function firma(buf) {
  if (buf.length >= 5 && buf.toString('ascii', 0, 5) === '%PDF-') return 'pdf';
  if (buf.length >= 8 && buf.readUInt32BE(0) === 0x89504e47) return 'png';
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.length >= 2 && buf.toString('ascii', 0, 2) === 'BM') return 'bmp';
  if (buf.length >= 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  if (buf.length >= 4 && (buf.toString('ascii', 0, 4) === 'II*\0' || buf.toString('ascii', 0, 4) === 'MM\0*')) return 'tif';
  return null;
}

export function estadoOCR() {
  const id = elegido('ocr');
  return { ...disponibilidad(id), modelo: CATALOGO[id].nombre, id, experimental: true };
}

function errorOcr(mensaje, causa) {
  const t = causa ? traducirError(causa) : null;
  const code = t && t.codigo !== 'desconocido' ? t.tipo : 'OCR_ERROR';
  return Object.assign(new Error(mensaje), { code, mensaje, cause: causa });
}

function cargar(id) {
  const [reconocedor, detector] = CATALOGO[id].archivos;
  const doctr = id === 'ocr_doctr';
  return loadModel({
    modelSrc: reconocedor,
    modelConfig: {
      ...(doctr ? { pipelineType: 'doctr' } : { pipelineType: 'easyocr', langList: ['es', 'en'] }),
      detectorModelSrc: detector,
      backendDevice: 'cpu',
      contrastRetry: false,
      recognizerBatchSize: 1,
    },
  });
}

async function ocrImagen(modelId, imagen) {
  const { blocks } = ocr({ modelId, image: imagen, options: { paragraph: true } });
  return unirEnLineas(await blocks);
}

/**
 * docTR devuelve una palabra por bloque. Las agrupa en líneas por su posición vertical (bbox) y las ordena de
 * izquierda a derecha. bbox puede venir como [x1, y1, x2, y2] o [x, y, ancho, alto]: ambos dan arriba y alto.
 */
export function unirEnLineas(bloques) {
  const items = bloques.map((b) => ({ t: String(b.text || '').trim(), c: b.bbox })).filter((x) => x.t);
  if (!items.length) return '';
  if (!items.every((x) => Array.isArray(x.c) && x.c.length === 4)) return items.map((x) => x.t).join('\n');
  const cajas = items.map(({ t, c: [a, b, , d] }) => {
    const alto = d > b ? d - b : d;
    return { t, x: a, y: b + alto / 2, alto: Math.max(1, alto) };
  }).sort((p, q) => p.y - q.y);
  const altos = cajas.map((x) => x.alto).sort((p, q) => p - q);
  const tol = altos[Math.floor(altos.length / 2)] * 0.5;
  const lineas = [];
  for (const k of cajas) {
    const l = lineas[lineas.length - 1];
    if (l && Math.abs(k.y - l.y) <= tol) { l.p.push(k); l.y = (l.y * (l.p.length - 1) + k.y) / l.p.length; }
    else lineas.push({ y: k.y, p: [k] });
  }
  return lineas.map((l) => l.p.sort((p, q) => p.x - q.x).map((x) => x.t).join(' ')).join('\n');
}

/** Imágenes de cada página de un PDF escaneado (PNG en memoria), la más grande primero. */
async function imagenesPdf(buffer) {
  const { getDocumentProxy, extractImages } = await import('unpdf');
  const pdf = await getDocumentProxy(new Uint8Array(buffer));
  const paginas = [];
  for (let p = 1; p <= Math.min(pdf.numPages, MAX_PAGINAS); p++) {
    const imgs = await extractImages(pdf, p, { format: 'png' }).catch(() => []);
    paginas.push(imgs.filter((x) => x.width >= 200 && x.height >= 200).sort((a, b) => b.width * b.height - a.width * a.height).map((x) => Buffer.from(x.data)));
  }
  return paginas;
}

/**
 * @param {Buffer} buffer archivo completo (no se guarda)
 * @param {{ tipo: 'pdf' | 'imagen', nombre?: string }} opciones
 * @returns {Promise<{ disponible: true, paginas: { n: number, texto: string }[], motor: string, ms: number }
 *                 | { disponible: false, motivo: string }>}
 */
export async function extraerTextoOCR(buffer, { tipo, nombre } = {}) {
  const id = elegido('ocr');
  const d = disponibilidad(id);
  if (!d.disponible) return { disponible: false, motivo: d.motivo };
  if (!Buffer.isBuffer(buffer) || !buffer.length) throw errorOcr('El archivo está vacío.');
  if (buffer.length > MAX_BYTES) throw errorOcr('El archivo pasa de 15 MB.');
  const real = firma(buffer);
  const esPdf = real === 'pdf' || (!real && tipo === 'pdf');
  if (!esPdf && !['png', 'jpg', 'bmp'].includes(real)) {
    const fmt = real || (nombre?.split('.').pop() ?? 'desconocido');
    throw errorOcr(`El OCR local solo lee JPEG, PNG y BMP (y PDF escaneados). Este archivo es ${String(fmt).toUpperCase()}: conviértalo a PNG o JPEG.`);
  }
  const t0 = Date.now();
  try {
    return await enCola(async () => {
      const correr = (img) => conReintento(async () => {
        const modelId = await asegurar(id, () => cargar(id));
        usar(id);
        return ocrImagen(modelId, img);
      }, { antes: async () => olvidar(id) });
      let paginas;
      if (esPdf) {
        let imgsPorPagina;
        try { imgsPorPagina = await imagenesPdf(buffer); } catch (e) { throw errorOcr('No se pudo leer el PDF (¿está dañado?).', e); }
        paginas = [];
        for (let i = 0; i < imgsPorPagina.length; i++) {
          const partes = [];
          for (const img of imgsPorPagina[i]) partes.push(await correr(img));
          paginas.push({ n: i + 1, texto: partes.filter(Boolean).join('\n') });
        }
      } else {
        paginas = [{ n: 1, texto: await correr(buffer) }];
      }
      return { disponible: true, paginas, motor: CATALOGO[id].nombre, ms: Date.now() - t0 };
    });
  } catch (e) {
    if (e instanceof NoDisponible) return { disponible: false, motivo: e.motivo };
    if (e.mensaje && e.code) throw e;
    throw errorOcr(traducirError(e).codigo === 'desconocido' ? 'El OCR local no pudo leer el archivo.' : traducirError(e).mensaje, e);
  }
}
