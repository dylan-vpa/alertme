// Pruebas de la capa de notificaciones (sin llamadas de red).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CANALES, mapearCanal, porCanal, infoProveedor, configurarNotificaciones, enviar } from '../server/notificaciones/index.js';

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

test('proveedor: modo prueba por defecto, sin modo simulado; sin credenciales no se envía nada', async () => {
  assert.deepEqual(infoProveedor({}), { id: 'zommia', nombre: 'ZommIA', modo: 'prueba' });
  assert.equal(configurarNotificaciones({ NOTIF_MODO: 'simulado' }).modo, 'prueba');
  assert.equal(infoProveedor({ NOTIF_PROVEEDOR_SMS: 'twilio', NOTIF_MODO: 'real' }).nombre, 'Twilio');
  let llamadas = 0;
  const config = configurarNotificaciones({ NOTIF_NUMEROS_PRUEBA: '+573001234567' });
  await assert.rejects(enviar({ canal: 'sms', destino: '+573001234567', mensaje: 'x' }, { config, fetchImpl: async () => { llamadas++; } }),
    (e) => e.detalles?.codigo === 'MENSAJERIA_SIN_CONFIGURAR' && e.detalles.faltantes.includes('ZOMMIA_API_KEY'));
  assert.equal(llamadas, 0);
});
