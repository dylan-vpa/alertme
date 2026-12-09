import { ErrorHttp } from '../api/http.js';
import { baseZommia, enviarZommia, PLANTILLA_ZOMMIA } from './proveedores/zommia.js';
import { enviarSendblue, URL_SENDBLUE } from './proveedores/sendblue.js';
import { enviarTwilio, ORIGEN_TWILIO } from './proveedores/twilio.js';

export const CANALES_ENVIO = ['whatsapp', 'sms', 'llamada'];
const PROVEEDORES = {
  zommia: { nombre: 'ZommIA', enviar: enviarZommia },
  sendblue: { nombre: 'Sendblue', enviar: enviarSendblue },
  twilio: { nombre: 'Twilio', enviar: enviarTwilio },
};
const ADMITIDOS = { whatsapp: ['zommia'], sms: ['zommia', 'sendblue', 'twilio'], llamada: ['zommia'] };

export const modoNotificaciones = (env = process.env) => env.NOTIF_MODO?.trim() === 'real' ? 'real' : 'prueba';

export function hostsMensajeria(env = process.env) {
  const base = baseZommia(env);
  return [...(base ? [new URL(base).host] : []), new URL(URL_SENDBLUE).host, new URL(ORIGEN_TWILIO).host];
}

export function telefonoValido(valor) {
  const s = String(valor ?? '').trim();
  if (!/^\+?[0-9 ()-]+$/.test(s)) return null;
  const compacto = s.replace(/[ ()-]/g, '');
  if (/^\+?[1-9]\d{7,14}$/.test(compacto) && compacto.startsWith('+')) return compacto;
  if (/^3\d{9}$/.test(compacto)) return '+57' + compacto;
  return null;
}

export function numerosPrueba(env = process.env) {
  return [...new Set((env.NOTIF_NUMEROS_PRUEBA || '').split(',').map(telefonoValido).filter(Boolean))];
}

export function proveedorActivo(canal = 'sms', env = process.env) {
  const variable = 'NOTIF_PROVEEDOR_' + canal.toUpperCase();
  const id = env[variable]?.trim().toLowerCase() || 'zommia';
  if (!ADMITIDOS[canal]?.includes(id)) return { id: null, nombre: null, faltantes: [variable], mensaje: 'Elija un proveedor válido para este canal.' };
  const faltantes = [];
  if (id === 'zommia') {
    if (!baseZommia(env)) faltantes.push('ZOMMIA_API_URL');
    if (!env.ZOMMIA_API_KEY?.trim().startsWith('zk_')) faltantes.push('ZOMMIA_API_KEY');
    if (canal === 'llamada' && !env.ZOMMIA_AGENTE_AVISO_ID?.trim()) faltantes.push('ZOMMIA_AGENTE_AVISO_ID');
    if (canal === 'whatsapp' && !PLANTILLA_ZOMMIA.test(env.NOTIF_WHATSAPP_PLANTILLA?.trim() ?? '')) faltantes.push('NOTIF_WHATSAPP_PLANTILLA');
  } else {
    const claves = id === 'twilio' ? ['TWILIO_ACCOUNT_SID', 'TWILIO_AUTH_TOKEN', 'TWILIO_FROM_NUMBER']
      : ['SENDBLUE_API_KEY_ID', 'SENDBLUE_API_SECRET'];
    faltantes.push(...claves.filter((k) => !env[k]?.trim()));
  }
  const nombre = PROVEEDORES[id].nombre;
  const mensaje = faltantes.includes('NOTIF_WHATSAPP_PLANTILLA') ? 'Falta una plantilla de WhatsApp aprobada por Meta' : 'Falta configurar ' + nombre;
  return { id, nombre, faltantes, mensaje, modo: modoNotificaciones(env) };
}

export function exigirProveedor(canal, env = process.env) {
  const { id, faltantes, mensaje } = proveedorActivo(canal, env);
  if (faltantes.length)
    throw new ErrorHttp(503, mensaje, { codigo: 'MENSAJERIA_SIN_CONFIGURAR', proveedor: id, faltantes });
  return id;
}

export async function enviar(datos, env = process.env, pedir = fetch) {
  const { canal, mensaje } = datos;
  const id = exigirProveedor(canal, env);
  const destino = telefonoValido(datos.destino);
  if (!destino || !mensaje?.trim()) throw new ErrorHttp(400, 'Falta un número válido o el mensaje.');
  if (modoNotificaciones(env) === 'prueba' && !numerosPrueba(env).includes(destino))
    throw new ErrorHttp(403, 'El número no está autorizado para el modo de prueba.');
  const plantilla = env.NOTIF_WHATSAPP_PLANTILLA?.trim();
  if (canal === 'whatsapp' && datos.plantilla && datos.plantilla !== plantilla)
    throw new ErrorHttp(400, 'Use la plantilla de WhatsApp aprobada para AlertMe.');
  return PROVEEDORES[id].enviar({ ...datos, destino, plantilla }, env, pedir);
}
