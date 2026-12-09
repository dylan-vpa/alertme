// API de la base de conocimiento del chat (solo equipo de Prevención; ver permisos.js).
//   GET    /api/kb                lista (filtros: tipo, visibilidad, activo, q)
//   GET    /api/kb/estado         estado del índice de embeddings de la base
//   GET    /api/kb/registro       quién cambió qué y cuándo (filtros: id, limite)
//   GET    /api/kb/:id            documento con su texto en Markdown
//   POST   /api/kb                crear: { titulo, tipo, fuente, url, fecha, vigencia, visibilidad, resumen, texto }
//                                 o subir: { archivo: { nombre, base64 }, ...metadatos } (PDF, Word, Excel, CSV, PowerPoint, HTML, imágenes con OCR, MD, TXT → Markdown)
//   PUT    /api/kb/:id            editar texto y/o metadatos (incluye activo: false para desactivar)
//   DELETE /api/kb/:id            mover a la papelera
//   POST   /api/kb/convertir      vista previa: { archivo } → { markdown, titulo, formato, hojas?, fragmentos } sin guardar
//   POST   /api/kb/reindexar      forzar la reindexación (normalmente es automática tras cada cambio)
import path from 'node:path';
import { leerBody, ErrorHttp } from './http.js';
import { exigir, usuarioDe } from './permisos.js';
import { baseKb, reindexarKb, estadoIndiceKb, indexadoDoc } from '../kb/index.js';
import { trocear, TIPOS, VISIBILIDADES, VIGENCIAS } from '../kb/base.js';
import { aMarkdown, EXTENSIONES, MAX_BYTES } from '../kb/convertir.js';
import { normalizarTexto } from './privacidad.js';

const META = ['titulo', 'tipo', 'fuente', 'url', 'fecha', 'vigencia', 'visibilidad', 'resumen', 'activo'];
const elegir = (o) => Object.fromEntries(META.filter((k) => o[k] !== undefined).map((k) => [k, o[k]]));

function ficha(d) {
  const { meta } = d;
  return {
    ...meta, hash: d.hash, caracteres: d.texto.length, fragmentos: meta.activo ? trocear(d.texto).length : 0,
    indexado: meta.activo ? indexadoDoc(meta.id) : null,
  };
}

// Los errores de validación del almacén (Error simple) son 400 para el cliente.
const comoHttp = (e) => (e instanceof ErrorHttp ? e : new ErrorHttp(400, e.message));

