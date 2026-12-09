// Pruebas de la capa de notificaciones (todo simulado; no hay llamadas de red).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CANALES, mapearCanal, porCanal, proveedorActivo, infoProveedor, enviar } from '../server/notificaciones/index.js';

test('mapea los valores reales de canal_contacto_preferido', () => {
  assert.equal(mapearCanal('WhatsApp'), 'whatsapp');
  assert.equal(mapearCanal('SMS'), 'sms');
  assert.equal(mapearCanal('Llamada'), 'llamada');
  assert.equal(mapearCanal('Visita presencial'), null);
  assert.equal(mapearCanal(''), null);
  assert.equal(mapearCanal(undefined), null);
});

test('por_canal lista los cinco canales y "sin canal" solo si hay', () => {
  const filas = porCanal([{ canal_contacto_preferido: 'WhatsApp' }, { canal_contacto_preferido: 'Visita presencial' }], 'Hola. Línea 123.');
  assert.deepEqual(filas.map((f) => f.canal), ['whatsapp', 'telegram', 'sms', 'llamada', 'app', 'sin_canal']);
  assert.equal(filas.find((f) => f.canal === 'telegram').hogares, 0);
  assert.equal(filas.find((f) => f.canal === 'sin_canal').hogares, 1);
  assert.equal(porCanal([{ canal_contacto_preferido: 'SMS' }], 'x').some((f) => f.canal === 'sin_canal'), false);
});

test('formato por canal respeta el largo máximo', () => {
  const largo = 'á'.repeat(5000);
  for (const c of Object.values(CANALES)) assert.ok(c.formatear(largo).length <= c.max, c.id);
  assert.equal(CANALES.sms.formatear('Línea'), 'Linea');
});

test('proveedor: simulado por defecto; zommia sin NOTIF_MODO=real no envía', async () => {
  assert.equal(proveedorActivo({}).id, 'simulado');
  assert.deepEqual(infoProveedor({ NOTIF_PROVEEDOR: 'zommia' }), { id: 'zommia', nombre: 'ZommIA', modo: 'simulado' });
  assert.equal(proveedorActivo({ NOTIF_PROVEEDOR: 'zommia' }).modo, 'simulado');
  const r = await enviar([{ canal: 'sms', hogares: 3 }], { NOTIF_PROVEEDOR: 'zommia' });
  assert.deepEqual(r, { proveedor: 'zommia', modo: 'simulado', enviados: 3 });
  await assert.rejects(enviar([], { NOTIF_PROVEEDOR: 'zommia', NOTIF_MODO: 'real' }), /integración real pendiente/);
});
