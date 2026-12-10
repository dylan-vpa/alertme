// Consulta ciudadana por dirección o por punto del mapa (landing, sin login).
//
// POST /api/publico/direccion { texto } → busca en tres capas, en este orden:
//   1) índice local de calles de OpenStreetMap (server/geo/calles.js): «Calle 60 # 28-12» → el cruce, en este equipo;
//   2) búsqueda de lugares en línea con Nominatim (server/geo/nominatim.js), si la integración está activa;
//   3) capa de demostración: las vías y barrios de los datos de muestra (server/api/direcciones.js).
// POST /api/publico/punto { lon, lat, origen } → evalúa un punto (toque en el mapa, GPS o un lugar elegido).
//
// La respuesta dice si el punto cae dentro, cerca o fuera de una zona de amenaza y trae la ficha pública de esa
// zona. Ley 1581 de 2012: no se guarda la dirección ni el punto; solo se cuenta la consulta (día, tipo de
// búsqueda, resultado y zona). Nunca se devuelven datos de una vivienda o un hogar.
import { ErrorHttp, leerBody } from './http.js';
import { normalizarTexto } from './privacidad.js';
import { cargarVias, ubicarDireccion } from './direcciones.js';
import { resumenZona, estadoLluvia, consejosPublicos, FUENTES } from './publico.js';
import { interpretarDireccion, indiceCalles } from '../geo/calles.js';
import { buscarLugares } from '../geo/nominatim.js';
import { evaluarPunto, enMunicipio, BARRIO_MAX_M } from '../geo/punto.js';
import { integracionActiva } from '../integraciones/index.js';
import { entornoPunto } from '../datos_abiertos/barranquilla.js';
import { almacenConsultas } from '../notificaciones/almacen.js';

const AMENAZA = { inundacion: 'inundación', deslizamiento: 'deslizamiento', incendio_forestal: 'incendio forestal' };
const NIVEL = { dentro_alta: 'muy_alto', dentro_media: 'alto', cerca: 'medio', fuera: 'bajo' };
const NIVEL_TEXTO = { muy_alto: 'Muy alto', alto: 'Alto', medio: 'Medio', bajo: 'Bajo' };
const ORIGENES = ['direccion', 'lugar', 'mapa', 'gps'];
const metros = (m) => (m >= 1000 ? `${String(Math.round(m / 100) / 10).replace('.', ',')} km` : `${Math.round(m / 10) * 10} m`);

/** Ficha pública de un punto: exposición, zona, lluvia y qué hacer. */
export async function evaluacionPublica(datos, lon, lat) {
  const e = evaluarPunto(datos, lon, lat);
  const z = e.zona;
  const amenaza = z ? AMENAZA[z.tipo_amenaza] ?? 'amenaza' : null;
  const usaZona = z && e.exposicion !== 'fuera';
  const resumen = usaZona ? await resumenZona(datos, z.id_zona) : null;
  const lluvia = usaZona ? null : await estadoLluvia(datos);
  const titulo = {
    dentro_alta: `Está dentro de una zona de amenaza alta por ${amenaza}`,
    dentro_media: `Está dentro de una zona de amenaza media por ${amenaza}`,
    cerca: `Está cerca de una zona de amenaza por ${amenaza}`,
    fuera: 'Está fuera de las zonas de amenaza de esta demo',
  }[e.exposicion];
  const explicacion = {
    dentro_alta: `El punto cae en la franja de amenaza alta de «${z?.nombre_zona}». Es donde primero llega el daño: tenga listo su plan y esté atento a las alertas.`,
    dentro_media: `El punto cae en la franja de amenaza media de «${z?.nombre_zona}». Puede verse afectado en un evento fuerte: conozca qué hacer.`,
    cerca: `El punto queda a ${metros(z?.distancia_m ?? 0)} del borde de «${z?.nombre_zona}». No está dentro, pero un evento fuerte puede alcanzar los alrededores.`,
    fuera: z ? `La zona de amenaza más cercana, «${z.nombre_zona}», está a ${metros(z.distancia_m)}. Esta demo solo tiene las zonas de ejemplo del reto: con los mapas oficiales del Distrito la respuesta sería completa.`
      : 'No hay zonas de amenaza cargadas en los datos.',
  }[e.exposicion];
  const nivel = NIVEL[e.exposicion];
  const barrio = e.barrio_cercano && e.barrio_cercano.distancia_m <= BARRIO_MAX_M ? { nombre: e.barrio_cercano.nombre, localidad: e.barrio_cercano.localidad } : null;
  return {
    exposicion: e.exposicion, nivel, nivel_texto: NIVEL_TEXTO[nivel], titulo, explicacion,
    entorno: entornoPublico(lon, lat),
    zona: z ? { id_zona: z.id_zona, nombre_zona: z.nombre_zona, tipo_amenaza: z.tipo_amenaza, franja: z.franja, distancia_m: z.distancia_m } : null,
    cauce_m: e.cauce_m != null && e.cauce_m <= 1000 ? e.cauce_m : null,
    barrio_cercano: barrio,
    en_alerta: resumen ? resumen.en_alerta : false,
    resumen_zona: resumen,
    consejos: resumen ? resumen.consejos : consejosPublicos(),
    lluvia_fecha_hora: resumen ? resumen.lluvia_fecha_hora : lluvia?.fecha_hora ?? null,
    lluvia_fuente: resumen ? resumen.lluvia_fuente : lluvia?.fuente ?? null,
    fecha_demo: resumen ? resumen.fecha_demo ?? null : lluvia?.fecha_demo ?? null,
    zonas_en_alerta: resumen ? (resumen.en_alerta ? 1 : 0) : lluvia?.zonas_en_alerta.length ?? 0,
    linea_emergencias: '123', fuentes: FUENTES,
    nota: 'Demo con datos sintéticos: las zonas de amenaza son de ejemplo, no un mapa oficial. La ubicación es aproximada (la cuadra). No guardamos su dirección.',
  };
}

