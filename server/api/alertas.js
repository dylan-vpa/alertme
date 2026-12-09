// Alerta temprana por lluvia: umbrales por zona e histórico del reto. Los avisos reales van por server/api/notificaciones.js.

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

