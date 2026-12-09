// Crea un usuario admin desde la consola. La contraseña se escribe en la terminal y no se muestra.
// Uso: node scripts/crear-admin.js [usuario]      (base: AUTH_DB o data/auth/auth.db)
// Si el usuario ya existe, ofrece cambiarle la contraseña y dejarlo como admin activo (recuperación).
import readline from 'node:readline';
import { abrirAlmacen, normalizarUsuario } from '../server/auth/almacen.js';
import { validarClaveNueva } from '../server/auth/claves.js';

try { process.loadEnvFile(); } catch {} // AUTH_DB desde .env, si existe

if (!process.stdin.isTTY) {
  console.error('Corra este script en una terminal interactiva: la contraseña se escribe a mano y no se guarda en ningún archivo.');
  process.exit(1);
}

function preguntar(texto, oculto = false) {
  return new Promise((ok) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    if (oculto) {
      rl._writeToOutput = (s) => { if (s.startsWith(texto)) rl.output.write(texto); else if (s.includes('\n') || s.includes('\r')) rl.output.write('\n'); };
    }
    rl.question(texto, (r) => { rl.close(); ok(r); });
  });
}

const almacen = abrirAlmacen();
try {
  const usuario = normalizarUsuario(process.argv[2] || await preguntar('Usuario admin: '));
  if (!/^[a-z0-9._-]{3,40}$/.test(usuario)) throw new Error('El usuario debe tener de 3 a 40 caracteres: a-z, 0-9, punto, guion o guion bajo.');
  const existente = almacen.buscar(usuario);
  if (existente && !/^s/i.test(await preguntar(`El usuario ${usuario} ya existe (${existente.rol}). ¿Cambiarle la contraseña y dejarlo como admin activo? (s/n): `))) {
    console.log('Sin cambios.'); process.exit(0);
  }
  const nombre = existente ? existente.nombre : (await preguntar('Nombre para mostrar: ')).trim() || usuario;
  const clave = await preguntar('Contraseña (mínimo 10 caracteres): ', true);
  const error = validarClaveNueva(clave);
  if (error) throw new Error(error);
  if ((await preguntar('Repita la contraseña: ', true)) !== clave) throw new Error('Las contraseñas no coinciden.');
  if (existente) {
    await almacen.actualizar(existente.id, { rol: 'admin', activo: true, clave, debeCambiar: false });
    almacen.cerrarSesionesDe(existente.id);
    almacen.auditar(null, 'admin_recuperado', usuario, { origen: 'consola' });
  } else {
    await almacen.crear({ usuario, nombre, rol: 'admin', clave });
    almacen.auditar(null, 'admin_inicial', usuario, { origen: 'consola' });
  }
  console.log(`Listo: ${usuario} es admin. Entre en http://localhost:${process.env.PORT || 4321}/app/login`);
} catch (e) {
  console.error(`No se pudo: ${e.message}`);
  process.exitCode = 1;
} finally {
  almacen.cerrar();
}
