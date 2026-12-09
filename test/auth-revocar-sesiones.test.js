import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crearAuth } from '../server/auth/index.js';
import { pedirAuth } from './fixtures/auth-local.js';

test('el cambio de contraseña revoca las sesiones del usuario y conserva la que hizo su propio cambio', async (t) => {
  const auth = crearAuth({ archivo: ':memory:' });
  t.after(() => auth.almacen.cerrar());
  const inicial = 'Contraseña inicial de prueba';
  const nueva = 'Contraseña nueva de prueba';
  const usuario = await auth.almacen.crear({ usuario: 'vecina', nombre: 'Vecina', rol: 'campo', clave: inicial });
  const administrador = await auth.almacen.crear({ usuario: 'control', nombre: 'Control', rol: 'admin', clave: inicial });
  async function iniciar(nombre, clave) {
    const r = await pedirAuth(auth, '/api/auth/login', { body: { usuario: nombre, clave } });
    assert.equal(r.status, 200);
    return { cookie: r.headers['Set-Cookie'].map((c) => c.split(';', 1)[0]).join('; '), 'x-csrf': r.body.csrf };
  }
  const consultar = (headers) => pedirAuth(auth, '/api/auth/yo', { method: 'GET', headers });
  const resetear = (id, headers) => pedirAuth(auth, `/api/usuarios/${id}/reset`, { headers });

  const [actual, otra, admin, otroAdmin] = await Promise.all([
    iniciar('vecina', inicial), iniciar('vecina', inicial), iniciar('control', inicial), iniciar('control', inicial),
  ]);
  const cambio = await pedirAuth(auth, '/api/auth/clave', { headers: actual, body: { actual: inicial, nueva } });
  assert.equal(cambio.status, 200);
  assert.equal((await consultar(actual)).body.autenticado, true);
  assert.equal((await consultar(otra)).status, 401);
  assert.equal(auth.almacen.abrirSesion(usuario.id, 3600000, Date.now(), usuario.hash), null);

  const posterior = await iniciar('vecina', nueva);
  const reset = await resetear(usuario.id, admin);
  assert.equal(reset.status, 200);
  assert.equal((await consultar(actual)).status, 401);
  assert.equal((await consultar(posterior)).status, 401);
  assert.equal((await consultar(admin)).body.admin, true);
  const temporal = await iniciar('vecina', reset.body.clave_temporal);
  assert.equal((await consultar(temporal)).body.debe_cambiar, true);

  assert.equal((await resetear(administrador.id, admin)).status, 200);
  assert.equal((await consultar(admin)).body.debe_cambiar, true);
  assert.equal((await consultar(otroAdmin)).status, 401);
});
