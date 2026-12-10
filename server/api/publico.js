// API pública de la landing (sin login, sin cabecera X-Rol). Ley 1581 de 2012: solo cifras agregadas
// por barrio o zona. Nunca devuelve ids de inmueble (INM-), hogares, teléfonos ni coordenadas de vivienda.
//
// GET  /api/publico/barrios                → [{ nombre, localidad }] para el autocompletar
// GET  /api/publico/barrio?nombre=&fecha_hora=  → resumen del barrio (nivel, cifras, alerta de lluvia y consejos)
// GET  /api/publico/zona?id=&fecha_hora=   → lo mismo para una zona (clic en el mapa)
// GET  /api/publico/zonas-nivel            → [{ id_zona, nivel }] para colorear el mapa
// GET  /api/publico/estado                → lluvia vigente: última lectura y cuántas zonas están en alerta
// GET  /api/publico/clima                 → pronóstico para un barrio o zona
// GET  /api/publico/consejos               → qué hacer antes, durante y después por amenaza (asistente)
// POST /api/publico/direccion y /punto    → cualquier dirección o punto del mapa (ver ubicacion.js)
// POST /api/publico/alertas                → inscripción a alertas con consentimiento (el número se guarda solo en este equipo)
// POST /api/publico/reportes               → reporte ciudadano anónimo (201 con radicado)
// GET  /api/publico/reportes/:radicado     → estado del reporte (sin el texto libre)
// GET  /api/reportes                       → lista completa para funcionario y campo

import { ErrorHttp, leerBody } from './http.js';
import { agregar, normalizarTexto, NIVELES } from './privacidad.js';
import { alertasLluvia, horaPico } from './alertas.js';
import { alertasLluviaReal, climaPublico, climaZonas } from '../clima/openmeteo.js';
import { consejosAmenaza, nivelBarrio } from './campo-ciudadania.js';
import { infoProveedor, configurarNotificaciones } from '../notificaciones/index.js';
import { bitacoraCompartida, almacenConsultas } from '../notificaciones/almacen.js';
import { evaluarPunto, enMunicipio, BARRIO_MAX_M } from '../geo/punto.js';
import { leerMetadatos } from '../fotos/metadatos.js';
import { huellaFoto, verificarReporte } from './verificacion-reportes.js';
import { validarReporte, guardarReporte, leerReportes, TIPOS_REPORTE } from './reportes.js';
import { decodificarFoto, leerCargaFoto, ubicacionAceptada } from '../fotos/entrada.js';
import { guardarFoto, iniciarAnalisis } from '../fotos/almacen.js';

/** Con menos viviendas que esto, el desglose por nivel podría señalar a un hogar: solo se da el nivel. */
export const MINIMO_DESGLOSE = 5;

/** «Después» por amenaza (lo que falta en consejosAmenaza). Frases cortas, sin jerga. */
const DESPUES = {
  inundacion: [
    'No vuelva a la casa hasta que las autoridades digan que es seguro.',
    'No toque cables ni aparatos mojados; revise la luz con un técnico.',
    'No tome agua ni coma alimentos que tocaron el agua de la creciente.',
    'Limpie y desinfecte; reporte daños a la Alcaldía.',
  ],
  deslizamiento: [
    'No regrese a la vivienda hasta que la revise un técnico.',
    'Aléjese de la zona: puede haber más movimientos de tierra.',
    'Reporte grietas nuevas o tuberías rotas a la Alcaldía.',
  ],
  incendio_forestal: [
    'No regrese hasta que los bomberos lo autoricen.',
    'Cuidado con brasas y árboles debilitados.',
    'Ventile la casa y busque atención si le cuesta respirar.',
  ],
};

export const FUENTES = [
  { id: 'ungrd_plan_familiar', nombre: 'UNGRD: formato del Plan Familiar de Emergencias', url: 'https://portal.gestiondelriesgo.gov.co/simulacro/Documents/FORMATO-PLAN-FAMILIAR.pdf' },
  { id: 'ungrd_portal', nombre: 'Unidad Nacional para la Gestión del Riesgo de Desastres (UNGRD)', url: 'https://portal.gestiondelriesgo.gov.co/' },
];

