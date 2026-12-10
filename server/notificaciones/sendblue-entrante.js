// Chat ciudadano por Sendblue (iMessage o SMS): la persona escribe a la línea de Sendblue, el agente ciudadano de AlertMe
// responde (QVAC: Fabric o el modelo local) y la respuesta sale por la misma línea.
//   Webhook «receive» de Sendblue → POST /api/canales/sendblue/entrante (HTTPS público).
//   Sendblue manda la cabecera sb-signing-secret con el secreto que se configuró en el webhook: debe ser igual a
//   SENDBLUE_WEBHOOK_SECRET (https://docs.sendblue.com/security). Sin secreto, el webhook queda apagado (404).
// En modo prueba solo se contesta a NOTIF_NUMEROS_PRUEBA. El texto de la persona no se guarda; el número, enmascarado.
import { timingSafeEqual } from 'node:crypto';
import { ErrorHttp, leerBody } from '../api/http.js';
import { enmascararTelefono } from '../api/privacidad.js';
import { configurarNotificaciones, E164 } from './proveedores.js';
import { enviarSendblue } from './proveedores/sendblue.js';
import { anotar, historial } from '../canales/conversaciones.js';

const igual = (a, b) => {
  const x = Buffer.from(String(a ?? '')), y = Buffer.from(String(b ?? ''));
  return x.length === y.length && x.length > 0 && timingSafeEqual(x, y);
};
const vistos = new Set(); // message_handle ya atendidos (Sendblue reintenta si no recibe 2xx a tiempo)

export async function recibirSendblue(ctx, { env, fetchImpl = globalThis.fetch, obtenerBitacora, agente }) {
  const secreto = env.SENDBLUE_WEBHOOK_SECRET?.trim();
  if (!secreto) throw new ErrorHttp(404, 'El chat por Sendblue está apagado: falta SENDBLUE_WEBHOOK_SECRET.');
  if (!igual(ctx.req.headers['sb-signing-secret'], secreto)) throw new ErrorHttp(403, 'Secreto del webhook de Sendblue inválido.');
  const m = (await leerBody(ctx.req, 32 * 1024)) ?? {};
  const telefono = String(m.from_number ?? m.number ?? '');
  const handle = String(m.message_handle ?? '');
  if (m.is_outbound || !E164.test(telefono) || !handle || vistos.has(handle)) return { ok: true, respondido: false };
  vistos.add(handle);
  if (vistos.size > 2000) vistos.delete(vistos.values().next().value);
  const config = configurarNotificaciones(env);
  obtenerBitacora().recibir(`sb:${handle}`.slice(0, 128), new Date().toISOString(), enmascararTelefono(telefono));
  if (config.modo === 'prueba' && !config.numeros.has(telefono)) return { ok: true, respondido: false, motivo: 'Número fuera de la lista de prueba.' };
  if (!config.sendblue.id || !config.sendblue.secreto) return { ok: true, respondido: false, motivo: 'Falta configurar Sendblue.' };
  // Se contesta después de devolver el 200, para no pasar el tiempo de espera de Sendblue.
  setImmediate(async () => {
    let texto;
    const pregunta = String(m.content ?? '').slice(0, 1000);
    const turnos = historial(telefono);
    anotar(telefono, 'ciudadano', pregunta);
    // Foto por MMS/iMessage: Sendblue manda media_url. Se baja solo si es https y una imagen de hasta 10 MB.
    let foto = null;
    if (typeof m.media_url === 'string' && m.media_url.startsWith('https://')) {
      try {
        const r = await fetchImpl(m.media_url, { signal: AbortSignal.timeout(20_000) });
        const tipo = r.headers.get('content-type') ?? '';
        if (r.ok && /^image\/(jpeg|png|webp)/.test(tipo) && Number(r.headers.get('content-length') ?? 0) <= 10 * 1024 * 1024) {
          const b = Buffer.from(await r.arrayBuffer());
          if (b.length <= 10 * 1024 * 1024) foto = b;
        }
      } catch (e) { console.error('[sendblue] No se pudo bajar la foto:', e?.message); }
    }
    try { texto = agente ? await agente({ texto: pregunta, canal: 'chat', telefono, turnos, ms: 25_000, foto }) : null; } catch (e) {
      console.error('[sendblue] El agente ciudadano no respondió:', e?.message);
    }
    texto ||= 'AlertMe: no pudimos responder en este momento. Si hay peligro, llame al 123.';
    try {
      // La conversación no lleva «PRUEBA.»: el modo prueba ya limita a quién se contesta. Las alertas sí lo llevan.
      await enviarSendblue({ destino: telefono, mensaje: texto.slice(0, 1500) }, config.sendblue, fetchImpl);
      anotar(telefono, 'agente', texto);
    } catch (e) { console.error('[sendblue] No se pudo enviar la respuesta:', e?.message); }
  });
  return { ok: true, respondido: true };
}
