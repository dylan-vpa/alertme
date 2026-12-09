// Alerta temprana por lluvia y notificaciones simuladas (no se envía nada).
import { aceptaNotificaciones } from './privacidad.js';
import { infoProveedor, porCanal } from '../notificaciones/index.js';
import { mapearCanal } from '../notificaciones/canales.js';

const lista = (s) => String(s ?? '').split(',').map((x) => x.trim()).filter(Boolean);
export const zonasCubiertas = (estacion) => lista(estacion.zonas_cubiertas);
export const zonaProps = (datos) => {
  const m = new Map();
  for (const f of datos.zonas.features || []) {
    const p = f.properties || {};
    if (p.elemento === 'zona' && !m.has(p.id_zona)) m.set(p.id_zona, p);
  }
  return m;
};

export function umbralesLluvia(datos, zonas = zonaProps(datos)) {
  const plan = new Map(datos.plan.map((z) => [z.id_zona, z.umbral_lluvia_mm_h]));
  return new Map([...new Set([...zonas.keys(), ...plan.keys()])].map((id) => {
    const valor = plan.get(id) ?? zonas.get(id)?.umbral_lluvia_mm_h;
    return [id, valor == null || valor === '' ? null : Number(valor)];
  }));
}

/** Hora con más lluvia registrada en el mes (en cualquier estación): valor por defecto para la demo. */
export function horaPico(datos) {
  let mejor = null;
  for (const r of datos.lluvia) {
    const v = Number(r.lluvia_mm);
    if (!mejor || v > mejor.v) mejor = { v, fecha_hora: r.fecha_hora, id_estacion: r.id_estacion };
  }
  return mejor;
}

/**
 * Histórico del reto: compara la lluvia de la serie de estaciones del reto en `fecha_hora` con el umbral
 * de las zonas que cubre. La alerta vigente usa la lluvia real (`alertasLluviaReal` en server/clima/openmeteo.js).
 * Devuelve una fila por zona cubierta.
 */
export function alertasLluvia(datos, fechaHora) {
  const pico = horaPico(datos);
  const fh = normalizarFecha(fechaHora) || pico?.fecha_hora;
  const lluviaEn = new Map(datos.lluvia.filter((r) => r.fecha_hora === fh).map((r) => [r.id_estacion, Number(r.lluvia_mm)]));
  const zonas = zonaProps(datos);
  const umbrales = umbralesLluvia(datos, zonas);
  const filas = [];
  for (const est of datos.estaciones) {
    const mm = lluviaEn.has(est.id_estacion) ? lluviaEn.get(est.id_estacion) : null;
    for (const id of zonasCubiertas(est)) {
      const p = zonas.get(id) || {};
      const umbral = umbrales.get(id) ?? null;
      filas.push({
        id_zona: id, nombre_zona: p.nombre_zona ?? null, tipo_amenaza: p.tipo_amenaza ?? null,
        estacion: est.id_estacion, nombre_estacion: est.nombre, fecha_hora: fh,
        lluvia_mm_h: mm, umbral,
        en_alerta: umbral !== null && mm !== null && mm >= umbral,
        pct_umbral: umbral && mm !== null ? Math.round((100 * mm) / umbral) : null,
        fuente: 'historico_reto', etiqueta_fuente: 'Histórico del reto',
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
 * Simula el envío de mensajes a los hogares de una zona.
 * - Mensajes individuales: solo a hogares con acepta_notificaciones = True.
 * - Alerta general por zona (perifoneo, emisora, redes): sin restricción, no usa datos personales.
 */
export function simularNotificaciones(datos, idZona, { niveles } = {}) {
  const zona = datos.plan.find((z) => z.id_zona === idZona);
  if (!zona) return null;
  const inm = new Map(datos.inmuebles.filter((x) => x.id_zona === idZona && (!niveles?.length || niveles.includes(x.nivel))).map((x) => [x.id_inmueble, x]));
  const hogares = datos.hogares.filter((h) => inm.has(h.id_inmueble));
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
    simulado: true,
    id_zona: idZona, nombre_zona: zona.nombre_zona,
    hogares_en_zona: hogares.length,
    enviados: con.length - sinCanal,
    no_notificables_sin_canal: sinCanal,
    omitidos_sin_consentimiento: hogares.length - con.length,
    omitidos_por_nivel: omitidosPorNivel,
    canales,
    sin_canal_por_valor: sinCanalPorValor,
    // Por canal (whatsapp, telegram, sms, llamada, app; "sin canal" si el valor no es un canal digital).
    por_canal: filasCanal.filter((f) => f.canal !== 'sin_canal'),
    proveedor,
    ...(proveedor.id === 'zommia' ? { via: 'ZommIA' } : {}),
    mensaje_individual: mensaje,
    alerta_general: {
      alcance: 'toda la zona (perifoneo, emisora comunitaria, redes de la Alcaldía, líderes comunales)',
      requiere_consentimiento: false,
      barrios: zona.barrios,
      mensaje: `Alerta para ${zona.barrios.join(', ')}: ${zona.tipo_amenaza === 'incendio_forestal' ? 'riesgo de incendio de cobertura vegetal; no queme basuras ni vegetación' : 'lluvias fuertes; aléjese de cauces y laderas y siga las indicaciones de los organismos de socorro'}. Línea 123.`,
    },
    nota: 'Simulación: no se envió ningún mensaje. Los mensajes individuales solo van a hogares que aceptaron notificaciones (Ley 1581 de 2012). Los que no tienen canal digital se cuentan aparte: se les avisa por visita o por la alerta general de la zona.',
  };
}
