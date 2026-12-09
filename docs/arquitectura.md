# Arquitectura

Territorio Previene corre completo en **un equipo local** (PC de la Oficina de Gestión del Riesgo, solo CPU). Un único proceso Node sirve la landing ciudadana, la app interna, la API, el fondo del mapa y la IA. **Ninguna inferencia sale del equipo**: toda pasa por QVAC (`@qvac/sdk`) con modelos descargados en `~/.qvac/models`. La prueba `test/sin-nube.test.js` falla si aparece un proveedor de IA en la nube en las dependencias o en el código.

## Diagrama: ruta de datos e inferencia

```mermaid
flowchart LR
  subgraph Navegador["Navegador (PC, tablet o celular en la red local)"]
    L["Landing ciudadana /<br/>consulta por barrio · alertas"]
    A["App interna /app<br/>Asistente · Mapa · Plan · Lluvia · Configuración"]
    SW["Service worker (PWA)<br/>shell offline, nunca cachea /api"]
  end

  subgraph Equipo["PC de la Alcaldía · un proceso Node (server/index.js, :4321)"]
    AUTH["Auth local<br/>scrypt · cookie httpOnly · roles"]
    API["API /api<br/>rol: funcionario · campo · publico"]
    PRIV["Filtros de privacidad<br/>publico: solo agregados, sin INM-/HOG-/coordenadas"]
    MOD["Modelo de riesgo<br/>R = A × V × E (Ley 1523)"]
    KB["Base de conocimiento<br/>data/kb · conversores PDF/DOCX/XLSX/PPTX/HTML · OCR"]
    QVAC["QVAC SDK (CPU)<br/>Qwen3 1.7B Q4 · GTE-Large (embeddings)"]
    NOTIF["Notificaciones simuladas<br/>proveedor ZommIA / simulado"]
    BM["/basemap<br/>teselas Protomaps (OSM) locales"]
  end

  subgraph Disco["Disco local"]
    D1["data/sample · data/derivados<br/>(datos sintéticos del reto)"]
    D2["data/kb · data/auth<br/>(fuera de git: auth)"]
    D3["~/.qvac/models"]
    D4["data/basemap<br/>(fuera de git)"]
  end

  L -->|HTTP local| API
  A -->|HTTP local · streaming del chat| API
  A --- SW
  API --> AUTH
  API --> PRIV --> MOD
  API --> KB
  API -->|preguntas, resúmenes, RAG| QVAC
  KB -->|embeddings| QVAC
  API --> NOTIF
  A -->|teselas| BM
  L -->|teselas| BM
  MOD --- D1
  KB --- D2
  AUTH --- D2
  QVAC --- D3
  BM --- D4
```

Sin internet siguen funcionando: el mapa (fondo local, zonas, cauces e inmuebles), el chat con IA, el plan, las alertas por lluvia y la consulta ciudadana. Internet solo se usa **una vez** para descargar los modelos de QVAC, las dependencias y, opcionalmente, el recorte del mapa.

## Piezas

| Pieza | Dónde | Qué hace |
|---|---|---|
| Servidor | `server/index.js` | HTTP en `:4321`. `/api/*` → API; `/basemap/*` → teselas locales; `/app/*` → app interna; el resto → landing. `/login` redirige a `/app/login`. |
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

`node scripts/medir-rerank.js` repite la medición de búsqueda. El reranking queda en `IA_RERANK=auto`: se usa si el modelo está en disco.

## Red

- Todo el tráfico es **HTTP dentro del equipo o de la red local** (`http://<ip-del-pc>:4321`). No hay servicios en la nube en la ruta de datos ni de inferencia.
- Para acceder desde otra red sin abrir puertos, la opción prevista es un túnel P2P (**Holesail**, de Holepunch) hacia `:4321`. **Evaluado, no habilitado:** en este PC lo bloquea Smart App Control, el celular necesita la app Holesail Go y el túnel dejaría abierto el modo demo. Detalle y plan en `docs/roadmap.md`.
- Inferencia delegada P2P de QVAC (el PC sirve los modelos y otro equipo infiere contra él): **en evaluación**, ver `docs/roadmap.md`.

## Datos y licencias

- Datos del territorio: **sintéticos del reto** (`data/sample/README.md`).
- Fuentes abiertas previstas y sus licencias: vista Configuración (`GET /api/servicios`) y `territorios/README.md`.
- Fondo del mapa: © OpenStreetMap contributors (ODbL), esquema Protomaps.
