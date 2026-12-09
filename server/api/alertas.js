// Alerta temprana por lluvia y preparación de avisos.
import { horaColombia } from '../clima/open-meteo.js';
import { ErrorHttp } from './http.js';
import { aceptaNotificaciones } from './privacidad.js';
import { infoProveedor, porCanal } from '../notificaciones/index.js';
import { mapearCanal } from '../notificaciones/canales.js';

const lista = (s) => String(s ?? '').split(',').map((x) => x.trim()).filter(Boolean);
const zonaProps = (datos) => {
  const m = new Map();
  for (const f of datos.zonas.features || []) {
    const p = f.properties || {};
    if (p.elemento === 'zona' && !m.has(p.id_zona)) m.set(p.id_zona, p);
  }
  return m;
};

/** Hora de mayor lluvia del histórico del reto. */
export function horaPico(datos) {
  let mejor = null;
  for (const r of datos.lluvia) {
    const v = Number(r.lluvia_mm);
    if (!mejor || v > mejor.v) mejor = { v, fecha_hora: r.fecha_hora, id_estacion: r.id_estacion };
  }
  return mejor;
}

/**
 * Compara la lluvia de cada estación en `fecha_hora` con el umbral de las zonas que cubre.
 * Devuelve una fila por zona cubierta.
 */
export function alertasLluvia(datos, clima, fechaHora) {
  const corte = horaColombia(Date.parse(clima.consultado_en));
  const hora = normalizarFecha(fechaHora)?.replace(' ', 'T');
  if (fechaHora && !clima.respuesta.some((r) => r.hourly.time.includes(hora)))
    throw new ErrorHttp(404, 'No hay datos de Open-Meteo para esa hora.');
  const hasta = horaColombia(Date.parse(clima.consultado_en) + 24 * 3600000);
  const zonas = zonaProps(datos);
  const umbralPlan = new Map(datos.plan.map((z) => [z.id_zona, z.umbral_lluvia_mm_h]));
  const filas = [];
  for (const [i, est] of datos.estaciones.entries()) {
    const { time, precipitation } = clima.respuesta[i].hourly;
    const muestras = time.flatMap((h, j) => Number.isFinite(precipitation[j]) && precipitation[j] >= 0
      ? [{ h, mm: precipitation[j] }] : []);
    const reciente = muestras.filter((m) => m.h <= corte).at(-1);
    const pronostico = muestras.filter((m) => m.h > corte && m.h <= hasta)
      .reduce((max, m) => !max || m.mm > max.mm ? m : max, null);
    const elegida = hora ? muestras.find((m) => m.h === hora)
      : pronostico && (!reciente || pronostico.mm > reciente.mm) ? pronostico : reciente;
    const mm = elegida?.mm ?? null;
    const fh = elegida?.h.replace('T', ' ') ?? null;
    for (const id of lista(est.zonas_cubiertas)) {
      const p = zonas.get(id) || {};
      const u = umbralPlan.get(id) ?? p.umbral_lluvia_mm_h ?? null;
      const umbral = u === null || u === '' || u === undefined ? null : Number(u);
      filas.push({
        id_zona: id, nombre_zona: p.nombre_zona ?? null, tipo_amenaza: p.tipo_amenaza ?? null,
        estacion: est.id_estacion, nombre_estacion: 'Open-Meteo', fecha_hora: fh,
        tipo_lectura: !elegida ? null : elegida.h > corte ? 'pronostico' : 'reciente',
        lluvia_reciente_mm_h: reciente?.mm ?? null, lluvia_pronosticada_mm_h: pronostico?.mm ?? null,
        desactualizado: clima.desactualizado, consultado_en: clima.consultado_en,
        lluvia_mm_h: mm, umbral,
        en_alerta: umbral !== null && mm !== null && mm >= umbral,
        pct_umbral: umbral && mm !== null ? Math.round((100 * mm) / umbral) : null,
      });
    }
  }
  return filas.sort((a, b) => Number(b.en_alerta) - Number(a.en_alerta) || (b.pct_umbral ?? -1) - (a.pct_umbral ?? -1));
}