const NIVEL_PUBLICO = { critico: 'muy_alto', alto: 'alto', medio: 'medio', bajo: 'bajo' };
const TEXTO_NIVEL = { muy_alto: 'Muy alto', alto: 'Alto', medio: 'Medio', bajo: 'Bajo' };

const consejos = (tipo) => ({ tipo_amenaza: tipo, ...consejosAmenaza(tipo), despues: DESPUES[tipo] ?? DESPUES.inundacion });
/** Consejos de las tres amenazas (para un punto fuera de toda zona y para el asistente). */
export const consejosPublicos = () => ['inundacion', 'deslizamiento', 'incendio_forestal'].map(consejos);
/** Barrio con el que se guarda una inscripción cuyo punto no queda cerca de ningún barrio de los datos. */
export const SIN_ZONA = 'Ciudad (sin zona de amenaza)';

/** Última hora con lectura en las estaciones (lo «vigente» en el sample). */
export function ultimaLectura(datos) {
  let max = null;
  for (const r of datos.lluvia) if (!max || r.fecha_hora > max) max = r.fecha_hora;
  return max;
}

/** Qué hacer cuando la zona entra en alerta, dicho para la ciudadanía (la acción operativa del plan es solo para el equipo). */
const ACCION_CIUDADANA = {
  inundacion: 'Hay alerta por lluvia en esta zona. Aléjese de arroyos y cauces, no los cruce, suba lo de valor y esté atento a las indicaciones. Si hay peligro, llame al 123.',
  deslizamiento: 'Hay alerta por lluvia en esta zona. Esté atento a grietas, ruidos o árboles que se inclinan; si los ve, salga hacia un lugar seguro. Si hay peligro, llame al 123.',
};

/**
 * Lluvia vigente por zona con Open-Meteo (hora actual y 24 h siguientes). Sin red, la última descarga guardada,
 * marcada como desactualizada. Sin ningún dato real: mapa vacío y `sin_datos` (CLIMA_SIN_DATOS). Nunca se inventa.
 */
async function lluviaVigente(datos) {
  try {
    const filas = await alertasLluviaReal(datos);
    const m = new Map();
    for (const f of filas) {
      if (f.umbral === null) continue;
      const max = Math.max(f.lluvia_mm_h ?? 0, f.pronostico?.max_24h_mm_h ?? 0);
      m.set(f.id_zona, { ...f, lluvia_mm_h: f.lluvia_mm_h, max_24h_mm_h: f.pronostico?.max_24h_mm_h ?? null, pct_umbral: f.umbral ? Math.round((100 * max) / f.umbral) : null });
    }
    const f0 = filas[0];
    return { lluvia: m, fuente: f0?.fuente ?? 'open-meteo', fecha_demo: f0?.fecha_demo ?? null, actualizado_en: f0?.actualizado_en ?? null, desactualizado: !!f0?.desactualizado, sin_datos: false };
  } catch (e) {
    if (e?.detalles?.codigo !== 'CLIMA_SIN_DATOS') throw e;
    return { lluvia: new Map(), fuente: null, fecha_demo: null, actualizado_en: null, desactualizado: false, sin_datos: true };
  }
}

/**
 * Estado de la lluvia para la portada: solo cifras de zonas (públicas), nunca de viviendas.
 * Lo vigente sale de Open-Meteo; la «hora de más lluvia del mes» es el histórico sintético del reto (simulación).
 */
