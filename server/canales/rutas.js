// Canales del agente ciudadano.
//   POST /api/canales/agente/probar     → (Prevención) { canal, texto | digito, barrio? } → respuesta del agente. No envía nada.
//   POST /api/canales/voz/entrante      → webhook de llamada de Twilio: menú por teclado leído con la voz LOCAL de QVAC
//   POST /api/canales/voz/opcion        → webhook con el dígito marcado
//   GET  /api/canales/voz/audio/:id     → WAV del texto de la llamada (lo pide Twilio; vence a los 15 min)
// SMS y WhatsApp entrantes llegan por /api/notificaciones/entrante (server/notificaciones/entrantes.js) con agenteEntrante.
//
// Las llamadas usan <Gather> por teclado y <Play> con audio generado en este equipo (Supertonic, QVAC): ni
// reconocimiento de voz ni voz sintética de la nube. Se habilitan con NOTIF_ENTRANTES=1, credenciales de Twilio y
// NOTIF_VOZ_URL (origen público HTTPS de este servidor); la firma X-Twilio-Signature se verifica en cada webhook.
import { ErrorHttp, leerBinario, leerBody } from '../api/http.js';
import { exigir } from '../api/permisos.js';
import { E164, configurarNotificaciones, enviar } from '../notificaciones/proveedores.js';
import { alertaCorreo, configuracionCorreo } from './correo.js';
import { atenderTramite, RE_SUSCRIBIR } from './tramites-chat.js';
import { anotar, historial } from './conversaciones.js';
import { configuracionTwilio } from '../notificaciones/proveedores/twilio.js';
import { firmaValida } from '../notificaciones/entrantes.js';
import { bitacoraCompartida } from '../notificaciones/almacen.js';
import { listaBarrios } from '../api/publico.js';
import { normalizarTexto } from '../api/privacidad.js';
import { estadoHablar, hablar } from '../ia/voz.js';
import { formatoCanal, responderCiudadano, respuestaVoz, MENU_VOZ } from './agente-ciudadano.js';
import { nuevoAudio, obtenerAudio } from './audios.js';

const CANALES = ['sms', 'whatsapp', 'llamada', 'chat'];
const MENU_WEB = '*AlertMe · Gestión del Riesgo*\nEscríbame:\n• *RIESGO* y su barrio (o su dirección)\n• *ALERTA* para saber si hay alerta por lluvia\n• *REPORTAR* para reportar un arroyo tapado, una grieta u otro caso\n• *INUNDACION*, *DESLIZAMIENTO* o *INCENDIO* para saber qué hacer\n• O su pregunta con sus palabras.\nSi hay peligro, llame al 123.';

/** Respuesta del agente a un SMS o WhatsApp entrante. «BAJA» borra el número de las inscripciones. */
export function agenteEntrante(datos, obtenerBitacora, opciones) {
  return async ({ texto, canal, telefono, turnos = [], ms, conversar, foto = null, ubicacion = null }) => {
    const db = obtenerBitacora();
    const inscrito = db.inscripcionDe?.(telefono) ?? null;
    // Reportar un caso o suscribirse: pasos fijos (no IA) que se recuerdan entre mensajes.
    const tramite = await atenderTramite(datos, { texto, canal: canal === 'chat' ? 'sms' : canal, telefono, almacen: db, barrioInscrito: inscrito?.barrio ?? null, foto, ubicacion });
    if (tramite) {
      console.log(`[agente ciudadano] ${canal}: ${tramite.intencion} (tramite)`);
      return formatoCanal(canal, tramite.texto);
    }
    const r = await responderCiudadano(datos, { texto, canal, turnos, barrioInscrito: inscrito?.barrio ?? null }, { ...opciones, ...(ms && { ms }), ...(conversar && { conversar }) });
    if (r.intencion === 'baja') db.desinscribir?.(telefono);
    console.log(`[agente ciudadano] ${canal}: ${r.intencion} (${r.origen})`); // sin número ni texto
    return r.texto;
  };
}

