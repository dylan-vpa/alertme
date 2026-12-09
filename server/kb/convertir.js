// Convierte un archivo subido a Markdown, todo en local (sin internet):
//   PDF        → unpdf (pdf.js sin navegador): texto por página.
//   DOCX       → mammoth: HTML semántico → Markdown (títulos, listas, tablas, párrafos).
//   XLSX / CSV → exceljs / lector propio: cada hoja es una tabla Markdown con su título.
//   PPTX       → jszip: texto de cada diapositiva bajo «## Diapositiva n».
//   HTML       → Markdown (títulos, listas, tablas, enlaces); se quitan scripts y estilos.
//   MD / TXT   → tal cual.
//   PDF escaneado e imágenes → OCR local de QVAC (server/ia/ocr.js → extraerTextoOCR), texto por página.
// XLS (Excel 97-2003, formato binario) no se lee: se pide guardarlo como XLSX o CSV.
import path from 'node:path';
import { createRequire } from 'node:module';
import { createInflateRaw } from 'node:zlib';

// El OCR de QVAC lee JPEG, PNG y BMP. WEBP, TIFF y otros se rechazan antes, pidiendo convertirlos.
export const IMAGENES = ['.png', '.jpg', '.jpeg', '.bmp'];
const IMAGENES_SIN_OCR = ['.webp', '.tif', '.tiff', '.gif', '.heic', '.heif', '.avif'];
export const EXTENSIONES = ['.pdf', '.docx', '.xlsx', '.csv', '.pptx', '.html', '.htm', '.md', '.markdown', '.txt', ...IMAGENES];

// ------------------------------------------------------------------ OCR (QVAC, local)
/** Error con estado HTTP sugerido (la API lo respeta). */
const errorCon = (status, mensaje, extra = {}) => Object.assign(new Error(mensaje), { status, ...extra });

// Contrato de server/ia/ocr.js:
//   extraerTextoOCR(buffer, { tipo: 'pdf' | 'imagen', nombre? })
//     → { disponible: true, paginas: [{ n, texto }], motor, ms } | { disponible: false, motivo }
//     y lanza un Error con `code` si falla de verdad.
let ocrInyectado = null;
/** Solo para pruebas: reemplaza el OCR (null = volver al de QVAC). */
export function usarOCR(fn) { ocrInyectado = fn; }

async function ocr(buffer, tipo, nombre, total = null) {
  let fn = ocrInyectado;
  if (!fn) {
    try { fn = (await import('../ia/ocr.js')).extraerTextoOCR; } catch (e) {
      if (e.code !== 'ERR_MODULE_NOT_FOUND') throw e;
    }
  }
  let r = { disponible: false, motivo: 'el OCR local de QVAC aún no está instalado' };
  if (typeof fn === 'function') {
    try { r = await fn(buffer, { tipo, nombre }); } catch (e) {
      throw errorCon(422, `El OCR no pudo leer el archivo: ${e.message}`, { code: e.code ?? 'OCR_ERROR' });
    }
  }
  if (!r?.disponible) {
    throw errorCon(415, `${tipo === 'pdf' ? 'El PDF no tiene texto extraíble (parece escaneado)' : 'Las imágenes necesitan OCR'} y el OCR local no está disponible${r?.motivo ? ` (${r.motivo})` : ''}. Intente más tarde o súbalo como texto.`, { code: 'OCR_NO_DISPONIBLE' });
  }
  const paginas = [...(r.paginas ?? [])].sort((a, b) => a.n - b.n);
  const texto = (p) => String(p.texto ?? '').trim();
  if (!paginas.some(texto)) throw errorCon(422, 'El OCR no encontró texto en el archivo.', { code: 'OCR_VACIO' });
  const md = paginas.length === 1 && tipo === 'imagen'
    ? texto(paginas[0])
    : paginas.map((p) => (texto(p) ? `## Página ${p.n}\n\n${texto(p)}` : '')).filter(Boolean).join('\n\n');
  // El OCR lee como mucho OCR_MAX_PAGINAS (20): se avisa en el texto para que no quede incompleto sin saberlo.
  const leidas = paginas.length ? Math.max(...paginas.map((p) => p.n)) : 0;
  const incompleto = total && leidas < total;
  const nota = incompleto ? `

> Nota: el OCR leyó ${leidas} de ${total} páginas. Las páginas ${leidas + 1} a ${total} no están en este documento.` : '';
  return { markdown: md + nota, ocr: { motor: r.motor ?? 'QVAC', ms: r.ms ?? null, paginas: paginas.length, ...(total ? { total } : {}) } };
}
export const MAX_BYTES = 15 * 1024 * 1024;
export const MAX_FILAS = 2000; // por hoja; el resto se anota y no se copia

