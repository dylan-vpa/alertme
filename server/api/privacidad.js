// Reglas de privacidad (Ley 1581 de 2012) y minimización por rol.
// - funcionario (equipo de prevención): inmuebles completos y hogares con el teléfono enmascarado.
// - campo (funcionario de campo): datos físicos del inmueble y solo conteos de personas; nunca hogares,
//   SISBÉN, tenencia ni teléfonos.
// - publico (ciudadanía): solo cifras por zona o barrio; nunca inmuebles ni hogares individuales.

export const NIVELES = ['critico', 'alto', 'medio', 'bajo'];
export const ROLES = ['funcionario', 'campo', 'publico'];

/** Rol de la petición: cabecera X-Rol. Si falta o no es válida, es `publico`. */
export function rolDe(req) {
  const r = String(req.headers['x-rol'] || '').trim().toLowerCase();
  return ROLES.includes(r) ? r : 'publico';
}

/** `acepta_notificaciones` llega como 'True'/'False' (CSV) o booleano (módulo de datos). */
export const aceptaNotificaciones = (h) => h.acepta_notificaciones === true || String(h.acepta_notificaciones).trim().toLowerCase() === 'true';

/** Hogar sin teléfono: lo que puede ver un funcionario en la ficha del inmueble. */
export function hogarSinTelefono(h) {
  const { telefono_enmascarado, ...resto } = h; // eslint-disable-line no-unused-vars
  return resto;
}

/**
 * Teléfono siempre enmascarado: solo quedan los 3 primeros y los 2 últimos dígitos (314*****96).
 * El sample ya llega enmascarado; se vuelve a enmascarar por si una fuente real trae el número completo.
 */
export function enmascararTelefono(t) {
  const d = String(t ?? '').replace(/\D/g, '');
  if (d.length < 6) return d ? '*'.repeat(d.length) : null;
  return `${d.slice(0, 3)}${'*'.repeat(d.length - 5)}${d.slice(-2)}`;
}

/** Hogar para el equipo de prevención (GET /api/hogares): todo, con el teléfono enmascarado. */
export function hogarFuncionario(h) {
  const { telefono_enmascarado, ...resto } = h;
  return { ...resto, telefono_enmascarado: enmascararTelefono(telefono_enmascarado) };
}

/** Campos del inmueble que ve el funcionario de campo: datos físicos y conteos de personas. */
export const CAMPOS_CAMPO = [
  'id_inmueble', 'barrio', 'localidad', 'id_zona', 'tipo_amenaza', 'nivel_amenaza', 'lat', 'lon',
  'material_predominante', 'estado_estructural', 'pendiente_terreno_pct', 'tiene_muro_contencion', 'tiene_alcantarillado',
  'distancia_cauce_m', 'distancia_vegetacion_m', 'anio_construccion_aprox', 'fecha_ultima_visita', 'uso', 'tipo_ocupacion',
  'nivel', 'puntaje', 'posicion', 'medida', 'motivo_medida', 'num_personas', 'alertas_calidad',
];

/** Inmueble para el rol campo: datos físicos, nivel, medida y solo conteos de personas (sin desglose por hogar). */
export function inmuebleCampo(x) {
  const o = Object.fromEntries(CAMPOS_CAMPO.map((k) => [k, x[k] ?? null]));
  o.num_vulnerables = (x.menores_5 || 0) + (x.adultos_mayores || 0) + (x.personas_discapacidad || 0);
  return o;
}

export const normalizarTexto = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase();

