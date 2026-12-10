// Envío de avisos por proveedor, elegido por canal con variables de entorno (las claves nunca se imprimen):
//   NOTIF_PROVEEDOR_WHATSAPP = meta (línea oficial) | zommia | twilio (sandbox de pruebas)
//   NOTIF_PROVEEDOR_SMS      = zommia | sendblue | twilio
//   NOTIF_PROVEEDOR_LLAMADA  = twilio (alerta leída con voz local) | zommia
// Interfaz común de cada adaptador: enviar({ canal, destino, mensaje, plantilla?, variables? }) → { id, estado }.
// No existe un modo que finja envíos: si falta configuración se responde MENSAJERIA_SIN_CONFIGURAR.
import { ErrorHttp } from '../api/http.js';
import { baseZommia, consultarZommia, enviarZommia, LLAVE_ZOMMIA } from './proveedores/zommia.js';
import { baseSendblue, enviarSendblue } from './proveedores/sendblue.js';
import { configuracionTwilio, enviarTwilio } from './proveedores/twilio.js';
import { configuracionMeta, enviarMeta } from './proveedores/meta.js';
import { anotar } from '../canales/conversaciones.js';

export const E164 = /^\+[1-9]\d{1,14}$/;
export const NOMBRES_PROVEEDOR = { zommia: 'ZommIA', sendblue: 'Sendblue', twilio: 'Twilio', meta: 'WhatsApp de Meta' };
export const CANALES_AVISO = ['whatsapp', 'sms', 'llamada'];
export const PROVEEDORES_POR_CANAL = { whatsapp: ['meta', 'zommia', 'twilio'], sms: ['zommia', 'sendblue', 'twilio'], llamada: ['zommia', 'twilio'] };
export const PLANTILLA_WHATSAPP = 'Falta una plantilla de WhatsApp aprobada por Meta';
// Las llamadas de ZommIA las hace un agente de voz conversacional con IA en la nube de terceros. El reto prohíbe
// dependencias de IA en la nube, así que quedan apagadas (NOTIF_LLAMADAS_ZOMMIA=0) hasta después del hackathon.
export const LLAMADAS_DESACTIVADAS = 'Llamadas de voz desactivadas durante la competencia: el proveedor usa un agente de voz con IA externa';
export const VARIABLES_MENSAJERIA = [
  'NOTIF_MODO', 'NOTIF_NUMEROS_PRUEBA', 'NOTIF_NUMEROS_PRUEBA_SMS', 'NOTIF_NUMEROS_PRUEBA_WHATSAPP', 'NOTIF_NUMEROS_PRUEBA_LLAMADA', 'NOTIF_TOPE_DIARIO', 'NOTIF_REAL_CONFIRMADO',
  'NOTIF_PROVEEDOR_WHATSAPP', 'NOTIF_PROVEEDOR_SMS', 'NOTIF_PROVEEDOR_LLAMADA', 'NOTIF_WHATSAPP_PLANTILLA', 'NOTIF_LLAMADAS_ZOMMIA',
  'ZOMMIA_API_URL', 'ZOMMIA_API_KEY', 'ZOMMIA_AGENT_ID',
  'SENDBLUE_API_KEY_ID', 'SENDBLUE_API_SECRET', 'SENDBLUE_FROM_NUMBER', 'SENDBLUE_API_URL',
  'TWILIO_ACCOUNT_SID', 'TWILIO_AUTH_TOKEN', 'TWILIO_FROM_SMS', 'TWILIO_FROM_WHATSAPP', 'TWILIO_FROM_LLAMADA', 'NOTIF_VOZ_URL', 'META_WHATSAPP_PHONE_ID', 'META_WHATSAPP_TOKEN', 'META_GRAPH_VERSION', 'META_WEBHOOK_VERIFY_TOKEN', 'META_APP_SECRET', 'TELEGRAM_BOT_TOKEN', 'TELEGRAM_CHATS_PRUEBA', 'RESEND_API_KEY', 'NOTIF_CORREOS_PRUEBA', 'NOTIF_CORREO_REMITENTE', 'NOTIF_AUTOMATICO',
  'NOTIF_ENTRANTES', 'NOTIF_ENTRANTE_URL', 'NOTIF_DB',
];
// Plantilla aprobada por Meta con el formato de ZommIA: «nombre:idioma» (p. ej. alerta_lluvia:es).
const PLANTILLA = /^[a-z0-9_]+:[a-z]{2,3}(?:_[A-Z]{2})?$/;

