import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { ErrorHttp, leerBody } from './http.js';
import { exigir } from './permisos.js';
import { aceptaNotificaciones, enmascararTelefono, NIVELES } from './privacidad.js';
import { CANALES, mapearCanal } from '../notificaciones/canales.js';
import { CANALES_AVISO, configurarNotificaciones, consultarEstado, enviar, errorConfiguracion, E164, NOMBRES_PROVEEDOR } from '../notificaciones/proveedores.js';
import { bitacoraCompartida } from '../notificaciones/almacen.js';
import { obtenerFlujo, variablesZona, vistaPrevia } from '../agente/flujos.js';
import { MAX_MENSAJE_LLAMADA } from '../notificaciones/proveedores/zommia.js';
import { recibirSms } from '../notificaciones/entrantes.js';
import { recibirSendblue } from '../notificaciones/sendblue-entrante.js';
import { recibirMeta, verificarMeta } from '../notificaciones/meta-entrante.js';
import { iniciarTelegram } from '../canales/telegram.js';
import { enviarPush, llavesVapid, suscripcionValida } from '../notificaciones/push.js';
import { listaBarrios } from './publico.js';
import { normalizarTexto } from './privacidad.js';
import { agenteEntrante } from '../canales/rutas.js';

const VIGENCIA_MS = 30 * 60_000;
/**
 * Texto de cada canal desde las plantillas LOCALES del flujo «Aviso a hogares» (Configuración → Agente), con las
 * cifras de la zona. Ningún proveedor ni modelo lo redacta. Devuelve también la versión del flujo usada.
 */
export async function textosAviso(datos, zona, nivel) {
  const flujo = await obtenerFlujo('aviso-hogares');
  if (!flujo) throw new ErrorHttp(409, 'Falta el flujo «Aviso a hogares» en Configuración → Agente.');
  const vars = variablesZona(datos, zona, { hogares: true, niveles: [nivel] });
  const textos = {};
  for (const c of CANALES_AVISO) {
    const plantilla = flujo.plantillas[c] ?? flujo.plantillas.sms;
    if (plantilla) textos[c] = vistaPrevia(c in flujo.plantillas ? c : 'sms', plantilla, vars).texto;
  }
  return { textos, version: flujo.version };
}

