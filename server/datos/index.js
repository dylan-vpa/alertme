// Módulo de datos real: limpieza trazable + modelo de riesgo explicable + plan por zona.
// Forma de salida: contrato/CONTRATO.md (cargarTodo(): Promise<Datos>).
// Documentación del modelo: docs/modelo.md
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { limpiarInmuebles } from './limpieza.js';
import { validarCarga, validarUbicacion, validarHogares, resumenCalidad, NOMBRE_REGLA } from './validacion.js';
import { VERSION, PESOS, RANGOS, DESCRIPCION, agregarHogares, indiceEventos, calcularRiesgo } from './modelo.js';
import { categoriaOficial, FUENTES_OFICIALES } from './oficial.js';
import { calcularPropagacion } from './propagacion.js';
import { leerCapasContraste, contrastarConTerritorio } from './contraste.js';
import { decidirMedida, aplicarMedidas, geometriaZonas, planPorZona, indicadores, SUPUESTOS, EFECTOS } from './plan.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

// Territorio como configuración: territorios/<TERRITORIO>.json (por defecto barranquilla).
// Define el municipio (DIVIPOLA), el directorio y los archivos de datos, los rangos de nivel y
// los supuestos de costeo. Ver territorios/README.md.
export async function cargarTerritorio(id = process.env.TERRITORIO || 'barranquilla') {
  if (!/^[a-z0-9_-]+$/i.test(id) || id.startsWith('_')) throw new Error(`TERRITORIO inválido: "${id}"`);
  const f = path.join(ROOT, 'territorios', `${id}.json`);
  let t;
  try { t = JSON.parse(await fs.readFile(f, 'utf8')); } catch (e) { throw new Error(`No se pudo leer el territorio ${f}: ${e.message}`); }
  const falta = ['inmuebles', 'hogares', 'eventos', 'estaciones', 'lluvia', 'costos', 'zonas'].filter((k) => !t.datos?.archivos?.[k]);
  if (!t.datos?.directorio || falta.length) throw new Error(`Territorio ${id}: falta datos.directorio o datos.archivos.${falta.join(', ')}`);
  return t;
}

export function parseCsv(txt) {
  const filas = [];
  let campo = '', fila = [], q = false;
  if (txt.charCodeAt(0) === 0xfeff) txt = txt.slice(1); // BOM
  for (let i = 0; i < txt.length; i++) {
    const c = txt[i];
    if (q) { if (c === '"' && txt[i + 1] === '"') { campo += '"'; i++; } else if (c === '"') q = false; else campo += c; }
    else if (c === '"') q = true;
    else if (c === ',') { fila.push(campo); campo = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && txt[i + 1] === '\n') i++; fila.push(campo); filas.push(fila); fila = []; campo = ''; }
    else campo += c;
  }
  if (campo || fila.length) { fila.push(campo); filas.push(fila); }
  const [cab, ...resto] = filas.filter((f) => f.length > 1 || f[0]);
  return resto.map((f) => Object.fromEntries(cab.map((k, i) => [k.trim(), f[i] ?? ''])));
}
/** Riesgo, medidas, costeo, plan e indicadores sobre inmuebles limpios. Pura: no toca sus entradas salvo los items. */
function modelar(limpios, hogares, eventos, zonas, costos, calidad) {
  const ctx = { hog: agregarHogares(hogares), ev: indiceEventos(eventos) };
  const items = limpios.map((x) => ({ x, ...calcularRiesgo(x, ctx) }));
  for (const it of items) Object.assign(it, decidirMedida(it.x, it));
  const geo = geometriaZonas(zonas);
  const { obra, C } = aplicarMedidas(items, ctx, geo, costos);
  // Prioridad: puntaje; empates → más personas vulnerables, más personas.
  const vul = (x) => x.menores_5 + x.adultos_mayores + x.personas_discapacidad;
  items.sort((a, b) => b.puntaje - a.puntaje || vul(b.x) - vul(a.x) || b.x.num_personas - a.x.num_personas || a.x.id_inmueble.localeCompare(b.x.id_inmueble));
  const plan = planPorZona(items, geo, ctx.ev, obra, C);
  const ind = indicadores(items, calidad);
  ind.meta.costo_total_cop = plan.reduce((a, z) => a + z.costo_total_cop, 0);
  return { items, plan, ind };
}