export function configurarNotificaciones(env = process.env) {
  const leer = (nombre) => env[nombre]?.trim() || '';
  const zommia = { base: baseZommia(env), llave: leer('ZOMMIA_API_KEY'), agente: leer('ZOMMIA_AGENT_ID') };
  const sendblue = {
    id: leer('SENDBLUE_API_KEY_ID'), secreto: leer('SENDBLUE_API_SECRET'), base: baseSendblue(env),
    remitente: leer('SENDBLUE_FROM_NUMBER').replace(/[\s()-]/g, ''),
  };
  const twilio = configuracionTwilio(env);
  const meta = configuracionMeta(env);
  const plantilla = leer('NOTIF_WHATSAPP_PLANTILLA');
  const modo = leer('NOTIF_MODO').toLowerCase() === 'real' ? 'real' : 'prueba';
  const listaNumeros = (nombre) => new Set(leer(nombre).split(',').map((n) => n.replace(/[\s()-]/g, '')).filter((n) => E164.test(n)));
  // Lista blanca general y, si se definen, listas por canal (NOTIF_NUMEROS_PRUEBA_SMS, _WHATSAPP, _LLAMADA): un canal con
  // su propia lista usa solo esa. `numeros` es la unión de todas.
  const general = listaNumeros('NOTIF_NUMEROS_PRUEBA');
  const porCanal = Object.fromEntries(CANALES_AVISO.map((c) => {
    const propia = listaNumeros(`NOTIF_NUMEROS_PRUEBA_${c.toUpperCase()}`);
    return [c, propia.size ? propia : general];
  }));
  const numeros = new Set([...general, ...Object.values(porCanal).flatMap((x) => [...x])]);
  const proveedores = Object.fromEntries(CANALES_AVISO.map((c) => [c, leer(`NOTIF_PROVEEDOR_${c.toUpperCase()}`).toLowerCase() || 'zommia']));
  const faltantesZommia = [!zommia.base && 'ZOMMIA_API_URL', !LLAVE_ZOMMIA.test(zommia.llave) && 'ZOMMIA_API_KEY'];
  const faltantes = {};
  for (const canal of CANALES_AVISO) {
    const proveedor = proveedores[canal];
    let lista;
    if (!PROVEEDORES_POR_CANAL[canal].includes(proveedor)) lista = [`NOTIF_PROVEEDOR_${canal.toUpperCase()}`];
    else if (canal === 'llamada' && proveedor === 'zommia' && env.NOTIF_LLAMADAS_ZOMMIA?.trim() !== '1') lista = ['NOTIF_LLAMADAS_ZOMMIA'];
    else if (proveedor === 'zommia') {
      lista = [
        ...faltantesZommia,
        canal === 'whatsapp' && !PLANTILLA.test(plantilla) && 'NOTIF_WHATSAPP_PLANTILLA',
        canal === 'llamada' && !zommia.agente && 'ZOMMIA_AGENT_ID',
      ];
    } else if (proveedor === 'meta') {
      lista = [!/^\d{5,20}$/.test(meta.telefono) && 'META_WHATSAPP_PHONE_ID', !meta.token && 'META_WHATSAPP_TOKEN'];
    } else if (proveedor === 'sendblue') {
      lista = [
        !sendblue.id && 'SENDBLUE_API_KEY_ID', !sendblue.secreto && 'SENDBLUE_API_SECRET', !sendblue.base && 'SENDBLUE_API_URL',
        sendblue.remitente && !E164.test(sendblue.remitente) && 'SENDBLUE_FROM_NUMBER',
      ];
    } else {
      const remitente = canal === 'whatsapp' ? twilio.remitenteWhatsapp : canal === 'llamada' ? twilio.remitenteLlamada : twilio.remitente;
      lista = [
        !/^AC[0-9a-f]{32}$/i.test(twilio.sid ?? '') && 'TWILIO_ACCOUNT_SID',
        !twilio.token && 'TWILIO_AUTH_TOKEN',
        !E164.test(remitente ?? '') && (canal === 'whatsapp' ? 'TWILIO_FROM_WHATSAPP' : canal === 'llamada' ? 'TWILIO_FROM_LLAMADA' : 'TWILIO_FROM_SMS'),
        canal === 'llamada' && !twilio.vozUrl && 'NOTIF_VOZ_URL',
      ];
    }
    // En modo prueba los únicos destinos posibles son los números autorizados.
    if (modo === 'prueba' && !porCanal[canal].size && lista[0] !== 'NOTIF_LLAMADAS_ZOMMIA') lista.push('NOTIF_NUMEROS_PRUEBA');
    faltantes[canal] = lista.filter(Boolean);
  }
  const tope = Number(leer('NOTIF_TOPE_DIARIO'));
  return {
    modo, numeros, numerosPorCanal: porCanal,
    confirmado: env.NOTIF_REAL_CONFIRMADO === '1', limite: Number.isSafeInteger(tope) && tope > 0 ? tope : 20,
    proveedores, faltantes, plantilla, zommia, sendblue, twilio, meta,
  };
}