const ENTIDADES = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&nbsp;': ' ', '&apos;': "'" };
const desescapar = (s) => s.replace(/&(amp|lt|gt|quot|#39|nbsp|apos);/g, (m) => ENTIDADES[m]).replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)));
const sinEtiquetas = (s) => desescapar(s.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();

// ------------------------------------------------------------------ tablas
const celda = (v) => String(v ?? '').replace(/\r?\n/g, ' ').replace(/\|/g, '\\|').trim();

/** Filas (la primera es el encabezado) → tabla Markdown (GFM). */
export function tablaMarkdown(filas) {
  const ancho = Math.max(0, ...filas.map((f) => f.length));
  if (!ancho) return '';
  const norm = filas.map((f) => Array.from({ length: ancho }, (_, i) => celda(f[i])));
  const [cab, ...resto] = norm;
  const encabezado = cab.map((c, i) => c || `Columna ${i + 1}`);
  return [`| ${encabezado.join(' | ')} |`, `| ${encabezado.map(() => '---').join(' | ')} |`, ...resto.map((f) => `| ${f.join(' | ')} |`)].join('\n');
}

/** Quita filas y columnas vacías de los bordes de una hoja. */
function recortar(filas) {
  const llena = (f) => f.some((c) => String(c ?? '').trim());
  let f = filas.filter(llena);
  const ancho = Math.max(0, ...f.map((x) => x.length));
  const usadas = Array.from({ length: ancho }, (_, i) => f.some((x) => String(x[i] ?? '').trim()));
  const ultima = usadas.lastIndexOf(true);
  const primera = usadas.indexOf(true);
  return f.map((x) => x.slice(Math.max(primera, 0), ultima + 1));
}

function hojaAMarkdown(nombre, filas) {
  const f = recortar(filas);
  if (!f.length) return '';
  const extra = f.length - 1 - MAX_FILAS;
  const tabla = tablaMarkdown(f.slice(0, MAX_FILAS + 1));
  return `## ${nombre}\n\n${tabla}${extra > 0 ? `\n\n*(${extra} filas más no se copiaron; la hoja completa queda en el archivo original.)*` : ''}`;
}

/** CSV con separador detectado (coma, punto y coma o tabulador) y comillas. */
export function leerCsv(txt) {
  const t = txt.replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  const primera = t.split('\n', 1)[0];
  const sep = [';', '\t', ','].map((s) => [s, primera.split(s).length]).sort((a, b) => b[1] - a[1])[0][0];
  const filas = []; let fila = [], v = '', comillas = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (comillas) {
      if (c === '"' && t[i + 1] === '"') { v += '"'; i++; } else if (c === '"') comillas = false; else v += c;
    } else if (c === '"') comillas = true;
    else if (c === sep) { fila.push(v); v = ''; }
    else if (c === '\n') { fila.push(v); filas.push(fila); fila = []; v = ''; }
    else v += c;
  }
  if (v || fila.length) { fila.push(v); filas.push(fila); }
  return filas;
}

/** Valor visible de una celda de exceljs (fechas, fórmulas, texto enriquecido, enlaces). */
function valorCelda(c) {
  const v = c.value;
  if (v == null) return '';
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === 'object') {
    if ('result' in v) return v.result instanceof Date ? v.result.toISOString().slice(0, 10) : String(v.result ?? '');
    if ('richText' in v) return v.richText.map((r) => r.text).join('');
    if ('text' in v) return String(v.text);
    if ('error' in v) return String(v.error);
  }
  return c.text ?? String(v);
}

const MAX_EXCEL_BYTES = 60 * 1024 * 1024;
const MAX_HOJAS = 50;
const ERROR_EXCEL = 'No se pudo leer el Excel. Si es un .xls antiguo, guárdelo como .xlsx o .csv.';
const ERROR_HOJAS = 'El Excel tiene más de 50 hojas. Divídalo en varios archivos y súbalo de nuevo.';

async function revisarExcel(buffer) {
  // JSZip no expone públicamente los tamaños de todas las entradas del directorio central.
  const { default: ZipEntries } = await import('jszip/lib/zipEntries.js');
  const { default: utf8 } = await import('jszip/lib/utf8.js');
  const { default: utils } = await import('jszip/lib/utils.js');
  const zip = new ZipEntries({ decodeFileName: utf8.utf8decode });
  try { zip.load(buffer); } catch { throw new Error(ERROR_EXCEL); }
  let bytes = 0, hojas = 0;
  for (const entrada of zip.files) {
    const tamano = entrada.uncompressedSize;
    if (tamano < 0 || (bytes += tamano) > MAX_EXCEL_BYTES) {
      throw new Error('El Excel pasa de 60 MB descomprimido. Divídalo en archivos más pequeños y súbalo de nuevo.');
    }
    const nombre = utils.resolve(entrada.fileNameStr);
    if (!entrada.dir && /xl\/(?:work|chart|dialog|macro)sheets\/sheet\d+[.]xml/.test(nombre) && ++hojas > MAX_HOJAS) {
      throw new Error(ERROR_HOJAS);
    }
  }

  // Verifica las longitudes declaradas por separado, descartando la salida por bloques.
  // ExcelJS confiaría en ellas hasta después de inflar la entrada completa.
  for (const { decompressed, uncompressedSize, fileNameStr, dir } of zip.files) {
    const { compression, compressedContent } = decompressed;
    const esLibro = !dir && /^\/?xl\/workbook[.]xml$/.test(utils.resolve(fileNameStr));
    const guardado = compression.magic === '\0\0';
    let parser, decodificador, declaradas = 0;
    if (esLibro) {
      const { SaxesParser } = createRequire(import.meta.resolve('exceljs'))('saxes');
      parser = new SaxesParser({ xmlns: true });
      parser.on('opentag', (tag) => { if (tag.local === 'sheet') declaradas++; });
      decodificador = new TextDecoder();
    }
    let leidos = 0;
    try {
      if (guardado) {
        leidos = compressedContent.length;
        for (let i = 0; parser && i < leidos && declaradas <= MAX_HOJAS; i += 65536) {
          parser.write(decodificador.decode(compressedContent.subarray(i, i + 65536), { stream: true }));
        }
      } else {
        const flujo = createInflateRaw();
        flujo.end(compressedContent);
        for await (const bloque of flujo) {
          leidos += bloque.length;
          if (leidos > uncompressedSize) break;
          if (parser) parser.write(decodificador.decode(bloque, { stream: true }));
          if (declaradas > MAX_HOJAS) break;
        }
      }
      if (parser && leidos === uncompressedSize && declaradas <= MAX_HOJAS) parser.write(decodificador.decode()).close();
    } catch { throw new Error(ERROR_EXCEL); }
    if (declaradas > MAX_HOJAS) throw new Error(ERROR_HOJAS);
    if (leidos !== uncompressedSize) throw new Error('El Excel declara un tamaño descomprimido incorrecto. Guárdelo y súbalo de nuevo.');
  }
}

async function excelAMarkdown(buffer) {
  await revisarExcel(buffer);
  const { default: ExcelJS } = await import('exceljs');
  const libro = new ExcelJS.Workbook();
  try { await libro.xlsx.load(buffer); } catch { throw new Error(ERROR_EXCEL); }
  const partes = [];
  libro.eachSheet((hoja) => {
    if (hoja.state && hoja.state !== 'visible') return;
    const filas = [];
    hoja.eachRow({ includeEmpty: true }, (fila, n) => {
      const valores = [];
      fila.eachCell({ includeEmpty: true }, (c, col) => { valores[col - 1] = valorCelda(c); });
      filas[n - 1] = valores;
    });
    const md = hojaAMarkdown(hoja.name, Array.from(filas, (f) => f ?? []));
    if (md) partes.push(md);
  });
  return { markdown: partes.join('\n\n'), hojas: partes.length, titulo: libro.title || null };
}

// ------------------------------------------------------------------ HTML
/** HTML (mammoth o una página) → Markdown con títulos, listas, tablas, énfasis y enlaces. */
export function htmlAMarkdown(html) {
  return desescapar(html
    .replace(/<(script|style|head|noscript|svg)[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<table[^>]*>([\s\S]*?)<\/table>/gi, (_, t) => {
      const filas = [...t.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)].map((m) => [...m[1].matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/gi)].map((c) => sinEtiquetas(c[1])));
      return filas.length ? `\n\n${tablaMarkdown(filas).replace(/&/g, '&amp;').replace(/</g, '&lt;')}\n\n` : '';
    })
    .replace(/<h([1-6])[^>]*>([\s\S]*?)<\/h\1>/gi, (_, n, t) => `\n\n${'#'.repeat(Math.min(Number(n), 4))} ${sinEtiquetas(t)}\n\n`)
    .replace(/<a\s[^>]*href="(https?:[^"]+)"[^>]*>([\s\S]*?)<\/a>/gi, (_, u, t) => `[${sinEtiquetas(t)}](${u})`)
    .replace(/<(strong|b)>([\s\S]*?)<\/\1>/gi, '**$2**')
    .replace(/<(em|i)>([\s\S]*?)<\/\1>/gi, '*$2*')
    .replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, (_, t) => `\n- ${t.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim()}`)
    .replace(/<\/(ul|ol)>/gi, '\n\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|section|article)>/gi, '\n\n')
    .replace(/<[^>]+>/g, ''))
    .replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

