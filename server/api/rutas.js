// Rutas de la API REST (ver contrato/CONTRATO.md y docs/api.md).
import { crearRouter, json, leerBody, ErrorHttp } from './http.js';
import { agregar, hogarSinTelefono, hogarFuncionario, inmuebleCampo, normalizarTexto, NIVELES } from './privacidad.js';
import { visitasPendientes, leerVisitas, validarVisita, guardarVisita } from './visitas.js';
import { alertasLluvia } from './alertas.js';
import { alertaCap } from './cap.js';
import { propagacionPublica, propagacionFuncionario } from '../datos/propagacion.js';
import { estadoIA, MODELOS, tareas, responder } from '../ia/index.js';
import { crearChat } from './chat.js';
import { rutasKb } from './kb.js';
import { estadoServicios } from './servicios.js';
import { elegirProveedor } from '../ia/fabric.js';
import { rutasVoz } from './voz.js';
import { registrarPublico } from './publico.js';
import { registrarUbicacion } from './ubicacion.js';
import { rutasCiudadania } from './ciudadania.js';
import { fotoAutorizada, rutasFotos } from './fotos.js';
import { rutasNotificaciones } from './notificaciones.js';
import { rutasMonitoreo } from '../monitoreo/rutas.js';
import { rutasDocumentos } from '../documentos/rutas.js';
import { exigir } from './permisos.js';
import { alertasLluviaReal, climaPublico, climaZonas } from '../clima/openmeteo.js';
import { rutasAgente } from '../agente/rutas.js';
import { rutasCampanas } from '../campanas/rutas.js';
import { rutasCanales } from '../canales/rutas.js';
import { fuenteDatosAbiertos, resumenDatosAbiertos } from '../datos_abiertos/index.js';
import { rutasCasos } from './casos.js';
import { serieAnual, resumenFinanciero } from '../datos/escenarios.js';

const soloFuncionario = (ctx) => {
  if (ctx.rol !== 'funcionario')
    throw new ErrorHttp(403, 'Solo el rol funcionario puede ver datos por inmueble u hogar (Ley 1581 de 2012). Envíe la cabecera X-Rol: funcionario.');
};
// Funcionario de campo o equipo de prevención: datos físicos de los inmuebles y visitas técnicas.
const conInmuebles = (ctx) => {
  if (ctx.rol !== 'funcionario' && ctx.rol !== 'campo')
    throw new ErrorHttp(403, 'El rol público solo ve cifras por zona o barrio (Ley 1581 de 2012). Envíe la cabecera X-Rol: funcionario o X-Rol: campo.');
};
const sinHogares = ({ hogares, ...x }) => x; // eslint-disable-line no-unused-vars
const igual = (a, b) => normalizarTexto(a) === normalizarTexto(b);

