// API de los flujos del agente (pestaña «Agente» de Configuración). Solo el equipo de Prevención.
//   GET  /api/agente/flujos                     lista, catálogo, valores de ejemplo y estado de las conexiones
//   GET  /api/agente/flujos/:id                 flujo completo
//   PUT  /api/agente/flujos/:id                 guardar una versión nueva (parcial o completo; `version` evita pisar cambios)
//   POST /api/agente/flujos/:id/vista-previa    qué pasaría ahora con el clima real (opcional { flujo } en edición). NO envía.
//   POST /api/agente/flujos/:id/ejecutar        correrlo de verdad ahora: crea el borrador (o envía si no lleva aprobación)
//   GET  /api/agente/flujos/:id/historial       versiones, de la más nueva a la más vieja
//   POST /api/agente/flujos/:id/restaurar       { version } → nueva versión igual a esa
//   GET  /api/agente/ejecuciones                bandeja: avisos esperando aprobación y resultados (?id=&limite=)
//   POST /api/agente/ejecuciones/:id/aprobar    aprobación humana (exige sesión de Prevención) → envía por la mensajería real
//   POST /api/agente/ejecuciones/:id/cancelar   descartar un borrador
//   GET  /api/agente/conexiones                 clima, canales y motor automático: qué está listo y qué falta configurar
//   GET  /api/agente/bitacora · GET|PUT /api/agente/ajustes
// Las mutaciones pasan por la capa de auth: con sesión exigen el token CSRF (cabecera X-CSRF).
import { leerBody, ErrorHttp } from '../api/http.js';
import { usuarioDe } from '../api/permisos.js';
import {
  fijarDatos, listarFlujos, obtenerFlujo, guardarFlujo, historialFlujo, restaurarVersion, validarFlujo,
  bitacora, ajustesAgente, guardarAjustes, catalogo, variablesZona, ErrorValidacion,
} from './flujos.js';
import { vistaPreviaFlujo, ejecutarFlujo, aprobarEjecucion, cancelarEjecucion, listarEjecuciones, estadoMotor } from './motor.js';
import { leerClima, estadoCanales } from './conectores.js';
import { CANALES_FLUJO } from './catalogo.js';

const soloPrevencion = (ctx) => {
  if (ctx.rol !== 'funcionario' && ctx.rol !== 'admin')
    throw new ErrorHttp(403, 'Solo el equipo de Prevención puede ver y editar los flujos del agente. Inicie sesión con un usuario de Prevención.');
};

/** Valores para la vista previa del editor de plantillas: la zona con más viviendas críticas, sin cifras de lluvia inventadas. */
function variablesEjemplo(datos) {
  const z = [...datos.plan].sort((a, b) => a.orden - b.orden).find((p) => p.umbral_lluvia_mm_h != null && p.umbral_lluvia_mm_h !== '') ?? datos.plan[0];
  if (!z) return null;
  const v = datos.inmuebles.filter((x) => x.id_zona === z.id_zona).sort((a, b) => b.puntaje - a.puntaje)[0] ?? null;
  return { interno: variablesZona(datos, z, { vivienda: v }), hogares: variablesZona(datos, z, { vivienda: v, hogares: true }), zona: z.nombre_zona };
}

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
      if (e instanceof ErrorValidacion) { ctx.res.statusCode = 400; return { error: e.message, errores: e.errores }; }
      throw e;
    }
  };

  r.get('/api/agente/flujos', async (ctx) => {
    soloPrevencion(ctx);
    return { flujos: await listarFlujos(), catalogo: catalogo(), ejemplo: variablesEjemplo(datos) };
  });

  r.get('/api/agente/conexiones', async (ctx) => {
    soloPrevencion(ctx);
    const clima = await leerClima(datos);
    return {
      clima: clima.ok ? { listo: true, fuente: clima.fuente, actualizado_en: clima.actualizado_en, desactualizado: clima.desactualizado, zonas: clima.zonas.size } : { listo: false, problema: clima.problema },
      canales: await estadoCanales(Object.keys(CANALES_FLUJO)),
      motor: estadoMotor(),
    };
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

  r.post('/api/agente/flujos/:id/vista-previa', conErrores(async (ctx) => {
    soloPrevencion(ctx);
    const guardado = await exigirFlujo(ctx.params.id);
    const body = await leerBody(ctx.req);
    // Se puede ver el borrador que se está editando, sin guardarlo: se valida igual que al guardar.
    let flujo = guardado;
    if (body && body.flujo) {
      const { version, actualizado, actualizado_por, ...resto } = body.flujo; // eslint-disable-line no-unused-vars
      flujo = { ...validarFlujo(resto, guardado, datos), version: null };
    }
    return vistaPreviaFlujo(flujo, datos);
  }));

  r.post('/api/agente/flujos/:id/ejecutar', async (ctx) => {
    soloPrevencion(ctx);
    await exigirFlujo(ctx.params.id);
    const out = await ejecutarFlujo(ctx.params.id, datos, { origen: 'manual', quien: usuarioDe(ctx.req, ctx.rol) });
    if (out.creada) ctx.res.statusCode = 201;
    return out;
  });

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

  r.get('/api/agente/ejecuciones', async (ctx) => {
    soloPrevencion(ctx);
    const p = ctx.url.searchParams;
    ctx.res.setHeader('Cache-Control', 'no-store');
    return { ejecuciones: await listarEjecuciones({ id: p.get('id') || undefined, limite: Math.min(Number(p.get('limite')) || 50, 300) }) };
  });

  // Aprobación humana: la hace una persona con sesión propia; no vale la cabecera del modo de pruebas.
  r.post('/api/agente/ejecuciones/:id/aprobar', async (ctx) => {
    soloPrevencion(ctx);
    if (!ctx.req.usuario) throw new ErrorHttp(403, 'Para aprobar un envío, inicie sesión con su cuenta de Prevención: la aprobación queda a su nombre.');
    return aprobarEjecucion(ctx.params.id, datos, usuarioDe(ctx.req, ctx.rol));
  });

  r.post('/api/agente/ejecuciones/:id/cancelar', async (ctx) => {
    soloPrevencion(ctx);
    return cancelarEjecucion(ctx.params.id, usuarioDe(ctx.req, ctx.rol));
  });
}
