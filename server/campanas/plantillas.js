// Plantillas de campañas para Prevención: un texto por canal (SMS, WhatsApp y guion de llamada) con variables por barrio.
// Hay dos tipos: «prevencion» (campañas educativas) y «alerta» (alerta temprana, preventiva y fin de alerta).
// Las plantillas de fábrica se pueden editar y restaurar; las nuevas se pueden borrar. Se guardan en un JSON local
// (data/campanas/plantillas.json, fuera de git; CAMPANAS_ARCHIVO para otra ruta). Ninguna IA redacta estos textos.
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { CANALES } from '../notificaciones/canales.js';
import { MAX_MENSAJE_LLAMADA } from '../notificaciones/proveedores/zommia.js';
import { ErrorHttp } from '../api/http.js';

const RUTA = path.resolve(import.meta.dirname, '../../data/campanas/plantillas.json');
const archivo = () => process.env.CAMPANAS_ARCHIVO || RUTA;

export const TIPOS = { prevencion: 'Campaña de prevención', alerta: 'Alerta' };
export const CANALES_CAMPANA = ['sms', 'whatsapp', 'llamada'];
export const MAX_CANAL = { sms: CANALES.sms.max, whatsapp: CANALES.whatsapp.max, llamada: MAX_MENSAJE_LLAMADA };

/** Variables que se pueden usar en una plantilla. Todas se resuelven por barrio, sin datos de una vivienda u hogar. */
export const VARIABLES = {
  barrio: 'Barrio de quien recibe',
  zonas: 'Zonas de riesgo del barrio',
  amenaza: 'Amenaza principal del barrio (inundación, deslizamiento o incendio)',
  nivel: 'Nivel de riesgo del barrio en lenguaje simple (muy alto, alto, medio, bajo)',
  accion: 'Qué hacer ahora, según la amenaza',
  lluvia_mm_h: 'Lluvia real más alta del barrio ahora o en 24 h (Open-Meteo, mm/h)',
  umbral_mm_h: 'Umbral de alerta de la zona (mm/h)',
  linea_emergencia: 'Línea de emergencias (123)',
  responder: 'Cómo pedir ayuda al agente por este canal',
};
const RE_VAR = /\{([a-z_]+)\}/g;

const p = (id, nombre, tipo, descripcion, textos, extra = {}) => ({ id, nombre, tipo, descripcion, textos, fabrica: true, ...extra });

