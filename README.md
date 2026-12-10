# AlertMe

Nuestra solución al reto «Territorio Previene» de la Alcaldía de Barranquilla y al reto QVAC de Tether (Tether Caribe Hack, 2026).

> **¿Viene a auditar?** Empiece por [docs/auditoria/](docs/auditoria/README.md): qué hace la app, cómo reproducirla, cómo comprobar que toda la IA es QVAC, revisión de secretos y la metodología en PDF.

Herramienta para que una Oficina de Gestión del Riesgo sepa **qué viviendas atender primero, con qué medida y por qué**. Hace cinco cosas:

1. Limpia los datos del territorio de forma trazable.
2. Calcula un riesgo explicable de 0 a 100 por inmueble: Riesgo = Amenaza × Vulnerabilidad × Exposición (Ley 1523 de 2012).
3. Arma un plan por zona (reubicar, mitigar, vigilar o comunicar) con meta de reducción y costeo.
4. Muestra dónde empieza el riesgo y hasta dónde puede propagarse.
5. Explica los resultados con IA QVAC (de Tether): el texto lo genera **QVAC Fabric del evento** (la API que nos dio QVAC) y el modelo local Qwen3 1.7B queda de respaldo. Lo sensible (inmuebles, hogares, teléfonos y direcciones) nunca sale del equipo. Ver [IA: QVAC Fabric y local](#ia-qvac-fabric-y-local).

Con el sample del reto, el plan baja los inmuebles en riesgo crítico de **110 a 5**: reubica 91 inmuebles y cuesta **$34.705 millones**.

> **Datos sintéticos del reto.** Los barrios, zonas, inmuebles, hogares y eventos de `data/sample/` son inventados por los mentores con fines académicos (ver `data/sample/README.md`). No representan ningún mapa oficial.

## Requisitos

- **Node.js 26**.
- Mínimo estimado de **8 GB de RAM** para el perfil `IA_LLM=1.7b` (supuesto nuestro, sin probar en un equipo con esa RAM). La IA local corre en CPU.
- Conexión inicial para obtener las dependencias y los modelos base. Los descriptores del SDK suman **1,73 GB** en disco: Qwen3 1.7B Q4 (1.056,8 MB) y GTE-Large (669,6 MB). QVAC los guarda en `~/.qvac/models` y puede usarlos sin internet una vez descargados.

## Instalación y arranque

```bash
npm install                 # en la raíz: servidor y @qvac/sdk
cd web && npm install       # interfaz (Vite + React)
npm run build               # compila la interfaz en web/dist
cd ..

node scripts/modelo.js      # limpia, calcula y exporta los entregables a data/derivados/
npm start                   # API e interfaz en http://127.0.0.1:4321
```

Abra **http://localhost:4321** (consulta ciudadana) y **http://localhost:4321/app/** (app de Gestión del Riesgo; ingreso en `/app/login`, o `DEMO=1` para elegir el rol sin login). La página pública no enlaza a la app: en producción la app va en su propio subdominio con `APP_HOST` (por ejemplo `app.alertme.gov.co`; en local `APP_HOST=app.localhost:4321` y abra http://app.localhost:4321). Ver [docs/uso.md](docs/uso.md#entrar). El servidor responde de inmediato; los modelos de IA cargan en segundo plano y `GET /api/estado` muestra el progreso. Mientras cargan, las explicaciones salen de una plantilla armada con los mismos datos del modelo.

Para comprobar que los datos cumplen el contrato:

```bash
node scripts/verificar-contrato.js
```

## IA: QVAC Fabric y local

| Qué | Dónde corre |
|---|---|
| Respuestas del chat, resúmenes de zona e indicadores y la decisión de herramientas | **QVAC Fabric del evento** (`QVAC_PROVEEDOR=fabric`), en 1 a 2 s |
| Todo lo que menciona un inmueble (`INM-`), un hogar, un teléfono, una dirección o una cédula | **Siempre en este equipo**: Qwen3 1.7B con `@qvac/sdk` |
| Si Fabric no responde (sin red, llave inválida, caída) | El modelo local toma el relevo solo, en 10 a 35 s. Si tampoco está, sale una plantilla con los datos del modelo |
| Embeddings, búsqueda, voz, OCR y reranking | Siempre en este equipo |

**La llave no se pega en el chat ni en el código.** Va en el `.env`, que no está en git:

```bash
QVAC_PROVEEDOR=fabric
QVAC_FABRIC_URL=https://…           # servidor del evento (solo se admite ese host)
QVAC_FABRIC_TOKEN=…                 # la llave que entregó QVAC
```

- Prevención puede cambiar entre Fabric y local en **Configuración → Servicios**. El cambio vive en memoria: al reiniciar se vuelve a `QVAC_PROVEEDOR`.
- Con Fabric elegido, el modelo local también carga, para lo sensible y como respaldo. En equipos con poca memoria, `IA_RESPALDO_LOCAL=off` lo omite: lo sensible responde entonces con la plantilla.
- Nunca se usa una IA cerrada en la nube. `npm test` (prueba `sin-nube`) lo comprueba.

La arquitectura describe el flujo y el filtro de texto para Fabric. `npm test` incluye comprobaciones de dependencias, destinos y tareas permitidas. Consulta la [arquitectura](docs/arquitectura.md) y las [pruebas con QVAC real (`npm run test:qvac`)](pruebas/README.md).

### Comprobación desde cero

Desde la raíz de una copia del repositorio, con Node.js 26 (`engines` en `package.json`).

```bash
node --version
npm ci
npm --prefix web ci
npm --prefix web run build
node scripts/modelo.js && node scripts/verificar-contrato.js
npm test
DEMO=1 QVAC_PROVEEDOR=local IA_LLM=1.7b npm start
```

**Windows PowerShell 5.1**

```powershell
node --version
npm.cmd ci
npm.cmd --prefix web ci
npm.cmd --prefix web run build
node scripts/modelo.js
node scripts/verificar-contrato.js
npm.cmd test
$env:DEMO='1'
$env:QVAC_PROVEEDOR='local'
$env:IA_LLM='1.7b'
npm.cmd start
```

Con el servidor en marcha, abre otra consola y consulta `curl -sS http://127.0.0.1:4321/api/estado` (Bash) o `curl.exe -sS http://127.0.0.1:4321/api/estado` (PowerShell). La respuesta esperada es HTTP 200 con un JSON de esta forma, según `server/api/rutas.js` y `server/ia/index.js`.

```ts
{
  ia: { llm, embeddings, error, indice: { documentos, indexados, pct },
        ms_carga: { llm, embeddings, indice }, llm_id, cancelaciones, reintentos },
  modelos: { llm, embeddings, motor },
  datos: { inmuebles, zonas, hogares, modelo }
}
```

`datos` contiene tres conteos y la versión del modelo de riesgo. Cuando termina la carga local correctamente, `ia.llm` e `ia.embeddings` valen `listo`. Con `IA=off`, ambos pasan a `apagado`.

Para preparar los modelos base de forma explícita antes de trabajar sin internet, ejecuta `node scripts/modelos-qvac.js --descargar qwen3_1_7b gte_large` y luego `node scripts/modelos-qvac.js` para comprobar qué modelos figuran «en disco».

Para la suite real, instala las dependencias de `pruebas/` y usa el Chrome del equipo. Deja corriendo el servidor de la comprobación con la interfaz compilada, la IA encendida y ambos modelos listos. Ejecuta en otra consola `npm run test:qvac` (en PowerShell, `npm.cmd run test:qvac`). Si `localhost` resuelve a una dirección distinta de la de escucha, configura `TP_QVAC_URL` en esa consola con `http://127.0.0.1:4321`. [Configuración de la suite](pruebas/README.md).

### Landing: cualquier dirección, datos de muestra e integraciones

La página pública (`/`) responde «¿Su dirección está en riesgo?»: la persona escribe una dirección o un sitio de Barranquilla (o toca el mapa, o usa su ubicación), el punto queda marcado y se le dice si cae dentro, cerca o fuera de una zona de amenaza, con la opción de recibir alertas para esa cuadra. Prevención ve las inscripciones y el conteo de consultas en el panel **Ciudadanía** de la app.

- **Demo con datos sintéticos.** Las zonas, viviendas y la lluvia son de muestra y la página lo dice arriba y en el pie («Propuesta para la Alcaldía de Barranquilla; no es un sitio oficial»). Todo se calcula en una **fecha exacta**, que se cambia en Configuración → Integraciones o con `FECHA_DEMO`.
- **Integraciones en tiempo real.** En Configuración → Integraciones se encienden, apagan y prueban: búsqueda de lugares (Nominatim), pronóstico de lluvia (Open-Meteo), pronóstico de respaldo (OpenWeather, necesita `OPENWEATHER_API_KEY`) e IDEAM. Las llaves van solo en `.env`. Código en [`server/integraciones/`](server/integraciones/index.js); para sumar otra API se agrega una entrada al registro y su cliente.
- **Calles.** `data/calles/barranquilla.json.gz` es una copia de las vías de OpenStreetMap (ODbL, © OpenStreetMap contributors). Se regenera con `node scripts/calles-osm.mjs`.

Rutas y detalle en [docs/api.md](docs/api.md) («Direcciones y exposición del punto» y «Ciudadanía e integraciones»).

**Flujo de alertas de punta a punta.** Cada 15 minutos AlertMe analiza los datos, calcula las métricas, compara la lluvia con el umbral de cada zona y avisa. En modo prueba el aviso sale solo, por SMS (SendBlue o ZommIA) o WhatsApp, y solo a los números de prueba. En la app están los paneles **Ciclo de alertas**, **Predio por dirección** (la tarjeta de cada predio) y **Plan territorial** (qué puede pasar y qué hacer en cada zona). Ver [docs/flujo-alertas.md](docs/flujo-alertas.md).

**Documentos en PDF.** El plan de cada zona, el plan territorial completo y la ficha para la familia se descargan en PDF con diseño de imprenta (A4, portada, cifras, tablas y plan de acción). Están en «Plan por zona», «Plan territorial» y en la ficha de cada inmueble. El PDF lo arma el Chrome o Edge del equipo, sin ventana y sin salir a internet (`server/documentos`); `PDF_NAVEGADOR` fuerza otro ejecutable. Si el equipo no tiene navegador, el botón abre la impresión con el mismo diseño para «Guardar como PDF». La ficha no lleva nombres, teléfonos ni dirección.

### Variables de entorno

Consulta los valores por defecto en [`.env.example`](.env.example). `npm start` carga `.env` antes de los módulos. Para aplicar el mismo archivo a un script que lee estas variables, invócalo como `node --env-file-if-exists=.env scripts/<archivo>`.

Ejemplos:

```bash
PORT=4323 IA=off node server/index.js                       # bash
$env:IA='off'; $env:PORT='4323'; node server/index.js       # PowerShell
```

### Mapa sin internet (opcional)

Sin internet, el mapa muestra el fondo de calles de Barranquilla desde el propio servidor (`/basemap`). Las teselas no se versionan: están en `.gitignore`. Para generarlas:

```bash
node scripts/basemap-offline.mjs            # último build de Protomaps, zoom hasta 15
node scripts/basemap-offline.mjs 20261209 15 # build y zoom fijos
```

El script descarga del build público de Protomaps solo las teselas de la caja del municipio (`validacion.caja_municipio` en `territorios/barranquilla.json`) y las guarda en `data/basemap/{z}/{x}/{y}.mvt`. Con el build 20261209 son 889 teselas (unos 21,5 MB). En `data/basemap/fuente.json` queda la fuente y la fecha.

Si `data/basemap` no existe, el mapa usa las teselas de OpenStreetMap en línea. Si tampoco hay red, queda un fondo liso y se siguen viendo zonas, cauces e inmuebles.

Los datos son © OpenStreetMap contributors (ODbL), en el esquema de Protomaps. La atribución aparece en el mapa.

### Instalar como app (PC y celular, sin tiendas)

AlertMe es una PWA: se instala desde el navegador y abre en su propia ventana, con ícono, sin barra de direcciones y sin app nativa. Hay dos apps instalables:

| App | Dirección | Para quién |
|---|---|---|
| **AlertMe** | `/` | Ciudadanía: consulta del barrio, alerta y qué hacer |
| **AlertMe GR** | `/app/` | Oficina de Gestión del Riesgo (con login) |

- **PC (Chrome o Edge):** abra la dirección y use el ícono de instalar al final de la barra de direcciones, o el menú del navegador → «Instalar AlertMe…» (en Edge: Aplicaciones → Instalar este sitio como una aplicación).
- **Android (Chrome):** menú ⋮ → «Instalar app» o «Agregar a la pantalla principal».
- **iPhone (Safari):** botón Compartir → «Agregar a inicio».

Requisito del navegador: la instalación y el modo sin conexión solo funcionan en un contexto seguro, es decir, `http://localhost` / `http://127.0.0.1` en el mismo PC o **HTTPS** desde otro equipo. Un celular que entra por `http://<ip-del-pc>:4321` ve la página pero no puede instalarla; para eso el servidor debe ir detrás de HTTPS (ver [arquitectura](docs/arquitectura.md), cookie de sesión y HTTP).

Sin conexión:
- El service worker guarda el shell (HTML, JS, CSS, íconos) y las teselas del fondo de calles local ya vistas. Nunca guarda `/api/*`.
- La consulta ciudadana guarda en el navegador la última respuesta de cada barrio o zona (solo datos públicos agregados). Sin red, la muestra con el aviso «Sin conexión» y la fecha de la copia.
- Los reportes y la inscripción a alertas necesitan conexión.

`npm run test:e2e` incluye `pruebas/e2e/pwa.spec.ts`, que en un Pixel 7 emulado comprueba los manifiestos, los íconos 192/512/maskable, los criterios de instalación de Chrome, la caché del service worker y la consulta sin conexión. Los PNG se regeneran desde `web/public/favicon.svg` con `node scripts/iconos-pwa.mjs`.

### Red local con HTTPS (celulares de la oficina, sin Holesail)

Holesail no sirve en este PC: el Control inteligente de aplicaciones de Windows lo bloquea. Para que los celulares de la oficina entren por la red local e instalen la PWA (que pide HTTPS):

1. **Abrir el servidor a la red, con login obligatorio.** `HOST=0.0.0.0` escucha en todas las interfaces. `DEMO=1` se rechaza fuera de `127.0.0.1` y la cabecera `X-Rol` deja de valer: cada persona entra con su usuario (cree el primero con `node --env-file-if-exists=.env scripts/crear-admin.js`).

   ```powershell
   $env:HOST='0.0.0.0'; $env:COOKIE_SEGURA='1'; npm start
   ```

   `COOKIE_SEGURA=1` marca la cookie de sesión como `Secure`, así que el navegador solo la manda por HTTPS (paso 2). Para entrar por `http://` sin el paso 2, quítela.

2. **HTTPS local con Caddy y un certificado de mkcert.** Ninguno de los dos viene en el repo: instálelos con `winget install FiloSottile.mkcert CaddyServer.Caddy`.

   ```powershell
   mkcert -install                       # CA local en este PC
   mkcert 192.168.1.50                   # su IP de la red local: crea 192.168.1.50.pem y 192.168.1.50-key.pem
   @"
   https://192.168.1.50:8443 {
     tls 192.168.1.50.pem 192.168.1.50-key.pem
     reverse_proxy 127.0.0.1:4321
   }
   "@ | Set-Content -Encoding utf8 Caddyfile
   caddy run --config Caddyfile
   ```

   Caddy pasa el encabezado `Host` sin cambios, así que la comprobación de origen del login y del CSRF funciona sin tocar `CORS_ORIGINS`. Si el servidor queda detrás de Caddy, puede dejar `HOST=127.0.0.1` y exponer solo el puerto 8443.

3. **En cada celular**, instale la CA de mkcert (`mkcert -CAROOT` muestra dónde está `rootCA.pem`; en Android: Ajustes → Seguridad → Cifrado y credenciales → Instalar un certificado → Certificado de CA). Abra `https://192.168.1.50:8443/app/` y use «Instalar app».

Probado el 9 de diciembre de 2026 con `HOST=0.0.0.0`: el servidor responde desde la IP de la red, `/api/inmuebles` devuelve 403 aun con `X-Rol: funcionario` (sin sesión no hay rol), y `DEMO=1` con `HOST=0.0.0.0` no arranca. Caddy y mkcert no están instalados en este PC: el paso 2 queda en «Requiere a Dylan» en [docs/avance-codex.md](docs/avance-codex.md).

### Apps nativas (Windows y Android)

Además de la PWA hay dos apps nativas, descritas en [docs/apps.md](docs/apps.md):

- **Windows (Electron, `apps/escritorio`):** el equipo de Gestión del Riesgo abre AlertMe como programa; la app arranca su propio servidor en `127.0.0.1` con QVAC local. `cd apps/escritorio && npm install && npm run dist` deja `dist/win-unpacked/AlertMe.exe` y el `.zip`; el instalador `.exe` lo compila GitHub Actions.
- **Android (Capacitor, `apps/movil`):** consulta ciudadana conectada al servidor de la Alcaldía, con notificación local cuando el barrio guardado entra en alerta. El APK debug lo compila GitHub Actions (`.github/workflows/android.yml`).

## Roles y privacidad (Ley 1581 de 2012)

El equipo entra con usuario y contraseña en **`/app/login`**: la app `/app` es solo para Prevención y Campo, y sin sesión lleva al ingreso. La ciudadanía no entra a la app: usa la página pública (`/`), SMS, WhatsApp y llamada, sin login. Todo es local (SQLite + scrypt, sin internet). Hay 3 roles de usuario: `admin` (todo lo de prevención + la vista **Usuarios**: crear, cambiar rol, desactivar, resetear clave y auditoría), `prevencion` y `campo`.

**Primer admin** (una vez, en su terminal; la contraseña no se muestra ni se guarda en ningún archivo):

```bash
node scripts/crear-admin.js
```

**Modo demo para el jurado:** `DEMO=1 node server/index.js` permite cambiar entre Prevención y Campo en la barra lateral sin login (cabecera `X-Rol`). Está apagado por defecto y solo arranca en este equipo.

- [Seguridad y roles](docs/seguridad.md): sesiones, CSRF, límite de intentos, contraseña temporal, auditoría y cabeceras.
- [Guía de uso por rol](docs/uso.md): qué hace cada persona en la app, paso a paso.

Los 3 roles de datos son los 3 actores del reto:

| Rol de datos | En la interfaz | Quién es | Qué ve | Qué no ve |
|---|---|---|---|---|
| `funcionario` | Prevención | Equipo que planea zonas, medidas y orden | Todo: inmuebles completos (puntaje, contribuciones, medida), hogares con el teléfono **enmascarado** (`GET /api/hogares`), plan, propagación con viviendas, registro completo de calidad. Simula notificaciones, descarga la alerta CAP y genera la ficha para la familia | — |
| `campo` | Campo | Funcionario que programa y registra visitas | Datos físicos del inmueble (material, estado, pendiente, muro, distancias al cauce y a la vegetación, año, visita, nivel, puntaje, medida y motivo) y **solo conteos** de personas (`num_personas`, `num_vulnerables`). Visitas pendientes y registro de visitas. Registro de calidad sin la tabla de hogares | Hogares, SISBÉN, tenencia, teléfonos, desglose por hogar, explicación del puntaje (IA) |
| `publico` | Página pública, SMS, WhatsApp y llamada (no entra a `/app`) | Familias | Agregados por zona o barrio: nivel de riesgo del barrio, alertas de lluvia, plan e indicadores en lenguaje simple, qué hacer antes y durante | Cualquier dato por inmueble u hogar (403) |

- Las visitas que registra el funcionario de campo quedan en `data/visitas/visitas.json` como **pendientes de revisión por el equipo de prevención**: no recalculan el modelo.
- Las conversaciones del chat se guardan en el servidor, cada una con sus paneles abiertos. El chat tiene comandos con «/» (`/zona`, `/inmueble`, `/plan`, `/indicadores`, `/lluvia`, `/mapa`, `/propagacion`, `/ficha`, `/alerta-cap`, `/visitas`, `/reviso`, `/calidad`, `/barrio`).
- Los avisos a hogares solo van a hogares con `acepta_notificaciones = True`. En modo real siempre pasan por un borrador y una aprobación humana; en modo prueba solo salen a los números de prueba (`NOTIF_NUMEROS_PRUEBA`). Un canal sin sus llaves muestra «Falta configurar» y no envía nada.

Detalle de las rutas: `docs/api.md`.

## Estructura del repositorio

```
contrato/CONTRATO.md      forma de los datos y de la API (base común del equipo)
data/sample/              datos sintéticos del reto (solo lectura)
data/derivados/           salidas de scripts/modelo.js. Los entregables (resultados_riesgo.csv, plan_por_zona.csv, indicadores.json, registro_calidad.csv) van en el repositorio; el resto está ignorado
docs/                     modelo, API, arquitectura, seguridad, uso por rol, integración y pitch
scripts/                  modelo.js, verificar-contrato.js, generar-mocks.js
server/
  datos/                  limpieza, modelo de riesgo, plan, capa oficial y propagación
  api/                    rutas REST, privacidad, alertas y exportación CAP 1.2
  auth/                   usuarios, sesiones, CSRF y auditoría (SQLite)
  agente/                 flujos del agente (disparador, pasos, aprobación y envío)
  ia/                     QVAC: Fabric y LLM local, embeddings, RAG, herramientas y caché de respuestas
  index.js                servidor HTTP (API + interfaz compilada)
territorios/              configuración por municipio (DIVIPOLA, archivos, supuestos, capas abiertas)
web/                      interfaz (Vite + React + TypeScript + Tailwind + MapLibre)
```

## Entregables del reto

| # | Entregable | Dónde está |
|---|---|---|
| 1 | Código y documentación del modelo (variables, pesos, niveles, tratamiento de datos) | Este README y `docs/modelo.md` |
| 2 | Resultados de riesgo por inmueble (`id_inmueble, puntaje, nivel, posicion`) | `data/derivados/resultados_riesgo.csv` (lo genera `node scripts/modelo.js`) |
| 3 | Plan por zona (medida, cobertura, orden, regla y meta) | `data/derivados/plan_por_zona.csv` (lo genera `node scripts/modelo.js`) |
| 4 | Documento de integración con los sistemas institucionales | `docs/integracion.md` |
| 5 | Pitch | `docs/pitch.md`, láminas en `docs/deck/index.html` y `docs/auditoria/slides-alertme.pdf` |
| — | Metodología para auditoría (PDF carta) | `docs/auditoria/metodologia-alertme.pdf` |

## Licencia

El código es software libre bajo la [licencia MIT](LICENSE). Los datos de `data/sample/` son **datos sintéticos del reto**, entregados por los mentores con fines académicos, y no quedan cubiertos por esa licencia. Las calles son © colaboradores de OpenStreetMap (ODbL) y las capas abiertas citadas en `territorios/barranquilla.json` conservan la licencia de su fuente. Los modelos de QVAC no van en el repositorio y conservan la suya.