// Acepta '2026-09-14 15:00', '2026-09-14T15:00', '2026-09-14T15:00:00'.
function normalizarFecha(s) {
  if (!s) return null;
  const m = String(s).trim().match(/^(\d{4}-\d{2}-\d{2})[T ](\d{2}):?(\d{2})?/);
  return m ? `${m[1]} ${m[2]}:${m[3] || '00'}` : null;
}

const CANAL_SIN_DATO = 'Sin canal registrado';

/**
 * Prepara el aviso de una zona para revisión humana.
 * - Mensajes individuales: solo a hogares con acepta_notificaciones = True.
 * - Alerta general por zona (perifoneo, emisora, redes): sin restricción, no usa datos personales.
 */
export function prepararNotificaciones(datos, idZona, { niveles } = {}) {
  const zona = datos.plan.find((z) => z.id_zona === idZona);
  if (!zona) return null;
  const { inm, hogares } = hogaresDeZona(datos, idZona, niveles);
  const con = hogares.filter(aceptaNotificaciones);
  const canales = {};
  // Solo los hogares que sí reciben mensaje (misma base que `enviados`); los sin canal digital van en `sin_canal_por_valor`.
  const sinCanalPorValor = {};
  for (const h of con) {
    const c = h.canal_contacto_preferido || CANAL_SIN_DATO;
    const destino = mapearCanal(h.canal_contacto_preferido) ? canales : sinCanalPorValor;
    destino[c] = (destino[c] || 0) + 1;
  }
  const omitidosPorNivel = {};
  for (const h of hogares) if (!aceptaNotificaciones(h)) { const n = inm.get(h.id_inmueble).nivel; omitidosPorNivel[n] = (omitidosPorNivel[n] || 0) + 1; }
  const mensaje = `Gestión del Riesgo: su vivienda está en la zona "${zona.nombre_zona}". Revise su ficha de preparación y tenga lista la mochila de emergencia. Línea de emergencias: 123.`;
  const proveedor = infoProveedor();
  // Los hogares sin canal digital (vacío, «Visita presencial»…) no reciben mensaje: van aparte como no notificables.
  const filasCanal = porCanal(con, mensaje);
  const sinCanal = filasCanal.find((f) => f.canal === 'sin_canal')?.hogares ?? 0;
  return {
    estado: 'pendiente_aprobacion',
    id_zona: idZona, nombre_zona: zona.nombre_zona,
    hogares_en_zona: hogares.length,
    enviados: 0,
    candidatos: con.length - sinCanal,
    no_notificables_sin_canal: sinCanal,
    omitidos_sin_consentimiento: hogares.length - con.length,
    omitidos_por_nivel: omitidosPorNivel,
    canales,
    sin_canal_por_valor: sinCanalPorValor,
    // Por canal (whatsapp, telegram, sms, llamada, app; "sin canal" si el valor no es un canal digital).
    por_canal: filasCanal.filter((f) => f.canal !== 'sin_canal'),
    proveedor,
    mensaje_individual: mensaje,
    alerta_general: {
      alcance: 'toda la zona (perifoneo, emisora comunitaria, redes de la Alcaldía, líderes comunales)',
      requiere_consentimiento: false,
      barrios: zona.barrios,
      mensaje: `Alerta para ${zona.barrios.join(', ')}: ${zona.tipo_amenaza === 'incendio_forestal' ? 'riesgo de incendio de cobertura vegetal; no queme basuras ni vegetación' : 'lluvias fuertes; aléjese de cauces y laderas y siga las indicaciones de los organismos de socorro'}. Línea 123.`,
    },
    nota: 'Revise el mensaje y los destinatarios antes de aprobar.',
  };
}

export function hogaresDeZona(datos, idZona, niveles) {
  const inm = new Map(datos.inmuebles.filter((x) => x.id_zona === idZona && (!niveles?.length || niveles.includes(x.nivel))).map((x) => [x.id_inmueble, x]));
  return { inm, hogares: datos.hogares.filter((h) => inm.has(h.id_inmueble)) };
}
