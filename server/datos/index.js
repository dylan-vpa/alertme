// STUB del módulo de datos. Respeta la forma del contrato (contrato/CONTRATO.md) con un cálculo ingenuo.
// El worktree datos-modelo lo reemplaza por la limpieza y el modelo reales. No depender de sus cifras.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SAMPLE = path.join(ROOT, 'data/sample');

export function parseCsv(txt) {
  const filas = [];
  let campo = '', fila = [], q = false;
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
const leerCsv = async (f) => parseCsv(await fs.readFile(path.join(SAMPLE, f), 'utf8'));
const num = (v) => (v === '' || v == null ? 0 : Number(v));
const nivelDe = (p) => (p >= 75 ? 'critico' : p >= 50 ? 'alto' : p >= 25 ? 'medio' : 'bajo');

let cache;
export async function cargarTodo() {
  if (cache) return cache;
  const [inm, hogares, eventos, estaciones, lluvia, costos] = await Promise.all(
    ['inmuebles.csv', 'hogares.csv', 'eventos_historicos.csv', 'estaciones_lluvia.csv', 'lluvia_horaria_sep2026.csv', 'costos_referencia.csv'].map(leerCsv));
  const zonas = JSON.parse(await fs.readFile(path.join(SAMPLE, 'zonas_amenaza.geojson'), 'utf8'));
  const vistos = new Set();
  const inmuebles = inm.filter((r) => !vistos.has(r.id_inmueble) && vistos.add(r.id_inmueble)).map((r) => {
    let lat = num(r.latitud), lon = num(r.longitud);
    if (lat < 0) [lat, lon] = [lon, lat];
    const am = { alta: 1, media: 0.6, baja: 0.3 }[r.nivel_amenaza] ?? 0.5;
    const vf = r.estado_estructural === 'Malo' ? 1 : r.estado_estructural === 'Regular' ? 0.6 : 0.3;
    const vs = Math.min(1, (num(r.menores_5) + num(r.adultos_mayores) + num(r.personas_discapacidad)) / 3);
    const ex = Math.min(1, num(r.num_personas) / 8);
    const puntaje = Math.round(100 * am * (0.6 * vf + 0.4 * vs) * (0.5 + 0.5 * ex));
    return {
      id_inmueble: r.id_inmueble, barrio: r.barrio, localidad: r.localidad, id_zona: r.id_zona,
      tipo_amenaza: r.tipo_amenaza, nivel_amenaza: r.nivel_amenaza, lat, lon,
      num_personas: num(r.num_personas), menores_5: num(r.menores_5), adultos_mayores: num(r.adultos_mayores), personas_discapacidad: num(r.personas_discapacidad),
      tipo_ocupacion: r.tipo_ocupacion, material_predominante: r.material_predominante || null, estado_estructural: r.estado_estructural || null,
      anio_construccion_aprox: num(r.anio_construccion_aprox), fecha_ultima_visita: r.fecha_ultima_visita || null,
      puntaje, nivel: nivelDe(puntaje), posicion: 0,
      componentes: { amenaza: am, vuln_fisica: vf, vuln_social: vs, exposicion: ex },
      contribuciones: [{ variable: 'nivel_amenaza', etiqueta: 'Nivel de amenaza (STUB)', valor: r.nivel_amenaza, aporte: puntaje }],
      medida: puntaje >= 75 ? 'reubicar' : puntaje >= 50 ? 'mitigar' : puntaje >= 25 ? 'vigilar' : 'comunicar',
      puntaje_post: Math.round(puntaje * 0.6), nivel_post: nivelDe(Math.round(puntaje * 0.6)), alertas_calidad: [],
    };
  }).sort((a, b) => b.puntaje - a.puntaje);
  inmuebles.forEach((x, i) => (x.posicion = i + 1));

  const zonaProps = new Map(zonas.features.filter((f) => f.properties.elemento === 'zona').map((f) => [f.properties.id_zona, f.properties]));
  const plan = [...zonaProps.values()].map((z) => {
    const xs = inmuebles.filter((x) => x.id_zona === z.id_zona);
    const crit = xs.filter((x) => x.nivel === 'critico');
    return {
      id_zona: z.id_zona, nombre_zona: z.nombre_zona, tipo_amenaza: z.tipo_amenaza, localidad: z.localidad,
      barrios: (z.barrios || '').split(',').map((s) => s.trim()), orden: 0,
      medida_principal: crit.length ? 'mitigar' : 'vigilar', medidas: [],
      inmuebles: xs.length, personas: xs.reduce((a, x) => a + x.num_personas, 0), criticos: crit.length,
      criticos_post: xs.filter((x) => x.nivel_post === 'critico').length,
      personas_vulnerables_criticas: { menores_5: crit.reduce((a, x) => a + x.menores_5, 0), adultos_mayores: crit.reduce((a, x) => a + x.adultos_mayores, 0), discapacidad: crit.reduce((a, x) => a + x.personas_discapacidad, 0) },
      regla: 'STUB', costo_total_cop: 0, umbral_lluvia_mm_h: z.umbral_lluvia_mm_h ?? null,
    };
  }).sort((a, b) => b.criticos - a.criticos);
  plan.forEach((z, i) => (z.orden = i + 1));

  const niveles = ['critico', 'alto', 'medio', 'bajo'];
  const conteo = (k) => Object.fromEntries(niveles.map((n) => [n, { inmuebles: inmuebles.filter((x) => x[k] === n).length, personas: inmuebles.filter((x) => x[k] === n).reduce((a, x) => a + x.num_personas, 0) }]));
  const crit = inmuebles.filter((x) => x.nivel === 'critico');
  const indicadores = {
    por_nivel: conteo('nivel'), por_nivel_post: conteo('nivel_post'),
    criticos_vulnerables: { menores_5: crit.reduce((a, x) => a + x.menores_5, 0), adultos_mayores: crit.reduce((a, x) => a + x.adultos_mayores, 0), discapacidad: crit.reduce((a, x) => a + x.personas_discapacidad, 0) },
    meta: { criticos_antes: crit.length, criticos_despues: inmuebles.filter((x) => x.nivel_post === 'critico').length, personas_que_bajan: 0 },
    calidad_datos: [{ regla: 'duplicados eliminados (STUB)', filas: inm.length - inmuebles.length }],
  };
  cache = {
    inmuebles, hogares, zonas, plan, indicadores, eventos, estaciones, lluvia, costos,
    modelo: { version: 'stub-0', pesos: {}, rangos: { critico: [75, 100], alto: [50, 75], medio: [25, 50], bajo: [0, 25] }, descripcion: 'STUB' },
  };
  return cache;
}