// El SMS por ZommIA es solo transporte: se envía tal cual en la columna {{mensaje}}.
// `inscritos`: ciudadanos inscritos en los barrios de la zona (con consentimiento), además de los hogares del territorio.
function preparar(datos, zona, nivel, config, disponibles, { textos, inscritos = [] }) {
  const inmuebles = new Set(datos.inmuebles.filter((x) => x.id_zona === zona.id_zona && x.nivel === nivel).map((x) => x.id_inmueble));
  const prefijo = config.modo === 'prueba' ? 'PRUEBA. ' : '';
  const mensaje = `${prefijo}${textos.sms}`;
  const lotes = Object.fromEntries(CANALES_AVISO.map((c) => [c, {
    canal: c, nombre: CANALES[c].nombre, hogares: 0,
    mensaje: c === 'llamada' ? CANALES.llamada.formatear(`${prefijo}${textos.llamada}`).slice(0, MAX_MENSAJE_LLAMADA)
      : CANALES[c].formatear(`${prefijo}${textos[c]}`),
    proveedor: NOMBRES_PROVEEDOR[config.proveedores[c]] ?? 'Sin proveedor',
    configuracion: config.faltantes[c].length ? errorConfiguracion(config, [c]).message : null,
    ...(c === 'whatsapp' && config.plantilla ? { plantilla: config.plantilla } : {}),
  }]));
  const vistos = new Set();
  let intentos = 0;
  const hogares = datos.hogares.filter((h) => inmuebles.has(h.id_inmueble) && aceptaNotificaciones(h));
  for (const h of hogares) {
    const canal = mapearCanal(h.canal_contacto_preferido);
    if (lotes[canal]) lotes[canal].hogares++;
  }
  // En prueba el aviso va solo a los números autorizados (NOTIF_NUMEROS_PRUEBA), por cada canal: así se verifica
  // lo que recibirían los hogares sin contactar a ninguno. En real va a los hogares con consentimiento y teléfono verificado.
  for (const i of inscritos) if (lotes[i.canal]) lotes[i.canal].hogares++;
  const candidatos = config.modo === 'prueba'
    ? CANALES_AVISO.flatMap((canal) => [...config.numerosPorCanal[canal]].map((telefono) => ({ canal, telefono, prueba: true })))
    : [
      ...hogares.map((h) => ({ canal: mapearCanal(h.canal_contacto_preferido), telefono: datos.telefonosNotificacion?.get(h.id_hogar) ?? null, enmascarado: h.telefono_enmascarado })),
      ...inscritos.map((i) => ({ canal: i.canal, telefono: i.telefono, inscrito: true })),
    ];
  const destinos = candidatos.map(({ canal, telefono, prueba, enmascarado, inscrito }) => {
    const fila = { canal, telefono: enmascararTelefono(telefono) ?? (enmascarado ? '••••' : null), ...(prueba && { prueba: true }) };
    let motivo;
    if (!CANALES_AVISO.includes(canal)) motivo = 'El hogar no tiene un canal habilitado para avisos.';
    else if (!prueba && !inscrito && datos.contactosSinteticos) motivo = 'El hogar pertenece a los datos sintéticos de muestra.';
    else if (!E164.test(telefono ?? '')) motivo = 'El hogar no tiene un teléfono verificado en formato internacional.';
    else if (config.modo === 'prueba' && !config.numerosPorCanal[canal]?.has(telefono)) motivo = 'El número no está autorizado para pruebas.';
    else if (config.faltantes[canal].length) motivo = lotes[canal].configuracion;
    else if (vistos.has(`${canal}:${telefono}`)) motivo = 'El destino ya está incluido en este canal.';
    else if (intentos >= disponibles) motivo = 'Se alcanzó el tope diario de avisos.';
    if (motivo) return { fila: { ...fila, estado: 'rechazado', motivo } };
    vistos.add(`${canal}:${telefono}`);
    intentos++;
    return {
      fila: { ...fila, estado: 'pendiente', proveedor: config.proveedores[canal] },
      envio: { canal, destino: telefono, mensaje: lotes[canal].mensaje, ...(canal === 'whatsapp' && {
        plantilla: config.plantilla, variables: { '1': mensaje },
      }) },
    };
  });
  const bloqueados = [...new Set(destinos.filter((d) => d.fila.motivo && d.fila.motivo === lotes[d.fila.canal]?.configuracion)
    .map((d) => d.fila.canal))];
  if (!intentos && bloqueados.length && !destinos.some((d) => d.fila.motivo?.includes('tope diario'))) {
    throw errorConfiguracion(config, bloqueados);
  }
  if (!intentos && CANALES_AVISO.every((c) => config.faltantes[c].length)) throw errorConfiguracion(config, CANALES_AVISO);
  return { vista_previa: Object.values(lotes), destinatarios: hogares.length + inscritos.length, inscritos: inscritos.length, intentos, destinos };
}

/** Envía los destinos preparados de a 5 y guarda cada resultado en la ficha. */
async function despachar(ficha, destinos, db, config, fetchImpl) {
  const pendientes = destinos.filter((d) => d.envio);
  for (let inicio = 0; inicio < pendientes.length; inicio += 5) {
    await Promise.all(pendientes.slice(inicio, inicio + 5).map(async ({ fila, envio }) => {
      try {
        const resultado = await enviar(envio, { config, fetchImpl });
        fila.estado = resultado.estado;
        fila.proveedor_id = resultado.id;
        if (resultado.servicio) fila.servicio = resultado.servicio;
      } catch (error) {
        fila.estado = 'error';
        fila.motivo = error.message;
      }
      db.guardar(ficha);
    }));
  }
  if (ficha.estado === 'procesando') {
    ficha.estado = ficha.resultados.some((r) => r.proveedor === 'zommia' && r.estado === 'en_cola') ? 'seguimiento' : 'finalizado';
    db.guardar(ficha);
  }
}

/**
 * Aviso del ciclo de monitoreo (server/monitoreo/ciclo.js). Solo en modo prueba y solo a NOTIF_NUMEROS_PRUEBA: ahí no hay
 * ningún hogar real del otro lado, así que no espera la aprobación de una persona. En modo real nunca envía: devuelve
 * `requiere_aprobacion` y el aviso se prepara y aprueba en la app como siempre. `clave` evita repetir el aviso de la
 * misma zona para la misma hora de lluvia.
 */
