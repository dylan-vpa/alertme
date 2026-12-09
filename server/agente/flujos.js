// Flujos de análisis del agente: almacén con versiones y bitácora, validación estricta y corrida en seco.
// Se guardan en data/agente/flujos.json (AGENTE_ARCHIVO para cambiarlo). Sin archivo, valen las semillas.
//
// Para otros módulos (el integrador los conecta):
//   obtenerFlujo(id)      → copia del flujo vigente (o null)
//   umbralesVigentes()    → umbral de lluvia por zona que usa el flujo «alerta-lluvia» (y el de hogares)
//   ajustesAgente()       → tono, citar fuentes y máximo de viviendas por respuesta (lo lee el chat)
//
// La vista previa y la ejecución real viven en motor.js.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DISPARADORES, PASOS, ORDEN_PASOS, NIVELES, AMENAZAS, ROLES_INTERNOS, ORDENES, MOTIVOS_VISITA, CANALES_FLUJO,
  VARIABLES, LINEA_EMERGENCIA, textoEnCanal, segmentosSms,
} from './catalogo.js';
import { SEMILLAS, AJUSTES_POR_DEFECTO } from './semillas.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const archivo = () => process.env.AGENTE_ARCHIVO || path.join(ROOT, 'data/agente/flujos.json');
const MAX_VERSIONES = 50;
const MAX_BITACORA = 500;
const copia = (x) => structuredClone(x);

export class ErrorValidacion extends Error {
  constructor(errores) { super(errores.join(' ')); this.errores = errores; this.status = 400; }
}

// ------------------------------------------------------------------ almacén
let estado = null;     // { flujos, historial, bitacora, ajustes }
let cola = Promise.resolve();
let datosRef = null;   // datos del territorio (los fija rutasAgente al arrancar)

export function fijarDatos(datos) { datosRef = datos; }

function semillaInicial() {
  const ahora = new Date().toISOString();
  const flujos = SEMILLAS.map((s) => ({ ...copia(s), version: 1, actualizado: ahora, actualizado_por: 'sistema' }));
  return {
    flujos,
    historial: Object.fromEntries(flujos.map((f) => [f.id, [{ version: 1, fecha: ahora, usuario: 'sistema', rol: 'sistema', cambios: ['Flujo por defecto'], flujo: copia(f) }]])),
    bitacora: [],
    ajustes: { ...AJUSTES_POR_DEFECTO, version: 1, actualizado: ahora, actualizado_por: 'sistema' },
  };
}