export async function estadoLluvia(datos) {
  const enAlerta = (m) => [...m.values()].filter((f) => f.en_alerta).map((f) => f.id_zona).sort();
  const v = await lluviaVigente(datos);
  const pico = horaPico(datos)?.fecha_hora ?? null;
  return {
    fecha_hora: v.actualizado_en, zonas_en_alerta: enAlerta(v.lluvia), fuente: v.fuente, fecha_demo: v.fecha_demo, desactualizado: v.desactualizado,
    ...(v.sin_datos ? { codigo: 'CLIMA_SIN_DATOS' } : {}),
    hora_pico: pico, zonas_en_alerta_pico: pico ? enAlerta(lluviaPorZona(datos, pico)) : [],
  };
}

/** Lluvia por zona en una hora: la estación con más lluvia de las que cubren la zona. */
function lluviaPorZona(datos, fechaHora) {
  const m = new Map();
  for (const f of alertasLluvia(datos, fechaHora)) {
    if (f.umbral === null) continue;
    const prev = m.get(f.id_zona);
    if (!prev || (f.lluvia_mm_h ?? -1) > (prev.lluvia_mm_h ?? -1)) m.set(f.id_zona, f);
  }
  return m;
}

function zonaPublica(datos, z, lluvia, viviendas) {
  const f = lluvia.get(z.id_zona);
  return {
    id_zona: z.id_zona, nombre_zona: z.nombre_zona, tipo_amenaza: z.tipo_amenaza,
    ...(viviendas != null ? { viviendas } : {}),
    medida_principal: z.medida_principal,
    lluvia: f ? {
      lluvia_mm_h: f.lluvia_mm_h, umbral_mm_h: f.umbral, pct_umbral: f.pct_umbral, en_alerta: f.en_alerta,
      ...(f.fuente !== 'historico_reto' ? { max_24h_mm_h: f.max_24h_mm_h ?? null } : {}),
      estacion: f.nombre_estacion, accion: f.en_alerta ? ACCION_CIUDADANA[z.tipo_amenaza] ?? ACCION_CIUDADANA.inundacion : null,
    } : null,
  };
}

/** Cifras agregadas de un grupo de viviendas (barrio o zona), con supresión si es muy pequeño. */
function cifras(ag) {
  const altas = (ag.por_nivel.critico || 0) + (ag.por_nivel.alto || 0);
  const nivel = nivelBarrio(ag).replace(' ', '_'); // 'muy alto' → 'muy_alto'
  const base = { nivel, nivel_texto: TEXTO_NIVEL[nivel] };
  if (ag.inmuebles < MINIMO_DESGLOSE) return { ...base, viviendas: null, personas: null, viviendas_alto_o_muy_alto: null, por_nivel: null, desglose_suprimido: true };
  return {
    ...base,
    viviendas: ag.inmuebles, personas: ag.personas, viviendas_alto_o_muy_alto: altas,
    por_nivel: Object.fromEntries(NIVELES.map((k) => [NIVEL_PUBLICO[k], ag.por_nivel[k] || 0])),
    desglose_suprimido: false,
  };
}

/** Con `fechaHora`: histórico del reto (simulación). Sin ella: lluvia real de Open-Meteo. */
async function contexto(datos, fechaHora) {
  const pico = horaPico(datos)?.fecha_hora ?? null;
  if (fechaHora) return { fh: fechaHora, lluvia: lluviaPorZona(datos, fechaHora), pico, fuente: 'historico_reto', desactualizado: false, sin_datos: false };
  const v = await lluviaVigente(datos);
  return { fh: v.actualizado_en, lluvia: v.lluvia, pico, fuente: v.fuente, fecha_demo: v.fecha_demo, desactualizado: v.desactualizado, sin_datos: v.sin_datos };
}

const pie = (ctx) => ({
  lluvia_fecha_hora: ctx.fh,
  lluvia_hora_pico: ctx.pico,
  lluvia_fuente: ctx.fuente,
  fecha_demo: ctx.fecha_demo ?? null,
  lluvia_desactualizada: ctx.desactualizado,
  ...(ctx.sin_datos ? { lluvia_codigo: 'CLIMA_SIN_DATOS' } : {}),
  linea_emergencias: '123',
  fuentes: FUENTES,
  nota: 'Datos de ejemplo de la demo (no son un mapa oficial). Solo cifras por barrio o zona: nunca datos de una vivienda o un hogar (Ley 1581 de 2012).',
});

