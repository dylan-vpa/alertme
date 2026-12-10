// Capas reales de Barranquilla (web/public/abiertos): cada elemento trae nombre y geometría, y no se cuelan datos de salud.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const DIR = path.resolve(import.meta.dirname, '../web/public/abiertos');
const CAPAS = { arroyos: 264, barrios: 189, sectores: 1000, proteccion: 50, cienagas: 10, perimetro: 3 };

test('abiertos: las capas de Barranquilla tienen nombre, geometría y solo campos de referencia', () => {
  for (const [id, minimo] of Object.entries(CAPAS)) {
    const { features } = JSON.parse(fs.readFileSync(path.join(DIR, `${id}-barranquilla.geojson`), 'utf8'));
    assert.ok(features.length >= minimo, `${id}: ${features.length} elementos`);
    for (const f of features) {
      assert.ok(typeof f.properties.nombre === 'string' && f.properties.nombre, `${id}: elemento sin nombre`);
      assert.ok(f.geometry?.coordinates?.length, `${id}: elemento sin geometría`);
    }
  }
  const sectores = fs.readFileSync(path.join(DIR, 'sectores-barranquilla.geojson'), 'utf8');
  for (const campo of ['Fallecido', 'Activos', 'Hospital', 'Recuperado']) assert.ok(!sectores.includes(campo), `sectores: no debe traer «${campo}»`);
});