/**
 * Entorno real del punto con datos abiertos de Barranquilla (barrio y sector del POT, arroyos de la Alcaldía y el plan
 * comunitario del barrio). Son capas públicas; null si no están cargadas.
 */
export function entornoPublico(lon, lat) {
  const e = entornoPunto(lon, lat);
  if (!e) return null;
  const p = e.plan_comunitario;
  return {
    barrio: e.barrio, sector: e.sector, suelo_urbano: e.suelo_urbano,
    arroyos: e.arroyos.slice(0, 2).map(({ nombre, estado, distancia_m }) => ({ nombre, estado, distancia_m })),
    plan_comunitario: p ? { barrio: p.barrio, fecha: p.fecha, punto_encuentro: p.puntos_de_encuentro.split(';')[0].trim() || null, ruta: p.rutas_de_evacuacion.split(';')[0].trim() || null } : null,
    fuente: 'Datos abiertos de Barranquilla (Alcaldía y datos.gov.co)',
  };
}

const respuesta = (estado, mensaje, extra = {}) => ({ estado, direccion: null, candidatos: [], lugares: [], mensaje, ...extra });

/** Busca una dirección o un lugar. `opciones` permite inyectar el índice y Nominatim en las pruebas. */
export async function buscarDireccion(datos, entrada, { indice, lugares = buscarLugares, conLugares = integracionActiva('nominatim'), vias } = {}) {
  const texto = String(entrada ?? '').replace(/\s+/g, ' ').trim().slice(0, 160);
  if (texto.length < 3) return respuesta('no_entendida', 'Escriba su dirección (por ejemplo: Calle 72 # 46-30) o el nombre de un lugar.');
  const municipio = datos.territorio?.municipio ?? '';
  const d = interpretarDireccion(texto);
  if (d) {
    const idx = indice === undefined ? await indiceCalles() : indice;
    const u = idx ? idx.ubicar(d) : { estado: 'sin_indice' };
    if (u.estado === 'ubicada') {
      const punto = { lon: u.lon, lat: u.lat, etiqueta: u.etiqueta, precision: u.precision, metodo: 'indice_local' };
      return { estado: 'ubicada', direccion: d.texto, candidatos: [], lugares: [], punto, evaluacion: await evaluacionPublica(datos, u.lon, u.lat),
        mensaje: u.precision === 'cuadra' ? `Ubicamos su dirección en el cruce de la ${u.etiqueta}.` : `No hallamos ese cruce exacto: marcamos el más cercano, ${u.etiqueta}.` };
    }
    if (u.estado === 'falta_cruce') {
      return respuesta('falta_cruce', `Encontramos la ${u.via}, pero es larga. Escriba también el cruce y la placa, por ejemplo: ${u.via} # 28-12.`, { direccion: d.texto });
    }
    // La vía no está en el mapa de calles: se prueba con las vías de los datos de muestra.
    const demo = ubicarDireccion(datos, vias ?? await cargarVias(datos), texto);
    if (demo.estado === 'barrio' || demo.estado === 'elegir') return { ...demo, lugares: [], metodo: 'demo' };
    const cual = u.estado === 'sin_cruce' ? `el cruce de la ${u.via} con la ${d.cruce?.numero ?? ''}${d.cruce?.letra ?? ''}` : u.estado === 'sin_indice' ? 'esa dirección (falta el índice de calles en el servidor)' : `la ${u.via}`;
    return respuesta('sin_coincidencia', `No encontramos ${cual} en el mapa de calles de ${municipio || 'la ciudad'}. Revise el número, busque un lugar cercano o toque el punto en el mapa.`, { direccion: d.texto });
  }
  // Texto libre: primero un barrio de los datos; luego, lugares por nombre.
  const t = normalizarTexto(texto);
  const barrios = new Map();
  for (const x of datos.inmuebles) if (!barrios.has(x.barrio)) barrios.set(x.barrio, x.localidad);
  const nombrado = [...barrios.keys()].sort((a, b) => b.length - a.length).find((b) => t.includes(normalizarTexto(b)));
  if (nombrado) return respuesta('barrio', `Usamos el barrio que escribió: ${nombrado}.`, { candidatos: [{ nombre: nombrado, localidad: barrios.get(nombrado) }], metodo: 'demo' });
  if (!conLugares) return respuesta('no_entendida', 'No entendimos la dirección. Escríbala así: Calle 72 # 46-30. También puede buscar por barrio o tocar el punto en el mapa.');
  let hallados;
  try { hallados = await lugares(texto, { caja: datos.calidad?.caja_municipio ?? null, municipio }); }
  catch { return respuesta('sin_servicio', 'No pudimos consultar el buscador de lugares en este momento. Escriba la dirección con calle y carrera (Calle 72 # 46-30) o toque el punto en el mapa.'); }
  hallados = hallados.filter((l) => enMunicipio(datos, l.lon, l.lat));
  if (!hallados.length) return respuesta('sin_coincidencia', `No encontramos «${texto.slice(0, 60)}» en ${municipio || 'la ciudad'}. Pruebe con la dirección (Calle 72 # 46-30) o toque el punto en el mapa.`);
  if (hallados.length === 1) {
    const l = hallados[0];
    const punto = { lon: l.lon, lat: l.lat, etiqueta: l.etiqueta, precision: 'lugar', metodo: 'nominatim' };
    return { estado: 'ubicada', direccion: null, candidatos: [], lugares: [], punto, evaluacion: await evaluacionPublica(datos, l.lon, l.lat), mensaje: `Encontramos ${l.etiqueta}${l.detalle ? ` (${l.detalle})` : ''}.` };
  }
  return respuesta('elegir_lugar', 'Encontramos varios lugares con ese nombre. ¿Cuál es?', { lugares: hallados.map(({ etiqueta, detalle, lon, lat }) => ({ etiqueta, detalle, lon, lat })) });
}

