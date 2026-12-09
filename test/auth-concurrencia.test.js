import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crearAuth } from '../server/auth/index.js';
import { pedirAuth } from './fixtures/auth-local.js';

test('login reserva cupos antes de scrypt por usuario normalizado y por IP', async (t) => {
  let ahora = Date.now();
  const auth = crearAuth({ archivo: ':memory:', ahora: () => ahora });
  t.after(() => auth.almacen.cerrar());
  await auth.almacen.crear({ usuario: 'vecina', nombre: 'Vecina', rol: 'campo', clave: 'Contraseña de prueba' });
  const entrar = (usuario, ip, clave = 'clave incorrecta') => pedirAuth(auth, '/api/auth/login', { body: { usuario, clave }, ip });

  const porUsuario = await Promise.all(Array.from({ length: 9 }, (_, i) => entrar(i % 2 ? ' VECINA ' : 'vecina', `192.0.2.${i + 1}`)));
  const porIP = await Promise.all(Array.from({ length: 34 }, (_, i) => entrar(`usuario${i}`, '198.51.100.1')));
  for (const [respuestas, max] of [[porUsuario, 5], [porIP, 30]]) {
    assert.equal(respuestas.filter((r) => r.status === 401).length, max);
    assert.equal(respuestas.filter((r) => r.status === 429 && r.headers['Retry-After'] === '900').length, respuestas.length - max);
  }
  assert.equal((await entrar('vecina', '203.0.113.1', 'Contraseña de prueba')).status, 429);
  ahora += 15 * 60 * 1000;
  assert.equal((await entrar('vecina', '203.0.113.1', 'Contraseña de prueba')).status, 200);
  assert.equal((await entrar('otro', '198.51.100.1')).status, 401);
});