/** Agregados por barrio o zona: { clave, inmuebles, personas, por_nivel, ... }. */
export function agregar(datos, por = 'zona') {
  const campo = por === 'barrio' ? 'barrio' : 'id_zona';
  const nombres = new Map(datos.plan.map((z) => [z.id_zona, z]));
  const grupos = new Map();
  for (const x of datos.inmuebles) {
    const clave = x[campo];
    if (!grupos.has(clave)) {
      grupos.set(clave, {
        clave, inmuebles: 0, personas: 0,
        por_nivel: Object.fromEntries(NIVELES.map((n) => [n, 0])),
        personas_por_nivel: Object.fromEntries(NIVELES.map((n) => [n, 0])),
        puntaje_promedio: 0, _suma: 0,
        vulnerables_criticos: { menores_5: 0, adultos_mayores: 0, discapacidad: 0 },
        ...(por === 'barrio' ? { localidad: x.localidad } : {
          nombre_zona: nombres.get(clave)?.nombre_zona ?? null, tipo_amenaza: x.tipo_amenaza, localidad: x.localidad,
        }),
      });
    }
    const g = grupos.get(clave);
    g.inmuebles++;
    g.personas += x.num_personas || 0;
    g.por_nivel[x.nivel] = (g.por_nivel[x.nivel] || 0) + 1;
    g.personas_por_nivel[x.nivel] = (g.personas_por_nivel[x.nivel] || 0) + (x.num_personas || 0);
    g._suma += x.puntaje || 0;
    if (x.nivel === 'critico') {
      g.vulnerables_criticos.menores_5 += x.menores_5 || 0;
      g.vulnerables_criticos.adultos_mayores += x.adultos_mayores || 0;
      g.vulnerables_criticos.discapacidad += x.personas_discapacidad || 0;
    }
  }
  return [...grupos.values()].map(({ _suma, ...g }) => suprimirCeldas({ ...g, puntaje_promedio: +(_suma / g.inmuebles).toFixed(1) }))
    .sort((a, b) => b.por_nivel.critico - a.por_nivel.critico || (b.puntaje_promedio ?? 0) - (a.puntaje_promedio ?? 0));
}

/** Celdas con menos de CELDA_MIN viviendas: se ocultan los datos de las personas (null), para no atribuirlos a un hogar. */
export const CELDA_MIN = 5;
export function suprimirCeldas(g) {
  const chica = (n) => n > 0 && n < CELDA_MIN;
  const suprimidas = NIVELES.filter((n) => chica(g.por_nivel[n]));
  const out = { ...g, personas_por_nivel: { ...g.personas_por_nivel }, celdas_suprimidas: suprimidas };
  for (const n of suprimidas) out.personas_por_nivel[n] = null;
  if (chica(g.por_nivel.critico)) out.vulnerables_criticos = null;
  if (chica(g.inmuebles)) { out.personas = null; out.puntaje_promedio = null; }
  return out;
}

/** Eventos históricos agregados por zona y tipo (sin coordenadas puntuales). */
export function eventosPorZona(eventos) {
  const m = new Map();
  for (const e of eventos) {
    const k = e.id_zona;
    if (!m.has(k)) m.set(k, { id_zona: k, eventos: 0, personas_afectadas: 0, viviendas_afectadas: 0, viviendas_destruidas: 0, heridos: 0, tipos: {}, anios: new Set(), lluvia_max_24h: 0 });
    const g = m.get(k);
    g.eventos++;
    g.personas_afectadas += Number(e.personas_afectadas) || 0;
    g.viviendas_afectadas += Number(e.viviendas_afectadas) || 0;
    g.viviendas_destruidas += Number(e.viviendas_destruidas) || 0;
    g.heridos += Number(e.personas_heridas) || 0;
    g.tipos[e.tipo_evento] = (g.tipos[e.tipo_evento] || 0) + 1;
    if (e.fecha) g.anios.add(String(e.fecha).slice(0, 4));
    g.lluvia_max_24h = Math.max(g.lluvia_max_24h, Number(e.lluvia_mm_24h) || 0);
  }
  return [...m.values()].map((g) => ({ ...g, anios: [...g.anios].sort() }));
}

/**
 * Texto que se muestra a Ciudadanía (citas del chat público): quita ids de inmueble/hogar, direcciones con
 * número de casa, teléfonos y documentos. Las intersecciones («calle 84 con carrera 51») no son una vivienda y quedan.
 */
const VIA = '(?:calle|cll?|carrera|cra|kr|cr|avenida|av|diagonal|dg|transversal|tv)';
const PATRONES_PRIVADOS = [
  [/\bINM-\d+\b/gi, '[inmueble]'],
  [/\bHOG-\d+\b/gi, '[hogar]'],
  [new RegExp(String.raw`\b${VIA}\.?\s*\d+\s*[a-z]?(?:\s*bis)?\s*(?:#|n[oº°]\.?|número)\s*\d+\s*[a-z]?\s*-\s*\d+\b`, 'gi'), '[dirección]'],
  [/\b3\d{2}\*{2,}\d{3,4}\b/g, '[teléfono]'],
  [/(?:\+?57\s*)?\b3\d{2}[\s.-]?\d{3}[\s.-]?\d{4}\b/g, '[teléfono]'],
  [/\b(?:c\.?\s?c\.?|cédula|documento)\s*(?:n[oº°]\.?\s*)?[\d.]{6,13}\b/gi, '[documento]'],
];
export function redactarPublico(texto) {
  return PATRONES_PRIVADOS.reduce((t, [re, por]) => t.replace(re, por), String(texto ?? ''));
}