export function crearRutas(datos, opcionesNotificaciones) {
  const r = crearRouter();
  rutasNotificaciones(r, datos, opcionesNotificaciones);
  rutasMonitoreo(r, datos, opcionesNotificaciones);
  rutasDocumentos(r, datos, opcionesNotificaciones);
  rutasCasos(r);
  const inmueble = (id) => datos.inmuebles.find((x) => x.id_inmueble.toUpperCase() === String(id).toUpperCase());
  const zonaIds = new Set(datos.plan.map((z) => z.id_zona));

  r.get('/api/estado', () => ({
    ia: estadoIA(), modelos: MODELOS,
    datos: { inmuebles: datos.inmuebles.length, zonas: zonaIds.size, hogares: datos.hogares.length, modelo: datos.modelo.version },
  }));
  // Servicios e integraciones (vista Configuración): solo funcionario y sin secretos.
  r.get('/api/servicios', (ctx) => { soloFuncionario(ctx); return estadoServicios(datos); });
  // Contexto del municipio con datos abiertos de datos.gov.co (agregados, con fuente y fecha). Solo Prevención.
  r.get('/api/datos-abiertos', (ctx) => { exigir(ctx, 'datos_abiertos'); return resumenDatosAbiertos(datos); });
  r.get('/api/datos-abiertos/:fuente', (ctx) => { exigir(ctx, 'datos_abiertos'); return fuenteDatosAbiertos(datos, ctx.params.fuente); });
  // Interruptor de Configuración «Inferencia: este equipo | Fabric del evento». Solo Prevención; vive en memoria.
  r.post('/api/ia/proveedor', async (ctx) => {
    soloFuncionario(ctx);
    const { proveedor } = await leerBody(ctx.req);
    const p = elegirProveedor(proveedor);
    console.log(`[ia] inferencia cambiada a ${p === 'fabric' ? 'QVAC Fabric del evento' : 'este equipo'}`);
    return estadoServicios(datos).ia.inferencia;
  });
  r.get('/api/zonas', () => datos.zonas);
  r.get('/api/indicadores', () => datos.indicadores);
  // Cifras por año para «Indicadores y meta»: histórico (muestra), el año en curso y la proyección con y sin plan.
  r.get('/api/indicadores/anual', () => serieAnual(datos));
  r.get('/api/finanzas', (ctx) => { exigir(ctx, 'finanzas'); return resumenFinanciero(datos); });
  r.get('/api/plan', () => datos.plan);
  r.get('/api/modelo', () => datos.modelo);

  // Calidad de datos (validación en cada carga). Funcionario: resumen + registro completo
  // (?regla=&tabla=&accion=&id=&zona= para filtrar el registro). Campo: resumen + registro sin la tabla hogares
  // (ni sus ejemplos). Público: solo agregados, sin ids ni ejemplos.
  const zonaDeInmueble = new Map(datos.inmuebles.map((x) => [x.id_inmueble, x.id_zona]));
  r.get('/api/calidad', ({ url, rol }) => {
    const { registro, por_regla, contraste_real: cr, ...resumen } = datos.calidad;
    if (rol === 'publico') {
      // Contraste con la geografía real: solo cifras agregadas (sin ids ni casos).
      const contraste = cr && !cr.error ? (({ casos, ...x }) => x)(cr) : cr; // eslint-disable-line no-unused-vars
      return { ...resumen, contraste_real: contraste, por_regla: por_regla.map(({ ejemplo, ...x }) => x) }; // eslint-disable-line no-unused-vars
    }
    resumen.contraste_real = cr;
    const permitida = (t) => rol === 'funcionario' || t !== 'hogares';
    const f = (k) => url.searchParams.get(k);
    const zona = f('zona') && f('zona').toUpperCase();
    const visibles = registro.filter((x) => permitida(x.tabla));
    const filas = visibles.filter((x) => (!f('regla') || x.regla === f('regla')) && (!f('tabla') || x.tabla === f('tabla')) &&
      (!f('accion') || x.accion === f('accion')) && (!f('id') || x.id_registro.toUpperCase() === f('id').toUpperCase()) &&
      (!zona || (x.tabla === 'inmuebles' && zonaDeInmueble.get(x.id_registro) === zona)));
    return { ...resumen, por_regla: por_regla.map((x) => (permitida(x.tabla) ? x : (({ ejemplo, ...y }) => y)(x))), total_registro: visibles.length, registro: filas }; // eslint-disable-line no-unused-vars
  });

  r.get('/api/agregados', ({ url }) => {
    const por = url.searchParams.get('por') || 'zona';
    if (!['zona', 'barrio'].includes(por)) throw new ErrorHttp(400, 'El parámetro "por" debe ser "zona" o "barrio".');
    return agregar(datos, por);
  });

  r.get('/api/inmuebles', (ctx) => {
    conInmuebles(ctx);
    const q = ctx.url.searchParams;
    const f = { zona: q.get('zona'), barrio: q.get('barrio'), localidad: q.get('localidad'), tipo: q.get('tipo'), nivel: q.get('nivel') };
    if (f.nivel && !NIVELES.includes(f.nivel)) throw new ErrorHttp(400, `nivel debe ser uno de: ${NIVELES.join(', ')}`);
    return datos.inmuebles.filter((x) =>
      (!f.zona || igual(x.id_zona, f.zona)) && (!f.barrio || igual(x.barrio, f.barrio)) && (!f.localidad || igual(x.localidad, f.localidad)) &&
      (!f.tipo || x.tipo_amenaza === f.tipo) && (!f.nivel || x.nivel === f.nivel)).map(ctx.rol === 'campo' ? inmuebleCampo : sinHogares);
  });

  r.get('/api/inmuebles/:id', (ctx) => {
    conInmuebles(ctx);
    const x = inmueble(ctx.params.id);
    if (!x) throw new ErrorHttp(404, `No existe el inmueble ${ctx.params.id}`);
    if (ctx.rol === 'campo') return inmuebleCampo(x); // sin hogares, SISBÉN, tenencia ni teléfonos
    return { ...sinHogares(x), hogares: datos.hogares.filter((h) => h.id_inmueble === x.id_inmueble).map(hogarSinTelefono) };
  });

  // Hogares (datos sensibles): solo el equipo de prevención, con el teléfono enmascarado.
  r.get('/api/hogares', (ctx) => {
    if (ctx.rol !== 'funcionario')
      throw new ErrorHttp(403, 'Solo el equipo de prevención (X-Rol: funcionario) puede ver los hogares (Ley 1581 de 2012).');
    const q = ctx.url.searchParams;
    const id = q.get('inmueble'), zona = q.get('zona');
    const ids = zona ? new Set(datos.inmuebles.filter((x) => igual(x.id_zona, zona)).map((x) => x.id_inmueble)) : null;
    return datos.hogares.filter((h) => (!id || igual(h.id_inmueble, id)) && (!ids || ids.has(h.id_inmueble))).map(hogarFuncionario);
  });

  // Visitas técnicas (funcionario de campo y equipo de prevención).
  r.get('/api/visitas/pendientes', async (ctx) => {
    conInmuebles(ctx);
    const zona = ctx.url.searchParams.get('zona');
    if (zona && !zonaIds.has(zona.toUpperCase())) throw new ErrorHttp(404, `No existe la zona ${zona}`);
    return visitasPendientes(datos, { zona, registradas: await leerVisitas() });
  });
  r.get('/api/visitas', async (ctx) => {
    conInmuebles(ctx);
    return leerVisitas();
  });
  r.post('/api/visitas', async (ctx) => {
    conInmuebles(ctx);
    const body = await leerBody(ctx.req);
    const v = validarVisita(body, datos);
    if (body.fotoId !== undefined) {
      const foto = await fotoAutorizada(ctx, body.fotoId);
      if (foto.tipo !== 'campo' || foto.id_inmueble !== v.id_inmueble)
        throw new ErrorHttp(400, 'Adjunte una foto de este inmueble.');
      v.fotoId = foto.id;
    }
    const guardada = await guardarVisita(v, ctx.rol);
    ctx.res.statusCode = 201;
    return guardada;
  });

  // Propagación en cascada. Funcionario: completo. Público: solo agregados por zona y el tramo de
  // cauce o el área (sin ids, sin coordenadas de inmuebles, sin puntos de vivienda). Ley 1581 de 2012.
  r.get('/api/propagacion', ({ url, rol }) => {
    const zona = url.searchParams.get('zona');
    const vista = rol === 'funcionario' ? propagacionFuncionario : propagacionPublica;
    if (!zona) return (datos.propagacion ?? []).map(vista);
    const z = (datos.propagacion ?? []).find((p) => igual(p.id_zona, zona));
    if (!z) throw new ErrorHttp(404, `No hay propagación para la zona ${zona}`);
    return vista(z);
  });

  r.get('/api/clima/zonas', (ctx) => { exigir(ctx, 'clima_zonas'); return climaZonas(datos); });
  // Fuente principal: lluvia real de Open-Meteo (hora actual + 24 h). Con `fecha_hora`, el histórico del reto,
  // etiquetado así, con el pronóstico real vigente en `pronostico` (o null si no hay ningún dato de clima).
  r.get('/api/alertas/lluvia', async ({ url }) => {
    const fechaHora = url.searchParams.get('fecha_hora');
    if (!fechaHora) return alertasLluviaReal(datos);
    let pronosticos = new Map();
    try {
      pronosticos = new Map((await climaZonas(datos)).zonas.map((z) => [z.id_zona, climaPublico(z)]));
    } catch (e) {
      if (e.detalles?.codigo !== 'CLIMA_SIN_DATOS') throw e;
    }
    return alertasLluvia(datos, fechaHora).map((fila) => ({ ...fila, pronostico: pronosticos.get(fila.id_zona) ?? null }));
  });

  // CAP 1.2 (OASIS): alerta agregada por zona, sin datos personales → ambos roles.
  r.get('/api/alertas/lluvia/cap', async ({ url, res }) => {
    const out = await alertaCap(datos, { fechaHora: url.searchParams.get('fecha_hora'), zona: url.searchParams.get('zona') });
    if (!out) throw new ErrorHttp(404, `No existe la zona ${url.searchParams.get('zona')}`);
    res.writeHead(200, { 'Content-Type': 'application/xml; charset=utf-8', 'X-CAP-Zonas-En-Alerta': String(out.zonas) });
    res.end(out.xml);
  });

  // ---- IA local (NDJSON en streaming) ----
  r.post('/api/ia/explicar', async (ctx) => {
    soloFuncionario(ctx);
    const { id_inmueble, regenerar } = await leerBody(ctx.req);
    const x = inmueble(id_inmueble);
    if (!x) throw new ErrorHttp(404, `No existe el inmueble ${id_inmueble}`);
    await responder(ctx.res, tareas.explicar(datos, x), { regenerar });
  });

  r.post('/api/ia/plan-zona', async (ctx) => {
    soloFuncionario(ctx);
    const { id_zona, regenerar } = await leerBody(ctx.req);
    const z = datos.plan.find((p) => p.id_zona === id_zona);
    if (!z) throw new ErrorHttp(404, `No existe la zona ${id_zona}`);
    await responder(ctx.res, tareas.planZona(datos, z), { regenerar });
  });

  r.post('/api/ia/ficha-familia', async (ctx) => {
    soloFuncionario(ctx);
    const { id_inmueble, regenerar } = await leerBody(ctx.req);
    const x = inmueble(id_inmueble);
    if (!x) throw new ErrorHttp(404, `No existe el inmueble ${id_inmueble}`);
    await responder(ctx.res, tareas.fichaFamilia(datos, x), { regenerar });
  });

  r.post('/api/ia/preguntar', async (ctx) => {
    const { pregunta, regenerar } = await leerBody(ctx.req);
    if (!pregunta || !String(pregunta).trim()) throw new ErrorHttp(400, 'Falta la pregunta');
    const t = await tareas.preguntar(datos, String(pregunta).slice(0, 500), ctx.rol);
    await responder(ctx.res, t, { regenerar, extra: { rol: ctx.rol, busqueda: t.busqueda } });
  });

  // ---- API pública de la landing: solo agregados por barrio o zona (server/api/publico.js) ----
  registrarPublico(r, datos, opcionesNotificaciones);
  registrarUbicacion(r, datos, opcionesNotificaciones);
  // ---- Lo que la ciudadanía consultó y quién se inscribió (solo Prevención), e integraciones en tiempo real ----
  rutasCiudadania(r, datos, opcionesNotificaciones);

  // ---- Chat que maneja el mapa (protocolo de stream UI del AI SDK; ver docs/chat.md) ----
  r.post('/api/chat', crearChat(datos));

  // ---- Base de conocimiento del chat (solo Prevención; ver api/kb.js y permisos.js) ----
  rutasKb(r, datos);

  // ---- Voz con IA local (todos los roles; ver api/voz.js) ----
  rutasVoz(r);
  rutasFotos(r, datos);

  // ---- Flujos de análisis y ajustes del agente (solo Prevención; ver server/agente) ----
  rutasAgente(r, datos);

  // ---- Campañas con plantillas y alerta temprana urgente; agente ciudadano por SMS, WhatsApp y llamada ----
  rutasCampanas(r, datos, opcionesNotificaciones);
  rutasCanales(r, datos, opcionesNotificaciones);

  return async function manejar(req, res, url, rol) {
    const m = r.buscar(req.method, url.pathname);
    if (!m) return json(res, { error: `Ruta no encontrada: ${req.method} ${url.pathname}` }, 404);
    if (m.metodoNoPermitido) return json(res, { error: `Método ${req.method} no permitido en ${url.pathname}` }, 405);
    const out = await m.fn({ req, res, url, rol, params: m.params });
    if (out !== undefined && !res.headersSent) json(res, out, res.statusCode || 200);
  };
}
