import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { ErrorHttp, leerBody } from './http.js';
import { exigir } from './permisos.js';
import { aceptaNotificaciones, enmascararTelefono, NIVELES } from './privacidad.js';
import { CANALES, mapearCanal } from '../notificaciones/canales.js';
import { CANALES_AVISO, configurarNotificaciones, consultarEstado, enviar, errorConfiguracion, E164, NOMBRES_PROVEEDOR } from '../notificaciones/proveedores.js';
import { abrirBitacora } from '../notificaciones/almacen.js';
import { MAX_MENSAJE_LLAMADA } from '../notificaciones/proveedores/zommia.js';
import { recibirSms } from '../notificaciones/entrantes.js';

const VIGENCIA_MS = 30 * 60_000;
const NOMBRES_NIVEL = { critico: 'crítico', alto: 'alto', medio: 'medio', bajo: 'bajo' };
const orientacion = {
  critico: 'Manténgase alerta y siga de inmediato las instrucciones de los organismos de socorro.',
  alto: 'Tenga lista su mochila de emergencia y siga las indicaciones oficiales.',
  medio: 'Revise su ruta de evacuación y consulte los avisos oficiales.',
  bajo: 'Manténgase informado por los canales oficiales.',
};

// El texto de todos los canales sale de estas plantillas locales; ningún proveedor ni modelo lo redacta.
// El SMS por ZommIA es solo transporte: se envía tal cual en la columna {{mensaje}}.
function preparar(datos, zona, nivel, config, disponibles) {
  const inmuebles = new Set(datos.inmuebles.filter((x) => x.id_zona === zona.id_zona && x.nivel === nivel).map((x) => x.id_inmueble));
  const mensaje = `${config.modo === 'prueba' ? 'PRUEBA. ' : ''}Gestión del Riesgo. Aviso para ${zona.nombre_zona}, nivel ${NOMBRES_NIVEL[nivel]}. ${orientacion[nivel]} Emergencias: 123.`;
  const lotes = Object.fromEntries(CANALES_AVISO.map((c) => [c, {
    canal: c, nombre: CANALES[c].nombre, hogares: 0,
    mensaje: c === 'llamada' && config.proveedores.llamada === 'zommia'
      ? CANALES.llamada.formatear(mensaje).slice(0, MAX_MENSAJE_LLAMADA) : CANALES[c].formatear(mensaje),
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
  const candidatos = config.modo === 'prueba'
    ? [...config.numeros].flatMap((telefono) => CANALES_AVISO.map((canal) => ({ canal, telefono, prueba: true })))
    : hogares.map((h) => ({ canal: mapearCanal(h.canal_contacto_preferido), telefono: datos.telefonosNotificacion?.get(h.id_hogar) ?? null, enmascarado: h.telefono_enmascarado }));
  const destinos = candidatos.map(({ canal, telefono, prueba, enmascarado }) => {
    const fila = { canal, telefono: enmascararTelefono(telefono) ?? (enmascarado ? '••••' : null), ...(prueba && { prueba: true }) };
    let motivo;
    if (!CANALES_AVISO.includes(canal)) motivo = 'El hogar no tiene un canal habilitado para avisos.';
    else if (!prueba && datos.contactosSinteticos) motivo = 'El hogar pertenece a los datos sintéticos de muestra.';
    else if (!E164.test(telefono ?? '')) motivo = 'El hogar no tiene un teléfono verificado en formato internacional.';
    else if (config.modo === 'prueba' && !config.numeros.has(telefono)) motivo = 'El número no está autorizado para pruebas.';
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
  return { vista_previa: Object.values(lotes), destinatarios: hogares.length, intentos, destinos };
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
  const obtenerBitacora = () => bitacora ??= abrirBitacora(env.NOTIF_DB);
  let sondeando = false;
  async function sondear() {
    if (sondeando) return;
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
      config.twilio.sid, config.twilio.remitente, config.sendblue.id, plan])).digest('hex');

  r.post('/api/notificaciones/borrador', async (ctx) => {
    exigir(ctx, 'notificaciones');
    const { id_zona, nivel } = (await leerBody(ctx.req)) ?? {};
    if (typeof id_zona !== 'string' || !NIVELES.includes(nivel)) throw new ErrorHttp(400, 'Indique una zona y un nivel de riesgo válido.');
    const zona = datos.plan.find((z) => z.id_zona === id_zona);
    if (!zona) throw new ErrorHttp(404, 'No se encontró la zona.');
    const config = configurarNotificaciones(env);
    const ahora = Date.now();
    const db = obtenerBitacora();
    const plan = preparar(datos, zona, nivel, config, db.disponibles(ahora, config.limite));
    const ficha = {
      id: randomUUID(), id_zona, nombre_zona: zona.nombre_zona, nivel,
      modo: config.modo, numeros_prueba: config.numeros.size,
      destinatarios: plan.destinatarios, intentos: plan.intentos, limite: config.limite, vista_previa: plan.vista_previa,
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
    let destinos;
    const ficha = db.cambiar(ctx.params.id, ctx.res, (f) => {
      const zona = datos.plan.find((z) => z.id_zona === f.id_zona);
      if (!zona || Date.parse(f.vence_en) <= ahora) throw new ErrorHttp(409, 'El borrador venció. Prepare uno nuevo.');
      const plan = preparar(datos, zona, f.nivel, config, db.disponibles(ahora, config.limite));
      if (f.huella !== huella(config, plan)) throw new ErrorHttp(409, 'El borrador cambió o el servidor se reinició. Prepare uno nuevo.');
      destinos = plan.destinos;
      f.aprobado_por = usuario.usuario;
      f.aprobado_en = new Date(ahora).toISOString();
      f.estado = plan.intentos ? 'procesando' : 'finalizado';
      f.reservados = plan.intentos;
      f.resultados = destinos.map((d) => d.fila);
      delete f.huella;
    }, ahora);

    const pendientes = destinos.filter((d) => d.envio);
    for (let inicio = 0; inicio < pendientes.length; inicio += 5) {
      await Promise.all(pendientes.slice(inicio, inicio + 5).map(async ({ fila, envio }) => {
        try {
          const resultado = await enviar(envio, { config, fetchImpl });
          fila.estado = resultado.estado;
          fila.proveedor_id = resultado.id;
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
    return fichaPublica(ficha);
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
  r.post('/api/notificaciones/entrante', (ctx) => recibirSms(ctx, env, obtenerBitacora));
  return detener;
  }
}