/** Error 503 con código MENSAJERIA_SIN_CONFIGURAR y la lista de variables que faltan (solo nombres). */
export function errorConfiguracion(config, canales) {
  let faltantes = [...new Set(canales.flatMap((c) => config.faltantes[c]))];
  // Las llamadas apagadas por la regla del reto no son un pendiente de configuración si hay otros faltantes.
  if (faltantes.length > 1) faltantes = faltantes.filter((v) => v !== 'NOTIF_LLAMADAS_ZOMMIA');
  const proveedores = [...new Set(canales.map((c) => config.proveedores[c]))];
  const deProveedor = faltantes.filter((v) => !['NOTIF_NUMEROS_PRUEBA', 'NOTIF_WHATSAPP_PLANTILLA', 'NOTIF_LLAMADAS_ZOMMIA'].includes(v));
  let mensaje;
  if (!deProveedor.length && faltantes.length === 1 && faltantes[0] === 'NOTIF_LLAMADAS_ZOMMIA') mensaje = LLAMADAS_DESACTIVADAS;
  else if (!deProveedor.length && faltantes.includes('NOTIF_NUMEROS_PRUEBA')) mensaje = 'Faltan los números autorizados para el modo de prueba';
  else if (!deProveedor.length && faltantes.includes('NOTIF_WHATSAPP_PLANTILLA')) mensaje = PLANTILLA_WHATSAPP;
  else {
    const nombres = proveedores.map((p) => NOMBRES_PROVEEDOR[p]).filter(Boolean);
    mensaje = `Falta configurar ${nombres.length ? nombres.join(' y ') : 'el proveedor de mensajería'}`;
  }
  return new ErrorHttp(503, mensaje, { codigo: 'MENSAJERIA_SIN_CONFIGURAR', faltantes });
}

/** Resumen para Configuración → Servicios: sin valores, solo estado y nombres de variables. */
export function estadoMensajeria(env = process.env) {
  const config = configurarNotificaciones(env);
  const canales = CANALES_AVISO.map((canal) => ({
    id: canal, proveedor: config.proveedores[canal], nombre_proveedor: NOMBRES_PROVEEDOR[config.proveedores[canal]] ?? 'Sin proveedor',
    configurado: !config.faltantes[canal].length, faltantes: config.faltantes[canal],
    aviso: config.faltantes[canal].length ? errorConfiguracion(config, [canal]).message : null,
  }));
  return { modo: config.modo, confirmado: config.confirmado, numeros_prueba: config.numeros.size, tope_diario: config.limite, canales };
}

const adaptadores = { zommia: enviarZommia, sendblue: enviarSendblue, twilio: enviarTwilio, meta: enviarMeta };

export async function enviar({ canal, destino, mensaje, plantilla, variables },
  { config = configurarNotificaciones(), fetchImpl = globalThis.fetch } = {}) {
  if (!CANALES_AVISO.includes(canal)) throw new Error('El canal no está habilitado.');
  if (!E164.test(destino) || (config.modo === 'prueba' && !(config.numerosPorCanal?.[canal] ?? config.numeros).has(destino))) {
    throw new Error('El número no está autorizado para este envío.');
  }
  if (config.modo === 'real' && !config.confirmado) throw new Error('El modo real requiere habilitación en el servidor.');
  if (config.faltantes[canal].length) throw errorConfiguracion(config, [canal]);
  const proveedor = config.proveedores[canal];
  const plantillaActiva = plantilla ?? config.plantilla;
  if (canal === 'whatsapp' && proveedor === 'zommia' && plantillaActiva !== config.plantilla) throw new Error(PLANTILLA_WHATSAPP);
  const r = await adaptadores[proveedor]({ canal, destino, mensaje, plantilla: plantillaActiva, variables }, config[proveedor], fetchImpl);
  if (canal !== 'llamada') anotar(destino, 'alerta', mensaje); // para que el chat entienda la respuesta a la alerta
  return r;
}

/** Estado de una campaña de ZommIA (no hay webhooks: se consulta por polling). */
export function consultarEstado({ proveedor, id, canal }, config, fetchImpl = globalThis.fetch) {
  if (proveedor !== 'zommia' || !config.zommia.base || !LLAVE_ZOMMIA.test(config.zommia.llave)) {
    throw new Error('Falta configurar el seguimiento de ZommIA.');
  }
  return consultarZommia({ id, canal }, config.zommia, fetchImpl);
}
