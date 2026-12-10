// WhatsApp entrante por la línea oficial de Meta: la persona escribe a la línea, contesta el agente ciudadano de
// AlertMe (QVAC: Fabric o el modelo local, nunca IA de terceros) y la respuesta sale por la misma línea.
//   GET  /api/canales/meta/whatsapp/:clave  → verificación del webhook (hub.verify_token = META_WEBHOOK_VERIFY_TOKEN)
//   POST /api/canales/meta/whatsapp/:clave  → mensajes
// :clave debe ser igual a META_WEBHOOK_VERIFY_TOKEN (una ruta que no se adivina). Si está META_APP_SECRET, además se
// exige la firma X-Hub-Signature-256 de Meta (HMAC-SHA256 del cuerpo). Sin META_WEBHOOK_VERIFY_TOKEN queda apagado.
// En modo prueba solo se contesta a los números de prueba de WhatsApp. El texto no se guarda; el número, enmascarado.
import { createHmac, timingSafeEqual } from 'node:crypto';
import { ErrorHttp, leerBinario } from '../api/http.js';
import { enmascararTelefono } from '../api/privacidad.js';
import { configurarNotificaciones, E164 } from './proveedores.js';
import { descargarMedioMeta, enviarMeta } from './proveedores/meta.js';
import { anotar, historial } from '../canales/conversaciones.js';

const igual = (a, b) => {
  const x = Buffer.from(String(a ?? '')), y = Buffer.from(String(b ?? ''));
  return x.length === y.length && x.length > 0 && timingSafeEqual(x, y);
};
const vistos = new Set();

function exigirClave(ctx, env) {
  const clave = env.META_WEBHOOK_VERIFY_TOKEN?.trim();
  if (!clave || clave.length < 16) throw new ErrorHttp(404, 'El WhatsApp entrante está apagado: falta META_WEBHOOK_VERIFY_TOKEN.');
  if (!igual(ctx.params.clave, clave)) throw new ErrorHttp(404, 'No encontrado.');
  return clave;
}

export function verificarMeta(ctx, { env }) {
  const clave = exigirClave(ctx, env);
  const q = new URL(ctx.req.url, 'http://x').searchParams;
  if (q.get('hub.mode') !== 'subscribe' || !igual(q.get('hub.verify_token'), clave)) throw new ErrorHttp(403, 'Verificación inválida.');
  const reto = String(q.get('hub.challenge') ?? '').replace(/[^\w-]/g, '').slice(0, 128);
  ctx.res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
  ctx.res.end(reto);
}

export async function recibirMeta(ctx, { env, fetchImpl = globalThis.fetch, obtenerBitacora, agente }) {
  exigirClave(ctx, env);
  const crudo = await leerBinario(ctx.req, 256 * 1024);
  const secreto = env.META_APP_SECRET?.trim();
  if (secreto) {
    const firma = `sha256=${createHmac('sha256', secreto).update(crudo).digest('hex')}`;
    if (!igual(ctx.req.headers['x-hub-signature-256'], firma)) throw new ErrorHttp(403, 'Firma de Meta inválida.');
  }
  let cuerpo;
  try { cuerpo = JSON.parse(crudo.toString('utf8')); } catch { throw new ErrorHttp(400, 'El cuerpo debe ser JSON.'); }
  const config = configurarNotificaciones(env);
  const mensajes = (cuerpo.entry ?? []).flatMap((e) => (e.changes ?? []).flatMap((c) => c.value?.messages ?? []));
  let respondidos = 0;
  for (const m of mensajes.slice(0, 20)) {
    const telefono = `+${String(m.from ?? '').replace(/\D/g, '')}`;
    const id = String(m.id ?? '');
    if (!E164.test(telefono) || !id || vistos.has(id)) continue;
    vistos.add(id);
    if (vistos.size > 2000) vistos.delete(vistos.values().next().value);
    obtenerBitacora().recibir(`wa:${id}`.slice(0, 128), new Date().toISOString(), enmascararTelefono(telefono));
    if (config.modo === 'prueba' && !config.numerosPorCanal.whatsapp.has(telefono)) continue;
    if (config.faltantes.whatsapp.length || config.proveedores.whatsapp !== 'meta') continue;
    const texto = m.type === 'text' ? String(m.text?.body ?? '') : m.type === 'button' ? String(m.button?.text ?? '')
      : m.type === 'interactive' ? String(m.interactive?.button_reply?.title ?? m.interactive?.list_reply?.title ?? '')
        : m.type === 'image' ? String(m.image?.caption ?? '') : m.type === 'document' ? String(m.document?.caption ?? '') : '';
    // Foto (como imagen o como documento: como documento conserva la metadata) y ubicación: sirven para reportar.
    const idMedio = m.type === 'image' ? m.image?.id : m.type === 'document' && /^image\//.test(m.document?.mime_type ?? '') ? m.document?.id : null;
    const ubicacion = m.type === 'location' && Number.isFinite(m.location?.latitude) && Number.isFinite(m.location?.longitude)
      ? { lat: m.location.latitude, lon: m.location.longitude } : null;
    respondidos += 1;
    // Se contesta después del 200: Meta reintenta si no recibe respuesta pronto.
    setImmediate(async () => {
      let respuesta;
      const turnos = historial(telefono);
      anotar(telefono, 'ciudadano', texto || (idMedio ? '(envió una foto)' : ubicacion ? '(envió su ubicación)' : '(envió un archivo)'));
      try {
        let foto = null;
        if (idMedio) {
          try { foto = await descargarMedioMeta(idMedio, config.meta, fetchImpl); } catch (e) { console.error('[whatsapp] No se pudo bajar la foto:', e?.message); }
        }
        respuesta = texto || foto || ubicacion
          ? await agente?.({ texto: texto.slice(0, 1000), canal: 'whatsapp', telefono, turnos, ms: 25_000, conversar: true, foto, ubicacion })
          : 'Por ahora leo texto, fotos y ubicaciones. Escríbeme tu pregunta. Si hay una emergencia, llama al 123.';
      } catch (e) { console.error('[whatsapp] El agente ciudadano no respondió:', e?.message); }
      respuesta ||= 'AlertMe: no pude responder en este momento. Si hay peligro, llama al 123.';
      try {
        await enviarMeta({ destino: telefono, mensaje: respuesta }, config.meta, fetchImpl);
        anotar(telefono, 'agente', respuesta);
      } catch (e) { console.error('[whatsapp] No se pudo enviar la respuesta:', e?.message); }
    });
  }
  return { ok: true, respondidos };
}
