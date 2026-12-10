import { spawn } from 'node:child_process';
import { once } from 'node:events';
import path from 'node:path';

export function iniciarServidor({ raiz, node = 'node', cwd = raiz, env = {}, consultar = fetch }) {
  // Un .env en la carpeta de trabajo (perfil del usuario en la app instalada) permite, por ejemplo,
  // ADMIN_USUARIO y ADMIN_CLAVE para crear el primer administrador. HOST y PORT no se pueden cambiar.
  const hijo = spawn(node, [`--env-file-if-exists=${path.join(cwd, '.env')}`, path.join(raiz, 'server/index.js')], {
    cwd,
    env: { ...process.env, ...env, HOST: '127.0.0.1', PORT: '0', QVAC_PROVEEDOR: 'local', QVAC_FABRIC_URL: '', QVAC_FABRIC_TOKEN: '', APP_HOST: '' },
    stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
    windowsHide: true,
  });
  let termino = false;
  const fin = new Promise((resolver) => {
    // «exit» y no «close»: con el canal IPC, «close» puede no llegar nunca en Windows.
    const terminar = () => { termino = true; resolver(); };
    hijo.once('exit', terminar);
    hijo.once('error', terminar);
  });
  const plazo = AbortSignal.timeout(30_000);
  const listo = (async () => {
    const [mensaje] = await Promise.race([
      once(hijo, 'message', { signal: plazo }),
      fin.then(() => { throw new Error('El servidor se cerró antes de estar disponible.'); }),
    ]);
    if (mensaje.tipo !== 'escuchando' || !Number.isInteger(mensaje.puerto) || mensaje.puerto < 1 || mensaje.puerto > 65535) {
      throw new Error('El servidor no informó un puerto válido.');
    }
    const origen = `http://127.0.0.1:${mensaje.puerto}`;
    const respuesta = await consultar(`${origen}/api/estado`, { signal: plazo, redirect: 'error' });
    if (!respuesta.ok || !(await respuesta.json()).datos) throw new Error('El servidor no pudo validar su estado.');
    return origen;
  })();
  let cierre;
  const cerrar = () => cierre ??= (async () => {
    if (termino) return;
    if (hijo.connected) hijo.disconnect();
    const limite = setTimeout(() => hijo.kill(), 4500);
    try { await fin; } finally { clearTimeout(limite); }
  })();
  return { listo, fin, cerrar };
}