export async function avisoAutomatico(datos, zona, nivel, { env = process.env, fetchImpl = globalThis.fetch, db, clave, motivo }) {
  const config = configurarNotificaciones(env);
  if (config.modo !== 'prueba') return { estado: 'requiere_aprobacion', motivo: 'En modo real cada aviso lo aprueba una persona de Prevención.' };
  if (['0', 'off', 'no'].includes(String(env.NOTIF_AUTOMATICO ?? '').trim().toLowerCase())) {
    return { estado: 'requiere_aprobacion', motivo: 'El envío automático de prueba está apagado (NOTIF_AUTOMATICO=0).' };
  }
  if (clave && db.yaAvisado(clave)) return { estado: 'ya_avisado' };
  const ahora = Date.now();
  const { textos, version } = await textosAviso(datos, zona, nivel);
  let plan;
  try {
    plan = preparar(datos, zona, nivel, config, db.disponibles(ahora, config.limite), { textos });
  } catch (error) {
    return { estado: 'sin_configurar', motivo: error.message, faltantes: error.detalles?.faltantes ?? error.faltantes ?? [] };
  }
  const ficha = {
    id: randomUUID(), id_zona: zona.id_zona, nombre_zona: zona.nombre_zona, nivel, origen: 'automatico', motivo: motivo ?? null,
    clave_ciclo: clave ?? null, modo: config.modo, numeros_prueba: config.numeros.size,
    destinatarios: plan.destinatarios, inscritos: plan.inscritos, intentos: plan.intentos, plantilla_version: version, limite: config.limite,
    vista_previa: plan.vista_previa, creado_en: new Date(ahora).toISOString(), creado_por: 'ciclo de monitoreo',
    aprobado_por: 'automático (modo prueba)', aprobado_en: new Date(ahora).toISOString(),
    estado: plan.intentos ? 'procesando' : 'finalizado', reservados: plan.intentos, resultados: plan.destinos.map((d) => d.fila),
  };
  db.crearAprobado(ficha, ahora);
  await despachar(ficha, plan.destinos, db, config, fetchImpl);
  // Si ningún proveedor aceptó el mensaje, la zona se puede volver a intentar en el próximo ciclo.
  if (!ficha.resultados.some((r) => ['en_cola', 'aceptado', 'enviado', 'entregado', 'completado'].includes(r.estado))) {
    ficha.clave_ciclo = null;
    db.guardar(ficha);
  }
  return { estado: ficha.estado, ficha: fichaPublica(ficha) };
}

function fichaPublica({ huella, reservados, resultados, ...ficha }, ahora = Date.now()) {
  if (resultados) ficha.resultados = resultados.map(({ proveedor_id, ...r }) => r);
  if (ficha.estado === 'borrador' && Date.parse(ficha.vence_en) <= ahora) return { ...ficha, estado: 'vencido' };
  if (ficha.estado === 'procesando' && ahora - Date.parse(ficha.aprobado_en) > 120_000) {
    return {
      ...ficha, estado: 'interrumpido',
      resultados: ficha.resultados.map((r) => r.estado === 'pendiente'
        ? { ...r, estado: 'error', motivo: 'El servidor quedó sin confirmación de este envío.' } : r),
    };
  }
  return ficha;
}

