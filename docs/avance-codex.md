# Avance del desarrollo (pendientes del 9 de diciembre de 2026)

Registro de las 10 tareas de `alertme-pendientes-para-codex.md`: estado, commit, cómo se probó y qué quedó pendiente.

| # | Tarea | Estado | Commit en `main` | Cómo se probó | Pendiente |
|---|---|---|---|---|---|
| 1 | Ajustes del agente: motor, bandeja y aprobación humana | Terminada | ver merge «ajustes del agente» | `npm test` (159 pruebas), build web, servidor real con `DEMO=1` en `127.0.0.1:4401`: 403 para Campo y Ciudadanía, `/api/agente/conexiones` dice qué falta, vista previa sin envío, ejecución de «Priorización de visitas» publicada en la app | El clima llega con la tarea 2 y la mensajería con la tarea 3 |
| 2 | Clima real en main (CAP, estado público, /lluvia, umbral del agente) | Terminada | `33b115c` | `npm test` (167), build web, servidor real en `127.0.0.1:4402` contra Open-Meteo: `/api/publico/estado` con `fuente: open-meteo` en 1,0 s, CAP con `<status>Actual</status>`, chat `/lluvia` con fuente y hora, `/api/agente/conexiones` con clima listo (14 zonas) | — |
| 3 | Mensajería real: SMS por ZommIA con aprobación humana | Terminada (falta la llave) | `8b2d6b0` | `npm test` (184), build web, servidor real en `127.0.0.1:4403`: el borrador responde `503 MENSAJERIA_SIN_CONFIGURAR` con `ZOMMIA_API_KEY` y `NOTIF_NUMEROS_PRUEBA`, Campo recibe 403, la inscripción ciudadana guarda el número y no lo devuelve, Servicios muestra «Prueba · ZommIA · falta configurar». Pruebas con `fetch` simulado: texto desde la plantilla del agente, inscritos en modo real, 429 de ZommIA | Prueba de envío real cuando Dylan ponga la llave y su número |
| 4 | Fotos con análisis local (visita, chat y reporte ciudadano) | Terminada | `19c3d10` | `npm test` (191), build web, VisionPsy Nano real en este CPU: grieta detectada con confianza 0,8 en 22 a 25 s; en imágenes sin indicios no inventa hallazgos. Servidor real en `127.0.0.1:4404`: reporte público con foto (201, la respuesta no trae la foto ni la ubicación; el público recibe 403 en `/api/fotos/:id`), imagen servida sin EXIF, análisis listo en 51 s, chat de Campo con la foto (43 s) y visita con `fotoId`. Con `IA=off`, `sin_modelo` | La descripción del modelo sale en inglés (en español inventa frases); la UI lo dice |
| 5 | Apps nativas: Windows (Electron) y Android (Capacitor) | Terminada (instalador y APK esperan a GitHub Actions) | `6ef4ee1` | `npm test` (196 en la rama), build web. `npm run dist` real: `apps/escritorio/dist/win-unpacked/AlertMe.exe` y `AlertMe-0.1.0-win-x64.zip` (193 MB). La prueba abre la app empaquetada, la ventana pide `/api/estado` y responde con las 14 zonas desde `127.0.0.1:<puerto libre>`. El instalador NSIS no sale en este PC: el Control inteligente de aplicaciones bloquea el .exe sin firma (`spawn UNKNOWN`). Android: `npx cap add android` hecho, pantalla «Conectar con el servidor» revisada en el navegador a 375 px (rechaza HTTP). `.github/workflows/android.yml` y `escritorio.yml` listos | Los dos flujos de Actions terminan en `startup_failure` sin arrancar ningún trabajo (ver «Requiere a Dylan») |
| 6 | Datos abiertos de datos.gov.co por DIVIPOLA | Terminada | `59b2e8b` | `npm test` y build web. Consultas reales al portal el 2026-12-09: las 6 fuentes «en uso» para 08001 (Sisbén IV agregado A 14,1 % / B 36,7 %, 439.319 viviendas 2026, 240.304 de 5 a 16 años, 2 emergencias UNGRD 2025, lluvia y 24 de 68 estaciones IDEAM); primera consulta 5,4 s, luego caché en 2 ms. Servidor real: `GET /api/datos-abiertos` 200 para Prevención, 403 para Campo; el chat responde «¿Qué dicen los datos abiertos del municipio?» con entidad, conjunto y fecha; Indicadores y Configuración revisados en el navegador a 1440 px | Sisbén nominal y catastro por predio requieren convenio. `SOCRATA_APP_TOKEN` opcional (sin él el portal limita por IP) |
| 7 | Chat al centro: paneles sobre el mapa, historial en el servidor y capas | Terminada | `73c83cd` | `npm test` (207/208, 1 omitida) y build web. E2E completo a 1440 y 800 px: 126 pasan, 4 omitidas (se corrigieron 11 fallas: títulos repetidos entre resoluciones, CAP con lluvia real que puede venir sin `<info>`, inscripción real de la tarea 3, carreras de teclado y del divisor). Navegador a 1440 y 375 px con el servidor real: capa Clima con las 14 zonas de Open-Meteo y su leyenda; «¿Dónde va a llover fuerte?» y `/clima` encienden la capa; dos reportes ciudadanos reales (`POST /api/publico/reportes`) aparecen como puntos y al tocar el de Puerto Nuevo se abre «Plan por zona · ZI-06»; historial guardado, renombrar, fijar, buscar y borrar; Ctrl+K y Esc; hoja inferior en el celular | Puntos de lluvia sobre el umbral: hoy ninguna zona supera su umbral, así que solo se vio el de reportes |
| 8 | Herramientas del agente en el chat (Fabric con `tools` y Qwen local con JSON validado) | Terminada | `fa4e11a` | `npm test` (216/217, 1 omitida) y build web. Servidor real con Fabric del evento: «Abre el plan de ZI-06» → `abrir_panel` en 1,8 s y el navegador abre el panel «Plan por zona · ZI-06»; «Llévame al panel de alerta por lluvia» 1,0 s; «Prepara un borrador de aviso por SMS para ZI-01» → `preparar_aviso` en 1,0 s (borrador, no se envía). Con Qwen3 1.7B local: 5 de 6 aciertos en 4 a 8 s; el fallo (un `id_zona` inválido) ahora cae en reglas fijas. Una pregunta con `INM-` nunca sale a Fabric | — |
| 9 | Brechas del puntaje de Tether | Terminada | `892da85`, `5ec57d6` | `npm test` (217/218, 1 omitida) y build web. **demo.md:** Plan B «Fabric del evento» y Plan C «respuestas QVAC en caché»; el C probado de verdad: con `IA=off`, `POST /api/ia/explicar` de INM-00352 devuelve `"origen":"cache"` con el texto de Qwen3 1.7B, y un inmueble sin caché devuelve la plantilla. **arquitectura.md:** latencia honesta (25,8 s de media del chat local frente a 1,8 s de Fabric) más una medición nueva con QVAC local: primer texto a 2,7 s y respuesta completa de 10,8 a 17,7 s, en streaming; `IA_PRECALENTAR=1` probado (registro «precalentadas 1 zonas y 1 inmuebles», caché de 3 a 6). **README:** receta de red local con `HOST=0.0.0.0`, login, Caddy + mkcert y `COOKIE_SEGURA=1`; probado que el servidor responde desde la IP de la red, que `X-Rol` no vale sin sesión (403) y que `DEMO=1` no arranca con `HOST=0.0.0.0`. **sin-nube:** prueba nueva que falla si algo importa `@ai-sdk/gateway` (comprobado con un archivo de prueba en `server/`). Comentario en `catalogo.js` (Hugging Face solo para descargar pesos). Commit 82682c0 integrado (tarjeta de vulnerables con `@container`) | Caddy y mkcert no están instalados en este PC (ver «Requiere a Dylan») |
| 10 | Cierre: E2E completo, trazabilidad, issues y revisión en navegador | Terminada | `5d39ce9` | Suite completa de Playwright: API 102/102, E2E a 1440 y 800 px 121 pasan + 4 omitidas (más 16/16 repetidas de divisor y redimensionado), QVAC real 5/5 contra el servidor en :4321 (en la primera corrida «Detener» falló una vez mientras el modelo cargaba; en las dos siguientes pasó). Las pruebas de API usaban `/api/notificaciones/simular`, que la tarea 3 quitó: ahora prueban el flujo real (borrador solo para Prevención, 503 «Falta configurar» sin llave, aprobar exige sesión). Navegador: landing, login y app a 1440 y 375 px en claro y oscuro, sin scroll horizontal. Respaldo sin API revisado (`web/src/lib/api.ts`): es una copia de los datos reales del modelo, con el aviso «API sin conexión: datos de respaldo»; las alertas de respaldo ahora dicen «Histórico del reto». Trazabilidad: Q-08, Q-12 y Q-22 a Cumple | Q-18 (proxy HTTPS) y Q-09 (repo público) dependen de Dylan |

