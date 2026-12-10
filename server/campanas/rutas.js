// Campañas de Prevención por SMS, WhatsApp y llamada con plantillas, y la alerta temprana urgente.
//   GET    /api/campanas/plantillas            → plantillas, tipos, variables y límites por canal
//   POST   /api/campanas/plantillas            → crea una plantilla
//   PUT    /api/campanas/plantillas/:id        → edita (las de fábrica también)
//   DELETE /api/campanas/plantillas/:id        → borra una propia o restaura una de fábrica
//   POST   /api/campanas/audiencia             → { barrios?, zonas?, canales } → conteos por canal (sin números)
//   GET    /api/campanas/alerta-urgente        → zonas con lluvia real sobre el umbral y sus barrios (Open-Meteo)
//   POST   /api/campanas/borrador              → { plantilla, barrios?, zonas?, canales } → borrador con vista previa
//   POST   /api/campanas/:id/aprobar           → con sesión de Prevención: envía por el proveedor configurado
//   (cancelar y la bitácora son las de /api/notificaciones: comparten el mismo registro)
// Solo Prevención (rol funcionario). Nada se envía sin la aprobación de una persona con sesión, y si falta la llave
// del proveedor el borrador responde 503 «Falta configurar …» (server/notificaciones/proveedores.js).
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { ErrorHttp, leerBody } from '../api/http.js';
import { exigir } from '../api/permisos.js';
import { aceptaNotificaciones, enmascararTelefono, normalizarTexto } from '../api/privacidad.js';
import { mapearCanal } from '../notificaciones/canales.js';
import { configurarNotificaciones, enviar, errorConfiguracion, E164, NOMBRES_PROVEEDOR } from '../notificaciones/proveedores.js';
import { bitacoraCompartida } from '../notificaciones/almacen.js';
import { listaBarrios, resumenBarrio } from '../api/publico.js';
import { alertasLluviaReal } from '../clima/openmeteo.js';
import {
  CANALES_CAMPANA, MAX_CANAL, TIPOS, VARIABLES, FABRICA, listarPlantillas, obtenerPlantilla, crearPlantilla,
  editarPlantilla, borrarPlantilla, textoCanal,
} from './plantillas.js';

const VIGENCIA_MS = 30 * 60_000;
const NOMBRE_CANAL = { sms: 'SMS', whatsapp: 'WhatsApp', llamada: 'Llamada' };
const AMENAZA_TXT = { inundacion: 'inundación', deslizamiento: 'deslizamiento', incendio_forestal: 'incendio forestal' };
const ACCION = {
  inundacion: 'Aléjese de arroyos y cauces, no los cruce y suba a un lugar alto.',
  deslizamiento: 'Si ve grietas que crecen u oye crujidos, salga hacia un lugar seguro, lejos de la ladera.',
  incendio_forestal: 'No queme nada, aléjese del humo y siga las indicaciones de los bomberos.',
};
const dec = (v) => (v === null || v === undefined || Number.isNaN(v) ? 'sin dato' : String(Math.round(v * 10) / 10).replace('.', ','));

/** Texto de «cómo pedir ayuda» por canal: solo si el agente ciudadano puede recibir mensajes en este servidor. */
export function textoResponder(canal, env = process.env) {
  if (env.NOTIF_ENTRANTES !== '1') return '';
  if (canal === 'sms') return 'Responda AYUDA para saber que hacer.';
  if (canal === 'whatsapp') return 'Escríbanos AYUDA y le decimos qué hacer.';
  return '';
}

/** Variables de un barrio: solo cifras agregadas y lluvia real por zona; nunca datos de una vivienda o un hogar. */
export async function variablesBarrio(datos, barrio, canal, env = process.env) {
  const r = await resumenBarrio(datos, barrio);
  const zonas = r?.zonas ?? [];
  const principal = zonas[0];
  let lluvia = null, umbral = null;
  for (const z of zonas) {
    if (!z.lluvia) continue;
    const mm = Math.max(z.lluvia.lluvia_mm_h ?? 0, z.lluvia.max_24h_mm_h ?? 0);
    if (lluvia === null || mm > lluvia) { lluvia = mm; umbral = z.lluvia.umbral_mm_h ?? null; }
  }
  const tipo = principal?.tipo_amenaza ?? 'inundacion';
  return {
    barrio: r?.barrio ?? barrio,
    zonas: zonas.map((z) => z.nombre_zona).join(', ') || 'su zona',
    amenaza: AMENAZA_TXT[tipo] ?? 'inundación',
    nivel: (r?.nivel ?? 'sin dato').replace('_', ' '),
    accion: ACCION[tipo] ?? ACCION.inundacion,
    lluvia_mm_h: dec(lluvia), umbral_mm_h: dec(umbral),
    linea_emergencia: '123',
    responder: textoResponder(canal, env),
  };
}