/** Plantillas de fábrica. Los consejos son los mismos de la consulta ciudadana (server/api/campo-ciudadania.js). */
export const FABRICA = [
  p('alerta-temprana-urgente', 'Alerta temprana urgente', 'alerta',
    'Lluvia real sobre el umbral en el barrio: se envía por los tres canales, primero la llamada.', {
      sms: 'ALERTA TEMPRANA {barrio}: lluvia fuerte ({lluvia_mm_h} mm/h). {accion} Emergencias {linea_emergencia}. {responder}',
      whatsapp: '⚠️ *ALERTA TEMPRANA · {barrio}*\nLa lluvia llegó a {lluvia_mm_h} mm/h (umbral {umbral_mm_h} mm/h) en {zonas}.\n{accion}\nEmergencias: {linea_emergencia}.\n{responder}',
      llamada: 'Alerta temprana para el barrio {barrio}. Está lloviendo fuerte y hay riesgo de {amenaza}. {accion} Si hay peligro, llame al {linea_emergencia}.',
    }, { urgente: true }),
  p('alerta-preventiva', 'Alerta preventiva por lluvia', 'alerta',
    'Pronóstico de lluvia fuerte: prepararse antes de que llegue al umbral.', {
      sms: 'Gestion del Riesgo: se pronostica lluvia fuerte en {barrio}. Tenga lista su bolsa de emergencia y aleje a su familia de cauces y laderas. {responder}',
      whatsapp: 'Gestión del Riesgo · *{barrio}*\nSe pronostica lluvia fuerte en las próximas horas. Tenga lista su bolsa de emergencia (documentos, linterna, agua y medicinas) y aléjese de cauces y laderas.\n{responder}',
      llamada: 'Aviso preventivo para el barrio {barrio}. Se pronostica lluvia fuerte. Tenga lista su bolsa de emergencia y aléjese de cauces y laderas.',
    }),
  p('fin-alerta', 'Fin de la alerta', 'alerta',
    'La lluvia bajó del umbral: se levanta la alerta y se recuerda qué revisar.', {
      sms: 'Gestion del Riesgo: termino la alerta por lluvia en {barrio}. Antes de volver revise grietas o danos y no toque cables mojados. {responder}',
      whatsapp: 'Gestión del Riesgo · *{barrio}*\nTerminó la alerta por lluvia. Antes de volver a casa revise si hay grietas o daños y no toque cables mojados.\n{responder}',
      llamada: 'Terminó la alerta por lluvia en el barrio {barrio}. Antes de volver a casa revise si hay grietas o daños y no toque cables mojados.',
    }),
  p('temporada-lluvias', 'Temporada de lluvias', 'prevencion',
    'Campaña al inicio de la temporada: nivel del barrio y cómo prepararse.', {
      sms: 'Gestion del Riesgo: empieza la temporada de lluvias. {barrio} tiene riesgo {nivel} de {amenaza}. Prepare su bolsa de emergencia y un punto de encuentro. {responder}',
      whatsapp: 'Gestión del Riesgo · *Temporada de lluvias*\n{barrio} tiene riesgo *{nivel}* de {amenaza}.\n• Prepare una bolsa con documentos, linterna, agua y medicinas.\n• Acuerde con su familia un punto de encuentro.\n• No bote basura en arroyos ni canales.\n{responder}',
      llamada: 'Empieza la temporada de lluvias. El barrio {barrio} tiene riesgo {nivel} de {amenaza}. Prepare una bolsa con documentos, linterna, agua y medicinas, y acuerde con su familia un punto de encuentro.',
    }),
  p('cauces-limpios', 'Arroyos y canales limpios', 'prevencion',
    'Pide no botar basura en arroyos ni canales.', {
      sms: 'Gestion del Riesgo: la basura en arroyos y canales tapa el paso del agua e inunda {barrio}. No la bote ahi. {responder}',
      whatsapp: 'Gestión del Riesgo · *{barrio}*\nLa basura en arroyos y canales tapa el paso del agua y causa inundaciones. Sáquela el día de recolección y no la bote en los cauces.\n{responder}',
      llamada: 'La basura en arroyos y canales tapa el paso del agua y causa inundaciones en el barrio {barrio}. Sáquela el día de recolección.',
    }),
  p('grietas-ladera', 'Grietas y laderas', 'prevencion',
    'Para barrios con riesgo de deslizamiento: qué señales vigilar.', {
      sms: 'Gestion del Riesgo: en {barrio} revise grietas nuevas en paredes, pisos o el terreno. Si crecen, salga y llame al {linea_emergencia}. {responder}',
      whatsapp: 'Gestión del Riesgo · *{barrio}*\nRevise si aparecen grietas nuevas en paredes, pisos o en el terreno, o árboles y postes inclinados. Si crecen o se oyen crujidos, salga de inmediato y llame al {linea_emergencia}.\n{responder}',
      llamada: 'En el barrio {barrio} revise si aparecen grietas nuevas en paredes, pisos o en el terreno. Si crecen, salga de inmediato y llame al {linea_emergencia}.',
    }),
  p('sin-quemas', 'No quemar basura ni monte', 'prevencion',
    'Temporada seca: prevención de incendios de cobertura vegetal.', {
      sms: 'Gestion del Riesgo: temporada seca. En {barrio} no queme basura ni monte y limpie la maleza seca cerca de su casa. Incendios: {linea_emergencia}. {responder}',
      whatsapp: 'Gestión del Riesgo · *Temporada seca*\nEn {barrio} no queme basura ni monte, no deje fogatas encendidas y limpie la maleza seca cerca de su casa. Si ve humo o fuego, llame al {linea_emergencia}.\n{responder}',
      llamada: 'Temporada seca. En el barrio {barrio} no queme basura ni monte y limpie la maleza seca cerca de su casa. Si ve humo o fuego, llame al {linea_emergencia}.',
    }),
];

/** Texto con las variables reemplazadas y el formato del canal (sin tildes en SMS, prefijo y 123 cifra por cifra en llamada). */
export function rellenar(texto, vars) {
  return String(texto ?? '').replace(RE_VAR, (m, k) => (k in vars ? vars[k] : m));
}

export function textoCanal(canal, texto, vars, prefijo = '') {
  const lleno = `${prefijo}${rellenar(texto, vars)}`;
  if (canal === 'sms') return CANALES.sms.formatear(lleno);
  if (canal === 'whatsapp') { // conserva los saltos de línea; WhatsApp los muestra
    const t = lleno.replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();
    return t.length <= MAX_CANAL.whatsapp ? t : `${t.slice(0, MAX_CANAL.whatsapp - 1).trimEnd()}…`;
  }
  return CANALES.llamada.formatear(lleno).slice(0, MAX_CANAL.llamada);
}