## Resumen final (9 de diciembre de 2026)

Las 10 tareas están en `main` y subidas a GitHub. `npm test`: 217 de 218 pasan (1 omitida). Playwright: API 102/102, E2E 121 + 4 omitidas, QVAC real 5/5.

**Cómo abrir la app**

```powershell
npm start                     # con .env; IA local con QVAC
$env:DEMO='1'; npm start      # para probar sin login (solo en este equipo)
```

- App interna: http://localhost:4321/app/ (con `DEMO=1`, el rol se cambia en el pie; sin él, se entra por http://localhost:4321/app/login).
- Página ciudadana: http://localhost:4321/
- App de Windows: `C:\Users\dylan\repos\tp-codex\nativas\apps\escritorio\dist\win-unpacked\AlertMe.exe` (y `AlertMe-0.1.0-win-x64.zip` en la misma carpeta `dist`). Arranca su propio servidor en `127.0.0.1` con QVAC local.
- APK de Android: todavía no existe. `.github/workflows/android.yml` está listo, pero GitHub Actions termina en `startup_failure` sin arrancar (ver «Requiere a Dylan»).

**Qué funciona y cómo probarlo**

| Función | Cómo verlo |
|---|---|
| Chat al centro con paneles sobre el mapa | Escriba «Abre el plan de ZI-06», use «/» o Ctrl+K; Esc cierra; en el celular sale como hoja inferior |
| Historial de conversaciones en el servidor | Barra lateral: buscar, renombrar, fijar y borrar con confirmación |
| Capas del mapa | Riesgo, Clima (lluvia pronosticada de Open-Meteo) y Puntos de alerta (lluvia sobre el umbral y reportes ciudadanos; al tocarlos abren su panel). «¿Dónde va a llover fuerte?» enciende la capa de clima |
| Herramientas del asistente | Con Fabric decide en 1 a 2 s y con Qwen local en 4 a 8 s: abre paneles y prepara borradores de aviso. Nunca envía nada |
| Clima real y alerta CAP 1.2 | «/lluvia», Alerta por lluvia y «Descargar alerta CAP» |
| Avisos por SMS con aprobación humana | Bandeja de avisos: borrador y aprobación con sesión de Prevención. Sin la llave de ZommIA dice «Falta configurar ZommIA» |
| Fotos con visión local | Visita de campo, chat (clip) y reporte ciudadano: VisionPsy Nano en este equipo, de 22 a 25 s por foto |
| Datos abiertos | Indicadores → «Contexto municipal» y Configuración: 6 fuentes de datos.gov.co con entidad y fecha |
| Sin nube | `node --test test/sin-nube.test.js`: proveedores de IA, hosts y `@ai-sdk/gateway` |
| Plan B y Plan C de la demo | `docs/demo.md`: Fabric del evento; respuestas QVAC en caché con `IA_PRECALENTAR` |

