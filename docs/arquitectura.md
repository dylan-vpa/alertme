# Arquitectura

Por defecto, AlertMe corre en el PC de la Oficina de Gestión del Riesgo. Node sirve la landing ciudadana, la app interna, la API y el fondo del mapa. Para la inferencia local, `@qvac/sdk` se comunica por IPC con un worker en un proceso aparte que usa la CPU y los modelos guardados en `~/.qvac/models`. QVAC Fabric es un proveedor opcional de generación de texto. [Carga de modelos y manejo del worker](../server/ia/qvac.js).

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

Con Fabric, salen por HTTPS el mensaje de sistema y el texto de usuario de la tarea admitida. Pueden incluir la pregunta y el contexto recuperado por RAG. El modo está previsto para preguntas y resúmenes sin datos de viviendas ni hogares. `aptaFabric` limita el envío a `plan-zona`, `chat-zonas`, `chat-indicadores`, `chat-propagacion` y `preguntar`, y revisa ambos textos para bloquear patrones de identificadores `INM-` seguidos de un dígito, `id_hogar`, teléfono, dirección y cédula. Las fichas, las explicaciones de inmuebles y lo que el filtro bloquee se responden con el modelo local de este equipo (o con la plantilla si no está cargado). Cada respuesta guarda el proveedor y el modelo efectivos, y ambos entran en la clave de caché. El texto libre puede contener datos identificables que el filtro por patrones no detecta. [Filtro y petición HTTPS](../server/ia/fabric.js).

La prueba [`sin-nube`](../test/sin-nube.test.js) comprueba reglas de dependencias, destinos y tareas. Las mediciones de IA de esta página corresponden al modo local. Fabric del evento, medido el 9-dic-2026 con una pregunta sin datos de hogares: HTTPS con certificado válido, primer token a 1,44 s y respuesta completa en 1,8 s; el servidor reporta el modelo `qwen4-mtp`. Un intento anterior devolvió HTTP 503.

## Piezas

| Pieza | Dónde | Qué hace |
|---|---|---|
| Servidor | `server/index.js` | HTTP en `127.0.0.1:4321` por defecto. `/api/*` → API; `/basemap/*` → teselas locales; `/app/*` → app interna; el resto → landing. `/login` redirige a `/app/login`. |
| Auth | `server/auth/` | Usuarios locales (scrypt), sesión en cookie httpOnly, CSRF, roles admin · prevención · campo. Ciudadanía no necesita login. `DEMO=1` permite elegir rol con `X-Rol` para el jurado. |
| Permisos y privacidad | `server/api/permisos.js`, `privacidad.js`, `publico.js` | El rol `publico` solo recibe agregados por barrio o zona: nunca ids de inmueble u hogar, coordenadas, teléfonos ni puntajes. |
| Modelo de riesgo | `scripts/modelo.js`, `server/datos/` | Limpieza trazable, riesgo 0–100 por inmueble, plan por zona con costeo y propagación. |
| IA local | `server/ia/` | QVAC: Qwen3 1.7B Q4 para redactar y responder, GTE-Large para búsqueda semántica sobre el corpus y la base de conocimiento. Carga en segundo plano; mientras tanto responde con plantillas armadas con los mismos datos. |
| Base de conocimiento | `server/kb/`, `server/api/kb.js` | Documentos editables por Prevención (normas, guías, protocolos). Se indexan con QVAC y el chat los cita como fuente. |
| Chat | `server/api/chat.js` | Streaming hacia `useChat`. El paquete `ai` solo se usa para el formato del stream de la interfaz; no llama a ningún modelo remoto. |
| Notificaciones | `server/notificaciones/` | Simulación por canal (WhatsApp, SMS, llamada, Telegram, app) solo a hogares con consentimiento. No envía nada real. |
| Mapa | `web/src/components/Mapa.tsx`, `scripts/basemap-offline.mjs` | MapLibre con teselas vectoriales locales de Protomaps (© OpenStreetMap, ODbL). Si faltan, usa OSM en línea; si tampoco hay red, queda un fondo liso. |
| Interfaz | `web/` | Vite + React. Dos entradas: `index.html` (landing) y `app/index.html` (app). PWA con service worker. |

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

`node scripts/medir-rerank.js` repite la medición de búsqueda. El reranking queda en `IA_RERANK=auto`: se usa si el modelo está en disco. Whisper small, Chatterbox y Qwen3 4B figuran como sin probar. La suite con QVAC real comprueba el estado y la generación local mediante la API y el chat. [Prerrequisitos de `npm run test:qvac`](../pruebas/README.md).

## Red

- **Cookie de sesión y HTTP.** La demo corre por HTTP en loopback, así que la cookie `tp_sesion` va sin `Secure` (`HttpOnly; SameSite=Lax`). Sobre loopback no viaja por la red. Si el servidor se abre a la LAN o a internet, debe ir detrás de HTTPS (proxy inverso con certificado) y con `COOKIE_SEGURA=1`; sin eso, la cookie viajaría en claro. `COOKIE_SEGURA=1` sobre HTTP simple rompe el login, porque el navegador no devuelve una cookie `Secure` por HTTP.
- `HOST=127.0.0.1` restringe el servidor al equipo. `127.0.0.1`, `::1` y `localhost` son los valores de loopback admitidos con `DEMO` o `AUTH_DEMO`. Para acceder desde la LAN, configura `HOST=0.0.0.0`, desactiva ambos modos demo y entra con sesión en `http://<ip-del-pc>:4321/app/`. Los clientes remotos necesitan HTTPS para el micrófono y el service worker.
- Para acceder desde otra red sin abrir puertos, la opción prevista es un túnel P2P (**Holesail**, de Holepunch) hacia `:4321`. **Evaluado, no habilitado:** en este PC lo bloquea Smart App Control, el celular necesita la app Holesail Go y el túnel dejaría abierto el modo demo. Detalle y plan en `docs/roadmap.md`.
- Inferencia delegada P2P de QVAC (el PC sirve los modelos y otro equipo infiere contra él): **en evaluación**, ver `docs/roadmap.md`.

## Datos y licencias

- Datos del territorio: **sintéticos del reto** (`data/sample/README.md`).
- Fuentes abiertas previstas y sus licencias: vista Configuración (`GET /api/servicios`) y `territorios/README.md`.
- Fondo del mapa: © OpenStreetMap contributors (ODbL), esquema Protomaps.
