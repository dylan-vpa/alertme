// Conectores del agente con los servicios reales. Sin valores inventados: si algo falta, se dice qué falta.
//
// Clima: la misma fuente que GET /api/clima/zonas (server/clima/openmeteo.js → climaZonas(datos), Open-Meteo).
//   leerClima(datos) → { ok: true, fuente, actualizado_en, desactualizado, zonas: Map(id_zona → ClimaZona) }
//                    | { ok: false, problema }
//   ClimaZona = { lluvia_actual_mm_h, max_6h_mm_h, max_24h_mm_h, probabilidad_max_pct, hora_pico }
//
// Mensajería: server/notificaciones/proveedores.js → configurarNotificaciones(env) y enviar({ canal, destino, mensaje }).
//   estadoCanales(canales) → { [canal]: { listo, proveedor?, problema? } }
//   enviarMensaje({ canal, destino, mensaje }) → respuesta del proveedor (lanza si falla)
//   Teléfonos de hogares: datos.telefonosNotificacion (Map id_hogar → E.164), solo con contactos reales habilitados.
//   Teléfonos del equipo: AGENTE_TELEFONOS_PREVENCION y AGENTE_TELEFONOS_CAMPO (E.164 separados por coma; los pone Dylan).
//
// Los conectores se pueden reemplazar con fijarConectores() (pruebas o el integrador).
const E164 = /^\+[1-9]\d{1,14}$/;

const porDefecto = {
  async clima(datos) {
    let mod;
    try { mod = await import('../clima/openmeteo.js'); } catch { return { ok: false, problema: 'Falta conectar el servicio de clima (módulo server/clima con Open-Meteo).' }; }
    if (typeof mod.climaZonas !== 'function') return { ok: false, problema: 'El módulo de clima no expone climaZonas(datos).' };
    try {
      const r = await mod.climaZonas(datos);
      return { ok: true, fuente: r.fuente, actualizado_en: r.actualizado_en, desactualizado: !!r.desactualizado, zonas: r.zonas };
    } catch (e) {
      return { ok: false, problema: e?.status === 503 ? 'Sin conexión al servicio de clima (Open-Meteo). Revise la conexión a internet del servidor.' : `El servicio de clima falló: ${e?.message ?? e}` };
    }
  },
  async mensajeria() {
    try {
      const mod = await import('../notificaciones/proveedores.js');
      if (typeof mod.configurarNotificaciones !== 'function' || typeof mod.enviar !== 'function') return null;
      return { configurar: mod.configurarNotificaciones, enviar: mod.enviar };
    } catch { return null; }
  },
};
let conectores = { ...porDefecto };

/** Reemplaza un conector ({ clima, mensajeria }). Sin argumentos, vuelve a los reales. */
export function fijarConectores(c) { conectores = c ? { ...porDefecto, ...c } : { ...porDefecto }; }

export async function leerClima(datos) {
  const r = await conectores.clima(datos);
  if (!r?.ok) return { ok: false, problema: r?.problema ?? 'Falta conectar el servicio de clima.' };
  const zonas = new Map();
  for (const z of r.zonas ?? []) {
    zonas.set(z.id_zona, {
      lluvia_actual_mm_h: Number.isFinite(z.actual?.lluvia_mm_h) ? z.actual.lluvia_mm_h : null,
      max_6h_mm_h: Number.isFinite(z.max_6h_mm_h) ? z.max_6h_mm_h : null,
      max_24h_mm_h: Number.isFinite(z.max_24h_mm_h) ? z.max_24h_mm_h : null,
      probabilidad_max_pct: Number.isFinite(z.probabilidad_max_pct) ? z.probabilidad_max_pct : null,
      hora_pico: z.hora_pico ?? null,
    });
  }
  return { ok: true, fuente: r.fuente, actualizado_en: r.actualizado_en, desactualizado: !!r.desactualizado, zonas };
}

const FALTA_MENSAJERIA = 'Falta conectar la mensajería real (Twilio con aprobación humana, en server/notificaciones).';

/** ¿Se puede enviar por cada canal? «En la app» no sale del equipo y siempre está listo. */
export async function estadoCanales(canales, env = process.env) {
  const out = {};
  const m = canales.some((c) => c !== 'app_interna') ? await conectores.mensajeria() : null;
  let config = null;
  if (m) { try { config = m.configurar(env); } catch { config = null; } }
  for (const c of canales) {
    if (c === 'app_interna') { out[c] = { listo: true, proveedor: 'AlertMe' }; continue; }
    if (!m || !config) { out[c] = { listo: false, problema: FALTA_MENSAJERIA }; continue; }
    const faltan = config.faltantes?.[c] ?? [];
    const proveedor = config.proveedores?.[c] ?? null;
    const nombre = { twilio: 'Twilio', zommia: 'ZommIA', sendblue: 'Sendblue' }[proveedor] ?? proveedor ?? 'el proveedor';
    out[c] = faltan.length
      ? { listo: false, proveedor, problema: `Falta configurar ${nombre} para ${c === 'sms' ? 'SMS' : c === 'whatsapp' ? 'WhatsApp' : 'llamadas'}: ${faltan.join(', ')}.` }
      : config.modo === 'real' && !config.confirmado
        ? { listo: false, proveedor, problema: 'El envío real está apagado en el servidor (falta NOTIF_REAL_CONFIRMADO=1).' }
        : { listo: true, proveedor, modo: config.modo };
  }
  return out;
}

export async function enviarMensaje({ canal, destino, mensaje }) {
  const m = await conectores.mensajeria();
  if (!m) throw new Error(FALTA_MENSAJERIA);
  return m.enviar({ canal, destino, mensaje });
}

/** Teléfono verificado del hogar, o null con el motivo. Nunca se devuelve a la interfaz. */
export function telefonoHogar(datos, h) {
  const t = datos.telefonosNotificacion?.get?.(h.id_hogar) ?? null;
  if (t && E164.test(t)) return { telefono: t };
  if (!datos.telefonosNotificacion) return { telefono: null, motivo: 'Faltan los teléfonos verificados de los hogares (los datos del territorio no traen contactos reales).' };
  return { telefono: null, motivo: 'El hogar no tiene un teléfono verificado en formato internacional.' };
}

export function telefonosEquipo(rol, env = process.env) {
  const v = env[rol === 'campo' ? 'AGENTE_TELEFONOS_CAMPO' : 'AGENTE_TELEFONOS_PREVENCION'] ?? '';
  return v.split(',').map((x) => x.trim()).filter((x) => E164.test(x));
}
export const VARIABLE_TELEFONOS = { prevencion: 'AGENTE_TELEFONOS_PREVENCION', campo: 'AGENTE_TELEFONOS_CAMPO' };