/** Cifras que se comparan antes y después de validar. */
function cifras({ items, plan, ind }) {
  const m = ind.meta;
  return {
    inmuebles: items.length,
    personas: items.reduce((a, i) => a + i.x.num_personas, 0),
    criticos: m.criticos_antes,
    criticos_despues_del_plan: m.criticos_despues,
    personas_criticas: m.personas_criticas_antes,
    altos_y_criticos: m.altos_y_criticos_antes,
    reubicar: items.filter((i) => i.medida === 'reubicar').length,
    mitigar: items.filter((i) => i.medida === 'mitigar').length,
    personas_que_bajan: m.personas_que_bajan,
    costo_total_cop: m.costo_total_cop,
    primera_zona: plan[0]?.id_zona ?? null,
  };
}

let cacheGlobal;
export async function cargarTodo() {
  if (cacheGlobal) return cacheGlobal;
  const terr = await cargarTerritorio();
  cacheGlobal = await construirDatos(terr, path.resolve(ROOT, terr.datos.directorio));
  return cacheGlobal;
}

/**
 * Valida, limpia y modela una carga completa (los 7 archivos de `terr.datos.archivos` en `dir`).
 * La usa la carga del territorio y cada caso subido desde la app (server/datos/casos.js).
 */
export async function construirDatos(terr, dir) {
  let cache;
  const A = terr.datos.archivos;
  const leerCsv = async (f) => parseCsv(await fs.readFile(path.join(dir, f), 'utf8'));
  // Rangos de nivel y supuestos de costeo del territorio (mismos valores por defecto que el código).
  if (terr.modelo?.rangos) Object.assign(RANGOS, terr.modelo.rangos);
  if (terr.modelo?.supuestos_costeo) Object.assign(SUPUESTOS, terr.modelo.supuestos_costeo);
  const [inm, hogaresCrudos, eventosCrudos, estacionesCrudas, lluviaCruda, costosCrudos] = await Promise.all(
    [A.inmuebles, A.hogares, A.eventos, A.estaciones, A.lluvia, A.costos].map(leerCsv));
  const muestra = path.join(ROOT, 'data/sample').toLowerCase() + path.sep;
  const archivoHogares = path.resolve(dir, A.hogares);
  const contactosSinteticos = archivoHogares.toLowerCase().startsWith(muestra)
    || (await fs.realpath(archivoHogares)).toLowerCase().startsWith(muestra);
  const telefonosNotificacion = new Map();
  const contactosHabilitados = !contactosSinteticos && terr.datos.contactos_reales === true;
  // Se retira la columna privada antes de validar, generar registros o construir el corpus.
  for (const h of hogaresCrudos) {
    if (contactosHabilitados) {
      const repetido = telefonosNotificacion.has(h.id_hogar);
      telefonosNotificacion.set(h.id_hogar, repetido ? null : h.telefono?.trim() || null);
    }
    delete h.telefono;
  }
  const zonas = JSON.parse(await fs.readFile(path.join(dir, A.zonas), 'utf8'));
  const crudos = { inmuebles: inm, hogares: hogaresCrudos, eventos: eventosCrudos, estaciones: estacionesCrudas, lluvia: lluviaCruda, costos: costosCrudos };

  // 1. Validación en cada carga (reglas en territorios/<id>.json → "validacion") y limpieza.
  //    Cada hallazgo queda en `registro`; el modelo, el plan y los indicadores corren solo sobre lo validado.
  const v = validarCarga(crudos, zonas, terr.validacion);
  const { registro } = v;
  const { inmuebles: limpios, calidad: observaciones } = limpiarInmuebles(v.inmuebles, zonas, registro);
  validarUbicacion(limpios, zonas, v.reglas, registro);
  validarHogares(v.hogares, limpios, registro);
  const { hogares, eventos, estaciones, lluvia, costos } = v;
  // 1b. Contraste con la geografía real (solo marca; no cambia registro, modelo ni confiabilidad).
  const contrasteReal = contrastarConTerritorio({ inmuebles: limpios, eventos, estaciones },
    await leerCapasContraste(terr.capas_contraste, ROOT), { direcciones: new Map(v.inmuebles.map((f) => [f.id_inmueble, f.direccion_aprox])) });
  const filasCrudas = Object.fromEntries(Object.entries(crudos).map(([k, f]) => [k, f.length]));
  const resumen = resumenCalidad(registro, limpios, filasCrudas, { zonas, crudosInmuebles: inm });
  // indicadores.calidad_datos (contrato: { regla, filas }): una línea por regla + observaciones operativas.
  const calidad = [
    ...resumen.por_regla.map((r) => ({ regla: `${r.nombre} (${r.tabla}): ${['corregidos', 'imputados', 'excluidos', 'marcados'].filter((k) => r[k]).map((k) => `${r[k]} ${k}`).join(', ')}`, filas: r.registros })),
    ...observaciones,
  ];

  // 2–4. Riesgo, medidas, costeo, plan e indicadores (solo datos validados).
  const { items, plan, ind } = modelar(limpios, hogares, eventos, zonas, costos, calidad);

  // Impacto de validar: el mismo modelo sobre los datos tal como llegaron, sin las reglas de validación
  // (solo con las imputaciones mínimas que el modelo necesita para correr).
  let impacto = null;
  try {
    const sinValidar = modelar(limpiarInmuebles(inm, zonas, [], { crudo: true }).inmuebles, hogaresCrudos, eventosCrudos, zonas, costosCrudos, []);
    const a = cifras(sinValidar), d = cifras({ items, plan, ind });
    impacto = { sin_validar: a, validado: d, diferencia: Object.fromEntries(Object.keys(d).filter((k) => typeof d[k] === 'number').map((k) => [k, d[k] - a[k]])) };
  } catch (e) {
    impacto = { error: `No se pudo correr el modelo sin validar: ${e.message}` };
  }

  for (const it of items) {
    it.oficial = categoriaOficial(it.x, it.medida);
    // Coherencia de la ficha: la reubicación la decide el modelo (puntaje y reglas R1/R1L/R1M); la capa
    // oficial cruza amenaza × fragilidad SGC y puede quedar por debajo de alto. Se explica la diferencia.
    if (it.medida === 'reubicar' && it.oficial.categoria !== 'alto_no_mitigable') {
      it.motivo += ` En la capa oficial (amenaza ${it.x.nivel_amenaza} × fragilidad SGC ${String(it.oficial.fragilidad).replace('.', ',')}, vulnerabilidad ${it.oficial.vulnerabilidad_oficial}) queda en riesgo ${it.oficial.categoria.replace(/_/g, ' ')}, no en alto no mitigable: la matriz oficial no ve la vulnerabilidad social ni la exposición que sí pesan en el puntaje. La reubicación es una propuesta del modelo que debe confirmar el estudio detallado.`;
    }
  }
  const inmuebles = items.map((it, i) => {
    const { x } = it;
    return {
      id_inmueble: x.id_inmueble, barrio: x.barrio, localidad: x.localidad, id_zona: x.id_zona,
      tipo_amenaza: x.tipo_amenaza, nivel_amenaza: x.nivel_amenaza, lat: x.lat, lon: x.lon,
      num_personas: x.num_personas, menores_5: x.menores_5, adultos_mayores: x.adultos_mayores, personas_discapacidad: x.personas_discapacidad,
      tipo_ocupacion: x.tipo_ocupacion, material_predominante: x.material_predominante, estado_estructural: x.estado_estructural,
      anio_construccion_aprox: x.anio_construccion_aprox, fecha_ultima_visita: x.fecha_ultima_visita,
      puntaje: it.puntaje, nivel: it.nivel, posicion: i + 1,
      componentes: it.componentes,
      contribuciones: it.contribuciones,
      medida: it.medida,
      puntaje_post: it.puntaje_post, nivel_post: it.nivel_post,
      alertas_calidad: x.alertas_calidad,
      // Campos adicionales (no rompen el contrato)
      regla_medida: it.regla,
      categoria_oficial: it.oficial.categoria,
      fragilidad_sgc: it.oficial.fragilidad,
      motivo_medida: it.motivo,
      costo_medida_cop: Math.round(it.costo_cop),
      num_hogares: x.num_hogares,
      uso: x.uso,
      distancia_cauce_m: x.distancia_cauce_m,
      distancia_vegetacion_m: x.distancia_vegetacion_m,
      pendiente_terreno_pct: x.pendiente_terreno_pct,
      eventos_previos: x.eventos_previos,
      tiene_alcantarillado: x.tiene_alcantarillado,
      tiene_muro_contencion: x.tiene_muro_contencion,
    };
  });

  // Capa oficial: conteo por categoría (Decreto 1807 + SGC 2016 + matriz MinAmbiente 2014).
  const CATS = ['alto_no_mitigable', 'alto_mitigable', 'medio', 'bajo'];
  const porCat = (xs) => Object.fromEntries(CATS.map((c) => {
    const ys = xs.filter((i) => i.oficial.categoria === c);
    return [c, { inmuebles: ys.length, personas: ys.reduce((a, i) => a + i.x.num_personas, 0) }];
  }));
  ind.capa_oficial = {
    por_categoria: porCat(items),
    criticos_por_categoria: porCat(items.filter((i) => i.nivel === 'critico')),
    nota: 'Las categorías oficiales no ordenan dentro del riesgo alto; el puntaje 0–100 (supuesto nuestro) prioriza dentro de cada categoría.',
    fuentes: FUENTES_OFICIALES,
  };
  for (const z of plan) z.categorias_oficiales = porCat(items.filter((i) => i.x.id_zona === z.id_zona));

  cache = {
    territorio: { id: terr.id, municipio: terr.municipio, departamento: terr.departamento, divipola: terr.divipola, capas_abiertas: terr.capas_abiertas ?? [], fuente: terr.datos?.fuente ?? null, kb: terr.kb ?? null },
    inmuebles, hogares, zonas, plan, indicadores: ind, eventos, estaciones, lluvia, costos,
    calidad: { territorio: terr.id, fecha_corte: v.fecha_corte, caja_municipio: v.caja, ...resumen, impacto, reglas: NOMBRE_REGLA, registro, contraste_real: contrasteReal },
    modelo: {
      version: VERSION,
      pesos: PESOS,
      rangos: RANGOS,
      descripcion: DESCRIPCION,
      supuestos_costeo: SUPUESTOS,
      efectos_medidas: EFECTOS,
      reglas_medida: {
        R1: 'reubicar: crítico en amenaza alta y no mitigable (vivienda informal precaria, ladera ≥ 30 % sin muro o a ≤ 30 m del cauce)',
        R1M: 'reubicar: crítico que con obra y mejoramiento seguiría en riesgo alto o crítico según el puntaje (aproximación de la prueba de mitigabilidad del Decreto 1807 art. 18 y SGC 2016 §6.3; no evalúa la viabilidad técnica, financiera y urbanística que exige la norma)',
        R1L: 'reubicar: deslizamiento crítico con ocupación informal o sin muro en pendiente ≥ 30 %',
        R2: 'vigilar: construcción nueva de 2026 (visita técnica y control de ocupación)',
        R3F: 'vigilar: incendio forestal crítico o alto (franja cortafuego de la zona + vigilancia en temporada seca)',
        R3: 'mitigar: inundación o deslizamiento en riesgo crítico o alto (obra que baja la amenaza y/o mejoramiento que baja la vulnerabilidad física)',
        R4: 'vigilar: riesgo medio en amenaza alta',
        R5: 'comunicar: riesgo medio o bajo',
      },
    },
  };
  // 5. Propagación en cascada (no cambia puntaje ni meta). Usa el material de cálculo (imputado si falta).
  cache.propagacion = calcularPropagacion(cache, { materialCalculo: new Map(items.map((i) => [i.x.id_inmueble, i.x.material_calculo])) });
  Object.defineProperties(cache, {
    // No enumerables: nunca salen en un JSON. Escribibles para que las pruebas puedan poner teléfonos de prueba.
    telefonosNotificacion: { value: telefonosNotificacion, writable: true, configurable: true },
    contactosSinteticos: { value: contactosSinteticos, writable: true, configurable: true },
  });
  return cache;
}
