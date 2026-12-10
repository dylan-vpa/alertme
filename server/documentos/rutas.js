// Documentos descargables con diseño de imprenta (PDF en A4).
//   GET  /api/documentos/plan            → plan territorial completo                · Prevención y Campo
//   GET  /api/documentos/plan/:id_zona   → plan de una zona                         · Prevención y Campo
//   POST /api/documentos/ficha           → ficha para la familia {id_inmueble, texto} · Prevención
// ?formato=html devuelve la página (vista previa o impresión desde el navegador); por defecto, PDF.
// El PDF lo arma el navegador del equipo (pdf.js). Si no hay, responde 503 con codigo «sin_navegador».
import { ErrorHttp, leerBody } from '../api/http.js';
import { planTerritorial } from '../datos/territorial.js';
import { htmlFicha } from './ficha.js';
import { aPdf } from './pdf.js';
import { htmlPlanGeneral, htmlPlanZona } from './plan.js';

const archivo = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase();

async function enviar(ctx, html, nombre, { env, clave, formato }) {
  const { res } = ctx;
  res.setHeader('Cache-Control', 'no-store');
  if (formato === 'html') { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(html); return; }
  let pdf;
  try { pdf = await aPdf(html, { env, clave }); } catch (e) { throw new ErrorHttp(503, 'No se pudo armar el PDF en este equipo.', { codigo: 'pdf_fallo', detalle: String(e.message).slice(0, 200) }); }
  if (!pdf) throw new ErrorHttp(503, 'Este equipo no tiene Chrome ni Edge para armar el PDF. Use «Imprimir» y elija «Guardar como PDF».', { codigo: 'sin_navegador' });
  res.writeHead(200, { 'Content-Type': 'application/pdf', 'Content-Length': pdf.length, 'Content-Disposition': `attachment; filename="${nombre}.pdf"` });
  res.end(pdf);
}

export function rutasDocumentos(r, datos, { env = process.env } = {}) {
  const prevencionOCampo = (ctx) => { if (ctx.rol !== 'funcionario' && ctx.rol !== 'campo') throw new ErrorHttp(403, 'Solo los equipos de Prevención y Campo pueden descargar el plan.'); };
  let plan = null;
  const elPlan = () => (plan ??= planTerritorial(datos));
  const dia = () => new Date().toISOString().slice(0, 10);

  r.get('/api/documentos/plan', async (ctx) => {
    prevencionOCampo(ctx);
    const formato = ctx.url.searchParams.get('formato');
    await enviar(ctx, htmlPlanGeneral(datos, elPlan(), { imprimir: ctx.url.searchParams.has('imprimir') }), 'plan-de-prevencion-territorial', { env, formato, clave: `plan:${dia()}` });
  });
  r.get('/api/documentos/plan/:id_zona', async (ctx) => {
    prevencionOCampo(ctx);
    const z = datos.plan.find((x) => x.id_zona.toUpperCase() === ctx.params.id_zona.toUpperCase());
    if (!z) throw new ErrorHttp(404, `No existe la zona ${ctx.params.id_zona}`);
    const formato = ctx.url.searchParams.get('formato');
    await enviar(ctx, htmlPlanZona(datos, elPlan(), z.id_zona, { imprimir: ctx.url.searchParams.has('imprimir') }), `plan-${archivo(z.id_zona)}-${archivo(z.nombre_zona)}`, { env, formato, clave: `zona:${z.id_zona}:${dia()}` });
  });
  r.post('/api/documentos/ficha', async (ctx) => {
    if (ctx.rol !== 'funcionario') throw new ErrorHttp(403, 'Solo el equipo de Prevención puede generar la ficha para la familia.');
    const { id_inmueble, texto, formato } = await leerBody(ctx.req);
    const x = datos.inmuebles.find((i) => i.id_inmueble.toUpperCase() === String(id_inmueble ?? '').toUpperCase());
    if (!x) throw new ErrorHttp(404, `No existe el inmueble ${id_inmueble}`);
    await enviar(ctx, htmlFicha(datos, x, String(texto ?? '').slice(0, 6000)), `ficha-familia-${archivo(x.id_inmueble)}`, { env, formato });
  });
}