// ------------------------------------------------------------------ PPTX
async function pptxAMarkdown(buffer) {
  const { default: JSZip } = await import('jszip');
  const zip = await JSZip.loadAsync(buffer);
  const diapositivas = Object.keys(zip.files).filter((f) => /^ppt\/slides\/slide\d+\.xml$/.test(f))
    .sort((a, b) => Number(a.match(/\d+/)[0]) - Number(b.match(/\d+/)[0]));
  const partes = [];
  for (const [i, f] of diapositivas.entries()) {
    const xml = await zip.file(f).async('string');
    const parrafos = [...xml.matchAll(/<a:p>([\s\S]*?)<\/a:p>/g)]
      .map((p) => desescapar([...p[1].matchAll(/<a:t>([\s\S]*?)<\/a:t>/g)].map((t) => t[1]).join('')).trim()).filter(Boolean);
    if (parrafos.length) partes.push(`## Diapositiva ${i + 1}: ${parrafos[0]}\n\n${parrafos.slice(1).join('\n\n')}`.trim());
  }
  return partes.join('\n\n');
}

// ------------------------------------------------------------------ PDF
/** Texto plano de un PDF (por página) → Markdown con un título por página. */
export function pdfAMarkdown(paginas) {
  return paginas.map((t, i) => {
    const limpio = String(t).replace(/[ \t]+/g, ' ').replace(/-\n(\w)/g, '$1').replace(/([^.:;\n])\n(?=[a-záéíóúñ])/g, '$1 ').trim();
    return limpio ? `## Página ${i + 1}\n\n${limpio}` : '';
  }).filter(Boolean).join('\n\n');
}