/** Barrios de la campaña: los elegidos y los de las zonas elegidas, validados contra el territorio. */
function barriosDe(datos, { barrios = [], zonas = [] }) {
  if (!Array.isArray(barrios) || !Array.isArray(zonas)) throw new ErrorHttp(400, 'barrios y zonas deben ser listas.');
  const validos = new Map(listaBarrios(datos).map((b) => [normalizarTexto(b.nombre), b.nombre]));
  const out = new Set();
  const malos = [];
  for (const b of barrios.slice(0, 200)) {
    const n = validos.get(normalizarTexto(b));
    if (n) out.add(n); else malos.push(String(b).slice(0, 40));
  }
  for (const id of zonas.slice(0, 50)) {
    const z = datos.plan.find((x) => normalizarTexto(x.id_zona) === normalizarTexto(id));
    if (!z) { malos.push(String(id).slice(0, 20)); continue; }
    for (const b of z.barrios ?? []) { const n = validos.get(normalizarTexto(b)); if (n) out.add(n); }
    for (const x of datos.inmuebles) if (x.id_zona === z.id_zona && x.barrio) out.add(x.barrio);
  }
  if (malos.length) throw new ErrorHttp(400, `No están en el territorio: ${malos.join(', ')}.`);
  if (!out.size) throw new ErrorHttp(400, 'Elija al menos un barrio o una zona.');
  return [...out].sort((a, b) => a.localeCompare(b, 'es'));
}

function canalesDe(canales) {
  if (!Array.isArray(canales) || !canales.length) throw new ErrorHttp(400, 'Elija al menos un canal: sms, whatsapp o llamada.');
  const malos = canales.filter((c) => !CANALES_CAMPANA.includes(c));
  if (malos.length) throw new ErrorHttp(400, `Canal no reconocido: ${malos.join(', ')}.`);
  return CANALES_CAMPANA.filter((c) => canales.includes(c));
}

/** Hogares del territorio con consentimiento en esos barrios, con el canal de su preferencia. */
function hogaresDe(datos, barrios) {
  const b = new Set(barrios);
  const barrioDe = new Map(datos.inmuebles.map((x) => [x.id_inmueble, x.barrio]));
  return datos.hogares.filter((h) => b.has(barrioDe.get(h.id_inmueble)) && aceptaNotificaciones(h))
    .map((h) => ({ h, barrio: barrioDe.get(h.id_inmueble), canal: mapearCanal(h.canal_contacto_preferido) }));
}

/** Conteo por canal de quienes recibirían la campaña: ciudadanos inscritos y hogares con consentimiento. */
export function audiencia(datos, db, barrios, canales) {
  const filas = Object.fromEntries(canales.map((c) => [c, { canal: c, nombre: NOMBRE_CANAL[c], inscritos: 0, hogares: 0 }]));
  for (const i of db.inscritos(barrios)) if (filas[i.canal]) filas[i.canal].inscritos++;
  let sinCanal = 0;
  for (const { canal } of hogaresDe(datos, barrios)) if (filas[canal]) filas[canal].hogares++; else if (!canal) sinCanal++;
  return { barrios, canales: Object.values(filas), hogares_sin_canal: sinCanal };
}

/**
 * Plan de envío. En «prueba» va solo a NOTIF_NUMEROS_PRUEBA (con el texto del primer barrio); en «real», a los
 * inscritos y a los hogares con consentimiento y teléfono verificado. Los hogares de la muestra nunca reciben.
 */