export function listaBarrios(datos) {
  return agregar(datos, 'barrio').map((a) => ({ nombre: a.clave, localidad: a.localidad })).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
}

export function nivelesZona(datos) {
  return agregar(datos, 'zona').map((a) => ({ id_zona: a.clave, nivel: cifras(a).nivel }));
}

export async function resumenBarrio(datos, nombre, fechaHora) {
  const buscado = normalizarTexto(nombre);
  if (!buscado) throw new ErrorHttp(400, 'Falta el nombre del barrio (?nombre=).');
  const ag = agregar(datos, 'barrio').find((a) => normalizarTexto(a.clave) === buscado);
  if (!ag) return null;
  const ctx = await contexto(datos, fechaHora);
  const cuenta = new Map();
  for (const x of datos.inmuebles) if (x.barrio === ag.clave) cuenta.set(x.id_zona, (cuenta.get(x.id_zona) || 0) + 1);
  const zonas = datos.plan.filter((z) => cuenta.has(z.id_zona) || z.barrios.includes(ag.clave))
    .sort((a, b) => (cuenta.get(b.id_zona) || 0) - (cuenta.get(a.id_zona) || 0))
    .map((z) => zonaPublica(datos, z, ctx.lluvia, ag.inmuebles >= MINIMO_DESGLOSE ? (cuenta.get(z.id_zona) || 0) : null));
  const tipos = [...new Set(zonas.map((z) => z.tipo_amenaza))];
  return {
    tipo: 'barrio', barrio: ag.clave, localidad: ag.localidad, ...cifras(ag),
    zonas, en_alerta: zonas.some((z) => z.lluvia?.en_alerta), consejos: tipos.map(consejos), ...pie(ctx),
  };
}

export async function resumenZona(datos, id, fechaHora) {
  const z = datos.plan.find((p) => normalizarTexto(p.id_zona) === normalizarTexto(id));
  if (!z) return null;
  const ag = agregar(datos, 'zona').find((a) => a.clave === z.id_zona);
  const ctx = await contexto(datos, fechaHora);
  const zona = zonaPublica(datos, z, ctx.lluvia, null);
  return {
    tipo: 'zona', id_zona: z.id_zona, nombre_zona: z.nombre_zona, localidad: z.localidad, barrios: z.barrios,
    ...(ag ? cifras(ag) : { nivel: null, nivel_texto: null, viviendas: 0, personas: 0, viviendas_alto_o_muy_alto: 0, por_nivel: null, desglose_suprimido: false }),
    zonas: [zona], en_alerta: !!zona.lluvia?.en_alerta, consejos: [consejos(z.tipo_amenaza)], ...pie(ctx),
  };
}

const CANALES = ['whatsapp', 'sms', 'llamada'];

/**
 * Inscripción a alertas con consentimiento (Ley 1581 de 2012). Guarda barrio, canal y número en la bitácora local
 * de avisos (data/notificaciones, fuera de git): solo se usa para los avisos que apruebe Prevención y nunca se
 * devuelve en una respuesta.
 */
