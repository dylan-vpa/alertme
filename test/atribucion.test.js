// Cada respuesta de IA queda atribuida al proveedor y al modelo efectivos; la caché no los mezcla.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

test('la clave de caché incluye proveedor y modelo, y el resultado los informa', () => {
  const src = fs.readFileSync('server/ia/respuestas.js', 'utf8');
  assert.match(src, /const claveDe = \(t, ruta\) => `\$\{ruta\.proveedor\}:\$\{ruta\.id\}:/);
  assert.match(src, /proveedor: ruta\.proveedor, modelo/);
  assert.match(fs.readFileSync('server/api/chat.js', 'utf8'), /meta\.proveedor = r\.proveedor/);
});

test('con Fabric elegido, una tarea con datos de vivienda se queda en este equipo', async () => {
  const { aptaFabric } = await import('../server/ia/fabric.js');
  assert.equal(aptaFabric({ tipo: 'ficha-familia', sistema: '', usuario: '' }), false);
  assert.equal(aptaFabric({ tipo: 'preguntar', sistema: '', usuario: 'Datos de INM-00352' }), false);
});