async function preparar(datos, db, config, disponibles, { plantilla, barrios, canales, env }) {
  const orden = plantilla.urgente ? ['llamada', 'sms', 'whatsapp'].filter((c) => canales.includes(c)) : canales;
  const prefijo = config.modo === 'prueba' ? 'PRUEBA. ' : '';
  const textos = new Map(); // `${canal}|${barrio}` → texto final
  const texto = async (canal, barrio) => {
    const k = `${canal}|${barrio}`;
    if (!textos.has(k)) textos.set(k, textoCanal(canal, plantilla.textos[canal], await variablesBarrio(datos, barrio, canal, env), prefijo));
    return textos.get(k);
  };
  const sinTexto = orden.filter((c) => !plantilla.textos[c]);
  if (sinTexto.length) throw new ErrorHttp(400, `La plantilla no tiene texto para: ${sinTexto.map((c) => NOMBRE_CANAL[c]).join(', ')}.`);

  const vista_previa = [];
  for (const c of orden) {
    const t = await texto(c, barrios[0]);
    vista_previa.push({
      canal: c, nombre: NOMBRE_CANAL[c], mensaje: t, ejemplo_barrio: barrios[0], caracteres: t.length, max: MAX_CANAL[c],
      proveedor: NOMBRES_PROVEEDOR[config.proveedores[c]] ?? 'Sin proveedor',
      configuracion: config.faltantes[c].length ? errorConfiguracion(config, [c]).message : null,
    });
  }

  const inscritos = db.inscritos(barrios).filter((i) => orden.includes(i.canal));
  const hogares = hogaresDe(datos, barrios).filter((x) => orden.includes(x.canal));
  const candidatos = config.modo === 'prueba'
    ? orden.flatMap((canal) => [...(config.numerosPorCanal[canal] ?? config.numeros)].map((telefono) => ({ canal, telefono, barrio: barrios[0], prueba: true })))
    : [
      ...inscritos.map((i) => ({ canal: i.canal, telefono: i.telefono, barrio: i.barrio, inscrito: true })),
      ...hogares.map(({ h, barrio, canal }) => ({ canal, barrio, telefono: datos.telefonosNotificacion?.get(h.id_hogar) ?? null, enmascarado: h.telefono_enmascarado })),
    ].sort((a, b) => orden.indexOf(a.canal) - orden.indexOf(b.canal));

  const vistos = new Set();
  let intentos = 0;
  const destinos = [];
  for (const { canal, telefono, barrio, prueba, inscrito, enmascarado } of candidatos) {
    const fila = { canal, barrio, telefono: enmascararTelefono(telefono) ?? (enmascarado ? '••••' : null), ...(prueba && { prueba: true }) };
    let motivo;
    if (!prueba && !inscrito && datos.contactosSinteticos) motivo = 'El hogar pertenece a los datos sintéticos de muestra.';
    else if (!E164.test(telefono ?? '')) motivo = 'Sin teléfono verificado en formato internacional.';
    else if (config.modo === 'prueba' && !(config.numerosPorCanal[canal] ?? config.numeros).has(telefono)) motivo = 'El número no está autorizado para pruebas.';
    else if (config.faltantes[canal].length) motivo = errorConfiguracion(config, [canal]).message;
    else if (vistos.has(`${canal}:${telefono}`)) motivo = 'El destino ya está incluido en este canal.';
    else if (intentos >= disponibles) motivo = 'Se alcanzó el tope diario de avisos.';
    if (motivo) { destinos.push({ fila: { ...fila, estado: 'rechazado', motivo } }); continue; }
    vistos.add(`${canal}:${telefono}`);
    intentos++;
    const mensaje = await texto(canal, barrio);
    destinos.push({
      fila: { ...fila, estado: 'pendiente', proveedor: config.proveedores[canal] },
      envio: { canal, destino: telefono, mensaje, ...(canal === 'whatsapp' && { plantilla: config.plantilla, variables: { 1: mensaje } }) },
    });
  }
  if (!intentos && orden.every((c) => config.faltantes[c].length)) throw errorConfiguracion(config, orden);
  return {
    canales: orden, vista_previa, intentos, destinos,
    destinatarios: inscritos.length + hogares.length, inscritos: inscritos.length, hogares: hogares.length,
  };
}

function fichaPublica({ huella, reservados, resultados, ...f }, ahora = Date.now()) {
  if (resultados) f.resultados = resultados.map(({ proveedor_id, ...r }) => r); // eslint-disable-line no-unused-vars
  if (f.estado === 'borrador' && Date.parse(f.vence_en) <= ahora) return { ...f, estado: 'vencido' };
  return f;
}