export function inscribirAlertas(datos, body, almacen = bitacoraCompartida()) {
  const { barrio, canal, consentimiento, telefono, punto } = body || {};
  const errores = [];
  if (consentimiento !== true) errores.push('Debe aceptar el tratamiento de datos (Ley 1581 de 2012) para recibir alertas.');
  if (!CANALES.includes(canal)) errores.push(`canal debe ser uno de: ${CANALES.join(', ')}.`);
  // Con `punto` (la dirección que buscó): el servidor vuelve a evaluar el punto; no se confía en lo que diga el navegador.
  let b = null, extra = {};
  const lon = Number(punto?.lon), lat = Number(punto?.lat);
  if (punto != null) {
    if (!Number.isFinite(lon) || !Number.isFinite(lat) || !enMunicipio(datos, lon, lat)) errores.push('El punto de la dirección no es válido o queda fuera del municipio.');
    else {
      const e = evaluarPunto(datos, lon, lat);
      const cerca = e.barrio_cercano && e.barrio_cercano.distancia_m <= BARRIO_MAX_M ? e.barrio_cercano : null;
      b = { nombre: cerca?.nombre ?? SIN_ZONA };
      extra = {
        id_zona: e.exposicion !== 'fuera' ? e.zona?.id_zona ?? null : null, exposicion: e.exposicion,
        referencia: typeof punto.etiqueta === 'string' ? punto.etiqueta.replace(/[<>]/g, '').trim().slice(0, 80) || null : null,
        // Tres decimales (unos 100 m): la cuadra, no la puerta de la casa.
        lon: +lon.toFixed(3), lat: +lat.toFixed(3),
      };
    }
  } else {
    b = listaBarrios(datos).find((x) => normalizarTexto(x.nombre) === normalizarTexto(barrio));
    if (!b) errores.push('Elija un barrio del territorio o busque su dirección.');
  }
  const digitos = String(telefono ?? '').replace(/\D/g, '');
  if (!/^3\d{9}$/.test(digitos)) errores.push('Escriba un celular colombiano de 10 dígitos que empiece por 3.');
  if (errores.length) throw new ErrorHttp(400, errores.join(' '));
  almacen.inscribir({ telefono: `+57${digitos}`, barrio: b.nombre, canal, ...extra });
  const donde = b.nombre === SIN_ZONA ? 'la ciudad' : b.nombre;
  const config = configurarNotificaciones();
  const listo = !config.faltantes[canal]?.length;
  const nombreCanal = canal === 'sms' ? 'SMS' : canal === 'llamada' ? 'llamada' : 'WhatsApp';
  return {
    inscrito: true, barrio: b.nombre, canal, proveedor: infoProveedor(),
    ...(punto != null ? { referencia: extra.referencia, id_zona: extra.id_zona, exposicion: extra.exposicion } : {}),
    contacto: `${digitos.slice(0, 3)}*****${digitos.slice(-2)}`,
    mensaje: `Listo: quedó inscrito para recibir por ${nombreCanal} las alertas de lluvia de ${donde}. Cada aviso lo aprueba una persona de la Oficina de Gestión del Riesgo. Su número se guarda solo en el equipo de la Oficina y no se muestra a nadie.`
      + (listo ? '' : canal === 'llamada' ? ' Por ahora las llamadas de voz están desactivadas: mientras tanto, elija SMS.'
        : canal === 'whatsapp' ? ' Por ahora WhatsApp no está habilitado (falta una plantilla aprobada por Meta): mientras tanto, elija SMS.'
          : ' La Oficina todavía está configurando el envío de SMS.'),
  };
}