export function registrarUbicacion(r, datos, opciones = {}) {
  const contar = (origen, ev) => {
    try { almacenConsultas(opciones)?.contarConsulta({ origen, exposicion: ev?.exposicion ?? 'sin_ubicar', id_zona: ev && ev.exposicion !== 'fuera' ? ev.zona?.id_zona : '' }); }
    catch (e) { console.warn('[consultas] no se pudo contar la consulta:', e?.message ?? e); }
  };
  // POST para que la dirección no quede en la URL ni en los registros del servidor.
  r.post('/api/publico/direccion', async (ctx) => {
    const body = await leerBody(ctx.req, 2 * 1024);
    const out = await buscarDireccion(datos, body?.texto);
    if (out.estado === 'ubicada') contar(out.punto.metodo === 'nominatim' ? 'lugar' : 'direccion', out.evaluacion);
    else if (out.estado !== 'elegir_lugar' && out.estado !== 'falta_cruce') contar('direccion', null);
    return out;
  });
  r.post('/api/publico/punto', async (ctx) => {
    const body = await leerBody(ctx.req, 2 * 1024);
    const lon = Number(body?.lon), lat = Number(body?.lat);
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) throw new ErrorHttp(400, 'Faltan las coordenadas del punto (lon y lat).');
    if (!enMunicipio(datos, lon, lat)) throw new ErrorHttp(400, `Ese punto queda fuera de ${datos.territorio?.municipio ?? 'la ciudad'}. Esta consulta solo cubre el municipio.`);
    const origen = ORIGENES.includes(body?.origen) ? body.origen : 'mapa';
    const etiqueta = typeof body?.etiqueta === 'string' ? body.etiqueta.replace(/[<>]/g, '').slice(0, 80) : null;
    const evaluacion = await evaluacionPublica(datos, lon, lat);
    contar(origen, evaluacion);
    return { estado: 'ubicada', punto: { lon: +lon.toFixed(5), lat: +lat.toFixed(5), etiqueta: etiqueta ?? (origen === 'gps' ? 'Su ubicación' : 'Punto en el mapa'), precision: origen === 'gps' ? 'gps' : 'punto', metodo: origen }, evaluacion };
  });
}