/** Zonas con lluvia real (Open-Meteo, ahora o en 24 h) sobre su umbral y los barrios que cubren. */
export async function propuestaUrgente(datos, alertas = alertasLluviaReal) {
  let filas;
  try { filas = await alertas(datos); } catch (e) {
    if (e?.detalles?.codigo === 'CLIMA_SIN_DATOS') return { disponible: false, motivo: 'Sin conexión al servicio de clima: no hay lluvia real para proponer la alerta.', zonas: [], barrios: [] };
    throw e;
  }
  const zonas = filas.filter((f) => f.en_alerta).map((f) => ({
    id_zona: f.id_zona, nombre_zona: f.nombre_zona, tipo_amenaza: f.tipo_amenaza,
    lluvia_mm_h: f.lluvia_mm_h, max_24h_mm_h: f.pronostico?.max_24h_mm_h ?? null, umbral_mm_h: f.umbral,
  }));
  const barrios = zonas.length ? barriosDe(datos, { zonas: zonas.map((z) => z.id_zona) }) : [];
  return {
    disponible: true, plantilla: 'alerta-temprana-urgente', canales: CANALES_CAMPANA, zonas, barrios,
    actualizado_en: filas[0]?.actualizado_en ?? null, desactualizado: !!filas[0]?.desactualizado,
    mensaje: zonas.length
      ? `${zonas.length} ${zonas.length === 1 ? 'zona tiene' : 'zonas tienen'} lluvia real sobre el umbral: ${zonas.map((z) => z.nombre_zona).join(', ')}.`
      : 'Ninguna zona tiene lluvia real sobre su umbral ahora ni en las próximas 24 h. Puede preparar la alerta a mano eligiendo barrios o zonas.',
  };
}

