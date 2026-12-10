import { app, BrowserWindow, Menu, dialog, session, shell } from 'electron';
import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseEnv } from 'node:util';
import { iniciarServidor } from './servidor.js';

const local = import.meta.dirname;
const raiz = app.isPackaged ? path.join(process.resourcesPath, 'servidor') : path.resolve(local, '../..');
const icono = app.isPackaged ? path.join(process.resourcesPath, 'icono.png') : path.join(raiz, 'web/public/icon-512.png');
const carga = pathToFileURL(path.join(local, 'cargando.html')).href;
let ventana, servidor, origen;
let cerrando = false;
let cerrado = false;

async function arrancar() {
  if (!app.isPackaged) return iniciarServidor({ raiz });
  const perfil = app.getPath('userData');
  const base = path.join(perfil, 'kb');
  await mkdir(perfil, { recursive: true });
  try { await mkdir(base); await cp(path.join(raiz, 'data/kb'), base, { recursive: true }); }
  catch (error) { if (error.code !== 'EEXIST') throw error; }
  // Un archivo «alertme.env» junto al ejecutable puede fijar AUTH_DB para compartir la base de usuarios
  // con un servidor de AlertMe del mismo equipo (misma cuenta y contraseña en la web y en el escritorio).
  const junto = await readFile(path.join(path.dirname(process.execPath), 'alertme.env'), 'utf8').then(parseEnv, () => ({}));
  return iniciarServidor({
    raiz, cwd: perfil, node: path.join(raiz, process.platform === 'win32' ? 'node.exe' : 'node'),
    env: {
      AUTH_DB: junto.AUTH_DB || path.join(perfil, 'auth', 'auth.db'), KB_DIR: base,
      VISITAS_ARCHIVO: path.join(perfil, 'visitas.json'), REPORTES_ARCHIVO: path.join(perfil, 'reportes.json'),
      IA_CACHE_DIR: path.join(perfil, 'cache-ia'),
    },
  });
}

function abrirExterno(destino) {
  if (URL.canParse(String(destino ?? '')) && ['https:', 'http:', 'mailto:', 'tel:'].includes(new URL(destino).protocol)) {
    void shell.openExternal(destino).catch(() => {});
  }
}

