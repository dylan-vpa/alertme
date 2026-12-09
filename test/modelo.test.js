// Modelo de riesgo y plan: cortes de nivel, reglas de medida y cifras titulares (contra cargarTodo()).
import test from 'node:test';
import assert from 'node:assert/strict';
import { cargarTodo } from '../server/datos/index.js';
import { nivelDe, RANGOS } from '../server/datos/modelo.js';
import { decidirMedida } from '../server/datos/plan.js';

const d = await cargarTodo(); // también aplica los rangos del territorio

test('cortes de nivel: crítico ≥ 75, alto ≥ 65, medio ≥ 50, bajo < 50', () => {
  assert.deepEqual([RANGOS.critico[0], RANGOS.alto[0], RANGOS.medio[0]], [75, 65, 50]);
  const casos = [[100, 'critico'], [75, 'critico'], [74.9, 'alto'], [65, 'alto'], [64.9, 'medio'], [50, 'medio'], [49.9, 'bajo'], [0, 'bajo']];
  for (const [p, n] of casos) assert.equal(nivelDe(p), n, String(p));
});

test('se clasifica con el puntaje redondeado a 1 decimal, el mismo que ve el usuario', () => {
  for (const i of d.inmuebles) {
    assert.equal(i.puntaje, Math.round(i.puntaje * 10) / 10, i.id_inmueble);
    assert.equal(i.nivel, nivelDe(i.puntaje), i.id_inmueble);
    assert.equal(i.nivel_post, nivelDe(i.puntaje_post), i.id_inmueble);
  }
  assert.equal(nivelDe(Math.round(49.95 * 10) / 10), 'medio', '49,95 se muestra 50,0 y queda en medio');
});

// Inmueble base para las reglas: formal, en buen estado, con muro y alcantarillado.
const base = {
  id_inmueble: 'T', id_zona: 'Z', tipo_amenaza: 'inundacion', nivel_amenaza: 'alta', tipo_ocupacion: 'Formal',
  estado_calculo: 'Bueno', material_calculo: 'Bloque/concreto', tiene_muro_contencion: true, tiene_alcantarillado: true,
  distancia_cauce_m: 120, pendiente_terreno_pct: 10, distancia_vegetacion_m: 150, anio_construccion_aprox: 2005, fecha_ultima_visita: '2025-01-10',
};
const regla = (x, nivel) => decidirMedida({ ...base, ...x }, { nivel });

test('reglas de medida: un caso por regla (R1, R1L, R2, R3F, R3, R4, R5)', () => {
  const casos = [
    ['R1', 'reubicar', { tipo_ocupacion: 'Informal', distancia_cauce_m: 20 }, 'critico'],
    ['R1', 'reubicar', { tipo_amenaza: 'deslizamiento', pendiente_terreno_pct: 35, tiene_muro_contencion: false }, 'critico'],
    ['R1L', 'reubicar', { tipo_amenaza: 'deslizamiento', nivel_amenaza: 'media', tipo_ocupacion: 'Informal' }, 'critico'],
    ['R2', 'vigilar', { anio_construccion_aprox: 2026 }, 'alto'],
    ['R3F', 'vigilar', { tipo_amenaza: 'incendio_forestal' }, 'critico'],
    ['R3', 'mitigar', {}, 'alto'],
    ['R3', 'mitigar', { tipo_amenaza: 'deslizamiento' }, 'critico'],
    ['R4', 'vigilar', {}, 'medio'],
    ['R5', 'comunicar', { nivel_amenaza: 'media' }, 'medio'],
    ['R5', 'comunicar', {}, 'bajo'],
  ];
  for (const [r, medida, x, nivel] of casos) {
    const m = regla(x, nivel);
    assert.deepEqual([m.regla, m.medida], [r, medida], `${r} ${JSON.stringify(x)} ${nivel}`);
    assert.ok(m.motivo.length > 20);
  }
});

test('R1M: los críticos a mitigar que seguirían en alto o crítico pasan a reubicar', () => {
  const r1m = d.inmuebles.filter((i) => i.regla_medida === 'R1M');
  assert.equal(r1m.length, 20);
  for (const i of r1m) assert.deepEqual([i.nivel, i.medida], ['critico', 'reubicar'], i.id_inmueble);
});

test('meta: los críticos pasan de 110 a 5', () => {
  const m = d.indicadores.meta;
  assert.deepEqual([m.criticos_antes, m.criticos_despues], [110, 5]);
  assert.equal(d.inmuebles.filter((i) => i.nivel === 'critico').length, 110);
  assert.equal(d.inmuebles.filter((i) => i.nivel_post === 'critico').length, 5);
});

test('plan: 91 reubicaciones y costo total de COP 34.705.060.531 (suma de las zonas)', () => {
  assert.equal(d.inmuebles.filter((i) => i.medida === 'reubicar').length, 91);
  assert.equal(d.indicadores.meta.costo_total_cop, 34705060531);
  assert.equal(d.plan.reduce((a, z) => a + z.costo_total_cop, 0), 34705060531);
});

test('vulnerables en crítico antes y después del plan (meta sobre la población más vulnerable)', () => {
  const suma = (nivel, k) => d.inmuebles.filter((i) => i[nivel] === 'critico').reduce((a, i) => a + i[k], 0);
  const grupos = { menores_5: 'menores_5', adultos_mayores: 'adultos_mayores', discapacidad: 'personas_discapacidad' };
  for (const [g, k] of Object.entries(grupos)) {
    assert.equal(d.indicadores.criticos_vulnerables[g], suma('nivel', k), g);
    assert.equal(d.indicadores.criticos_vulnerables_post[g], suma('nivel_post', k), g);
    assert.equal(d.plan.reduce((a, z) => a + z.personas_vulnerables_criticas_post[g], 0), suma('nivel_post', k), `${g} por zona`);
  }
  assert.deepEqual(d.indicadores.criticos_vulnerables, { menores_5: 149, adultos_mayores: 77, discapacidad: 13 });
  assert.deepEqual(d.indicadores.criticos_vulnerables_post, { menores_5: 3, adultos_mayores: 8, discapacidad: 0 });
});

test('entregable data/derivados/resultados_riesgo.csv (en el repositorio) coincide con el cálculo', async () => {
  const fs = await import('node:fs');
  const filas = fs.readFileSync(new URL('../data/derivados/resultados_riesgo.csv', import.meta.url), 'utf8').trim().split(/\r?\n/);
  assert.equal(filas[0], 'id_inmueble,puntaje,nivel,posicion');
  assert.deepEqual(filas.slice(1), d.inmuebles.map((i) => [i.id_inmueble, i.puntaje, i.nivel, i.posicion].join(',')), 'corra `node scripts/modelo.js`');
});