export function rutasCampanas(r, datos, { env = process.env, fetchImpl, almacen, alertas } = {}) {
  let db = almacen;
  const bitacora = () => db ??= bitacoraCompartida(env.NOTIF_DB);
  const clave = randomBytes(32);
  const huella = (config, plan) => createHmac('sha256', clave).update(JSON.stringify([
    config.modo, [...config.numeros].sort(), config.confirmado, config.limite, config.proveedores, config.faltantes,
    config.plantilla, plan.canales, plan.destinos.map((d) => [d.fila, d.envio?.mensaje ?? null]),
  ])).digest('hex');

  r.get('/api/campanas/plantillas', async (ctx) => {
    exigir(ctx, 'notificaciones');
    return { plantillas: await listarPlantillas(), tipos: TIPOS, variables: VARIABLES, max: MAX_CANAL, fabrica: FABRICA.map((f) => f.id) };
  });
  r.post('/api/campanas/plantillas', async (ctx) => {
    exigir(ctx, 'notificaciones');
    ctx.res.statusCode = 201;
    return crearPlantilla(await leerBody(ctx.req, 16 * 1024), ctx.req.usuario?.usuario);
  });
  r.put('/api/campanas/plantillas/:id', async (ctx) => {
    exigir(ctx, 'notificaciones');
    return editarPlantilla(ctx.params.id, await leerBody(ctx.req, 16 * 1024), ctx.req.usuario?.usuario);
  });
  r.delete('/api/campanas/plantillas/:id', (ctx) => { exigir(ctx, 'notificaciones'); return borrarPlantilla(ctx.params.id); });

  r.post('/api/campanas/audiencia', async (ctx) => {
    exigir(ctx, 'notificaciones');
    const b = (await leerBody(ctx.req)) ?? {};
    return audiencia(datos, bitacora(), barriosDe(datos, b), canalesDe(b.canales ?? CANALES_CAMPANA));
  });

  r.get('/api/campanas/alerta-urgente', async (ctx) => {
    exigir(ctx, 'notificaciones');
    ctx.res.setHeader('Cache-Control', 'no-store');
    return propuestaUrgente(datos, alertas);
  });

  r.post('/api/campanas/borrador', async (ctx) => {
    exigir(ctx, 'notificaciones');
    const b = (await leerBody(ctx.req)) ?? {};
    const plantilla = await obtenerPlantilla(String(b.plantilla ?? ''));
    if (!plantilla) throw new ErrorHttp(404, 'No existe esa plantilla.');
    const barrios = barriosDe(datos, b);
    const canales = canalesDe(b.canales);
    const config = configurarNotificaciones(env);
    const ahora = Date.now();
    const plan = await preparar(datos, bitacora(), config, bitacora().disponibles(ahora, config.limite), { plantilla, barrios, canales, env });
    const ficha = {
      id: randomUUID(), tipo: 'campana', nombre_zona: plantilla.nombre, nivel: null,
      plantilla: { id: plantilla.id, nombre: plantilla.nombre, tipo: plantilla.tipo, urgente: !!plantilla.urgente },
      barrios, canales: plan.canales, modo: config.modo, numeros_prueba: config.numeros.size,
      destinatarios: plan.destinatarios, inscritos: plan.inscritos, hogares: plan.hogares, intentos: plan.intentos,
      rechazados: plan.destinos.filter((d) => !d.envio).length, limite: config.limite, vista_previa: plan.vista_previa,
      estado: 'borrador', creado_en: new Date(ahora).toISOString(), vence_en: new Date(ahora + VIGENCIA_MS).toISOString(),
      creado_por: ctx.req.usuario?.usuario ?? null, huella: huella(config, plan),
    };
    bitacora().crear(ficha, ahora, ctx.res);
    ctx.res.statusCode = 201;
    return { ...fichaPublica(ficha), requiere_sesion: !ctx.req.usuario, requiere_confirmacion: config.modo === 'real' && !config.confirmado };
  });

  r.post('/api/campanas/:id/aprobar', async (ctx) => {
    exigir(ctx, 'notificaciones');
    const usuario = ctx.req.usuario;
    if (!usuario) throw new ErrorHttp(403, 'Inicie sesión con su cuenta de Prevención para aprobar.');
    const config = configurarNotificaciones(env);
    if (config.modo === 'real' && !config.confirmado) throw new ErrorHttp(409, 'El modo real requiere confirmación del sistema.');
    const ahora = Date.now();
    const previa = bitacora().obtener(ctx.params.id);
    if (!previa) throw new ErrorHttp(404, 'No se encontró la campaña.');
    if (previa.tipo !== 'campana') throw new ErrorHttp(409, 'Ese registro es un aviso por zona: apruébelo desde la bandeja de avisos.');
    const plantilla = await obtenerPlantilla(previa.plantilla.id);
    const plan = plantilla && await preparar(datos, bitacora(), config, bitacora().disponibles(ahora, config.limite),
      { plantilla, barrios: previa.barrios, canales: previa.canales, env });
    let destinos;
    const ficha = bitacora().cambiar(ctx.params.id, ctx.res, (f) => {
      if (!plan || Date.parse(f.vence_en) <= ahora) throw new ErrorHttp(409, 'El borrador venció. Prepare uno nuevo.');
      if (f.huella !== huella(config, plan)) throw new ErrorHttp(409, 'La campaña cambió (plantilla, inscritos, clima o configuración). Prepare un borrador nuevo.');
      destinos = plan.destinos;
      f.aprobado_por = usuario.usuario;
      f.aprobado_en = new Date(ahora).toISOString();
      f.estado = plan.intentos ? 'procesando' : 'finalizado';
      f.reservados = plan.intentos;
      f.resultados = destinos.map((d) => d.fila);
      delete f.huella;
    }, ahora);
    const pendientes = destinos.filter((d) => d.envio);
    for (let i = 0; i < pendientes.length; i += 5) {
      await Promise.all(pendientes.slice(i, i + 5).map(async ({ fila, envio }) => {
        try {
          const res = await enviar(envio, { config, fetchImpl });
          fila.estado = res.estado;
          fila.proveedor_id = res.id;
        } catch (error) {
          fila.estado = 'error';
          fila.motivo = error.message;
        }
        bitacora().guardar(ficha);
      }));
    }
    if (ficha.estado === 'procesando') {
      ficha.estado = ficha.resultados.some((x) => x.proveedor === 'zommia' && x.estado === 'en_cola') ? 'seguimiento' : 'finalizado';
      bitacora().guardar(ficha);
    }
    return fichaPublica(ficha);
  });
}
