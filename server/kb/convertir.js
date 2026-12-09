// Convierte un archivo subido (PDF, DOCX, MD o TXT) a Markdown, todo en local.
//   PDF  → unpdf (pdf.js sin navegador): texto por página.
//   DOCX → mammoth: HTML semántico → Markdown simple (títulos, listas, párrafos).
import path from 'node:path';

export const EXTENSIONES = ['.pdf', '.docx', '.md', '.markdown', '.txt'];
export const MAX_BYTES = 15 * 1024 * 1024;

const ENTIDADES = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&nbsp;': ' ' };
const desescapar = (s) => s.replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (m) => ENTIDADES[m]);

/** HTML sencillo (el de mammoth) → Markdown. */
export function htmlAMarkdown(html) {
  return desescapar(html
    .replace(/<h([1-6])[^>]*>([\s\S]*?)<\/h\1>/gi, (_, n, t) => `\n\n${'#'.repeat(Math.min(Number(n), 4))} ${t.replace(/<[^>]+>/g, '').trim()}\n\n`)
    .replace(/<(strong|b)>([\s\S]*?)<\/\1>/gi, '**$2**')
    .replace(/<(em|i)>([\s\S]*?)<\/\1>/gi, '*$2*')
    .replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, (_, t) => `\n- ${t.replace(/<[^>]+>/g, '').trim()}`)
    .replace(/<\/(ul|ol)>/gi, '\n\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n\n')
    .replace(/<[^>]+>/g, ''))
    .replace(/\n{3,}/g, '\n\n').trim();
}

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
 * @returns {{ markdown: string, titulo: string | null }}
 */
export async function aMarkdown(nombre, buffer) {
  const ext = path.extname(nombre).toLowerCase();
  if (!EXTENSIONES.includes(ext)) throw new Error(`Formato no admitido (${ext || 'sin extensión'}). Use PDF, DOCX, MD o TXT.`);
  if (buffer.length > MAX_BYTES) throw new Error('El archivo pasa de 15 MB');
  let markdown = '', titulo = null;
  if (ext === '.pdf') {
    const { extractText, getDocumentProxy, getMeta } = await import('unpdf');
    const pdf = await getDocumentProxy(new Uint8Array(buffer));
    const { text } = await extractText(pdf, { mergePages: false });
    markdown = pdfAMarkdown(Array.isArray(text) ? text : [text]);
    try { titulo = (await getMeta(pdf)).info?.Title?.trim() || null; } catch {}
    if (!markdown.trim()) throw new Error('El PDF no tiene texto extraíble (¿es un escaneo?). Súbalo como texto o pase OCR antes.');
  } else if (ext === '.docx') {
    const mammoth = (await import('mammoth')).default;
    const { value } = await mammoth.convertToHtml({ buffer });
    markdown = htmlAMarkdown(value);
  } else {
    markdown = buffer.toString('utf8').replace(/^﻿/, '').replace(/\r\n/g, '\n').trim();
  }
  if (!titulo) titulo = markdown.match(/^#\s+(.+)$/m)?.[1]?.trim() ?? null;
  return { markdown, titulo };
}
