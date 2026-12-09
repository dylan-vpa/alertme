// Hallazgos de la auditoría independiente del modelo (Codex, dic. 2026): copias estáticas al día,
// tarifas faltantes, obra colectiva que no se pierde y coherencia de la categoría oficial en la ficha.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { cargarTodo } from '../server/datos/index.js';
import { tablaCostos, planPorZona } from '../server/datos/plan.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const leer = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const mock = (n) => JSON.parse(leer(`web/src/mocks/${n}.json`));
const millones = (cop) => `$${Math.round(cop / 1e6).toLocaleString('es-CO')} M`;
const conteos = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v.inmuebles]));

test('mocks de la web: iguales al cálculo real (npm run mocks si falla)', async () => {
  const d = await cargarTodo();
  const ind = mock('indicadores');
  const aviso = 'web/src/mocks está desactualizado: corra `npm run mocks` y `npm --prefix web run mocks:agregados`';
  assert.deepEqual(ind.meta, d.indicadores.meta, aviso);
  assert.deepEqual(conteos(ind.por_nivel), conteos(d.indicadores.por_nivel), aviso);
  assert.deepEqual(conteos(ind.capa_oficial.por_categoria), conteos(d.indicadores.capa_oficial.por_categoria), aviso);
  const plan = mock('plan');
  assert.deepEqual(plan.map((z) => [z.id_zona, z.costo_total_cop]), d.plan.map((z) => [z.id_zona, z.costo_total_cop]), aviso);
  const inm = mock('inmuebles');
  assert.equal(inm.filter((i) => i.medida === 'reubicar').length, d.inmuebles.filter((i) => i.medida === 'reubicar').length, aviso);
  assert.deepEqual(inm.map((i) => [i.id_inmueble, i.nivel, i.medida, i.categoria_oficial]), d.inmuebles.map((i) => [i.id_inmueble, i.nivel, i.medida, i.categoria_oficial]), aviso);
});

test('docs/modelo.md: las cifras titulares coinciden con el cálculo real', async () => {
  const d = await cargarTodo();
  const m = d.indicadores.meta;
  const cats = conteos(d.indicadores.capa_oficial.por_categoria);
  const reubicar = d.inmuebles.filter((i) => i.medida === 'reubicar').length;
  const reubicarTodos = d.plan.reduce((a, z) => a + (z.costeo?.reubicar_todos_cop ?? 0), 0);
  const doc = leer('docs/modelo.md');
  const debe = [
    `los inmuebles críticos pasan de ${m.criticos_antes} a ${m.criticos_despues}`,
    `los altos y críticos juntos de ${m.altos_y_criticos_antes} a ${m.altos_y_criticos_despues}`,
    `**${millones(m.costo_total_cop)}**`,
    `Para los ${m.altos_y_criticos_antes} inmuebles en riesgo alto o crítico, reubicar a todos costaría **${millones(reubicarTodos)}**`,
    `**${cats.alto_no_mitigable} alto no mitigable`,
    `${cats.alto_mitigable} alto mitigable, ${cats.medio} medio y ${cats.bajo} bajo**`,
    `Las reubicaciones pasan de 71 a ${reubicar}`,
  ];
  for (const frase of debe) assert.ok(doc.includes(frase), `docs/modelo.md debería decir: «${frase}»`);
});

test('tarifas: una tarifa ausente no se toma como costo 0, falla nombrándola', () => {
  assert.throws(() => tablaCostos([]), (e) => e.code === 'TARIFA_FALTANTE' && e.faltan.includes('reubicación') && /subestimado/.test(e.message));
  const csv = leer('data/sample/costos_referencia.csv').trim().split(/\r?\n/).slice(1).map((l) => {
    const [intervencion, unidad, costo_referencia_cop] = l.split(',');
    return { intervencion, unidad, costo_referencia_cop };
  });
  assert.equal(tablaCostos(csv).reubicacion_vivienda, 135000000);
  const sinVisita = csv.filter((f) => !/visita/i.test(f.intervencion));
  assert.throws(() => tablaCostos(sinVisita), (e) => e.faltan.join() === 'visita');
  const enCero = csv.map((f) => (/muro/i.test(f.intervencion) ? { ...f, costo_referencia_cop: '0' } : f));
  assert.throws(() => tablaCostos(enCero), (e) => e.faltan.join() === 'muro');
});

test('obra colectiva: si R1M pasa a reubicar a todos los candidatos, el costo de la obra se queda en el plan', () => {
  const geo = new Map([['ZI-T', { props: { id_zona: 'ZI-T', elemento: 'zona', nombre_zona: 'Prueba', tipo_amenaza: 'inundacion', localidad: 'X', barrios: 'B' } }]]);
  const x = (id, personas) => ({ id_inmueble: id, id_zona: 'ZI-T', num_personas: personas, num_hogares: 1, menores_5: 0, adultos_mayores: 0, personas_discapacidad: 0, tipo_amenaza: 'inundacion', anio_construccion_aprox: 2000 });
  const items = [
    { x: x('A', 4), nivel: 'critico', medida: 'reubicar', regla: 'R1M', puntaje: 80, puntaje_post: 0, nivel_post: 'bajo', costo_cop: 135e6 },
    { x: x('B', 3), nivel: 'medio', medida: 'comunicar', regla: 'R5', puntaje: 55, puntaje_post: 50, nivel_post: 'medio', costo_cop: 0 },
  ];
  const obra = new Map([['ZI-T', { descripcion: 'limpieza y mantenimiento de 500 m del cauce durante 4 años', costo_cop: 240e6, metros: 500, canalizacion_cop: 9e9 }]]);
  const C = { reubicacion_vivienda: 135e6, mejoramiento_vivienda: 28e6, muro_m: 1, drenaje_m: 1, canalizacion_m: 1, limpieza_cauce_m_anio: 1, cortafuego_ha: 1, visita: 350000 };
  const [z] = planPorZona(items, geo, { n: new Map() }, obra, C);
  const mitigar = z.medidas.find((m) => m.medida === 'mitigar');
  assert.ok(mitigar, 'la fila de mitigar se conserva aunque no tenga inmuebles');
  assert.deepEqual([mitigar.inmuebles, mitigar.costo_cop], [0, 240e6]);
  assert.equal(z.costo_total_cop, 135e6 + 240e6);
  assert.match(z.regla, /Obra colectiva: limpieza y mantenimiento de 500 m.*su costo se mantiene en el plan/);
  assert.doesNotMatch(z.regla, /Mitigar 0 inmuebles/);
});

test('ficha: si se reubica pero la capa oficial no dice «alto no mitigable», el motivo lo explica', async () => {
  const d = await cargarTodo();
  const distintos = d.inmuebles.filter((i) => i.medida === 'reubicar' && i.categoria_oficial !== 'alto_no_mitigable');
  assert.ok(distintos.some((i) => i.id_inmueble === 'INM-00010'), 'INM-00010 es el caso de la auditoría');
  for (const i of distintos) {
    assert.match(i.motivo_medida, new RegExp(`En la capa oficial .* queda en riesgo ${i.categoria_oficial.replace(/_/g, ' ')}, no en alto no mitigable`), i.id_inmueble);
  }
  for (const i of d.inmuebles.filter((y) => y.regla_medida === 'R1M')) {
    assert.match(i.motivo_medida, /aproximación de la prueba de mitigabilidad .* no la prueba oficial/, i.id_inmueble);
  }
});
