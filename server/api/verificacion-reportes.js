// Validación de reportes ciudadanos (local, por reglas; sin IA en la nube). Mira lo que se puede comprobar:
//   · la metadata de la foto (fecha de toma, GPS, programa de edición, marcas de IA generativa),
//   · la ubicación que la persona compartió al reportar,
//   · si la misma foto ya se usó en otro reporte.
// Resultado para el equipo de Prevención: «verificado», «dudoso» o «sin_verificar», con los motivos en palabras.
// No se guardan coordenadas exactas: solo la distancia redondeada al barrio reportado.
import { createHash } from 'node:crypto';
import { distanciaABarrio, enMunicipio, evaluarPunto } from '../geo/punto.js';

export const MAX_DISTANCIA_M = 1500; // la foto o la ubicación cae en el barrio o al lado
const DUDOSA_M = 3000;
const RECIENTE_DIAS = 7, VIEJA_DIAS = 30;
const DIA = 86_400_000;

export const huellaFoto = (buf) => createHash('sha256').update(buf).digest('hex');

function lugar(datos, barrio, { lat, lon }) {
  if (!enMunicipio(datos, lon, lat)) return { dentro: false, distancia_m: null };
  let d = distanciaABarrio(datos, lon, lat, barrio);
  const e = evaluarPunto(datos, lon, lat);
  if (e.barrio_cercano?.nombre === barrio) d = Math.min(d ?? Infinity, Math.round(e.barrio_cercano.distancia_m));
  return { dentro: true, distancia_m: d == null || !Number.isFinite(d) ? null : Math.round(d / 50) * 50, cercano: e.barrio_cercano?.nombre ?? null };
}

/**
 * @param meta lo que devolvió leerMetadatos (o null si no hubo foto)
 * @param ubicacion ubicación compartida al reportar { lat, lon } o null
 * @param duplicada la misma foto ya está en otro reporte
 */
export function verificarReporte(datos, { barrio, meta = null, ubicacion = null, duplicada = false, ahora = Date.now() }) {
  const dudas = [], apoyos = [], notas = [];
  let lugarOk = false;
  const senales = { foto: !!meta, metadata: !!meta?.tiene_exif, gps_m: null, ubicacion_m: null, fecha_toma: meta?.fecha_toma ?? null };

  if (!meta) notas.push('El reporte no trae foto.');
  else {
    if (meta.marca_ia) dudas.push(`La foto trae una marca de imagen generada o editada con IA («${meta.marca_ia}»).`);
    if (meta.editor) dudas.push(`La foto pasó por un editor de imágenes (${meta.editor}).`);
    if (duplicada) dudas.push('Esta misma foto ya se usó en otro reporte.');
    if (!meta.tiene_exif) notas.push('La foto llegó sin metadata: WhatsApp y muchas apps la borran al enviar, así que no se puede comprobar ni la fecha ni el lugar con ella.');
    if (meta.fecha_toma) {
      const dias = (ahora - Date.parse(meta.fecha_toma)) / DIA;
      if (dias < -1) dudas.push('La fecha de la foto está en el futuro: el reloj de la cámara está mal o la foto fue alterada.');
      else if (dias > VIEJA_DIAS) dudas.push(`La foto se tomó hace ${Math.round(dias)} días: puede no mostrar la situación actual.`);
      else if (dias <= RECIENTE_DIAS) apoyos.push(`La foto se tomó hace ${dias < 1 ? 'menos de un día' : `${Math.round(dias)} día(s)`}.`);
      else notas.push(`La foto se tomó hace ${Math.round(dias)} días.`);
    } else if (meta.tiene_exif) notas.push('La foto no dice cuándo se tomó.');
    if (meta.gps) {
      const l = lugar(datos, barrio, meta.gps);
      senales.gps_m = l.distancia_m;
      if (!l.dentro) dudas.push('El GPS de la foto está fuera de Barranquilla.');
      else if (l.distancia_m != null && l.distancia_m <= MAX_DISTANCIA_M) { apoyos.push(`El GPS de la foto queda a unos ${l.distancia_m} m del centro de ${barrio}.`); lugarOk = true; }
      else if (l.distancia_m != null && l.distancia_m > DUDOSA_M) dudas.push(`El GPS de la foto queda a unos ${(l.distancia_m / 1000).toFixed(1)} km de ${barrio}${l.cercano ? ` (más cerca de ${l.cercano})` : ''}.`);
      else notas.push(`El GPS de la foto queda a unos ${l.distancia_m ?? '?'} m de ${barrio}: cerca, pero no adentro.`);
    } else if (meta.tiene_exif) notas.push('La foto no trae GPS (la cámara lo tenía apagado).');
  }
  if (ubicacion) {
    const l = lugar(datos, barrio, ubicacion);
    senales.ubicacion_m = l.distancia_m;
    if (!l.dentro) dudas.push('La ubicación compartida al reportar está fuera de Barranquilla.');
    else if (l.distancia_m != null && l.distancia_m <= MAX_DISTANCIA_M) { apoyos.push(`La ubicación del celular al reportar queda a unos ${l.distancia_m} m de ${barrio}.`); lugarOk = true; }
    else if (l.distancia_m != null && l.distancia_m > DUDOSA_M) dudas.push(`La ubicación del celular al reportar queda a unos ${(l.distancia_m / 1000).toFixed(1)} km de ${barrio}.`);
  }

  const estado = dudas.length ? 'dudoso' : lugarOk ? 'verificado' : 'sin_verificar';
  const resumen = {
    verificado: 'Verificado: la foto o la ubicación coinciden con el barrio y no hay señales de alteración.',
    dudoso: 'Dudoso: hay señales que no cuadran; revíselo antes de enviar a alguien.',
    sin_verificar: 'Sin verificar: no hay cómo comprobar el lugar; trátelo como un aviso por confirmar.',
  }[estado];
  return { estado, resumen, motivos: [...dudas, ...apoyos, ...notas], senales, revisado: new Date(ahora).toISOString() };
}
