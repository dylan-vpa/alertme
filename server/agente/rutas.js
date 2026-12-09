// API de los flujos del agente (pestaña «Agente» de Configuración). Solo el equipo de Prevención.
//   GET  /api/agente/flujos                    lista (con el catálogo para la interfaz)
//   GET  /api/agente/flujos/:id                flujo completo
//   PUT  /api/agente/flujos/:id                guardar una versión nueva (parcial o completo; `version` evita pisar cambios)
//   POST /api/agente/flujos/:id/probar         corrida en seco con los datos de la demo (opcional: { flujo } en edición). No envía nada.
//   GET  /api/agente/flujos/:id/historial      versiones, de la más nueva a la más vieja
//   POST /api/agente/flujos/:id/restaurar      { version } → nueva versión igual a esa
//   GET  /api/agente/bitacora                  quién cambió qué (?id=&limite=)
//   GET  /api/agente/ajustes · PUT /api/agente/ajustes   tono, citar fuentes, máximo de viviendas por respuesta
// Las mutaciones pasan por la capa de auth: con sesión exigen el token CSRF (cabecera X-CSRF).
import { leerBody, ErrorHttp } from '../api/http.js';
import { usuarioDe } from '../api/permisos.js';
import {
  fijarDatos, listarFlujos, obtenerFlujo, guardarFlujo, historialFlujo, restaurarVersion, probarFlujo, validarFlujo,
  bitacora, ajustesAgente, guardarAjustes, catalogo, variablesEjemplo, ErrorValidacion,
} from './flujos.js';

const soloPrevencion = (ctx) => {
  if (ctx.rol !== 'funcionario' && ctx.rol !== 'admin')
    throw new ErrorHttp(403, 'Solo el equipo de Prevención puede ver y editar los flujos del agente. Inicie sesión con un usuario de Prevención.');
};
const comoHttp = (e) => {
  if (e instanceof ErrorValidacion) return Object.assign(new ErrorHttp(400, e.message), { errores: e.errores });
  return e;
};

export function rutasAgente(r, datos) {
  fijarDatos(datos);
  const exigirFlujo = async (id) => {
    const f = await obtenerFlujo(id);
    if (!f) throw new ErrorHttp(404, `No existe el flujo «${id}».`);
    return f;
  };
  // Los errores de validación devuelven también la lista, para mostrarlos uno por uno.
  const conErrores = (fn) => async (ctx) => {
    try { return await fn(ctx); } catch (e) {
      const h = comoHttp(e);
      if (h.errores) { ctx.res.statusCode = 400; return { error: h.message, errores: h.errores }; }
      throw h;
    }
  };

  r.get('/api/agente/flujos', async (ctx) => {
    soloPrevencion(ctx);
    return { flujos: await listarFlujos(), catalogo: catalogo(), ejemplo: variablesEjemplo(datos) };
  });

  r.get('/api/agente/bitacora', async (ctx) => {
    soloPrevencion(ctx);
    const p = ctx.url.searchParams;
    return { bitacora: await bitacora({ id: p.get('id') || undefined, limite: Math.min(Number(p.get('limite')) || 100, 500) }) };
  });

  r.get('/api/agente/ajustes', async (ctx) => { soloPrevencion(ctx); return ajustesAgente(); });
  r.put('/api/agente/ajustes', conErrores(async (ctx) => {
    soloPrevencion(ctx);
    return guardarAjustes(await leerBody(ctx.req), usuarioDe(ctx.req, ctx.rol));
  }));

  r.get('/api/agente/flujos/:id', async (ctx) => { soloPrevencion(ctx); return exigirFlujo(ctx.params.id); });

  r.put('/api/agente/flujos/:id', conErrores(async (ctx) => {
    soloPrevencion(ctx);
    await exigirFlujo(ctx.params.id);
    return guardarFlujo(ctx.params.id, await leerBody(ctx.req), usuarioDe(ctx.req, ctx.rol), datos);
  }));

  r.post('/api/agente/flujos/:id/probar', conErrores(async (ctx) => {
    soloPrevencion(ctx);
    const guardado = await exigirFlujo(ctx.params.id);
    const body = await leerBody(ctx.req);
    // Se puede probar el borrador que se está editando, sin guardarlo: se valida igual que al guardar.
    let flujo = guardado;
    if (body && body.flujo) {
      const { version, actualizado, actualizado_por, ...resto } = body.flujo; // eslint-disable-line no-unused-vars
      flujo = { ...validarFlujo(resto, guardado, datos), version: null };
    }
    return probarFlujo(flujo, datos);
  }));

  r.get('/api/agente/flujos/:id/historial', async (ctx) => {
    soloPrevencion(ctx);
    await exigirFlujo(ctx.params.id);
    return { versiones: await historialFlujo(ctx.params.id) };
  });

  r.post('/api/agente/flujos/:id/restaurar', conErrores(async (ctx) => {
    soloPrevencion(ctx);
    await exigirFlujo(ctx.params.id);
    const { version } = await leerBody(ctx.req);
    if (!Number.isInteger(version)) throw new ErrorHttp(400, 'Indique la versión a restaurar (número entero).');
    return restaurarVersion(ctx.params.id, version, usuarioDe(ctx.req, ctx.rol), datos);
  }));
}