async function cargar() {
  if (estado) return estado;
  let leido = null;
  try { leido = JSON.parse(await fs.readFile(archivo(), 'utf8')); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  const base = semillaInicial();
  if (!leido) { estado = base; return estado; }
  estado = {
    flujos: Array.isArray(leido.flujos) ? leido.flujos : [],
    historial: leido.historial && typeof leido.historial === 'object' ? leido.historial : {},
    bitacora: Array.isArray(leido.bitacora) ? leido.bitacora : [],
    ajustes: { ...base.ajustes, ...(leido.ajustes || {}) },
  };
  // Una semilla nueva que el archivo no tiene se agrega (nunca se pisa un flujo editado).
  for (const f of base.flujos) {
    if (estado.flujos.some((x) => x.id === f.id)) continue;
    estado.flujos.push(f);
    estado.historial[f.id] = base.historial[f.id];
  }
  return estado;
}

function guardar() {
  const snap = JSON.stringify(estado, null, 1);
  cola = cola.then(async () => {
    const f = archivo();
    await fs.mkdir(path.dirname(f), { recursive: true });
    const tmp = `${f}.${process.pid}.tmp`;
    await fs.writeFile(tmp, snap);
    await fs.rename(tmp, f);
  });
  return cola;
}

/** Solo para pruebas: olvida lo cargado en memoria. */
export function _reiniciar() { estado = null; }

// ------------------------------------------------------------------ lectura
const resumen = (f) => ({
  id: f.id, nombre: f.nombre, descripcion: f.descripcion, tipo: f.tipo, activo: f.activo, version: f.version,
  actualizado: f.actualizado, actualizado_por: f.actualizado_por,
  disparador: f.disparador.tipo, canales: f.canales,
  pasos: f.pasos.filter((p) => p.activo).length,
  aprobacion_humana: f.pasos.some((p) => p.tipo === 'aprobacion' && p.activo),
});

export async function listarFlujos() {
  const s = await cargar();
  return s.flujos.map(resumen);
}

export async function obtenerFlujo(id) {
  const s = await cargar();
  const f = s.flujos.find((x) => x.id === id);
  return f ? copia(f) : null;
}

export async function historialFlujo(id) {
  const s = await cargar();
  if (!s.flujos.some((x) => x.id === id)) return null;
  return [...(s.historial[id] || [])].reverse().map(({ flujo, ...v }) => ({ ...v, flujo }));
}

export async function bitacora({ id, limite = 100 } = {}) {
  const s = await cargar();
  return s.bitacora.filter((b) => !id || b.id === id).slice(-limite).reverse();
}

export async function ajustesAgente() {
  const s = await cargar();
  return copia(s.ajustes);
}

/**
 * Umbral de lluvia vigente por zona (mm/h) según el flujo «alerta-lluvia» (o el que se pida).
 * modo por_zona: el umbral del plan, con los ajustes del flujo encima. modo global: el mismo para todas.
 * Las zonas sin umbral en el plan (incendio de cobertura vegetal) quedan en null.
 */
export async function umbralesVigentes(id = 'alerta-lluvia', datos = datosRef) {
  const f = await obtenerFlujo(id);
  if (!f) return null;
  const u = f.condiciones.umbral;
  const por_zona = {};
  for (const z of datos?.plan ?? []) {
    const delPlan = z.umbral_lluvia_mm_h === null || z.umbral_lluvia_mm_h === '' || z.umbral_lluvia_mm_h === undefined ? null : Number(z.umbral_lluvia_mm_h);
    por_zona[z.id_zona] = u.modo === 'global' ? (delPlan === null ? null : u.global_mm_h) : u.modo === 'por_zona' ? (u.por_zona[z.id_zona] ?? delPlan) : null;
  }
  return {
    flujo: f.id, version: f.version, activo: f.activo, modo: u.modo, disparador: f.disparador.tipo,
    probabilidad_min_pct: f.condiciones.probabilidad_min_pct, amenazas: f.condiciones.amenazas, niveles: f.condiciones.niveles, por_zona,
  };
}

/** Instrucción extra para el prompt de sistema del chat según los ajustes (tono y citas). */
export function instruccionesAjustes(a) {
  const partes = [];
  partes.push(a.tono === 'cercano'
    ? 'Tono: cercano y sencillo, trata de «usted», frases cortas y sin tecnicismos.'
    : 'Tono: formal e institucional, trata de «usted».');
  if (a.citar_fuentes) partes.push('Cuando uses un dato, cita su fuente con el número entre corchetes, por ejemplo [1].');
  return partes.join(' ');
}

// ------------------------------------------------------------------ validación
const CLAVES = ['id', 'nombre', 'descripcion', 'tipo', 'activo', 'origen', 'disparador', 'condiciones', 'pasos', 'destinatarios', 'canales', 'plantillas', 'version', 'actualizado', 'actualizado_por'];
const esObj = (x) => x && typeof x === 'object' && !Array.isArray(x);
const lista = (nombres) => nombres.join(', ');
const RE_VAR = /\{([^{}]*)\}/g;

/**
 * Valida un flujo completo. `actual` es el flujo guardado: el id y el tipo no se cambian.
 * Devuelve el flujo limpio o lanza ErrorValidacion con todos los errores en lenguaje claro.
 */
export function validarFlujo(body, actual, datos = datosRef) {
  const e = [];
  if (!esObj(body)) throw new ErrorValidacion(['El flujo debe ser un objeto JSON.']);
  const extra = Object.keys(body).filter((k) => !CLAVES.includes(k));
  if (extra.length) e.push(`Campos no reconocidos: ${lista(extra)}.`);
  if (body.id !== undefined && body.id !== actual.id) e.push('El identificador del flujo no se puede cambiar.');
  if (body.tipo !== undefined && body.tipo !== actual.tipo) e.push('El tipo del flujo (interno o aviso a hogares) no se puede cambiar.');
  const hogares = actual.tipo === 'aviso_hogares';

  const nombre = typeof body.nombre === 'string' ? body.nombre.trim() : '';
  if (!nombre || nombre.length > 80) e.push('El nombre es obligatorio y tiene máximo 80 caracteres.');
  const descripcion = typeof body.descripcion === 'string' ? body.descripcion.trim() : '';
  if (descripcion.length > 400) e.push('La descripción tiene máximo 400 caracteres.');
  if (typeof body.activo !== 'boolean') e.push('«activo» debe ser verdadero o falso.');

  // Disparador
  const d = esObj(body.disparador) ? body.disparador : {};
  if (!DISPARADORES[d.tipo]) e.push(`El disparador debe ser uno de: ${lista(Object.keys(DISPARADORES))}.`);
  let hora = null;
  if (d.tipo === 'horario') {
    if (typeof d.hora !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(d.hora)) e.push('Con disparador a una hora fija, indique la hora en formato HH:MM (24 horas), por ejemplo 06:00.');
    else hora = d.hora;
  }

  // Condiciones
  const c = esObj(body.condiciones) ? body.condiciones : {};
  const u = esObj(c.umbral) ? c.umbral : {};
  const zonas = new Set((datos?.plan ?? []).map((z) => z.id_zona));
  const umbral = { modo: u.modo, global_mm_h: null, por_zona: {} };
  const mmValido = (v) => typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= 300;
  if (!['por_zona', 'global', 'ninguno'].includes(u.modo)) e.push('El umbral de lluvia debe ser «por zona», «global» o «ninguno».');
  if (u.modo === 'global') {
    if (!mmValido(u.global_mm_h)) e.push('El umbral global debe ser un número de milímetros por hora entre 0 y 300 (mayor que 0).');
    else umbral.global_mm_h = u.global_mm_h;
  }
  if (u.modo === 'por_zona' && u.por_zona !== undefined) {
    if (!esObj(u.por_zona)) e.push('Los umbrales por zona deben ser un objeto { "ZI-01": 25 }.');
    else for (const [k, v] of Object.entries(u.por_zona)) {
      if (zonas.size && !zonas.has(k)) e.push(`La zona ${k} no existe. Zonas: ${lista([...zonas])}.`);
      else if (!mmValido(v)) e.push(`El umbral de la zona ${k} debe ser un número entre 0 y 300 mm/h (mayor que 0).`);
      else umbral.por_zona[k] = v;
    }
  }
  if ((d.tipo === 'pronostico' || d.tipo === 'lluvia_observada') && u.modo === 'ninguno') e.push('Un flujo que se dispara por lluvia necesita un umbral (por zona o global).');
  let prob = null;
  if (c.probabilidad_min_pct !== null && c.probabilidad_min_pct !== undefined) {
    if (!Number.isInteger(c.probabilidad_min_pct) || c.probabilidad_min_pct < 0 || c.probabilidad_min_pct > 100) e.push('La probabilidad mínima debe ser un número entero de 0 a 100 (%).');
    else prob = c.probabilidad_min_pct;
  }
  const subconjunto = (v, validos, que) => {
    if (!Array.isArray(v) || !v.length) { e.push(`Elija al menos un valor en ${que}.`); return []; }
    const malos = v.filter((x) => !validos.includes(x));
    if (malos.length) e.push(`${que}: valores no válidos (${lista(malos)}). Válidos: ${lista(validos)}.`);
    return [...new Set(v.filter((x) => validos.includes(x)))];
  };
  const niveles = subconjunto(c.niveles, NIVELES, 'niveles de riesgo');
  const amenazas = subconjunto(c.amenazas, AMENAZAS, 'tipos de amenaza');
  const extraC = Object.keys(c).filter((k) => !['umbral', 'probabilidad_min_pct', 'niveles', 'amenazas'].includes(k));
  if (extraC.length) e.push(`Condiciones no reconocidas: ${lista(extraC)}.`);

  // Pasos
  const pasos = [];
  if (!Array.isArray(body.pasos) || !body.pasos.length) e.push('El flujo necesita al menos un paso.');
  else {
    const vistos = new Set();
    let ultimo = -1;
    for (const p of body.pasos) {
      if (!esObj(p) || !PASOS[p.tipo]) { e.push(`Paso no reconocido${p?.tipo ? ` (${p.tipo})` : ''}. Pasos: ${lista(ORDEN_PASOS)}.`); continue; }
      if (vistos.has(p.tipo)) { e.push(`El paso «${PASOS[p.tipo].nombre}» está repetido.`); continue; }
      vistos.add(p.tipo);
      const i = ORDEN_PASOS.indexOf(p.tipo);
      if (i < ultimo) e.push(`El paso «${PASOS[p.tipo].nombre}» está fuera de orden: el orden es ${ORDEN_PASOS.map((t) => PASOS[t].nombre.toLowerCase()).join(' → ')}.`);
      ultimo = Math.max(ultimo, i);
      if (typeof p.activo !== 'boolean') e.push(`«activo» del paso «${PASOS[p.tipo].nombre}» debe ser verdadero o falso.`);
      const cfg = esObj(p.config) ? p.config : {};
      const config = {};
      if (p.tipo === 'priorizar_viviendas') {
        if (!ORDENES[cfg.orden]) e.push(`El orden de prioridad debe ser uno de: ${lista(Object.keys(ORDENES))}.`);
        else config.orden = cfg.orden;
        const motivos = cfg.motivos ?? [];
        if (!Array.isArray(motivos) || motivos.some((m) => !MOTIVOS_VISITA[m])) e.push(`Motivos de visita no válidos. Válidos: ${lista(Object.keys(MOTIVOS_VISITA))}.`);
        else config.motivos = [...new Set(motivos)];
      }
      if (p.tipo === 'redactar') {
        if (cfg.usar_ia !== undefined && typeof cfg.usar_ia !== 'boolean') e.push('«Redactar con el modelo local» debe ser verdadero o falso.');
        config.usar_ia = cfg.usar_ia === true;
      }
      pasos.push({ tipo: p.tipo, activo: p.activo === true, config });
    }
    if (hogares) {
      const ap = pasos.find((p) => p.tipo === 'aprobacion');
      if (!ap || !ap.activo) e.push('La aprobación humana es obligatoria en los avisos a hogares: no se puede quitar ni desactivar.');
      const env = pasos.find((p) => p.tipo === 'enviar');
      if (env && ap && pasos.indexOf(ap) > pasos.indexOf(env)) e.push('La aprobación humana debe ir antes del envío.');
    }
  }

  // Destinatarios
  const dst = esObj(body.destinatarios) ? body.destinatarios : {};
  const internos = Array.isArray(dst.internos) ? dst.internos : [];
  const malosI = internos.filter((r) => !ROLES_INTERNOS[r]);
  if (malosI.length) e.push(`Destinatarios internos no válidos (${lista(malosI)}). Válidos: ${lista(Object.keys(ROLES_INTERNOS))}.`);
  let dHogares = null;
  if (hogares) {
    if (!esObj(dst.hogares)) e.push('El aviso a hogares necesita el segmento de hogares.');
    else if (dst.hogares.solo_con_consentimiento !== true) e.push('Los mensajes individuales solo pueden ir a hogares que aceptaron notificaciones (Ley 1581 de 2012).');
    dHogares = { solo_con_consentimiento: true };
  } else {
    if (dst.hogares) e.push('Este flujo es interno: no puede tener hogares como destinatarios. Use el flujo «Aviso a hogares».');
    if (!internos.length) e.push('Elija al menos un destinatario interno.');
  }

  // Canales y plantillas
  const canales = Array.isArray(body.canales) ? [...new Set(body.canales)] : [];
  if (!canales.length) e.push('Elija al menos un canal.');
  for (const k of canales) {
    const cf = CANALES_FLUJO[k];
    if (!cf) e.push(`Canal no reconocido: ${k}. Canales: ${lista(Object.keys(CANALES_FLUJO))}.`);
    else if (hogares && !cf.hogares) e.push(`El canal «${cf.nombre}» es solo para el equipo; los hogares reciben por WhatsApp, SMS o llamada.`);
  }
  const pl = esObj(body.plantillas) ? body.plantillas : {};
  const plantillas = {};
  for (const [k, t] of Object.entries(pl)) {
    if (!CANALES_FLUJO[k]) { e.push(`Plantilla para un canal no reconocido: ${k}.`); continue; }
    if (typeof t !== 'string') { e.push(`La plantilla de ${CANALES_FLUJO[k].nombre} debe ser texto.`); continue; }
    plantillas[k] = t.replace(/\r\n/g, '\n').trim();
  }
  for (const k of canales.filter((x) => CANALES_FLUJO[x])) {
    const cf = CANALES_FLUJO[k];
    const t = plantillas[k];
    if (!t) { e.push(`Falta la plantilla de ${cf.nombre}.`); continue; }
    const malas = [...t.matchAll(RE_VAR)].map((m) => m[1]).filter((v) => !VARIABLES[v]);
    if (malas.length) { e.push(`La plantilla de ${cf.nombre} usa variables que no existen: ${malas.map((v) => `{${v}}`).join(', ')}. Disponibles: ${Object.keys(VARIABLES).map((v) => `{${v}}`).join(', ')}.`); continue; }
    // El texto ya con los datos de cada zona debe caber en el canal (si no, el canal lo cortaría).
    const peor = peorCaso(k, t, datos, hogares);
    if (peor && peor.largo > cf.max) e.push(`La plantilla de ${cf.nombre} pasa del límite de ${cf.max} caracteres: con los datos de ${peor.zona} quedaría en ${peor.largo}. Acórtela.`);
  }

  if (e.length) throw new ErrorValidacion(e);
  return {
    id: actual.id, nombre, descripcion, tipo: actual.tipo, activo: body.activo, origen: actual.origen,
    disparador: { tipo: d.tipo, hora }, condiciones: { umbral, probabilidad_min_pct: prob, niveles, amenazas },
    pasos, destinatarios: { internos: [...new Set(internos)], hogares: dHogares }, canales, plantillas,
  };
}

/** Texto más largo que daría la plantilla con los datos de alguna zona (para avisar antes de guardar). */
function peorCaso(canal, plantilla, datos, hogares) {
  if (!datos?.plan?.length) return null;
  let peor = null;
  for (const z of datos.plan) {
    const t = textoEnCanal(canal, rellenar(plantilla, variablesZona(datos, z, { hogares, lluvia: 999.9 })));
    if (!peor || t.length > peor.largo) peor = { zona: `${z.nombre_zona} (${z.id_zona})`, largo: t.length };
  }
  return peor;
}

// ------------------------------------------------------------------ variables y plantillas
const NIVEL_TXT = { critico: 'crítico', alto: 'alto', medio: 'medio', bajo: 'bajo' };
const MEDIDA_TXT = { reubicar: 'reubicar', mitigar: 'mitigar', vigilar: 'vigilar', comunicar: 'comunicar' };
const RANGO = { critico: 3, alto: 2, medio: 1, bajo: 0 };
const dec = (v) => (v === null || v === undefined ? '—' : String(Math.round(v * 10) / 10).replace('.', ','));

// Lo que se pide hacer, con los textos que ya usa el sistema (plan.js y alertas.js).
function accionDe(z, hogares) {
  if (hogares) return z.tipo_amenaza === 'incendio_forestal'
    ? 'Riesgo de incendio de cobertura vegetal: no queme basuras ni vegetación.'
    : 'Lluvias fuertes: aléjese de cauces y laderas y siga las indicaciones de los organismos de socorro.';
  return z.alerta_temprana?.accion?.replace(/^Si la lluvia llega a [^:]+:\s*/, '').replace(/^./, (c) => c.toUpperCase())
    ?? 'Revisar el plan de la zona.';
}

export function variablesZona(datos, z, { hogares = false, lluvia = null, umbral = null, niveles = null, vivienda = null, viviendas = null } = {}) {
  const xs = datos.inmuebles.filter((x) => x.id_zona === z.id_zona && (!niveles || niveles.includes(x.nivel)));
  const nivel = vivienda?.nivel ?? xs.reduce((m, x) => (m === null || RANGO[x.nivel] > RANGO[m] ? x.nivel : m), null);
  return {
    zona: z.nombre_zona, id_zona: z.id_zona, barrios: (z.barrios || []).join(', '),
    nivel: NIVEL_TXT[nivel] ?? 'sin dato', accion: accionDe(z, hogares), linea_emergencia: LINEA_EMERGENCIA,
    lluvia_mm_h: dec(lluvia), umbral_mm_h: dec(umbral ?? (z.umbral_lluvia_mm_h === '' ? null : z.umbral_lluvia_mm_h)),
    viviendas: String(viviendas ?? xs.length),
    vivienda: vivienda?.id_inmueble ?? '—', puntaje: vivienda ? dec(vivienda.puntaje) : '—', medida: vivienda ? (MEDIDA_TXT[vivienda.medida] ?? vivienda.medida) : '—',
  };
}

export const rellenar = (t, vars) => t.replace(RE_VAR, (m, k) => (k in vars ? vars[k] : m));

export function vistaPrevia(canal, plantilla, vars) {
  const cf = CANALES_FLUJO[canal];
  const completo = textoEnCanal(canal, rellenar(plantilla, vars));
  return {
    canal, nombre: cf.nombre, max: cf.max, caracteres: completo.length, excede: completo.length > cf.max,
    texto: completo.length > cf.max ? `${completo.slice(0, cf.max - 1).trimEnd()}…` : completo,
    ...(canal === 'sms' ? { segmentos: segmentosSms(completo.length) } : {}),
  };
}

// ------------------------------------------------------------------ escritura
const ETIQUETA_DISP = Object.fromEntries(Object.entries(DISPARADORES).map(([k, v]) => [k, v.nombre.toLowerCase()]));
const nivelesTxt = (v) => v.map((x) => NIVEL_TXT[x]).join(', ');
const amenazasTxt = (v) => v.map((x) => ({ inundacion: 'inundación', deslizamiento: 'deslizamiento', incendio_forestal: 'incendio forestal' }[x])).join(', ');
const umbralTxt = (u) => (u.modo === 'global' ? `global de ${dec(u.global_mm_h)} mm/h` : u.modo === 'por_zona' ? `por zona${Object.keys(u.por_zona).length ? ` (${Object.entries(u.por_zona).map(([k, v]) => `${k}: ${dec(v)}`).join(', ')})` : ' (los del plan)'}` : 'ninguno');
const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** Qué cambió, en frases para la bitácora. */
export function describirCambios(antes, despues) {
  const c = [];
  if (antes.activo !== despues.activo) c.push(despues.activo ? 'Activó el flujo' : 'Desactivó el flujo');
  if (antes.nombre !== despues.nombre) c.push(`Cambió el nombre a «${despues.nombre}»`);
  if (antes.descripcion !== despues.descripcion) c.push('Editó la descripción');
  if (!igual(antes.disparador, despues.disparador)) c.push(`Disparador: ${ETIQUETA_DISP[despues.disparador.tipo]}${despues.disparador.hora ? ` a las ${despues.disparador.hora}` : ''}`);
  if (!igual(antes.condiciones.umbral, despues.condiciones.umbral)) c.push(`Umbral de lluvia: ${umbralTxt(antes.condiciones.umbral)} → ${umbralTxt(despues.condiciones.umbral)}`);
  if (antes.condiciones.probabilidad_min_pct !== despues.condiciones.probabilidad_min_pct) c.push(`Probabilidad mínima: ${despues.condiciones.probabilidad_min_pct ?? 'sin mínimo'}${despues.condiciones.probabilidad_min_pct != null ? ' %' : ''}`);
  if (!igual(antes.condiciones.niveles, despues.condiciones.niveles)) c.push(`Niveles de riesgo: ${nivelesTxt(despues.condiciones.niveles)}`);
  if (!igual(antes.condiciones.amenazas, despues.condiciones.amenazas)) c.push(`Amenazas: ${amenazasTxt(despues.condiciones.amenazas)}`);
  for (const p of despues.pasos) {
    const q = antes.pasos.find((x) => x.tipo === p.tipo);
    if (!q) c.push(`Agregó el paso «${PASOS[p.tipo].nombre}»`);
    else {
      if (q.activo !== p.activo) c.push(`${p.activo ? 'Activó' : 'Desactivó'} el paso «${PASOS[p.tipo].nombre}»`);
      if (!igual(q.config, p.config)) c.push(`Ajustó el paso «${PASOS[p.tipo].nombre}»`);
    }
  }
  for (const q of antes.pasos) if (!despues.pasos.some((p) => p.tipo === q.tipo)) c.push(`Quitó el paso «${PASOS[q.tipo].nombre}»`);
  if (!igual(antes.destinatarios, despues.destinatarios)) c.push(`Destinatarios: ${despues.destinatarios.internos.map((r) => ROLES_INTERNOS[r]).join(', ') || 'hogares con consentimiento'}`);
  if (!igual(antes.canales, despues.canales)) c.push(`Canales: ${despues.canales.map((k) => CANALES_FLUJO[k].nombre).join(', ')}`);
  for (const k of new Set([...Object.keys(antes.plantillas), ...Object.keys(despues.plantillas)])) {
    if (antes.plantillas[k] !== despues.plantillas[k]) c.push(`Editó la plantilla de ${CANALES_FLUJO[k]?.nombre ?? k}`);
  }
  return c;
}

function registrar(s, f, quien, cambios, accion) {
  const fecha = new Date().toISOString();
  (s.historial[f.id] ||= []).push({ version: f.version, fecha, usuario: quien.usuario, rol: quien.rol, cambios, flujo: copia(f) });
  if (s.historial[f.id].length > MAX_VERSIONES) s.historial[f.id] = s.historial[f.id].slice(-MAX_VERSIONES);
  s.bitacora.push({ fecha, usuario: quien.usuario, rol: quien.rol, accion, id: f.id, version: f.version, cambios });
  if (s.bitacora.length > MAX_BITACORA) s.bitacora = s.bitacora.slice(-MAX_BITACORA);
}

/**
 * Guarda una nueva versión. `body` puede ser parcial (p. ej. { activo: false }): se mezcla sobre el vigente
 * y se valida el flujo completo. Si trae `version` y no es la vigente, 409 (alguien lo cambió antes).
 */
export async function guardarFlujo(id, body, quien, datos = datosRef) {
  const s = await cargar();
  const i = s.flujos.findIndex((x) => x.id === id);
  if (i < 0) return null;
  const actual = s.flujos[i];
  if (body?.version !== undefined && body.version !== actual.version) {
    throw Object.assign(new Error(`Otra persona guardó la versión ${actual.version} de este flujo mientras usted editaba. Recargue para ver sus cambios antes de guardar.`), { status: 409 });
  }
  const { version, actualizado, actualizado_por, ...resto } = esObj(body) ? body : {}; // eslint-disable-line no-unused-vars
  const { version: _v, actualizado: _a, actualizado_por: _p, ...base } = actual; // eslint-disable-line no-unused-vars
  const limpio = validarFlujo({ ...base, ...resto }, actual, datos);
  const cambios = describirCambios(actual, limpio);
  if (!cambios.length) return { flujo: copia(actual), cambios: [] };
  const nuevo = { ...limpio, version: actual.version + 1, actualizado: new Date().toISOString(), actualizado_por: quien.usuario };
  s.flujos[i] = nuevo;
  const accion = cambios.length === 1 && /^(Activó|Desactivó) el flujo$/.test(cambios[0]) ? (nuevo.activo ? 'activar' : 'desactivar') : 'editar';
  registrar(s, nuevo, quien, cambios, accion);
  await guardar();
  return { flujo: copia(nuevo), cambios };
}

export async function restaurarVersion(id, version, quien, datos = datosRef) {
  const s = await cargar();
  const i = s.flujos.findIndex((x) => x.id === id);
  if (i < 0) return null;
  const v = (s.historial[id] || []).find((h) => h.version === version);
  if (!v) throw Object.assign(new Error(`No existe la versión ${version} de este flujo.`), { status: 404 });
  const actual = s.flujos[i];
  if (version === actual.version) throw Object.assign(new Error(`La versión ${version} ya es la vigente.`), { status: 400 });
  const { version: _v, actualizado: _a, actualizado_por: _p, ...vieja } = v.flujo; // eslint-disable-line no-unused-vars
  const limpio = validarFlujo(vieja, actual, datos); // una versión vieja tampoco puede saltarse las reglas de hoy
  const cambios = [`Restauró la versión ${version}`, ...describirCambios(actual, limpio)];
  const nuevo = { ...limpio, version: actual.version + 1, actualizado: new Date().toISOString(), actualizado_por: quien.usuario };
  s.flujos[i] = nuevo;
  registrar(s, nuevo, quien, cambios, 'restaurar');
  await guardar();
  return { flujo: copia(nuevo), cambios };
}

export function validarAjustes(b) {
  const e = [];
  if (!esObj(b)) throw new ErrorValidacion(['Los ajustes deben ser un objeto JSON.']);
  const extra = Object.keys(b).filter((k) => !['tono', 'citar_fuentes', 'max_viviendas', 'version', 'actualizado', 'actualizado_por'].includes(k));
  if (extra.length) e.push(`Campos no reconocidos: ${lista(extra)}.`);
  if (!['formal', 'cercano'].includes(b.tono)) e.push('El tono debe ser «formal» o «cercano».');
  if (typeof b.citar_fuentes !== 'boolean') e.push('«Citar fuentes» debe ser verdadero o falso.');
  if (!Number.isInteger(b.max_viviendas) || b.max_viviendas < 1 || b.max_viviendas > 50) e.push('El máximo de viviendas por respuesta debe ser un número entero de 1 a 50.');
  if (e.length) throw new ErrorValidacion(e);
  return { tono: b.tono, citar_fuentes: b.citar_fuentes, max_viviendas: b.max_viviendas };
}

export async function guardarAjustes(body, quien) {
  const s = await cargar();
  const limpio = validarAjustes({ ...s.ajustes, ...(esObj(body) ? body : {}) });
  const cambios = [];
  if (limpio.tono !== s.ajustes.tono) cambios.push(`Tono: ${limpio.tono}`);
  if (limpio.citar_fuentes !== s.ajustes.citar_fuentes) cambios.push(limpio.citar_fuentes ? 'Pide citar las fuentes' : 'Ya no pide citar las fuentes');
  if (limpio.max_viviendas !== s.ajustes.max_viviendas) cambios.push(`Máximo de viviendas por respuesta: ${limpio.max_viviendas}`);
  if (!cambios.length) return copia(s.ajustes);
  s.ajustes = { ...limpio, version: (s.ajustes.version || 1) + 1, actualizado: new Date().toISOString(), actualizado_por: quien.usuario };
  s.bitacora.push({ fecha: s.ajustes.actualizado, usuario: quien.usuario, rol: quien.rol, accion: 'ajustes', id: 'ajustes', version: s.ajustes.version, cambios });
  await guardar();
  return copia(s.ajustes);
}

/** Catálogo para la interfaz (nombres en lenguaje de funcionario). */
export function catalogo() {
  return {
    disparadores: DISPARADORES, pasos: PASOS, orden_pasos: ORDEN_PASOS, niveles: NIVELES, amenazas: AMENAZAS,
    roles_internos: ROLES_INTERNOS, ordenes: ORDENES, motivos_visita: MOTIVOS_VISITA, canales: CANALES_FLUJO,
    variables: VARIABLES, linea_emergencia: LINEA_EMERGENCIA,
  };
}