export function registrarPublico(r, datos, opciones = {}) {
  const almacen = () => opciones.almacen ?? bitacoraCompartida();
  // Solo se cuenta la consulta (día, tipo y resultado): nunca quién consultó.
  const contar = (origen, out) => {
    try { almacenConsultas(opciones)?.contarConsulta({ origen, exposicion: out ? 'ficha' : 'sin_ubicar', id_zona: out?.id_zona ?? '' }); }
    catch (e) { console.warn('[consultas] no se pudo contar la consulta:', e?.message ?? e); }
  };
  r.get('/api/publico/clima', async ({ url }) => {
    const barrio = url.searchParams.get('barrio')?.trim();
    const zona = url.searchParams.get('zona')?.trim();
    if (Boolean(barrio) === Boolean(zona)) throw new ErrorHttp(400, 'Indique un barrio o una zona para consultar el clima.');
    const clima = await climaZonas(datos);
    const zonas = clima.zonas.filter((z) => barrio
      ? z.barrios.some((b) => normalizarTexto(b) === normalizarTexto(barrio))
      : [z.id_zona, z.nombre_zona].some((v) => normalizarTexto(v) === normalizarTexto(zona)));
    if (!zonas.length) throw new ErrorHttp(404, 'No hay zonas de amenaza con clima para esa consulta.');
    return { ...clima, zonas: zonas.map(climaPublico) };
  });
  r.get('/api/publico/barrios', () => listaBarrios(datos));
  r.get('/api/publico/zonas-nivel', () => nivelesZona(datos));
  r.get('/api/publico/estado', () => estadoLluvia(datos));
  r.get('/api/publico/consejos', () => ({ consejos: consejosPublicos(), fuentes: FUENTES, linea_emergencias: '123' }));
  r.get('/api/publico/barrio', async ({ url }) => {
    const nombre = url.searchParams.get('nombre');
    const out = await resumenBarrio(datos, nombre, url.searchParams.get('fecha_hora'));
    if (!url.searchParams.get('fecha_hora')) contar('barrio', out);
    if (!out) throw new ErrorHttp(404, `No encontramos el barrio «${String(nombre).slice(0, 60)}» en el territorio.`);
    return out;
  });
  r.get('/api/publico/zona', async ({ url }) => {
    const out = await resumenZona(datos, url.searchParams.get('id') || '', url.searchParams.get('fecha_hora'));
    if (!out) throw new ErrorHttp(404, 'No existe esa zona.');
    if (!url.searchParams.get('fecha_hora')) contar('zona', out);
    return out;
  });
  r.post('/api/publico/alertas', async (ctx) => {
    return inscribirAlertas(datos, await leerBody(ctx.req, 4 * 1024), almacen());
  });
  r.get('/api/publico/reportes/tipos', () => Object.entries(TIPOS_REPORTE).map(([id, nombre]) => ({ id, nombre })));
  r.post('/api/publico/reportes', async (ctx) => {
    // La foto es opcional. Se limpia (sin EXIF ni GPS) y solo la ve el equipo; la ubicación solo si el ciudadano la compartió.
    const body = await leerCargaFoto(ctx.req);
    const reporte = validarReporte(body, datos);
    const ubicacion = ubicacionAceptada(body) ?? null;
    let meta = null, huella = null;
    if (body.foto != null) {
      const crudo = decodificarFoto(body.foto);
      // La metadata se lee antes de limpiar la foto: solo para validar; la foto se guarda sin EXIF ni GPS.
      meta = leerMetadatos(crudo);
      huella = huellaFoto(crudo);
      const foto = await guardarFoto(crudo, { tipo: 'reporte', ubicacion });
      iniciarAnalisis(foto);
      reporte.fotoId = foto.id;
      reporte.foto_huella = huella;
    }
    const duplicada = !!huella && (await leerReportes()).some((x) => x.foto_huella === huella);
    reporte.verificacion = verificarReporte(datos, { barrio: reporte.barrio, meta, ubicacion, duplicada });
    reporte.origen ??= 'web';
    const g = await guardarReporte(reporte);
    ctx.res.statusCode = 201;
    return { radicado: g.radicado, fecha: g.fecha, barrio: g.barrio, tipo: g.tipo, tipo_texto: g.tipo_texto, estado: g.estado, estado_texto: g.estado_texto };
  });
  r.get('/api/publico/reportes/:radicado', async ({ params }) => {
    const g = (await leerReportes()).find((x) => x.radicado.toUpperCase() === String(params.radicado).toUpperCase());
    if (!g) throw new ErrorHttp(404, `No encontramos el radicado ${String(params.radicado).slice(0, 30)}.`);
    return { radicado: g.radicado, fecha: g.fecha, barrio: g.barrio, tipo_texto: g.tipo_texto, estado: g.estado, estado_texto: g.estado_texto };
  });
  r.get('/api/reportes', async ({ rol }) => {
    if (rol !== 'funcionario' && rol !== 'campo') throw new ErrorHttp(403, 'Solo el equipo de prevención y campo ven los reportes ciudadanos.');
    return leerReportes();
  });
}