/**
 * @param nombre nombre del archivo (se usa la extensión)
 * @param buffer contenido
 * @returns {{ markdown: string, titulo: string | null, formato: string, hojas?: number }}
 */
export async function aMarkdown(nombre, buffer) {
  const ext = path.extname(nombre).toLowerCase();
  if (ext === '.xls') throw new Error('Los .xls (Excel 97-2003) no se pueden leer sin internet. Guárdelo como .xlsx o .csv y súbalo de nuevo.');
  if (IMAGENES_SIN_OCR.includes(ext)) throw new Error(`El OCR local lee imágenes PNG, JPG o BMP. Convierta la imagen ${ext.slice(1).toUpperCase()} a PNG o JPG y súbala de nuevo.`);
  if (!EXTENSIONES.includes(ext)) throw new Error(`Formato no admitido (${ext || 'sin extensión'}). Use PDF, Word, Excel, CSV, PowerPoint, HTML, imagen, MD o TXT.`);
  if (buffer.length > MAX_BYTES) throw new Error('El archivo pasa de 15 MB');
  let markdown = '', titulo = null, hojas, conOcr;
  if (ext === '.pdf') {
    const { extractText, getDocumentProxy, getMeta } = await import('unpdf');
    const pdf = await getDocumentProxy(new Uint8Array(buffer));
    const { text } = await extractText(pdf, { mergePages: false });
    markdown = pdfAMarkdown(Array.isArray(text) ? text : [text]);
    try { titulo = (await getMeta(pdf)).info?.Title?.trim() || null; } catch {}
    if (!markdown.trim()) ({ markdown, ocr: conOcr } = await ocr(buffer, 'pdf', nombre, pdf.numPages)); // escaneo: OCR local
  } else if (IMAGENES.includes(ext)) {
    ({ markdown, ocr: conOcr } = await ocr(buffer, 'imagen', nombre));
  } else if (ext === '.docx') {
    const mammoth = (await import('mammoth')).default;
    const { value } = await mammoth.convertToHtml({ buffer });
    markdown = htmlAMarkdown(value);
  } else if (ext === '.xlsx') {
    ({ markdown, titulo, hojas } = await excelAMarkdown(buffer));
  } else if (ext === '.csv') {
    markdown = hojaAMarkdown(path.basename(nombre, ext), leerCsv(buffer.toString('utf8')));
    hojas = markdown ? 1 : 0;
  } else if (ext === '.pptx') {
    markdown = await pptxAMarkdown(buffer);
  } else if (ext === '.html' || ext === '.htm') {
    const html = buffer.toString('utf8');
    titulo = sinEtiquetas(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? '') || null;
    markdown = htmlAMarkdown(html.match(/<body[^>]*>([\s\S]*)<\/body>/i)?.[1] ?? html);
  } else {
    markdown = buffer.toString('utf8').replace(/^﻿/, '').replace(/\r\n/g, '\n').trim();
  }
  if (!markdown.trim()) throw new Error('No se encontró texto en el archivo.');
  if (!titulo) titulo = markdown.match(/^#\s+(.+)$/m)?.[1]?.trim() ?? null;
  return { markdown, titulo, formato: ext.slice(1), ...(hojas !== undefined ? { hojas } : {}), ...(conOcr ? { ocr: conOcr } : {}) };
}