## Requiere a Dylan

- **Llave de ZommIA (SMS):** `ZOMMIA_API_KEY` y `ZOMMIA_API_URL=https://sales.ikoodi.com/api/ext/v1` en el `.env`.
- **Número de prueba:** `NOTIF_MODO=prueba` y `NOTIF_NUMEROS_PRUEBA=+57…` en el `.env`.
- **Teléfonos del equipo para el agente (opcional):** `AGENTE_TELEFONOS_PREVENCION` y `AGENTE_TELEFONOS_CAMPO` (E.164, separados por coma).
- ~~**Primer admin**~~ Hecho el 9-dic-2026: usuario `dylan` en `data/auth/auth.db`, con la contraseña temporal en un archivo local fuera del repo (`AlertMe-admin-inicial.txt` en la carpeta de usuario). Al entrar en `/app/login` (sin `DEMO=1`) pide cambiarla; después se borra ese archivo. La aprobación de avisos exige iniciar sesión con una cuenta de Prevención.
- **GitHub Actions no arranca en el repo privado:** los flujos `android.yml` y `escritorio.yml` terminan en `startup_failure` con 0 trabajos (runs 48413641391 y 48415042191). Suele ser un límite de gasto o un problema de facturación de Actions en la cuenta: revisar Settings → Billing and plans. Al hacer público el repo, Actions es gratis.
- **Firma de código para Windows (opcional):** el instalador sin firma no abre en un Windows con el Control inteligente de aplicaciones activo (como este PC). Mientras tanto, la app se usa desde `apps/escritorio/dist/win-unpacked/AlertMe.exe` o el `.zip`.
- **Token de Socrata (opcional):** `SOCRATA_APP_TOKEN` en el `.env` (se pide gratis en datos.gov.co con una cuenta). Sin él funciona, pero el portal limita las consultas por IP.
- **HTTPS en la red local (opcional):** instalar Caddy y mkcert (`winget install FiloSottile.mkcert CaddyServer.Caddy`) y seguir la receta del README («Red local con HTTPS»). Revisar antes que el Control inteligente de aplicaciones no los bloquee.
- **Repo público** antes de entregar (el desafío QVAC exige repo abierto).