export function rutasNotificaciones(r, datos, { env = process.env, fetchImpl, almacen, intervalo = 15_000 } = {}) {
  let bitacora = almacen;
  const obtenerBitacora = () => bitacora ??= bitacoraCompartida(env.NOTIF_DB);
  let sondeando = false;
  let pausaHasta = 0; // tras un 429 de ZommIA se espera lo que indique antes de volver a consultar
  async function sondear() {
    if (sondeando || Date.now() < pausaHasta) return;
    sondeando = true;
    try {
      const db = obtenerBitacora();
      const config = configurarNotificaciones(env);
      for (const ficha of db.seguimiento()) {
        let cambio = false;
        for (const fila of ficha.resultados) {
          if (fila.proveedor !== 'zommia' || fila.estado !== 'en_cola') continue;
          try {
            const estado = await consultarEstado({ proveedor: fila.proveedor, id: fila.proveedor_id, canal: fila.canal }, config, fetchImpl);
            if (estado !== fila.estado) { fila.estado = estado; cambio = true; }
            if (fila.motivo) { delete fila.motivo; cambio = true; }
          } catch (error) {
            if (fila.motivo !== error.message) { fila.motivo = error.message; cambio = true; }
            if (error.limite) { pausaHasta = Date.now() + error.reintentar_en_s * 1000; break; }
          }
        }
        if (cambio) {
          if (!ficha.resultados.some((r) => r.proveedor === 'zommia' && r.estado === 'en_cola')) ficha.estado = 'finalizado';
          db.guardar(ficha);
        }
      }
    } finally { sondeando = false; }
  }
  const reloj = intervalo > 0 && setInterval(() => void sondear().catch(() => {
    console.error('[notificaciones] No se pudo actualizar la bitácora de campañas.');
  }), intervalo).unref();
  if (reloj) return registrar(() => clearInterval(reloj));
  return registrar(() => {});

  function registrar(detener) {
  const claveBorrador = randomBytes(32);
  const huella = (config, plan) => createHmac('sha256', claveBorrador)
    .update(JSON.stringify([config.modo, [...config.numeros].sort(), config.confirmado, config.limite,
      config.proveedores, config.faltantes, config.plantilla, config.zommia.base, config.zommia.agente,
      config.twilio.sid, config.twilio.remitente, config.twilio.remitenteWhatsapp, config.sendblue.id, config.sendblue.remitente, config.meta?.telefono, plan])).digest('hex');

  r.post('/api/notificaciones/borrador', async (ctx) => {
    exigir(ctx, 'notificaciones');
    const { id_zona, nivel } = (await leerBody(ctx.req)) ?? {};
    if (typeof id_zona !== 'string' || !NIVELES.includes(nivel)) throw new ErrorHttp(400, 'Indique una zona y un nivel de riesgo válido.');
    const zona = datos.plan.find((z) => z.id_zona === id_zona);
    if (!zona) throw new ErrorHttp(404, 'No se encontró la zona.');
    const config = configurarNotificaciones(env);
    const ahora = Date.now();
    const db = obtenerBitacora();
    const { textos, version } = await textosAviso(datos, zona, nivel);
    const plan = preparar(datos, zona, nivel, config, db.disponibles(ahora, config.limite), { textos, inscritos: db.inscritos(zona.barrios ?? []) });
    const ficha = {
      id: randomUUID(), id_zona, nombre_zona: zona.nombre_zona, nivel,
      modo: config.modo, numeros_prueba: config.numeros.size,
      destinatarios: plan.destinatarios, inscritos: plan.inscritos, intentos: plan.intentos, plantilla_version: version, limite: config.limite, vista_previa: plan.vista_previa,
      estado: 'borrador', creado_en: new Date(ahora).toISOString(), vence_en: new Date(ahora + VIGENCIA_MS).toISOString(),
      creado_por: ctx.req.usuario?.usuario ?? null,
      huella: huella(config, plan),
    };
    db.crear(ficha, ahora, ctx.res);
    ctx.res.statusCode = 201;
    return {
      ...fichaPublica(ficha), requiere_sesion: !ctx.req.usuario,
      requiere_confirmacion: config.modo === 'real' && !config.confirmado,
    };
  });

  r.post('/api/notificaciones/:id/aprobar', async (ctx) => {
    exigir(ctx, 'notificaciones');
    const usuario = ctx.req.usuario;
    if (!usuario) throw new ErrorHttp(403, 'Inicie sesión con su cuenta de Prevención para aprobar.');
    const config = configurarNotificaciones(env);
    if (config.modo === 'real' && !config.confirmado) throw new ErrorHttp(409, 'El modo real requiere confirmación del sistema.');
    const ahora = Date.now();
    const db = obtenerBitacora();
    const previa = db.obtener(ctx.params.id);
    const zonaPrevia = previa && datos.plan.find((z) => z.id_zona === previa.id_zona);
    const extra = zonaPrevia
      ? { textos: (await textosAviso(datos, zonaPrevia, previa.nivel)).textos, inscritos: db.inscritos(zonaPrevia.barrios ?? []) }
      : null;
    let destinos;
    const ficha = db.cambiar(ctx.params.id, ctx.res, (f) => {
      const zona = datos.plan.find((z) => z.id_zona === f.id_zona);
      if (!zona || !extra || Date.parse(f.vence_en) <= ahora) throw new ErrorHttp(409, 'El borrador venció. Prepare uno nuevo.');
      const plan = preparar(datos, zona, f.nivel, config, db.disponibles(ahora, config.limite), extra);
      if (f.huella !== huella(config, plan)) throw new ErrorHttp(409, 'El borrador cambió o el servidor se reinició. Prepare uno nuevo.');
      destinos = plan.destinos;
      f.aprobado_por = usuario.usuario;
      f.aprobado_en = new Date(ahora).toISOString();
      f.estado = plan.intentos ? 'procesando' : 'finalizado';
      f.reservados = plan.intentos;
      f.resultados = destinos.map((d) => d.fila);
      delete f.huella;
    }, ahora);

    await despachar(ficha, destinos, db, config, fetchImpl);
    // Push a la ciudadanía suscrita en los barrios de la zona (en modo prueba enviarPush solo llega a funcionarios).
    const barriosZona = new Set((zonaPrevia?.barrios ?? []).map(normalizarTexto));
    enviarPush(db, { titulo: `Alerta en ${ficha.nombre_zona ?? 'su zona'}`, cuerpo: extra?.textos?.whatsapp?.replace(/[*_]/g, '') ?? 'Revise las recomendaciones en AlertMe.', url: '/', etiqueta: `aviso-${ficha.id}` },
      { env, filtro: (x) => x.ambito === 'funcionario' || (x.barrio && barriosZona.has(normalizarTexto(x.barrio))) })
      .catch((e) => console.error('[push]', e.message));
    return fichaPublica(ficha);
  });

  // ---- notificaciones push (Web Push)
  r.get('/api/push/clave', () => ({ publica: llavesVapid(obtenerBitacora(), env).publica }));
  r.post('/api/push/suscribir', async (ctx) => {
    const b = (await leerBody(ctx.req, 8 * 1024)) ?? {};
    if (!suscripcionValida(b.suscripcion)) throw new ErrorHttp(400, 'La suscripción del navegador no es válida.');
    const ambito = b.ambito === 'funcionario' ? 'funcionario' : 'ciudadano';
    if (ambito === 'funcionario') exigir(ctx, 'notificaciones');
    let barrio = null;
    if (ambito === 'ciudadano') {
      barrio = listaBarrios(datos).find((x) => normalizarTexto(x.nombre) === normalizarTexto(b.barrio ?? ''))?.nombre ?? null;
      if (!barrio) throw new ErrorHttp(400, 'Elija su barrio para recibir las alertas.');
    }
    const db = obtenerBitacora();
    if (db.suscripcionesPush().length >= 20_000) throw new ErrorHttp(503, 'No hay cupo para más suscripciones.');
    db.suscribirPush({ endpoint: b.suscripcion.endpoint, claves: { p256dh: b.suscripcion.keys.p256dh, auth: b.suscripcion.keys.auth }, ambito, barrio });
    return { ok: true, ambito, barrio, modo: configurarNotificaciones(env).modo };
  });
  r.post('/api/push/baja', async (ctx) => {
    const b = (await leerBody(ctx.req, 4 * 1024)) ?? {};
    if (typeof b.endpoint === 'string') obtenerBitacora().borrarPush(b.endpoint);
    return { ok: true };
  });
  r.post('/api/push/probar', async (ctx) => {
    exigir(ctx, 'notificaciones');
    return enviarPush(obtenerBitacora(), { titulo: 'AlertMe · prueba', cuerpo: 'Las notificaciones push funcionan en este dispositivo.', url: '/app/', etiqueta: 'prueba' },
      { env, filtro: (x) => x.ambito === 'funcionario' });
  });

  r.post('/api/notificaciones/:id/cancelar', (ctx) => {
    exigir(ctx, 'notificaciones');
    const usuario = ctx.req.usuario;
    const ficha = obtenerBitacora().cambiar(ctx.params.id, ctx.res, (f) => {
      if (!usuario) throw new ErrorHttp(403, 'Inicie sesión para cancelar este aviso.');
      f.estado = 'cancelado';
      f.cancelado_por = usuario.usuario;
      f.cancelado_en = new Date().toISOString();
      delete f.huella;
    });
    return fichaPublica(ficha);
  });

  r.get('/api/notificaciones', (ctx) => {
    exigir(ctx, 'notificaciones');
    if (!ctx.req.usuario) throw new ErrorHttp(403, 'Inicie sesión para consultar la bitácora.');
    ctx.res.setHeader('Cache-Control', 'no-store');
    const db = obtenerBitacora();
    return { avisos: db.listar().map((f) => fichaPublica(f)), sms_entrantes: db.recibidos() };
  });

  // Auth conserva su control de origen y CSRF para cookies. Twilio acredita su identidad mediante la firma.
  // Con AGENTE_CIUDADANO=0 solo se registra el mensaje; si no, el agente ciudadano contesta en el mismo TwiML.
  const agente = env.AGENTE_CIUDADANO === '0' ? null : agenteEntrante(datos, obtenerBitacora);
  // Telegram: long polling en segundo plano, solo con TELEGRAM_BOT_TOKEN (no en las pruebas, que no lo traen).
  if (env.TELEGRAM_BOT_TOKEN && !env.NODE_TEST_CONTEXT) iniciarTelegram({ env, agente });
  r.post('/api/notificaciones/entrante', (ctx) => recibirSms(ctx, env, obtenerBitacora, agente));
  r.post('/api/canales/sendblue/entrante', (ctx) => recibirSendblue(ctx, { env, fetchImpl, obtenerBitacora, agente }));
  r.get('/api/canales/meta/whatsapp/:clave', (ctx) => verificarMeta(ctx, { env }));
  r.post('/api/canales/meta/whatsapp/:clave', (ctx) => recibirMeta(ctx, { env, fetchImpl, obtenerBitacora, agente }));
  return detener;
  }
}
