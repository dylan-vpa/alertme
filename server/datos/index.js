// Módulo de datos real: limpieza trazable + modelo de riesgo explicable + plan por zona.
// Forma de salida: contrato/CONTRATO.md (cargarTodo(): Promise<Datos>).
// Documentación del modelo: docs/modelo.md
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { limpiarInmuebles } from './limpieza.js';
import { validarInmueblesCrudos, validarUbicacion, validarTablas, resumenCalidad } from './validacion.js';
import { VERSION, PESOS, RANGOS, DESCRIPCION, agregarHogares, indiceEventos, calcularRiesgo } from './modelo.js';
import { categoriaOficial, FUENTES_OFICIALES } from './oficial.js';
import { calcularPropagacion } from './propagacion.js';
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
let cache;
export async function cargarTodo() {
  if (cache) return cache;
  const terr = await cargarTerritorio();
  const dir = path.resolve(ROOT, terr.datos.directorio);
  const A = terr.datos.archivos;
  const leerCsv = async (f) => parseCsv(await fs.readFile(path.join(dir, f), 'utf8'));
  // Rangos de nivel y supuestos de costeo del territorio (mismos valores por defecto que el código).
  if (terr.modelo?.rangos) Object.assign(RANGOS, terr.modelo.rangos);
  if (terr.modelo?.supuestos_costeo) Object.assign(SUPUESTOS, terr.modelo.supuestos_costeo);
  const [inm, hogaresCrudos, eventosCrudos, estaciones, lluviaCruda, costos] = await Promise.all(
    [A.inmuebles, A.hogares, A.eventos, A.estaciones, A.lluvia, A.costos].map(leerCsv));
  const zonas = JSON.parse(await fs.readFile(path.join(dir, A.zonas), 'utf8'));

  // 1. Validación y limpieza en cada carga (reglas en territorios/<id>.json → "validacion").
  //    Cada hallazgo queda en `registro`; el modelo corre solo sobre los datos validados.
  const registro = [];
  const hoy = new Date().toISOString().slice(0, 10);
  const filasCrudas = { inmuebles: inm.length, hogares: hogaresCrudos.length, eventos: eventosCrudos.length, lluvia: lluviaCruda.length };
  validarInmueblesCrudos(inm, terr.validacion, registro, hoy);
  const { inmuebles: limpios, calidad } = limpiarInmuebles(inm, zonas, registro);
  validarUbicacion(limpios, zonas, terr.validacion, registro);
  const { hogares, eventos, lluvia } = validarTablas({ inmuebles: limpios, hogares: hogaresCrudos, eventos: eventosCrudos, estaciones, lluvia: lluviaCruda, zonas }, registro, hoy);
  const conHogares = new Set(hogares.map((h) => h.id_inmueble));
  const sinHogaresConPersonas = limpios.filter((x) => x.num_personas > 0 && !conHogares.has(x.id_inmueble)).length;
  if (sinHogaresConPersonas) calidad.push({ regla: 'Inmuebles con personas pero sin filas en hogares.csv (vulnerabilidad social parcial)', filas: sinHogaresConPersonas });

  // 2. Riesgo
  const ctx = { hog: agregarHogares(hogares), ev: indiceEventos(eventos) };
  const items = limpios.map((x) => ({ x, ...calcularRiesgo(x, ctx) }));

  // 3. Medida, efecto (post) y costeo
  for (const it of items) Object.assign(it, decidirMedida(it.x, it));
  const geo = geometriaZonas(zonas);
  const { obra, C } = aplicarMedidas(items, ctx, geo, costos);

  // Prioridad: puntaje; empates → más personas vulnerables, más personas.
  const vul = (x) => x.menores_5 + x.adultos_mayores + x.personas_discapacidad;
  items.sort((a, b) => b.puntaje - a.puntaje || vul(b.x) - vul(a.x) || b.x.num_personas - a.x.num_personas || a.x.id_inmueble.localeCompare(b.x.id_inmueble));

  for (const it of items) it.oficial = categoriaOficial(it.x, it.medida);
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

  // 4. Plan por zona e indicadores
  const plan = planPorZona(items, geo, ctx.ev, obra, C);
  const ind = indicadores(items, calidad);
  ind.meta.costo_total_cop = plan.reduce((a, z) => a + z.costo_total_cop, 0);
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
    territorio: { id: terr.id, municipio: terr.municipio, departamento: terr.departamento, divipola: terr.divipola, capas_abiertas: terr.capas_abiertas ?? [] },
    inmuebles, hogares, zonas, plan, indicadores: ind, eventos, estaciones, lluvia, costos,
    calidad: { ...resumenCalidad(registro, limpios, filasCrudas), registro },
    modelo: {
      version: VERSION,
      pesos: PESOS,
      rangos: RANGOS,
      descripcion: DESCRIPCION,
      supuestos_costeo: SUPUESTOS,
      efectos_medidas: EFECTOS,
      reglas_medida: {
        R1: 'reubicar: crítico en amenaza alta y no mitigable (vivienda informal precaria, ladera ≥ 30 % sin muro o a ≤ 30 m del cauce)',
        R1M: 'reubicar: crítico que con obra y mejoramiento seguiría en riesgo alto o crítico (riesgo alto no mitigable; SGC 2016 §6.3, Decreto 1807 art. 18)',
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
  return cache;
}
