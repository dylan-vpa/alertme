import { ErrorHttp, leerBody } from './http.js';
import { exigir, usuarioDe } from './permisos.js';
import { decodificarFoto, leerCargaFoto, ubicacionAceptada } from '../fotos/entrada.js';
import { fotosDeInmueble, guardarFoto, iniciarAnalisis, leerFoto, leerImagen, revisarFoto } from '../fotos/almacen.js';
import { validarAnalisis } from '../ia/vision.js';

export function fotoAutorizada(ctx, id) {
  exigir(ctx, 'fotos');
  ctx.res.setHeader('Cache-Control', 'no-store');
  return leerFoto(id);
}

export function rutasFotos(r, datos) {
  const inmuebleValido = (id) => datos.inmuebles.some((x) => x.id_inmueble === id);

  r.get('/api/fotos', (ctx) => {
    exigir(ctx, 'fotos');
    ctx.res.setHeader('Cache-Control', 'no-store');
    const id = ctx.url.searchParams.get('id_inmueble');
    if (!inmuebleValido(id)) throw new ErrorHttp(400, 'Elija un inmueble válido.');
    return fotosDeInmueble(id);
  });
  r.post('/api/fotos', async (ctx) => {
    exigir(ctx, 'fotos');
    ctx.res.setHeader('Cache-Control', 'no-store');
    const body = await leerCargaFoto(ctx.req);
    const id = body.id_inmueble;
    if (id !== undefined && !inmuebleValido(id))
      throw new ErrorHttp(400, 'Elija un inmueble válido.');
    const foto = await guardarFoto(decodificarFoto(body.foto), {
      tipo: 'campo', id_inmueble: id, ubicacion: ubicacionAceptada(body),
    });
    iniciarAnalisis(foto);
    ctx.res.statusCode = 201;
    return foto;
  });
  r.get('/api/fotos/:id', (ctx) => fotoAutorizada(ctx, ctx.params.id));
  r.get('/api/fotos/:id/imagen', async (ctx) => {
    const foto = await fotoAutorizada(ctx, ctx.params.id);
    const buffer = await leerImagen(foto);
    ctx.res.writeHead(200, {
      'Content-Type': foto.mime,
      'Content-Length': buffer.length,
      'X-Content-Type-Options': 'nosniff',
    });
    ctx.res.end(buffer);
  });
  r.patch('/api/fotos/:id/revision', async (ctx) => {
    const foto = await fotoAutorizada(ctx, ctx.params.id);
    const body = await leerBody(ctx.req, 8192);
    const resultado = validarAnalisis(body?.resultado ?? (body?.confirmar === true ? foto.analisis : null));
    if (!resultado) throw new ErrorHttp(400, 'Escriba una descripción y una recomendación válidas para guardar la revisión.');
    return revisarFoto(foto.id, {
      ...usuarioDe(ctx.req, ctx.rol), fecha: new Date().toISOString(),
      estado: body?.resultado == null ? 'confirmada' : 'corregida', resultado,
    });
  });
}
