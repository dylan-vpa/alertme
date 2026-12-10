# Apps nativas: Windows y Android

AlertMe tiene dos apps además de la web. Las dos usan el mismo servidor Node del repositorio.

| App | Para quién | Dónde corre la IA | Carpeta |
|---|---|---|---|
| Escritorio (Windows, Electron) | Equipo de Gestión del Riesgo (Prevención y Campo) | En el mismo computador: la app arranca el servidor y QVAC local | `apps/escritorio` |
| Celular (Android, Capacitor) | Ciudadanía | En el servidor de la Alcaldía: el celular solo consulta | `apps/movil` |

## Escritorio

### Arquitectura

- `main.js` (proceso principal de Electron) abre una pantalla de carga (`cargando.html`) y arranca el servidor como **proceso hijo** con `servidor.js`.
- El servidor escucha en `127.0.0.1` con `PORT=0`: el sistema elige un puerto libre y el servidor lo informa por el canal IPC (`process.send({ tipo: 'escuchando', puerto })`). La app valida `/api/estado` antes de mostrar `/app/`.
- QVAC corre dentro de ese servidor, en el mismo computador. La app fuerza `QVAC_PROVEEDOR=local` y deja vacía la URL de Fabric.
- Una sola instancia (`requestSingleInstanceLock`): abrir AlertMe otra vez enfoca la ventana existente.
- Seguridad de la ventana: `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, sin `webview`. La sesión solo permite pedidos al origen del servidor local; los enlaces externos (https, mailto, tel) se abren en el navegador del sistema. Solo se concede el micrófono, para el dictado.
- Menú en español (Archivo, Editar, Ver) e ícono de AlertMe generado desde `web/public/favicon.svg`.
- Al cerrar, la app desconecta el canal IPC; el servidor cierra sus conexiones, libera QVAC (`close()` de `@qvac/sdk`) y termina. Si no termina en 4,5 s, la app lo detiene.
- En la app instalada, los datos que cambian (usuarios, base de conocimiento, visitas, reportes, caché de IA) viven en el perfil del usuario (`%APPDATA%\alertme-escritorio`), no en la carpeta de instalación. Para usar la misma cuenta y contraseña que un servidor de AlertMe del mismo equipo, deje junto al ejecutable un archivo `alertme.env` con `AUTH_DB=<ruta de la base de usuarios del servidor>`. Un `.env` en esa carpeta permite configurar, por ejemplo, la mensajería o el primer administrador.

### Generar el instalador

```powershell
cd apps/escritorio
npm install
npm run dist
```

`npm run dist` compila la web, copia el servidor y los datos versionados en `.empaque/servidor`, instala ahí solo las dependencias de producción, incluye el `node.exe` con el que se compiló y genera:

- App lista para usar (sin instalar): `apps/escritorio/dist/win-unpacked/AlertMe.exe`
- La misma app comprimida: `apps/escritorio/dist/AlertMe-0.1.0-win-x64.zip`
- Instalador NSIS en español: `apps/escritorio/dist/AlertMe-0.1.0-win-x64.exe`

**En el computador de desarrollo el instalador no sale.** Ese Windows tiene activo el Control inteligente de aplicaciones (Smart App Control), que bloquea cualquier ejecutable nuevo sin firma. electron-builder necesita ejecutar el instalador recién creado para extraer el desinstalador, y Windows lo impide (`spawn UNKNOWN`). `empaquetar.js` lo detecta, borra el instalador a medias, deja el `.zip` y lo explica en la consola. El instalador lo compila GitHub Actions en `windows-latest` (`.github/workflows/escritorio.yml`, artefacto `alertme-windows`). Por la misma razón, ese instalador sin firma tampoco abrirá en un Windows con el Control inteligente activo: para distribuirlo hay que firmarlo con un certificado de firma de código.

Los modelos de QVAC no van dentro del instalador (pesan varios GB). La app usa los de `%USERPROFILE%\.qvac\models`; si faltan, el asistente funciona con plantillas y lo dice en pantalla. Para descargarlos: `node scripts/modelos-qvac.js --descargar <id>`.

### Pruebas

- `test/apps.test.js` arranca el servidor como lo hace la app, comprueba que escucha en `127.0.0.1`, que `/api/estado` responde y que se cierra.
- Si existe `dist/win-unpacked/AlertMe.exe`, la misma prueba abre la app empaquetada con `ALERTME_AUTOPRUEBA=<archivo>`: la ventana pide `/api/estado`, guarda el resultado y la app se cierra sola.

## Celular (Android)

### Arquitectura

- Interfaz propia y liviana (`web/movil.html` y `web/src/movil/main.jsx`), compilada con `vite --mode movil` a `apps/movil/dist` y empaquetada con Capacitor 8.
- Primera pantalla: **Conectar con el servidor de AlertMe**. La dirección se valida contra `/api/estado` (debe ser un servidor AlertMe) y se guarda en el celular.
- Después, la persona elige su barrio y ve el riesgo, la lluvia (fuente Open-Meteo y hora de la consulta) y qué hacer antes, durante y después.
- Avisos: con la app abierta, consulta el barrio cada minuto y al volver a primer plano. Cuando una zona del barrio entra en alerta, muestra una **notificación local** (`@capacitor/local-notifications`) una sola vez por zona; si la zona sale de alerta y vuelve a entrar, avisa de nuevo.
- El celular solo usa rutas públicas (`/api/publico/*` y `/api/estado`) sin cookies (`credentials: 'omit'`). Nunca recibe datos de una vivienda ni de un hogar.

### Compilar

```powershell
cd apps/movil
npm install
npm run build
npx cap sync android
cd android
./gradlew assembleDebug
```

En este computador no hay Android SDK ni Java, así que el APK lo compila GitHub Actions: `.github/workflows/android.yml` corre en cada push a `main` o `codex/nativas` que toque `apps/movil` o `web`, y deja `alertme-debug-apk` (el `app-debug.apk`) como artefacto durante 14 días.

```powershell
gh run list -R dylan-vpa/alertme --workflow android.yml
```

### Red y HTTPS

- Por defecto el celular solo acepta servidores **HTTPS** (`network_security_config` sin tráfico en claro).
- Para una prueba en la red local se puede compilar con `ALERTME_LAN_IPS=192.168.1.20` (solo IPv4 privadas). Esa compilación permite HTTP únicamente hacia esas IP; `ALERTME_PRODUCCION=1` la rechaza.
- El servidor debe aceptar el origen de la app: `CORS_ORIGINS=https://localhost` (Android) o `capacitor://localhost` (iOS) en su `.env`.

## Límites honestos

- El celular **no** trae la IA ni los datos: depende del servidor de la red de la Alcaldía. Sin conexión, muestra el error y un botón para reintentar.
- Los avisos funcionan **mientras la app está abierta** (o recién vuelve a primer plano). No hay notificaciones push en segundo plano: eso exige un servicio como Firebase Cloud Messaging, que no se usa.
- En producción el servidor debe estar detrás de HTTPS con un certificado válido (Caddy o similar). La compilación para IP privadas es solo para pruebas.
- El instalador de Windows no está firmado: Windows SmartScreen pedirá confirmar la primera vez.
- El APK es de depuración (sin firma de publicación). Publicarlo en una tienda requiere firmarlo con una llave de la Alcaldía.
