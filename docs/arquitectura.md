# Arquitectura

Por defecto, AlertMe corre en el PC de la Oficina de Gestión del Riesgo. Node sirve la landing ciudadana, la app interna, la API y el fondo del mapa. Para la inferencia local, `@qvac/sdk` se comunica por IPC con un worker en un proceso aparte que usa la CPU y los modelos guardados en `~/.qvac/models`. El texto lo genera QVAC Fabric del evento (`QVAC_PROVEEDOR=fabric`, la API que entregó QVAC), con el modelo local cargado igual: responde lo que no puede salir del equipo y toma el relevo si Fabric falla (`IA_RESPALDO_LOCAL=off` lo omite). [Carga de modelos y manejo del worker](../server/ia/qvac.js).

## Diagrama: ruta de datos e inferencia

```mermaid
flowchart LR
  subgraph Navegador["Navegador (PC, tablet o celular en la red local)"]
    L["Landing ciudadana /<br/>consulta por barrio · alertas"]
    A["App interna /app<br/>Asistente · Mapa · Plan · Lluvia · Configuración"]
    SW["Service worker (PWA)<br/>shell offline, nunca cachea /api"]
  end

  subgraph Equipo["PC de la Alcaldía"]
    subgraph Node["Proceso Node · server/index.js"]
    HTTP["HTTP · HOST=127.0.0.1 por defecto · PORT=4321<br/>Loopback: DEMO permitido · LAN: login interno"]
    AUTH["Auth local<br/>scrypt · cookie httpOnly · roles"]
    API["API /api<br/>rol: funcionario · campo · publico"]
    PRIV["Filtros de privacidad<br/>publico: solo agregados, sin INM-/HOG-/coordenadas"]
    MOD["Modelo de riesgo<br/>R = A × V × E (Ley 1523)"]
    KB["Base de conocimiento<br/>data/kb · conversores PDF/DOCX/XLSX/PPTX/HTML · OCR"]
    RUTA{"Proveedor de texto"}
    FILTRO{"aptaFabric: tarea y texto"}
    PLANTILLA["Plantilla local"]
    SDK["Cliente @qvac/sdk"]
    NOTIF["Notificaciones simuladas<br/>proveedor ZommIA / simulado"]
    BM["/basemap<br/>teselas Protomaps (OSM) locales"]
    end
    WORKER["Worker QVAC · proceso aparte, CPU<br/>LLM local · embeddings · voz · OCR · reranking"]
  end

  subgraph Disco["Disco local"]
    D1["data/sample · data/derivados<br/>(datos sintéticos del reto)"]
    D2["data/kb · data/auth<br/>(fuera de git: auth)"]
    D3["~/.qvac/models"]
    D4["data/basemap<br/>(fuera de git)"]
  end

  FABRIC["QVAC Fabric del evento"]
  OSM["Teselas en línea de OpenStreetMap"]

  L -->|HTTP| HTTP
  A -->|HTTP · SSE para el chat| HTTP
  A --- SW
  HTTP --> API
  HTTP -->|teselas| BM
  Navegador -.->|si falta el fondo local| OSM
  API --> AUTH
  API --> PRIV --> MOD
  API --> KB
  API -->|generación de texto| RUTA
  RUTA -->|local| SDK
  RUTA -->|fabric| FILTRO
  FILTRO -->|tarea y texto admitidos · HTTPS SSE| FABRIC
  FILTRO -->|con datos de vivienda u hogar| SDK
  RUTA -->|sin modelo local| PLANTILLA
  API -->|voz| SDK
  KB -->|embeddings, OCR y reranking| SDK
  SDK <-->|IPC| WORKER
  API --> NOTIF
  MOD --- D1
  KB --- D2
  AUTH --- D2
  WORKER --- D3
  BM --- D4
```

En modo local, el chat, el plan, las alertas y la consulta ciudadana funcionan sin internet con el servidor accesible y los modelos preparados. El navegador pide el fondo de calles a `/basemap/{z}/{x}/{y}.mvt` si encuentra el índice local `data/basemap/fuente.json`. Si falta el fondo local, el navegador puede solicitar teselas a OpenStreetMap. Sin ninguna de esas fuentes, quedan visibles las capas de AlertMe sobre un fondo liso. El service worker conserva la interfaz y excluye `/api/*`.