async function abrir() {
  const sesion = session.fromPartition('persist:alertme');
  // Los avisos de permisos pueden llegar sin URL (por ejemplo, al consultar el permiso de notificaciones): no es propia.
  const propia = (url) => Boolean(origen) && URL.canParse(String(url ?? '')) && new URL(url).origin === origen;
  sesion.webRequest.onBeforeRequest(({ url }, responder) => {
    const protocolo = URL.canParse(url) ? new URL(url).protocol : '';
    // Únicos destinos externos: las teselas del mapa de calles y de la vista satelital (solo viajan coordenadas de teselas,
    // ningún dato del territorio). Sin internet, el mapa usa su fondo liso.
    const mapa = URL.canParse(url) && new URL(url).protocol === 'https:' && ['tiles.openfreemap.org', 'server.arcgisonline.com'].includes(new URL(url).hostname);
    responder({ cancel: !(propia(url) || mapa || url === carga || protocolo === 'data:' || protocolo === 'blob:') });
  });
  sesion.setPermissionCheckHandler((contenido, permiso, solicitante) =>
    contenido === ventana?.webContents && propia(solicitante) && permiso === 'media');
  sesion.setPermissionRequestHandler((contenido, permiso, responder, detalles) =>
    responder(contenido === ventana?.webContents && propia(detalles.requestingUrl) && permiso === 'media' && detalles.mediaTypes?.every((tipo) => tipo === 'audio')));

  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: 'Archivo', submenu: [{ label: 'Salir', role: 'quit' }] },
    { label: 'Editar', submenu: [{ label: 'Deshacer', role: 'undo' }, { label: 'Rehacer', role: 'redo' }, { type: 'separator' }, { label: 'Cortar', role: 'cut' }, { label: 'Copiar', role: 'copy' }, { label: 'Pegar', role: 'paste' }, { label: 'Seleccionar todo', role: 'selectAll' }] },
    { label: 'Ver', submenu: [{ label: 'Recargar', role: 'reload' }, { label: 'Acercar', role: 'zoomIn' }, { label: 'Alejar', role: 'zoomOut' }, { label: 'Tamaño original', role: 'resetZoom' }, { label: 'Pantalla completa', role: 'togglefullscreen' }] },
  ]));

  ventana = new BrowserWindow({
    width: 1280, height: 850, minWidth: 800, minHeight: 600, title: 'AlertMe', icon: icono, autoHideMenuBar: false,
    webPreferences: { session: sesion, contextIsolation: true, nodeIntegration: false, sandbox: true, webviewTag: false },
  });
  ventana.setMenuBarVisibility(false); // sin barra de menú a la vista; los atajos (copiar, pegar, recargar, zoom) siguen activos
  ventana.webContents.on('will-navigate', (evento, urlVieja) => {
    const url = evento.url ?? urlVieja;
    if (propia(url)) return;
    evento.preventDefault();
    abrirExterno(url);
  });
  ventana.webContents.on('will-redirect', (evento, urlVieja) => { if (!propia(evento.url ?? urlVieja)) evento.preventDefault(); });
  // Los datos de la navegación van en el propio evento (url, isMainFrame); el segundo argumento es la URL en texto.
  ventana.webContents.on('will-frame-navigate', (evento) => {
    if (!evento.isMainFrame && !propia(evento.url)) evento.preventDefault();
  });
  ventana.webContents.setWindowOpenHandler(({ url }) => {
    if (propia(url)) void ventana.loadURL(url).catch(() => {});
    else abrirExterno(url);
    return { action: 'deny' };
  });
  await ventana.loadURL(carga);
  if (cerrando) return;
  servidor = await arrancar();
  if (cerrando) { await servidor.cerrar(); return; }
  origen = await servidor.listo;
  if (cerrando) return;
  void servidor.fin.then(() => { if (!cerrando) fallo('El servidor local se cerró. Abra AlertMe de nuevo.'); });
  // Sin sesión, la app pasa sola al ingreso mientras carga: esa navegación interrumpida no es un fallo.
  await ventana.loadURL(`${origen}/app/`).catch((error) => { if (error?.code !== 'ERR_ABORTED') throw error; });
  if (process.env.ALERTME_AUTOPRUEBA) await autoprueba(process.env.ALERTME_AUTOPRUEBA);
}

// Prueba de humo de la app instalada (test/apps.test.js): consulta /api/estado desde la propia ventana,
// guarda el resultado en el archivo indicado y cierra la app.
async function autoprueba(archivo) {
  let resultado;
  try {
    const estado = await ventana.webContents.executeJavaScript(
      "fetch('/api/estado', { credentials: 'same-origin' }).then((r) => r.json())", true);
    resultado = { ok: true, origen, zonas: estado?.datos?.zonas ?? null, titulo: ventana.getTitle() };
  } catch (error) {
    resultado = { ok: false, error: String(error?.message ?? error) };
  }
  await writeFile(archivo, JSON.stringify(resultado));
  app.quit();
}

function fallo(mensaje) {
  if (cerrando) return;
  dialog.showErrorBox('AlertMe', mensaje);
  app.quit();
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!ventana || ventana.isDestroyed()) return;
    if (ventana.isMinimized()) ventana.restore();
    ventana.focus();
  });
  app.on('window-all-closed', () => app.quit());
  app.on('before-quit', (evento) => {
    if (cerrado) return;
    evento.preventDefault();
    if (cerrando) return;
    cerrando = true;
    void inicio.catch(() => {}).then(() => servidor?.cerrar()).finally(() => { cerrado = true; app.quit(); });
    if (servidor) void servidor.cerrar();
  });
  app.setAppUserModelId('co.alertme.escritorio'); // Windows agrupa la barra de tareas con el icono de AlertMe y no con el de Electron.
  const inicio = app.whenReady().then(abrir);
  void inicio.catch(() => fallo('No se pudo iniciar AlertMe. Compruebe que la instalación esté completa y vuelva a abrir la aplicación.'));
}