/** Validación de una plantilla nueva o editada. Devuelve la plantilla limpia o lanza 400 con todos los errores. */
export function validarPlantilla(body, actual = null) {
  const b = body ?? {};
  const e = [];
  const nombre = String(b.nombre ?? actual?.nombre ?? '').trim().slice(0, 80);
  if (!nombre) e.push('Falta el nombre de la plantilla.');
  const tipo = b.tipo ?? actual?.tipo;
  if (!(tipo in TIPOS)) e.push('El tipo debe ser «prevencion» o «alerta».');
  const descripcion = String(b.descripcion ?? actual?.descripcion ?? '').trim().slice(0, 200);
  const textos = {};
  const fuente = b.textos ?? actual?.textos ?? {};
  for (const c of Object.keys(fuente)) if (!CANALES_CAMPANA.includes(c)) e.push(`Canal no reconocido: ${c}.`);
  for (const c of CANALES_CAMPANA) {
    const t = fuente[c];
    if (t === undefined || t === null || t === '') continue;
    if (typeof t !== 'string') { e.push(`El texto de ${CANALES[c].nombre} debe ser texto.`); continue; }
    const limpio = t.replace(/\r\n/g, '\n').trim();
    const malas = [...limpio.matchAll(RE_VAR)].map((m) => m[1]).filter((v) => !(v in VARIABLES));
    if (malas.length) e.push(`Variables desconocidas en ${CANALES[c].nombre}: ${[...new Set(malas)].map((v) => `{${v}}`).join(', ')}.`);
    if (/\{[^}]*$/.test(limpio) || /\{\s*\}/.test(limpio)) e.push(`Hay una llave sin cerrar en ${CANALES[c].nombre}.`);
    if (limpio.length > MAX_CANAL[c] * 2) e.push(`El texto de ${CANALES[c].nombre} es demasiado largo.`);
    textos[c] = limpio;
  }
  if (!Object.keys(textos).length) e.push('Escriba el texto de al menos un canal.');
  if (e.length) throw new ErrorHttp(400, e.join(' '), { errores: e });
  const urgente = tipo === 'alerta' && (b.urgente ?? actual?.urgente) === true;
  return { nombre, tipo, descripcion, textos, ...(urgente ? { urgente: true } : {}) };
}

// ------------------------------------------------------------------ almacenamiento
let cache = null;
let escritura = Promise.resolve();

async function leer() {
  if (cache) return cache;
  try {
    const j = JSON.parse(await fs.readFile(archivo(), 'utf8'));
    cache = { editadas: j.editadas ?? {}, propias: j.propias ?? [], borradas: j.borradas ?? [] };
  } catch (err) {
    if (err.code !== 'ENOENT') console.warn('[campañas] No se pudo leer el archivo de plantillas; se usan las de fábrica.');
    cache = { editadas: {}, propias: [], borradas: [] };
  }
  return cache;
}

function guardar() {
  const datos = JSON.stringify(cache, null, 1);
  escritura = escritura.then(async () => {
    await fs.mkdir(path.dirname(archivo()), { recursive: true });
    const tmp = `${archivo()}.tmp`;
    await fs.writeFile(tmp, datos);
    await fs.rename(tmp, archivo());
  });
  return escritura;
}

/** Solo para pruebas. */
export function _reiniciar() { cache = null; }

export async function listarPlantillas() {
  const c = await leer();
  const fabrica = FABRICA.filter((f) => !c.borradas.includes(f.id))
    .map((f) => (c.editadas[f.id] ? { ...f, ...c.editadas[f.id], id: f.id, fabrica: true, editada: true } : f));
  return [...fabrica, ...c.propias];
}

export async function obtenerPlantilla(id) {
  return (await listarPlantillas()).find((x) => x.id === id) ?? null;
}

export async function crearPlantilla(body, quien) {
  const limpia = validarPlantilla(body);
  const c = await leer();
  if (c.propias.length >= 100) throw new ErrorHttp(409, 'Hay demasiadas plantillas. Borre alguna antes de crear otra.');
  const nueva = { id: `p-${randomUUID().slice(0, 8)}`, ...limpia, fabrica: false, creado_por: quien ?? null, actualizado: new Date().toISOString() };
  c.propias.push(nueva);
  await guardar();
  return nueva;
}

export async function editarPlantilla(id, body, quien) {
  const c = await leer();
  const actual = await obtenerPlantilla(id);
  if (!actual) throw new ErrorHttp(404, 'No existe esa plantilla.');
  const limpia = validarPlantilla(body, actual);
  const marca = { actualizado: new Date().toISOString(), editado_por: quien ?? null };
  if (actual.fabrica) c.editadas[id] = { ...limpia, ...marca };
  else c.propias = c.propias.map((x) => (x.id === id ? { ...x, ...limpia, ...marca } : x));
  await guardar();
  return obtenerPlantilla(id);
}

/** Una plantilla de fábrica vuelve a su texto original; una propia se borra. */
export async function borrarPlantilla(id) {
  const c = await leer();
  const actual = await obtenerPlantilla(id);
  if (!actual) throw new ErrorHttp(404, 'No existe esa plantilla.');
  if (actual.fabrica) delete c.editadas[id];
  else c.propias = c.propias.filter((x) => x.id !== id);
  await guardar();
  return actual.fabrica ? { restaurada: await obtenerPlantilla(id) } : { borrada: id };
}