export function rutasCanales(r, datos, { env = process.env, voz = { estadoHablar, hablar }, almacen, agente } = {}) {
  let db = almacen;
  const bitacora = () => db ??= bitacoraCompartida(env.NOTIF_DB);

  // ---- chat de la página pública: el mismo agente ciudadano de WhatsApp y SMS, sin número ni cuenta.
  // La conversación se recuerda 2 horas en memoria, por una sesión al azar que crea el navegador. Reportar un caso
  // funciona igual que por WhatsApp; para inscribirse a alertas hace falta un número, así que remite al formulario.
  const ritmo = new Map(); // ip → [marcas de tiempo]
  r.post('/api/publico/chat', async (ctx) => {
    const b = (await leerBody(ctx.req, 4 * 1024)) ?? {};
    const texto = String(b.texto ?? '').slice(0, 500).trim();
    const sesion = String(b.sesion ?? '');
    if (!texto) throw new ErrorHttp(400, 'Escriba su mensaje.');
    if (!/^[A-Za-z0-9-]{12,64}$/.test(sesion)) throw new ErrorHttp(400, 'Falta la sesión del chat.');
    const ip = ctx.req.socket?.remoteAddress || 'desconocida', ahora = Date.now();
    const marcas = (ritmo.get(ip) ?? []).filter((t) => ahora - t < 60_000);
    if (marcas.length >= 20) throw new ErrorHttp(429, 'Va muy rápido. Espere un momento y vuelva a escribir.');
    marcas.push(ahora); ritmo.set(ip, marcas);
    if (ritmo.size > 5000) ritmo.delete(ritmo.keys().next().value);
    const clave = `web:${sesion}`;
    const turnos = historial(clave);
    const cerrar = (texto2, intencion, origen, extra = {}) => {
      anotar(clave, 'ciudadano', texto); anotar(clave, 'agente', texto2);
      console.log(`[agente ciudadano] web: ${intencion} (${origen})`); // sin texto ni sesión
      return { texto: texto2, intencion, origen, ...extra };
    };
    const tramite = await atenderTramite(datos, { texto, canal: 'whatsapp', telefono: clave, almacen: bitacora() });
    if (tramite) return cerrar(formatoCanal('whatsapp', tramite.texto), tramite.intencion, 'reglas');
    if (RE_SUSCRIBIR.test(normalizarTexto(texto))) {
      return cerrar('Para avisarle necesito su número de celular. Llene el formulario de alertas de esta página: escoja su barrio y cómo quiere que le avisemos (WhatsApp, SMS o llamada).', 'alertas', 'reglas', { accion: 'alertas' });
    }
    const res = await responderCiudadano(datos, { texto, canal: 'whatsapp', turnos }, agente);
    // El menú de WhatsApp habla de «por aquí» y de BAJA, que en la página no aplican.
    if (res.intencion === 'menu') return cerrar(MENU_WEB, 'menu', 'reglas');
    return cerrar(res.texto, res.intencion, res.origen, res.intencion === 'reportar' ? { accion: 'reportar' } : {});
  });

  // ---- consola de prueba para Prevención: lo que respondería el agente, sin enviar nada
  r.post('/api/canales/agente/probar', async (ctx) => {
    exigir(ctx, 'notificaciones');
    const b = (await leerBody(ctx.req, 4 * 1024)) ?? {};
    const canal = CANALES.includes(b.canal) ? b.canal : null;
    if (!canal) throw new ErrorHttp(400, 'canal debe ser sms, whatsapp, chat o llamada.');
    let barrio = null;
    if (b.barrio) {
      barrio = listaBarrios(datos).find((x) => normalizarTexto(x.nombre) === normalizarTexto(b.barrio))?.nombre ?? null;
      if (!barrio) throw new ErrorHttp(400, 'Ese barrio no está en el territorio.');
    }
    const t0 = Date.now();
    if (canal === 'llamada') {
      const digito = String(b.digito ?? '').trim();
      if (digito && !/^[0-9]$/.test(digito)) throw new ErrorHttp(400, 'Marque un dígito del 0 al 9.');
      const res = await respuestaVoz(datos, digito, { barrioInscrito: barrio });
      return { canal, ...res, ms: Date.now() - t0, voz: { disponible: voz.estadoHablar().disponible, motivo: voz.estadoHablar().motivo ?? null } };
    }
    const texto = String(b.texto ?? '').slice(0, 500);
    if (!texto.trim()) throw new ErrorHttp(400, 'Escriba el mensaje de prueba.');
    const res = await responderCiudadano(datos, { texto, canal, barrioInscrito: barrio }, agente);
    return { canal, ...res, caracteres: res.texto.length, ms: Date.now() - t0 };
  });

  // ---- llamada de alerta de prueba (Prevención): solo en modo prueba y solo a los números de prueba de llamada.
  r.post('/api/canales/voz/probar-llamada', async (ctx) => {
    exigir(ctx, 'notificaciones');
    const config = configurarNotificaciones(env);
    if (config.modo !== 'prueba') throw new ErrorHttp(409, 'La llamada de prueba solo existe en modo prueba.');
    const destino = [...config.numerosPorCanal.llamada][0];
    if (!destino) throw new ErrorHttp(503, 'Falta NOTIF_NUMEROS_PRUEBA_LLAMADA.');
    const mensaje = 'PRUEBA. Hola, le habla AlertMe, de Gestión del Riesgo de Barranquilla. Se espera lluvia fuerte en su zona en las próximas horas. No cruce arroyos, aléjese de los cauces y tenga lista su bolsa de emergencia. Si hay peligro, llame al 123.';
    try {
      const r = await enviar({ canal: 'llamada', destino, mensaje }, { config });
      return { ok: true, estado: r.estado };
    } catch (e) { throw new ErrorHttp(e.status ?? 502, e.message, e.detalles); }
  });

  // ---- correo de prueba (Prevención): a la lista blanca NOTIF_CORREOS_PRUEBA.
  r.post('/api/canales/correo/probar', async (ctx) => {
    exigir(ctx, 'notificaciones');
    if (!configuracionCorreo(env).activo) throw new ErrorHttp(503, 'Falta RESEND_API_KEY o NOTIF_CORREOS_PRUEBA en el .env.');
    const enviados = await alertaCorreo({
      titulo: 'Alerta de lluvia en Puerto Nuevo', nivel: 'alto', zona: 'Puerto Nuevo · Barranquilla', url: env.NOTIF_ENLACE_APP,
      texto: 'Se espera lluvia fuerte en su zona en las próximas horas.\nNo cruce arroyos ni pase por calles inundadas, aléjese de los cauces y tenga lista su bolsa de emergencia.\nSi hay peligro, llame al 123.',
    }, { env });
    if (!enviados) throw new ErrorHttp(502, 'Resend no aceptó el correo. Revise la llave y el remitente.');
    return { ok: true, enviados };
  });

  // ---- llamada entrante (Twilio Voice)
  function verificarTwilio(ctx, campos) {
    if (env.NOTIF_ENTRANTES !== '1') throw new ErrorHttp(404, 'Las llamadas entrantes están desactivadas.');
    const base = URL.parse(env.NOTIF_VOZ_URL ?? '');
    const config = configuracionTwilio(env);
    if (!config.cuenta || base?.protocol !== 'https:' || base.username || base.password || base.search || base.hash) {
      throw new ErrorHttp(503, 'Las llamadas entrantes requieren una cuenta de Twilio y NOTIF_VOZ_URL (origen público HTTPS).');
    }
    const origen = base.origin;
    const valida = firmaValida(origen + ctx.req.url, campos, ctx.req.headers['x-twilio-signature'], config.token)
      && campos.get('AccountSid') === config.sid;
    if (!valida) throw new ErrorHttp(403, 'Firma de Twilio inválida.');
    if (!/^CA[0-9a-f]{32}$/i.test(campos.get('CallSid') ?? '')) throw new ErrorHttp(400, 'El formulario debe corresponder a una llamada.');
    return origen;
  }

  async function camposDe(ctx) {
    if (!/^application\/x-www-form-urlencoded(?:\s*;|$)/i.test(ctx.req.headers['content-type'] ?? '')) {
      throw new ErrorHttp(415, 'Se esperaba un formulario de Twilio.');
    }
    return new URLSearchParams((await leerBinario(ctx.req, 16 * 1024)).toString('utf8'));
  }

  function twiml(ctx, origen, texto, { menu = true } = {}) {
    const audio = `${origen}/api/canales/voz/audio/${nuevoAudio(texto)}`;
    const cuerpo = menu
      ? `<Gather input="dtmf" numDigits="1" timeout="8" action="${origen}/api/canales/voz/opcion" method="POST"><Play>${audio}</Play></Gather>`
        + `<Play>${origen}/api/canales/voz/audio/${nuevoAudio('No recibimos ninguna opción. Gracias por llamar a AlertMe. Si hay peligro, llame al uno, dos, tres.')}</Play><Hangup/>`
      : `<Play>${audio}</Play><Hangup/>`;
    ctx.res.writeHead(200, { 'Content-Type': 'text/xml; charset=utf-8' });
    ctx.res.end(`<?xml version="1.0" encoding="UTF-8"?><Response>${cuerpo}</Response>`);
  }

  function exigirVoz() {
    const e = voz.estadoHablar();
    if (!e.disponible) throw new ErrorHttp(503, `Falta la voz local para atender llamadas: ${e.motivo ?? 'el modelo de voz no está listo'}.`);
  }

  r.post('/api/canales/voz/entrante', async (ctx) => {
    const campos = await camposDe(ctx);
    const origen = verificarTwilio(ctx, campos);
    exigirVoz();
    console.log('[agente ciudadano] llamada: menú');
    twiml(ctx, origen, MENU_VOZ);
  });

  r.post('/api/canales/voz/opcion', async (ctx) => {
    const campos = await camposDe(ctx);
    const origen = verificarTwilio(ctx, campos);
    exigirVoz();
    const telefono = campos.get('From') ?? '';
    const inscrito = E164.test(telefono) ? bitacora().inscripcionDe?.(telefono) : null;
    const res = await respuestaVoz(datos, campos.get('Digits'), { barrioInscrito: inscrito?.barrio ?? null });
    console.log(`[agente ciudadano] llamada: ${res.intencion}`);
    twiml(ctx, origen, res.texto);
  });

  r.get('/api/canales/voz/audio/:id', async (ctx) => {
    const a = obtenerAudio(ctx.params.id);
    if (!a) throw new ErrorHttp(404, 'El audio venció.');
    if (!a.wav) a.wav = (await voz.hablar(a.texto)).wav;
    ctx.res.writeHead(200, { 'Content-Type': 'audio/wav', 'Content-Length': a.wav.length, 'Cache-Control': 'no-store' });
    ctx.res.end(a.wav);
  });
}