Con Fabric, salen por HTTPS el mensaje de sistema y el texto de usuario de la tarea admitida. Pueden incluir la pregunta y el contexto recuperado por RAG. El modo está previsto para preguntas y resúmenes sin datos de viviendas ni hogares. `aptaFabric` limita el envío a `plan-zona`, `chat-zonas`, `chat-indicadores`, `chat-propagacion` y `preguntar`, y revisa ambos textos para bloquear patrones de identificadores `INM-` seguidos de un dígito, `id_hogar`, las palabras teléfono, dirección y cédula, direcciones con nomenclatura colombiana («Calle 52 # 28-26») y números de celular o fijo de Colombia. Eso cubre también lo que escribe la ciudadanía por SMS o WhatsApp al agente ciudadano. Las fichas, las explicaciones de inmuebles y lo que el filtro bloquee se responden con el modelo local de este equipo (o con la plantilla si no está cargado). Si Fabric falla antes de mostrar texto (sin red, llave inválida o caída), la misma pregunta la responde el modelo local, y lo mismo pasa con la decisión de herramientas; queda en el registro como «Fabric no respondió (…); responde el modelo local». Probado el 9-dic-2026 con una llave inválida: HTTP 401 de Fabric, respuesta del chat con Qwen3 1.7B en 35 s y `abrir_panel` decidido en local en 8,7 s. Cada respuesta guarda el proveedor y el modelo efectivos, y ambos entran en la clave de caché. El texto libre puede contener datos identificables que el filtro por patrones no detecta. [Filtro y petición HTTPS](../server/ia/fabric.js).

La prueba [`sin-nube`](../test/sin-nube.test.js) comprueba reglas de dependencias, destinos y tareas. El paquete `ai@7.1.3` (solo el stream de mensajes del chat y sus tipos) trae como dependencia `@ai-sdk/gateway`, el cliente del AI Gateway de Vercel. Está instalado pero inerte: ningún archivo lo importa ni llama a `gateway()` o `createGateway()`, y `sin-nube` falla si alguno de `server/`, `web/src`, `scripts/` o `apps/` lo hace. Las mediciones de IA de esta página corresponden al modo local. Fabric del evento, medido el 9-dic-2026 con una pregunta sin datos de hogares: HTTPS con certificado válido, primer token a 1,44 s y respuesta completa en 1,8 s; el servidor reporta el modelo `qwen4-mtp`. Un intento anterior devolvió HTTP 503.

## Piezas

| Pieza | Dónde | Qué hace |
|---|---|---|
| Servidor | `server/index.js` | HTTP en `127.0.0.1:4321` por defecto. `/api/*` → API; `/basemap/*` → teselas locales; `/app/*` → app interna; el resto → landing. `/login` redirige a `/app/login`. Con `APP_HOST` (subdominio de la app), `/app/*`, `/login` y `/api/auth/*` solo responden en ese host y dan 404 en la web pública; la raíz del subdominio lleva a `/app/`. |
| Auth | `server/auth/` | Usuarios locales (scrypt), sesión en cookie httpOnly, CSRF, roles admin · prevención · campo. Ciudadanía no necesita login. `DEMO=1` permite elegir rol con `X-Rol` para el jurado. |
| Permisos y privacidad | `server/api/permisos.js`, `privacidad.js`, `publico.js` | El rol `publico` solo recibe agregados por barrio o zona: nunca ids de inmueble u hogar, coordenadas, teléfonos ni puntajes. |
| Modelo de riesgo | `scripts/modelo.js`, `server/datos/` | Limpieza trazable, riesgo 0–100 por inmueble, plan por zona con costeo y propagación. |
| IA local | `server/ia/` | QVAC: Qwen3 1.7B Q4 para redactar y responder, GTE-Large para búsqueda semántica sobre el corpus y la base de conocimiento. Carga en segundo plano; mientras tanto responde con plantillas armadas con los mismos datos. |
| Datos abiertos como contexto | `server/datos_abiertos/barranquilla.js` | Cruza en este equipo las capas reales de Barranquilla (arroyos, barrios y sectores del POT, planes comunitarios, suelo de protección, ciénagas) con cada zona o punto y entrega un texto recortado para el prompt. Ver [datos-abiertos-barranquilla.md](datos-abiertos-barranquilla.md#cómo-los-usa-la-ia). |
| Base de conocimiento | `server/kb/`, `server/api/kb.js` | Documentos editables por Prevención (normas, guías, protocolos). Se indexan con QVAC y el chat los cita como fuente. |
| Chat | `server/api/chat.js` | Streaming hacia `useChat`. El paquete `ai` solo se usa para el formato del stream de la interfaz; no llama a ningún modelo remoto. |
| Notificaciones | `server/notificaciones/` | Simulación por canal (WhatsApp, SMS, llamada, Telegram, app) solo a hogares con consentimiento. No envía nada real. |
| Mapa | `web/src/components/Mapa.tsx`, `scripts/basemap-offline.mjs` | MapLibre con teselas vectoriales locales de Protomaps (© OpenStreetMap, ODbL). Si faltan, usa OSM en línea; si tampoco hay red, queda un fondo liso. |
| Interfaz | `web/` | Vite + React. Dos entradas: `index.html` (landing) y `app/index.html` (app). PWA con service worker. |

### Direcciones e integraciones

- `server/geo/calles.js`: índice local de 1.364 vías de OpenStreetMap; ubica una dirección con nomenclatura en el cruce de la vía, sin red.
- `server/geo/punto.js`: exposición de un punto frente a las zonas (dentro, cerca a 250 m o menos, fuera) y distancia al cauce.
- `server/geo/nominatim.js`: búsqueda de sitios por nombre, una consulta por segundo, con caché; se puede apagar.
- `server/integraciones/index.js`: registro de APIs externas con su estado, sus variables de `.env` y el interruptor guardado en `data/integraciones/config.json`. El clima en tiempo real arranca apagado: la demo usa los datos de muestra en una fecha exacta (`server/clima/openmeteo.js`, `climaMuestra`).
- `server/api/ciudadania.js`: inscripciones y conteo anónimo de consultas para el panel de Ciudadanía.


## IA local medida en este equipo (CPU, Ryzen 7, 13,7 GB de RAM)

Medido el 9-dic-2026 con los modelos reales de QVAC, sin GPU:

| Función | Modelo | Resultado |
|---|---|---|
| Texto a voz | Supertonic 2 Q8_0 | 9,8 s de audio generados en 0,57 s |
| Voz a texto | Whisper tiny español Q8_0 | ese audio transcrito en 1,7 s, con un error de una palabra |
| OCR | docTR | imagen de 4 líneas leída sin errores en 1,9 s |
| Búsqueda en la base de conocimiento (13 preguntas, 309 fragmentos) | GTE-Large | top-1 12/13 (92 %) |
| ídem con reranking | GTE-Large + BGE reranker v2 m3 | top-1 13/13 (100 %), +1,8 s por pregunta |

**OCR: docTR frente a EasyOCR latino** (muestras sintéticas de Validación: foto tipo celular de 21 palabras y PDF escaneado de 3 páginas con 103 palabras; tiempo con el modelo ya cargado):

| Motor | Foto: palabras · tildes · tiempo | PDF 3 páginas: palabras · tildes · tiempo por página |
|---|---|---|
| docTR (por defecto) | 20/21 · 0/1 · 2,6 s | 97/103 · 2/8 · 2,4 s |
| EasyOCR latino (`IA_OCR_MODELO=easyocr`) | 21/21 · 1/1 · 45 s | 103/103 · 8/8 · 94 s |

EasyOCR conserva todas las tildes, pero es entre 17 y 39 veces más lento en este CPU y en la foto desordena las palabras de algunas líneas. Por eso docTR sigue por defecto, con el aviso «puede perder tildes», y EasyOCR queda como opción experimental de precisión.

**Visión: VisionPsy Nano 460M (Q4_K_M + mmproj Q8), local con `@qvac/sdk`** (medido el 9 de diciembre de 2026 en este CPU, sin GPU, con imágenes generadas en el equipo: muro de ladrillo con grieta, calle inundada dibujada y cauce con puntos de colores):

| Enfoque | Resultado | Tiempo por foto |
|---|---|---|
| Un solo pedido con esquema JSON y enunciado largo en español | Repite el enunciado («solo JSON en español») y marca casi todos los tipos con confianza 0: inservible | 15 a 23 s |
| Una pregunta corta en inglés: «Describe this photo in one sentence.» | Describe bien la grieta («A black, jagged crack runs vertically down the center of a brick wall»); los dibujos planos los llama «stylized illustration» o «abstract image» | 11 a 12 s |
| **Usado:** descripción en inglés + «Is there a crack, flooding, garbage in a stream, erosion or smoke…? Answer with the words that apply.» y reglas fijas | Grieta detectada en ambas respuestas (confianza 0,8, se recomienda visita). En las imágenes sin indicios responde «No» y no se inventan hallazgos | 22 a 25 s aislado; 43 a 51 s en el servidor mientras carga el resto de la IA |

`server/ia/vision.js` hace las dos preguntas y `interpretarRespuestas` pasa las respuestas a hallazgos con expresiones regulares fijas. La confianza no la da el modelo: es 0,8 si las dos respuestas coinciden, 0,5 si solo la respuesta directa lo nombra y 0,4 si solo la descripción. La descripción se muestra entre comillas como «Descripción del modelo local (en inglés)», porque en español el modelo inventa frases. Todo análisis queda «requiere verificación humana» y el equipo lo confirma o corrige en la ficha de la foto. Sin el modelo, la foto queda guardada con `analisis.estado = "sin_modelo"` y la interfaz dice: «Falta descargar el modelo de visión: `node scripts/modelos-qvac.js --descargar visionpsy_nano`».


`node scripts/medir-rerank.js` repite la medición de búsqueda. El reranking queda en `IA_RERANK=auto`: se usa si el modelo está en disco. Whisper small, Chatterbox y Qwen3 4B figuran como sin probar. La suite con QVAC real comprueba el estado y la generación local mediante la API y el chat. [Prerrequisitos de `npm run test:qvac`](../pruebas/README.md).

### Latencia del texto: modelo local frente a Fabric

El modelo local es lento en este CPU, y conviene decirlo. Qwen3 1.7B en CPU tardó **25,8 s de media** por respuesta del chat en la medición anterior (con la búsqueda en la base de conocimiento). Fabric del evento tarda **1,8 s** (primer token a 1,44 s).

Medición del 9 de diciembre de 2026 de la explicación de un inmueble (`POST /api/ia/explicar` con `regenerar: true`, sin caché):

| Inmueble | Primer texto | Respuesta completa |
|---|---|---|
| INM-00352 | 2,7 s | 10,8 s |
| INM-00010 | 2,8 s | 17,7 s |
| INM-00100 | 2,7 s | 12,4 s |

Cómo se compensa:

- **Streaming desde el primer token.** `transmitir` (`server/ia/respuestas.js`) pasa cada token de `qvac.generar` al NDJSON de `/api/ia/*` y al stream del chat. El primer texto aparece a unos 2,7 s, aunque la respuesta completa tarde de 10 a 26 s.
- **La tarjeta y el mapa no esperan al modelo.** Llegan en milisegundos; la IA solo redacta.
- **`IA_PRECALENTAR=n`** genera al arrancar, con QVAC, las explicaciones y fichas de los `n` inmuebles más urgentes y los planes de las `n` zonas, y las guarda en la caché (`data/derivados/respuestas_ia.json`). Probado con `IA_PRECALENTAR=1`: el registro dice «precalentadas 1 zonas y 1 inmuebles» y la caché pasa de 3 a 6 respuestas. Con `IA=off` esas preguntas siguen saliendo de la caché (`"origen":"cache"`, modelo Qwen3 1.7B), no de la plantilla. Es el Plan C de [demo.md](demo.md).
- **Con Fabric del evento** (Plan B) la respuesta completa baja a 1 o 2 s. Las preguntas con datos de un hogar siguen siendo locales.

### Herramientas en el chat (`server/ia/agente-chat.js`)

El chat manda las acciones explícitas («abre el plan de ZI-06», «llévame al panel de alerta por lluvia», «prepara un borrador de aviso por SMS para ZI-01») a las herramientas de `server/ia/herramientas.js`, antes que a las respuestas por intención. Una pregunta general que nombra una zona, el clima o un aviso también pasa por la decisión; el resto sigue como antes.

- **QVAC Fabric del evento** (si es el proveedor elegido): `tools` nativas con `tool_choice: auto` y sin streaming. La llamada se valida con el esquema y el rol. Una pregunta con un código de inmueble o datos de un hogar nunca sale a Fabric.
- **Modelo local (Qwen3 1.7B en CPU):** `decidirLocal` pide una línea JSON y la valida con el mismo esquema; si no sirve, reintenta una vez.
- **Sin modelo, o sin una llamada válida, ante una acción explícita:** reglas fijas que abren el panel nombrado o preparan el borrador solo si la zona y el canal están escritos. Nunca adivinan.
- `abrir_panel` devuelve una acción (`data-accion` `{ tipo: 'abrir_panel', panel, id_zona? }`) que la interfaz ejecuta. `preparar_aviso` solo crea un borrador con `requiere_aprobacion: true`: ninguna herramienta envía mensajes.
- El tope de la decisión es de 15 s (`AGENTE_CHAT_MS`). Si se pasa, el chat sigue sin herramienta.
- **Comandos y frases que no esperan al modelo:** `/pdf [zona]`, `/direccion …`, `/barrio …`, «descarga el PDF del plan de ZD-01», «¿cómo está la calle 60 # 28-12?», «datos del barrio Rebolo» y «abre la ficha de INM-00291» van directo a `descargar_plan_pdf`, `consultar_direccion`, `consultar_barrio` o `abrir_inmueble` por reglas (`decidirPorReglas`), sin pasar por Fabric ni por el modelo local. Son búsquedas exactas y una dirección o un `INM-` no deben salir del equipo.
- **Análisis con IA:** en `/barrio` para Prevención, la tarea `analisisBarrio` (en la lista de `aptaFabric`: solo cifras agregadas y geografía pública) arma el contexto con el POT real, las cifras por barrio y la proyección del plan de prevención de cada zona (`proyeccionZona`, `server/datos/territorial.js`). El plan por zona (`planZona`) también lleva ahora esa proyección: prioridad, probabilidad del evento, personas afectadas por año, viviendas sin visita técnica y horas sobre el umbral.
- **Escenarios y rol:** `/proyeccion` (qué pasa si se aplica el plan), `/presupuesto` (qué alcanza un monto, con 3 criterios) y, para Campo, `/plan` o `/ruta` (jornadas según la capacidad diaria, en rutas cortas). Se calculan con los niveles y costos de cada inmueble en `server/datos/escenarios.js`; con todo el dinero reproducen la meta del plan (110 → 5 críticos). Detalle en [escenarios.md](escenarios.md).
- La web ejecuta las acciones nuevas: `documento` descarga el PDF de `/api/documentos`, `punto` pone un pin en el mapa, `inmueble` con `abrir` abre el detalle y `abrir_panel` con `direccion` abre «Predio por dirección» ya buscando. Detalle en [chat.md](chat.md#comandos) y [herramientas.md](herramientas.md).

Medido el 9 de diciembre de 2026 con el servidor real (`/api/chat`, rol Prevención):

| Pregunta | Fabric del evento | Qwen3 1.7B local (CPU) |
|---|---|---|
| «Abre el plan de ZI-06» | `abrir_panel {plan, ZI-06}` en 1,8 s | `abrir_panel {plan, ZI-06}` en 4,0 s |
| «Llévame al panel de alerta por lluvia» / «de indicadores» | `abrir_panel {lluvia}` en 1,0 s | `abrir_panel {indicadores}` en 8,3 s; con «alerta por lluvia» dio un `id_zona` inválido y respondió la búsqueda normal (desde entonces caen las reglas fijas) |
| «Prepara un borrador de aviso por SMS para ZI-01» | `preparar_aviso {ZI-01, sms}` en 1,0 s | `preparar_aviso {ZI-01, sms}` en 4,5 s |
| Pregunta con `INM-00352` | No sale a Fabric: reglas o modelo local | `explicar_vivienda` solo local |

## Red

- **Cookie de sesión y HTTP.** La demo corre por HTTP en loopback, así que la cookie `tp_sesion` va sin `Secure` (`HttpOnly; SameSite=Lax`). Sobre loopback no viaja por la red. Si el servidor se abre a la LAN o a internet, debe ir detrás de HTTPS (proxy inverso con certificado) y con `COOKIE_SEGURA=1`; sin eso, la cookie viajaría en claro. `COOKIE_SEGURA=1` sobre HTTP simple rompe el login, porque el navegador no devuelve una cookie `Secure` por HTTP.
- `HOST=127.0.0.1` restringe el servidor al equipo. `127.0.0.1`, `::1` y `localhost` son los valores de loopback admitidos con `DEMO` o `AUTH_DEMO`. Para acceder desde la LAN, configura `HOST=0.0.0.0`, desactiva ambos modos demo y entra con sesión en `http://<ip-del-pc>:4321/app/`. Los clientes remotos necesitan HTTPS para el micrófono y el service worker.
- Para acceder desde otra red sin abrir puertos, la opción prevista es un túnel P2P (**Holesail**, de Holepunch) hacia `:4321`. **Evaluado, no habilitado:** en este PC lo bloquea Smart App Control, el celular necesita la app Holesail Go y el túnel dejaría abierto el modo demo. Detalle y plan en `docs/roadmap.md`.
- Inferencia delegada P2P de QVAC (el PC sirve los modelos y otro equipo infiere contra él): **en evaluación**, ver `docs/roadmap.md`.

## Datos y licencias

- Datos del territorio: **sintéticos del reto** (`data/sample/README.md`).
- Fuentes abiertas previstas y sus licencias: vista Configuración (`GET /api/servicios`) y `territorios/README.md`.
- Fondo del mapa: © OpenStreetMap contributors (ODbL), esquema Protomaps.
