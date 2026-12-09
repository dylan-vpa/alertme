// /api/agregados: con menos de 5 viviendas en una celda no se publican personas ni vulnerables (se podrían atribuir a un hogar).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { agregar, CELDA_MIN } from '../server/api/privacidad.js';

const casa = (i, nivel, extra = {}) => ({ id_inmueble: `INM-${i}`, id_zona: 'ZX', barrio: 'B', localidad: 'L', tipo_amenaza: 'inundacion',
  nivel, num_personas: 7, puntaje: 50, menores_5: 0, adultos_mayores: 0, personas_discapacidad: 1, ...extra });

test('suprime personas y vulnerables de las celdas con menos de 5 viviendas', () => {
  const datos = { plan: [{ id_zona: 'ZX', nombre_zona: 'Zona X' }],
    inmuebles: [casa(1, 'critico'), ...Array.from({ length: 6 }, (_, i) => casa(10 + i, 'alto')), casa(20, 'medio'), casa(21, 'medio')] };
  const [z] = agregar(datos, 'zona');
  assert.equal(CELDA_MIN, 5);
  assert.equal(z.por_nivel.critico, 1);
  assert.equal(z.personas_por_nivel.critico, null);
  assert.equal(z.vulnerables_criticos, null);
  assert.equal(z.personas_por_nivel.medio, null);
  assert.equal(z.personas_por_nivel.alto, 42);
  assert.deepEqual(z.celdas_suprimidas.sort(), ['critico', 'medio']);
  assert.equal(z.personas, 63);
});

test('un grupo entero con menos de 5 viviendas no publica personas ni puntaje', () => {
  const [b] = agregar({ plan: [], inmuebles: [casa(1, 'alto'), casa(2, 'alto')] }, 'barrio');
  assert.equal(b.personas, null);
  assert.equal(b.puntaje_promedio, null);
});
