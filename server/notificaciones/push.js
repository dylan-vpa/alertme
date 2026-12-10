// Notificaciones push (Web Push con VAPID propio): llegan al navegador o a la app instalada aunque esté cerrada.
// Es solo transporte (el servicio push del navegador); no hay IA de terceros.
//   Funcionarios (Prevención/Campo): alerta nueva del ciclo y avisos por aprobar.
//   Ciudadanía: alertas de su barrio. En modo prueba NO se envía a la ciudadanía: solo a los dispositivos de
//   funcionarios, que exigen el rol (así, en prueba, solo llega a los dispositivos del equipo).
// Las llaves VAPID salen de VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY o se generan una vez y quedan en la bitácora.
import * as webpush from 'web-push';
import { configurarNotificaciones } from './proveedores.js';

export function llavesVapid(db, env = process.env) {
  if (env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY) return { publica: env.VAPID_PUBLIC_KEY.trim(), privada: env.VAPID_PRIVATE_KEY.trim() };
  const guardadas = db.ajuste?.('vapid');
  if (guardadas) return JSON.parse(guardadas);
  const { publicKey, privateKey } = webpush.generateVAPIDKeys();
  const llaves = { publica: publicKey, privada: privateKey };
  db.guardarAjuste?.('vapid', JSON.stringify(llaves));
  return llaves;
}

const ENDPOINT = /^https:\/\/[\w.-]+(:\d+)?\/[\w\-./:%~=+]{8,2000}$/;
const B64 = /^[\w-]{10,200}={0,2}$/;

/** Valida una PushSubscription del navegador. */
export function suscripcionValida(s) {
  return !!s && typeof s.endpoint === 'string' && ENDPOINT.test(s.endpoint)
    && B64.test(s.keys?.p256dh ?? '') && B64.test(s.keys?.auth ?? '');
}

/**
 * Envía { titulo, cuerpo, url, etiqueta } a las suscripciones que pasen el filtro. Borra las vencidas (404/410).
 * Devuelve { enviados, fallidos }.
 */
export async function enviarPush(db, aviso, { env = process.env, filtro = () => true, enviar = webpush.sendNotification } = {}) {
  const config = configurarNotificaciones(env);
  const llaves = llavesVapid(db, env);
  const contacto = env.VAPID_CONTACTO?.trim() || 'mailto:alertas@alertme.invalid';
  const destinos = db.suscripcionesPush().filter((x) => (config.modo === 'prueba' ? x.ambito === 'funcionario' : true) && filtro(x));
  const cuerpo = JSON.stringify({
    titulo: String(aviso.titulo).slice(0, 80), cuerpo: String(aviso.cuerpo).slice(0, 240),
    url: aviso.url ?? '/app/', etiqueta: aviso.etiqueta ?? 'alertme',
  });
  let enviados = 0, fallidos = 0;
  await Promise.all(destinos.map(async (x) => {
    try {
      await enviar({ endpoint: x.endpoint, keys: x.claves }, cuerpo, {
        TTL: 3600, urgency: 'high', vapidDetails: { subject: contacto, publicKey: llaves.publica, privateKey: llaves.privada },
      });
      enviados += 1;
    } catch (e) {
      fallidos += 1;
      if (e?.statusCode === 404 || e?.statusCode === 410) db.borrarPush(x.endpoint);
      else console.error('[push] no se pudo enviar:', e?.statusCode ?? e?.message);
    }
  }));
  return { enviados, fallidos };
}
