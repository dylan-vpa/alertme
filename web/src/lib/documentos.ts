// Documentos descargables en PDF (server/documentos): plan por zona, plan territorial y ficha para la familia.
import { cabecerasCsrf } from './sesion';
import type { Rol } from './types';

function pedir(ruta: string, rol: Rol, cuerpo?: Record<string, unknown>, html = false) {
  return fetch(cuerpo || !html ? ruta : `${ruta}?formato=html`, {
    method: cuerpo ? 'POST' : 'GET', credentials: 'same-origin',
    headers: { 'X-Rol': rol, ...(cuerpo ? { 'Content-Type': 'application/json', ...cabecerasCsrf() } : {}) },
    body: cuerpo ? JSON.stringify({ ...cuerpo, formato: html ? 'html' : 'pdf' }) : undefined,
  });
}

/** Imprime una página HTML completa desde un marco oculto (para «Guardar como PDF» del navegador). */
export function imprimirHtml(html: string) {
  const marco = document.createElement('iframe');
  marco.setAttribute('aria-hidden', 'true');
  marco.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
  marco.srcdoc = html;
  marco.onload = () => { marco.contentWindow?.focus(); marco.contentWindow?.print(); setTimeout(() => marco.remove(), 60_000); };
  document.body.appendChild(marco);
}

/** La página del documento, para la vista previa. */
export async function htmlDocumento(ruta: string, rol: Rol, cuerpo?: Record<string, unknown>): Promise<string> {
  const r = await pedir(ruta, rol, cuerpo, true);
  if (!r.ok) throw new Error((await r.json().catch(() => null))?.error ?? `HTTP ${r.status}`);
  return r.text();
}

/** Descarga el PDF. Si el equipo no puede armarlo, abre la impresión del navegador con el mismo diseño. */
export async function descargarDocumento(ruta: string, rol: Rol, nombre: string, cuerpo?: Record<string, unknown>): Promise<'pdf' | 'impresion'> {
  const r = await pedir(ruta, rol, cuerpo);
  if (r.ok) {
    const url = URL.createObjectURL(await r.blob());
    const a = Object.assign(document.createElement('a'), { href: url, download: nombre.endsWith('.pdf') ? nombre : `${nombre}.pdf` });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
    return 'pdf';
  }
  const fallo = await r.json().catch(() => null);
  if (r.status === 503) { imprimirHtml(await htmlDocumento(ruta, rol, cuerpo)); return 'impresion'; }
  throw new Error(fallo?.error ?? `HTTP ${r.status}`);
}