export function rutasKb(r, datos) {
  const base = () => baseKb(datos);
  // Tras cada cambio se reindexa en segundo plano; se espera un momento para devolver el estado ya al día.
  const reindexar = () => Promise.race([reindexarKb(datos), new Promise((ok) => setTimeout(ok, 1500))]).then(() => estadoIndiceKb());

  r.get('/api/kb', async (ctx) => {
    exigir(ctx, 'kb_ver');
    const p = ctx.url.searchParams;
    const q = normalizarTexto(p.get('q') || '');
    let docs = (await base().listar()).map(ficha);
    if (p.get('tipo')) docs = docs.filter((d) => d.tipo === p.get('tipo'));
    if (p.get('visibilidad')) docs = docs.filter((d) => d.visibilidad === p.get('visibilidad'));
    if (p.get('activo')) docs = docs.filter((d) => String(d.activo) === p.get('activo'));
    if (q) docs = docs.filter((d) => normalizarTexto(`${d.titulo} ${d.fuente ?? ''} ${d.resumen ?? ''}`).includes(q));
    return { total: docs.length, documentos: docs, indice: estadoIndiceKb(), opciones: { tipos: TIPOS, visibilidades: VISIBILIDADES, vigencias: VIGENCIAS, extensiones: EXTENSIONES, max_mb: MAX_BYTES / 1048576 } };
  });

  r.get('/api/kb/estado', (ctx) => { exigir(ctx, 'kb_ver'); return estadoIndiceKb(); });

  r.get('/api/kb/registro', async (ctx) => {
    exigir(ctx, 'kb_ver');
    const p = ctx.url.searchParams;
    return { registro: await base().registro({ id: p.get('id') || undefined, limite: Math.min(Number(p.get('limite')) || 100, 1000) }) };
  });

  r.post('/api/kb/reindexar', async (ctx) => { exigir(ctx, 'kb_editar'); return reindexar(); });

  r.get('/api/kb/:id', async (ctx) => {
    exigir(ctx, 'kb_ver');
    const d = await base().obtener(ctx.params.id);
    if (!d) throw new ErrorHttp(404, `No existe el documento ${ctx.params.id}`);
    return { ...ficha(d), texto: d.texto, incluido: Boolean(d.meta.incluir) };
  });

  const LIMITE_SUBIDA = Math.ceil(MAX_BYTES * 1.4) + 4 * 1024 * 1024; // base64 + texto ya revisado
  async function convertir(archivo) {
    const { nombre, base64 } = archivo || {};
    if (!nombre || !base64) throw new ErrorHttp(400, 'archivo debe traer { nombre, base64 }');
    const buffer = Buffer.from(String(base64).replace(/^data:[^,]*,/, ''), 'base64');
    let conv;
    try { conv = await aMarkdown(nombre, buffer); } catch (e) { throw new ErrorHttp(e.status || 415, e.message); }
    const titulo = conv.titulo || path.basename(nombre, path.extname(nombre)).replace(/[_-]+/g, ' ');
    return { ...conv, titulo, original: { nombre: path.basename(nombre), buffer } };
  }

  // Vista previa: convierte sin guardar nada (ni original ni registro).
  r.post('/api/kb/convertir', async (ctx) => {
    exigir(ctx, 'kb_editar');
    const { archivo } = await leerBody(ctx.req, LIMITE_SUBIDA);
    const { original, ...conv } = await convertir(archivo);
    return { ...conv, nombre: original.nombre, bytes: original.buffer.length, caracteres: conv.markdown.length, fragmentos: trocear(conv.markdown).length };
  });

  r.post('/api/kb', async (ctx) => {
    exigir(ctx, 'kb_editar');
    const body = await leerBody(ctx.req, LIMITE_SUBIDA);
    const meta = elegir(body);
    let texto = typeof body.texto === 'string' ? body.texto : '';
    let original;
    if (body.archivo) {
      const conv = await convertir(body.archivo);
      if (!texto.trim()) texto = conv.markdown; // si llega texto, es la vista previa ya revisada
      if (!meta.titulo) meta.titulo = conv.titulo;
      original = conv.original;
    }
    let d;
    try { d = await base().crear({ meta, texto, original }, usuarioDe(ctx.req, ctx.rol)); } catch (e) { throw comoHttp(e); }
    ctx.res.statusCode = 201;
    return { documento: { ...ficha(d), texto: d.texto }, indice: await reindexar() };
  });

  r.put('/api/kb/:id', async (ctx) => {
    exigir(ctx, 'kb_editar');
    const body = await leerBody(ctx.req, 4 * 1024 * 1024);
    const cambios = elegir(body);
    if (typeof body.texto === 'string') cambios.texto = body.texto;
    let d;
    try { d = await base().actualizar(ctx.params.id, cambios, usuarioDe(ctx.req, ctx.rol)); } catch (e) { throw comoHttp(e); }
    if (!d) throw new ErrorHttp(404, `No existe el documento ${ctx.params.id}`);
    return { documento: { ...ficha(d), texto: d.texto }, indice: await reindexar() };
  });

  r.delete('/api/kb/:id', async (ctx) => {
    exigir(ctx, 'kb_editar');
    const ok = await base().eliminar(ctx.params.id, usuarioDe(ctx.req, ctx.rol));
    if (!ok) throw new ErrorHttp(404, `No existe el documento ${ctx.params.id}`);
    return { eliminado: ctx.params.id, papelera: true, indice: await reindexar() };
  });
}
