# API de AlertMe

API de AlertMe en `http://127.0.0.1:4321`, con QVAC local por defecto. El modo opcional Fabric delega solo la generación de texto de las tareas elegibles. [Flujo de inferencia](arquitectura.md#diagrama-ruta-de-datos-e-inferencia).

```bash
npm install          # instala @qvac/sdk 0.26
npm start            # precarga .env y arranca el servidor
```

El servidor responde de inmediato; los modelos de QVAC cargan en segundo plano y `GET /api/estado` muestra el progreso. Mientras el LLM carga, las rutas de IA responden con un texto armado con los mismos datos del modelo (`"origen":"plantilla"`).

La referencia de variables y valores por defecto está en [`.env.example`](../.env.example).

Si existe `web/dist`, el mismo servidor sirve la interfaz compilada.

## Roles y privacidad (Ley 1581 de 2012)

El rol de datos sale de la **sesión** (login en `/app/login`, cookie `tp_sesion`). Sin sesión el rol es **`publico`** (ciudadanía, sin login). La respuesta trae la cabecera `X-Rol-Efectivo`. Ver «Login, sesiones y usuarios» más abajo.

| Usuario (`rol`) | Rol de datos | Además |
|---|---|---|
| `admin` | `funcionario` | Vista Usuarios: `/api/usuarios`, `/api/auditoria` |
| `prevencion` | `funcionario` | — |
| `campo` | `campo` | — |
| sin sesión | `publico` | — |

**Modo demo (`DEMO=1`, apagado por defecto):** sin sesión, el rol sale de la cabecera **`X-Rol: funcionario | campo | publico`** como antes (para el jurado y las pruebas E2E). Nunca da `admin`. Fuera del modo demo, `X-Rol` se ignora: no sube privilegios. Los ejemplos con `X-Rol` de este documento asumen `DEMO=1`.

- **publico**: solo agregados por zona o barrio (indicadores, plan, agregados, alertas, zonas). Las rutas por inmueble u hogar responden **403**. En `/api/ia/preguntar`, el contexto de la IA solo contiene documentos agregados y la Ley 1523.
- **campo** (funcionario de campo): ve los inmuebles con sus **datos físicos** (material, estado, pendiente, muro, distancia al cauce y a la vegetación, año, visita, nivel, puntaje, medida y motivo) y **solo conteos** de personas (`num_personas`, `num_vulnerables`). No ve hogares, SISBÉN, tenencia ni teléfonos: `/api/hogares` y las rutas de IA por inmueble responden 403. Programa y registra visitas técnicas.
- **funcionario** (equipo de prevención): además ve inmuebles completos y la composición de sus hogares. En `/api/inmuebles/:id` los hogares van **sin `telefono_enmascarado`**; en `/api/hogares` el teléfono va **siempre enmascarado** (3 primeros y 2 últimos dígitos).
- Los avisos individuales se limitan a hogares con `acepta_notificaciones = True`. La alerta general por zona usa datos agregados y no requiere consentimiento.

## Rutas

| Método y ruta | Rol | Respuesta |
|---|---|---|
| `GET /api/estado` | todos | `{ ia: {llm, embeddings, error, indice: {documentos, indexados, pct}, ms_carga, llm_id, cancelaciones, reintentos}, modelos, datos: {inmuebles, zonas, hogares, modelo} }` |
| `GET /api/zonas` | todos | GeoJSON de zonas (polígonos alta/media) y cauces |
| `GET /api/indicadores` | todos | `Indicadores` |
| `GET /api/plan` | todos | `ZonaPlan[]` ordenado por `orden` |
| `GET /api/modelo` | todos | versión, pesos, rangos y descripción del modelo |
| `GET /api/calidad?regla=&tabla=&accion=&id=&zona=` | todos* | Validación de datos de la última carga (ver «Calidad de datos»). *funcionario: con `registro`; campo: `registro` sin la tabla hogares; publico: solo agregados, sin `registro` ni ejemplos |
| `GET /api/agregados?por=zona\|barrio` | todos | `{ clave, inmuebles, personas, por_nivel, personas_por_nivel, puntaje_promedio, vulnerables_criticos, localidad, … }[]` |
| `GET /api/inmuebles?zona=&barrio=&localidad=&tipo=&nivel=` | funcionario, campo | funcionario: `InmuebleRiesgo[]` (sin hogares). campo: `InmuebleCampo[]` (datos físicos y conteos). Filtros opcionales; barrio, zona y localidad no distinguen mayúsculas ni tildes |
| `GET /api/hogares?inmueble=&zona=` | funcionario | Hogares con el teléfono enmascarado. campo y publico: 403 |
| `GET /api/visitas/pendientes?zona=` | funcionario, campo | Inmuebles sin visita técnica o construidos en 2026, de mayor a menor puntaje: `InmuebleCampo & { motivos, visita_registrada }` |
| `GET /api/visitas` | funcionario, campo | Visitas registradas (`data/visitas/visitas.json`) |
| `POST /api/visitas` `{ id_inmueble, estado_estructural, material, tiene_muro, observaciones, requiere_reubicacion, fotoId? }` | funcionario, campo | 201 con la visita (`id_visita`, `fecha`, `estado: 'pendiente_revision'`). La foto, si se incluye, debe ser de Campo y del mismo inmueble. Queda pendiente de revisión por el equipo de Prevención |
| `GET /api/inmuebles/:id` | funcionario, campo | funcionario: `InmuebleRiesgo & { hogares: HogarSinTelefono[] }`. campo: `InmuebleCampo` |
| `GET /api/alertas/lluvia?fecha_hora=2026-09-20 13:00` | todos | `{ id_zona, nombre_zona, tipo_amenaza, estacion, nombre_estacion, fecha_hora, lluvia_mm_h, umbral, en_alerta, pct_umbral, fuente, etiqueta_fuente, pronostico }[]`. **Sin `fecha_hora`** (fuente principal): una fila por zona con la lluvia real de Open-Meteo (`fuente: 'open-meteo'`, `estacion: 'open-meteo'`); `en_alerta` es verdadero si la lluvia de la hora actual o la pronosticada en 24 h alcanza el umbral; trae además `actualizado_en` y `desactualizado`. Sin ningún dato real: 503 `{ error, codigo: 'CLIMA_SIN_DATOS' }`. **Con `fecha_hora`**: la serie de estaciones del reto, etiquetada `fuente: 'historico_reto'` («Histórico del reto»), con el pronóstico real vigente en `pronostico` (o `null` si no hay ningún dato de clima). |
| `GET /api/clima/zonas` | Prevención y Campo | Clima y pronóstico por zona de amenaza, con el centroide del polígono para el mapa. |
| `GET /api/publico/clima?barrio=Las%20Garzas` o `?zona=ZI-07` | todos | Clima de las zonas asociadas al barrio, o de una zona por código o nombre. Indique exactamente un filtro (400) y use un barrio o zona con cobertura (404). |
| `GET /api/propagacion?zona=` | todos | Propagación en cascada por zona (ver abajo). Sin `zona`, todas; con `zona=ZI-01`, una sola (404 si no existe). El rol público recibe solo agregados |
| `GET /api/alertas/lluvia/cap?fecha_hora=&zona=` | todos | La misma alerta en **CAP 1.2** (OASIS), `Content-Type: application/xml`. Un `<info>` por zona en alerta. Sin `fecha_hora`: lluvia real de Open-Meteo (`<status>Actual</status>`), con el umbral vigente del flujo «Alerta por lluvia» del agente; sin ningún dato real, 503 `CLIMA_SIN_DATOS`. Con `fecha_hora`: histórico del reto (`<status>Exercise</status>`). Ver abajo |
| `POST /api/notificaciones/borrador` `{ id_zona, nivel }` | funcionario | 201 con identificador, modo, conteos y vista previa por canal |
| `POST /api/notificaciones/:id/aprobar` | funcionario con sesión y CSRF | Registra quién aprobó y devuelve el resultado por destinatario |
| `POST /api/notificaciones/:id/cancelar` | funcionario | Cancela un borrador y devuelve su estado |
| `GET /api/notificaciones` | funcionario | Bitácora reciente con teléfonos enmascarados |
| `POST /api/notificaciones/entrante` | Twilio con firma válida | Recibe SMS o WhatsApp («whatsapp:+57…») y responde con la respuesta del agente ciudadano en `<Message>` (con `AGENTE_CIUDADANO=0`, TwiML vacío). Desactivado por defecto |
| `GET /api/campanas/plantillas` · `POST` · `PUT /:id` · `DELETE /:id` | funcionario | Plantillas de campañas por canal (ver «Campañas, alerta temprana urgente y agente ciudadano») |
| `POST /api/campanas/audiencia` `{ barrios?, zonas?, canales }` | funcionario | Conteo por canal de inscritos y hogares con consentimiento. Sin números |
| `GET /api/campanas/alerta-urgente` | funcionario | Zonas con lluvia real sobre el umbral y sus barrios |
| `POST /api/campanas/borrador` `{ plantilla, barrios?, zonas?, canales }` · `POST /api/campanas/:id/aprobar` | funcionario (aprobar: con sesión y CSRF) | Borrador con vista previa por canal; la aprobación envía por el proveedor configurado |
| `POST /api/canales/agente/probar` `{ canal, texto \| digito, barrio? }` | funcionario | Lo que respondería el agente ciudadano. No envía nada |
| `POST /api/canales/voz/entrante` · `POST /api/canales/voz/opcion` · `GET /api/canales/voz/audio/:id` | Twilio con firma válida | Llamada entrante con menú por teclado y voz local. Desactivado por defecto |
| `POST /api/ia/explicar` `{ id_inmueble }` | funcionario | NDJSON: por qué el inmueble tiene ese puntaje (solo con sus contribuciones, componentes y medida) |
| `POST /api/ia/plan-zona` `{ id_zona }` | funcionario | NDJSON: justificación del orden, la medida, la meta y el costo de la zona |
| `POST /api/ia/ficha-familia` `{ id_inmueble }` | funcionario | NDJSON: ficha en lenguaje sencillo (nivel, por qué, qué hacer antes y durante), sin datos personales |
| `POST /api/ia/preguntar` `{ pregunta }` | todos | NDJSON: respuesta con búsqueda semántica (RAG) y citas `[n]` |
| `POST /api/chat` | todos | Stream SSE de mensajes UI del AI SDK (ver abajo) |
| `POST /api/ia/proveedor` `{ proveedor }` | funcionario | Cambia el proveedor de inferencia (ver abajo) |
| `GET /api/reportes` | funcionario, campo | Listado interno completo de reportes ciudadanos (ver abajo) |
| `GET /api/voz/estado` | todos | `{ transcribir: {disponible, motivo, modelo, experimental, estado}, hablar: {…}, nota_llamadas, privacidad }`. La web lo usa para mostrar o deshabilitar el micrófono y «Escuchar» |
| `POST /api/voz/transcribir` (cuerpo: WAV, `Content-Type: audio/wav`, máx. 4 MB / 60 s) | todos | `{ texto, segundos, ms, modelo }`. 503 `{ disponible: false, motivo }` si el modelo no está descargado o `IA=off`. 415 si no es WAV PCM |
| `POST /api/voz/hablar` `{ texto, uso?: 'chat'\|'alerta'\|'notificacion' }` | todos | `audio/wav` (PCM 16 bits mono). Cabeceras `X-Voz-Modelo`, `X-Voz-Ms`; con `uso` alerta o notificación, además `X-Voz-Uso: llamada-simulada` y `X-Voz-Nota` (URL-encoded). 503 `{ disponible: false, motivo }` sin modelo; 400 sin texto |

## Consulta ciudadana y reportes

Las rutas `/api/publico/*` se pueden usar sin sesión ni `X-Rol`. Código en [`server/api/publico.js`](../server/api/publico.js).

| Método y ruta | Petición y respuesta |
|---|---|
| `GET /api/publico/barrios` | `[{ nombre, localidad }]`, ordenados por nombre para el autocompletado |
| `GET /api/publico/barrio?nombre=&fecha_hora=` | Resumen por barrio. `nombre` es obligatorio (400 si falta, 404 si no se encuentra) |
| `GET /api/publico/zona?id=&fecha_hora=` | Resumen por zona. 404 si `id` falta o no se encuentra |
| `GET /api/publico/zonas-nivel` | `[{ id_zona, nivel }]` para colorear el mapa |
| `GET /api/publico/estado` | `{ fecha_hora, fuente, fecha_demo, desactualizado, codigo?, zonas_en_alerta, hora_pico, zonas_en_alerta_pico }`. Las listas contienen IDs de zona. `fuente` es `muestra` (por defecto: datos de muestra en la fecha exacta de la demo, que viene en `fecha_demo`), `open-meteo` u `openweather` (clima en tiempo real encendido; `fecha_demo: null` y `desactualizado: true` si es la última descarga guardada, sin red). Sin ningún dato, `codigo: 'CLIMA_SIN_DATOS'` y lista vacía. `hora_pico` es la hora de más lluvia del histórico del reto |
| `GET /api/publico/consejos` | `{ consejos, fuentes, linea_emergencias }`. Cada consejo agrupa `antes`, `durante` y `despues` por tipo de amenaza |
| `POST /api/publico/direccion` | `{ texto }` → `{ estado, direccion, punto?, evaluacion?, candidatos, lugares?, mensaje }`. Ubica **cualquier dirección de Barranquilla** (ver «Direcciones y exposición del punto»). `estado`: `ubicada` (trae `punto` y `evaluacion`), `falta_cruce` (la vía existe pero falta el número o el cruce), `elegir_lugar` (varios sitios con ese nombre, en `lugares`), `barrio` y `elegir` (barrios del territorio de muestra), `sin_coincidencia`, `no_entendida` o `sin_servicio`. La dirección viaja en el cuerpo, nunca en la URL, y no se guarda |
| `POST /api/publico/punto` | `{ lon, lat, origen, etiqueta? }` → `{ punto, evaluacion }`. Evalúa un punto del mapa (`origen: 'mapa'`), la ubicación del navegador (`'gps'`) o un sitio elegido de `lugares` (`'lugar'`). 400 si el punto queda fuera de Barranquilla |
| `POST /api/publico/alertas` | `{ barrio? , punto?, canal, consentimiento, telefono }` → `{ barrio, canal, contacto, referencia?, id_zona?, exposicion?, mensaje, … }`. Con `punto` (`{ lon, lat, etiqueta }`, la dirección buscada) el servidor **vuelve a evaluar** el punto y guarda la referencia de la cuadra, la zona y la exposición; las coordenadas se redondean a 3 decimales (unos 100 m). Valida consentimiento explícito, canal `whatsapp`, `sms` o `llamada` y celular colombiano (400 si falla). `contacto` va enmascarado. Queda en la base local (`NOTIF_DB`) y se ve en el panel de Ciudadanía |
| `GET /api/publico/reportes/tipos` | `[{ id, nombre }]` de tipos válidos para reportar |
| `POST /api/publico/reportes` | `{ barrio, tipo, descripcion?, foto?, compartir_ubicacion?, ubicacion? }`. Con foto, **201** `{ radicado }`. Sin foto, **201** `{ radicado, fecha, barrio, tipo, tipo_texto, estado, estado_texto }`. La descripción admite hasta 400 caracteres |
| `GET /api/publico/reportes/:radicado` | `{ radicado, fecha, barrio, tipo_texto, estado, estado_texto }`. Consulta sin distinguir mayúsculas. Omite texto libre, ubicación exacta y datos de la foto. 404 si el radicado no existe |
| `GET /api/reportes` | Prevención y Campo reciben los registros completos y `fotoId` cuando hay foto. Ciudadanía recibe 403 |

Los resúmenes de barrio y zona incluyen nivel (`muy_alto`, `alto`, `medio`, `bajo` o `null` para una zona sin agregados), cifras, zonas, alertas de lluvia y consejos. `fecha_hora` es opcional y, si falta, se toma la última lectura registrada. Con menos de 5 viviendas se conserva el nivel y se devuelven las cifras del desglose como `null` con `desglose_suprimido: true`.

Cada reporte anónimo se guarda como `recibido` en el JSON local configurado con `REPORTES_ARCHIVO`. Antes de persistir la descripción se enmascaran patrones de correo y números largos. [Validación y persistencia](../server/api/reportes.js).

### Direcciones y exposición del punto

El buscador de la landing trabaja en tres capas ([`server/api/ubicacion.js`](../server/api/ubicacion.js)):

1. **Índice local de calles** ([`server/geo/calles.js`](../server/geo/calles.js)): `data/calles/barranquilla.json.gz` trae 1.364 vías de OpenStreetMap (ODbL, © OpenStreetMap contributors). «Calle 35 # 43-10» se ubica en el cruce de la Calle 35 con la Carrera 43, sin internet y sin enviar la dirección a nadie. Se regenera con `node scripts/calles-osm.mjs`.
2. **Búsqueda de lugares en línea** ([`server/geo/nominatim.js`](../server/geo/nominatim.js)): si el texto no es una dirección con nomenclatura (un colegio, un parque, un centro comercial) se consulta Nominatim, una petición por segundo y con caché. Se apaga en Configuración → Integraciones. Solo sale el texto escrito, nunca el teléfono ni la IP de la persona.
3. **Capa de la muestra**: los barrios y las vías del territorio sintético del reto, como antes.

`evaluacion` ([`server/geo/punto.js`](../server/geo/punto.js)) dice dónde cae el punto frente a las zonas de amenaza: `exposicion` es `dentro_alta`, `dentro_media`, `cerca` (a 250 m o menos de una zona) o `fuera`, y de ahí sale `nivel` (`muy_alto`, `alto`, `medio`, `bajo`). Trae además `titulo` y `explicacion` en lenguaje claro, la zona (`id_zona`, nombre, tipo de amenaza, distancia), el cauce más cercano en metros, el barrio de referencia, si hay alerta por lluvia y, cuando el punto cae en una zona, el mismo resumen agregado de `/api/publico/zona`. Nunca incluye inmuebles, hogares ni ids `INM-`/`HOG-`.

## Ciudadanía e integraciones (solo Prevención)

Código en [`server/api/ciudadania.js`](../server/api/ciudadania.js) y [`server/integraciones/index.js`](../server/integraciones/index.js). `campo` y `publico` reciben 403.

| Ruta | Descripción |
|---|---|
| `GET /api/ciudadania/inscripciones` | `{ total, en_zona, con_ubicacion, por_canal, por_barrio, por_exposicion, por_zona, inscripciones, nota }`. Cada inscripción trae fecha, barrio, referencia de la cuadra, zona, exposición, canal y el teléfono **enmascarado** (`300*****21`) |
| `GET /api/ciudadania/consultas?dias=30` | `{ dias, total, hoy, en_zona, sin_ubicar, por_dia, por_origen, por_exposicion, por_zona, nota }`. Conteos anónimos de las consultas de riesgo de la landing: de cada una solo queda el día, cómo se buscó, el resultado y la zona. No se guarda la dirección, el punto ni quién consultó |
| `GET /api/integraciones` | `{ integraciones, datos }`. Cada integración: `id`, `tipo` (`direcciones` o `clima`), proveedor, qué hace, qué sale del equipo, licencia, `estado` (`activa`, `apagada`, `falta_llave`) y `variables` (nombre de cada variable de `.env` y si está configurada, **nunca su valor**). `datos`: `modo` (`muestra` o `tiempo_real`), `fecha_demo`, rango de la muestra y `hora_pico` |
| `POST /api/integraciones/:id` | `{ activa: true \| false }` enciende o apaga `nominatim`, `open_meteo`, `openweather` o `ideam`. Se guarda en `data/integraciones/config.json` (o `INTEGRACIONES_ARCHIVO`). `calles_osm` es fija |
| `POST /api/integraciones/:id/probar` | Hace una consulta real y devuelve `{ id, ok, ms, detalle }` |
| `POST /api/integraciones/fecha-demo` | `{ fecha_hora: 'AAAA-MM-DD HH:00' }` fija la fecha exacta de los datos de muestra (dentro del rango del histórico; 400 si no) |

**Fecha exacta de la demo.** Con el clima en tiempo real apagado (así arranca), todo se calcula con el histórico de lluvia de la muestra en una fecha y hora fijas: la guardada en Configuración, si no `FECHA_DEMO`, y si no la hora de más lluvia (2026-09-20 13:00). Las respuestas lo dicen con `fuente: 'muestra'` y `fecha_demo`. Para arrancar con el clima real encendido: `CLIMA_TIEMPO_REAL=1`.

## Chat (`POST /api/chat`)

Recibe un JSON `{ messages: UIMessage[] }` de `useChat`. Usa el último mensaje con `role: 'user'`, concatena sus partes `type: 'text'` (o acepta `content` si no hay arreglo `parts`) y toma hasta 500 caracteres. El lector limita el cuerpo a `4 * 1024 * 1024` unidades de longitud del texto acumulado. Responde 400 si el JSON es inválido o falta texto de usuario. Al superar el límite, el lector marca 413 y puede cerrar la conexión antes de entregar la respuesta. El rol efectivo determina las intenciones y los datos disponibles.

Campo y Prevención pueden enviar `fotoId` en la raíz del mismo JSON. Basta el identificador si solo quieren comentar la foto. El chat resume el análisis local de la imagen o la revisión humana guardada. Si el análisis sigue en segundo plano, **Detener** cancela la espera del chat. El análisis de la foto continúa para que pueda revisarse después. Ciudadanía recibe 403 al enviar un adjunto.

Responde con `Content-Type: text/event-stream` y `x-vercel-ai-ui-message-stream: v1`. Cada trama `data:` lleva una parte JSON. Según la intención, antes del texto llegan estas partes opcionales con la forma `{ type, id, data }`.

| `type` | `id` | Contenido de `data` |
|---|---|---|
| `data-accion` | `accion` | Instrucción para la interfaz, como filtrar el mapa, enfocar una zona, descargar una alerta CAP o abrir un panel (`{ tipo: 'abrir_panel', panel, id_zona? }`, de la herramienta `abrir_panel`) |
| `data-herramienta` | `herramienta` | Herramienta que usó el agente: `{ nombre, motor: fabric \| local \| reglas, ok, efecto, argumentos, resultado, error }`. `finish.messageMetadata.herramienta` trae `{ nombre, motor, ms }` (ver [arquitectura.md](arquitectura.md#herramientas-en-el-chat-serveriaagente-chatjs)) |
| `data-tarjeta` | `tarjeta` | Datos estructurados con `tipo` y `datos`, como un plan, indicadores o un aviso de privacidad |
| `data-fuentes` | `fuentes` | Referencias numeradas para las citas `[n]`. En preguntas libres pueden incluir extracto y puntaje de búsqueda |

El flujo normal abre con `start`, entrega el texto entre `text-start`, `text-delta` y `text-end`, y termina con `finish` y `data: [DONE]`. `finish.messageMetadata` incluye intención, rol, origen y tiempos, más modelo o tipo de búsqueda cuando corresponde. [Esquemas de partes y ejemplos](chat.md).

## Selector de inferencia (`POST /api/ia/proveedor`)

Solo Prevención (incluido `admin`, cuyo rol de datos es `funcionario`). El cuerpo `{ proveedor }` acepta `local`, `fabric` o `null` para volver a la configuración de `QVAC_PROVEEDOR`. El cambio afecta a todo el proceso y vive en memoria. Al reiniciar se aplica la configuración de entorno.

Devuelve el mismo objeto que `GET /api/servicios` → `ia.inferencia`: `{ proveedor, texto, url_configurada, token_configurado, fabric_disponible, motivo_fabric, local_disponible }`. Responde 400 para un proveedor inválido, 403 para un rol insuficiente y 409 al solicitar `fabric` sin una URL válida o sin token configurado. En modo Fabric el LLM local también carga, como respaldo y para lo sensible, salvo con `IA_RESPALDO_LOCAL=off`. [Flujo de inferencia](arquitectura.md#diagrama-ruta-de-datos-e-inferencia).

## Clima por zona

La respuesta de los dos endpoints de clima es `{ fuente, actualizado_en, desactualizado, zona_horaria, zonas }`. `fuente` es siempre `open-meteo`: no hay datos simulados. Cada zona contiene `id_zona`, `nombre_zona`, `barrios`, `fuente`, `actualizado_en`, `desactualizado`, `estado`, `texto` y la última hora disponible en `actual`. Incluye `max_6h_mm_h`, `max_24h_mm_h`, `probabilidad_max_pct`, `hora_pico`, `umbral_mm_h`, `pct_umbral` y `horas` con hasta 24 entradas posteriores a `actual`. Cada hora trae `hora`, `lluvia_mm_h`, `probabilidad_pct`, `temperatura_c`, `viento_km_h` y `codigo_tiempo` (WMO). Las horas de las series y del pico son locales de Colombia. `actualizado_en` es la hora UTC en que el servidor obtuvo el lote o preparó el respaldo.

- `alerta` si el máximo previsto en 24 h alcanza el umbral de lluvia de la zona. `vigilancia` si llega al 70 % del umbral o si alguna hora alcanza 60 % de probabilidad de precipitación. En los demás casos el estado es `normal`. La probabilidad es de precipitación por hora y el umbral puede ser `null` en zonas de incendio. El pico se omite con `null` si no hay lluvia o no hay lecturas.
- Una consulta HTTPS sin clave envía a `api.open-meteo.com` los centroides de los polígonos del territorio y pide 48 horas en `America/Bogota`. El servidor rechaza redirecciones, espera hasta 10 s y reutiliza el resultado 15 min. [Documentación de Open-Meteo](https://open-meteo.com/en/docs).
- Cada respuesta válida se guarda en `data/clima/ultima.json` (o `CLIMA_ARCHIVO`). Si Open-Meteo falla, se usa esa última respuesta real con su `actualizado_en` y `desactualizado: true`; se reintenta al minuto. Si no hay ninguna, los endpoints responden 503 `{ error: 'Sin conexión al servicio de clima', codigo: 'CLIMA_SIN_DATOS' }`. Nunca se recurre a la serie de muestra.
- El centroide se limita a `GET /api/clima/zonas`. La consulta pública y el campo `pronostico` de alertas incluyen únicamente datos meteorológicos y nombres o códigos de zona y barrio. Las consultas GET pasan por el control de sesión y de permisos normal y no requieren token CSRF.
- En el chat, `/clima Las Garzas`, `/clima ZI-07` o «¿Va a llover fuerte en Las Garzas?» consultan el mismo lote en el servidor. El texto se genera con reglas a partir de esos datos. `/lluvia` sigue sirviendo para la lectura histórica y la simulación con una cantidad en milímetros.

## Alerta en CAP 1.2 (`GET /api/alertas/lluvia/cap`)

Exporta la alerta por lluvia en el formato **OASIS Common Alerting Protocol 1.2** (http://docs.oasis-open.org/emergency/cap/v1.2/CAP-v1.2-os.html), el que usan los sistemas de alerta nacionales y la OMM. Es agregada por zona y no tiene datos personales, así que la pueden pedir los dos roles. Código: `server/api/cap.js`.

- Parámetros opcionales: `fecha_hora` (igual que `/api/alertas/lluvia`; sin ella, la hora más lluviosa de septiembre de 2026) y `zona` (una sola zona; 404 si no existe).
- Respuesta: `Content-Type: application/xml; charset=utf-8` y cabecera `X-CAP-Zonas-En-Alerta` con el número de bloques `<info>`.
- `<alert xmlns="urn:oasis:names:tc:emergency:cap:1.2">`: `identifier` (`territorio-previene-lluvia-<fecha>-<zona|todas>`), `sender` = `territorio-previene@local` (supuesto nuestro: no hay remitente institucional), `sent` (hora de generación con desfase `-05:00`; CAP no admite `Z`), `status` = `Exercise` (los datos son sintéticos), `msgType` = `Alert`, `scope` = `Public`.
- Un `<info>` por zona en alerta (si varias estaciones cubren la zona, la de mayor % del umbral), en el orden del estándar: `language` = `es-CO`, `category` = `Met`, `event` («Lluvia sobre el umbral: riesgo de inundación» o «… de deslizamiento»), `urgency` = `Expected`, `severity` = `Severe` si `pct_umbral` ≥ 150 y `Moderate` si no, `certainty` = `Likely`, `effective` (hora de la lectura), `senderName`, `headline`, `description` (mm/h frente al umbral), `instruction` (de `ZonaPlan.alerta_temprana.accion`) y `area` con `areaDesc` y `polygon` (anillo de amenaza alta en pares `lat,lon` separados por espacios y cerrado).
- **Sin zonas en alerta**: se responde **200 con un `<alert>` válido sin `<info>`** (el estándar lo permite: `info` tiene `minOccurs=0`) y una `<note>` que lo explica. Elegimos esto en vez de un 204 para que el consumidor siempre reciba un XML que pueda validar y registrar.

```bash
curl -s 'localhost:4321/api/alertas/lluvia/cap?fecha_hora=2026-09-20%2013:00'
curl -s 'localhost:4321/api/alertas/lluvia/cap?zona=ZI-06'
```

## Calidad de datos (`GET /api/calidad`)

La validación corre en cada carga (`server/datos/validacion.js`, reglas en `territorios/<id>.json` → `validacion`). Nada se borra en silencio.

```ts
interface Calidad {
  territorio: string; fecha_corte: string;              // fechas posteriores = futuras
  caja_municipio: [minLon, minLat, maxLon, maxLat];
  filas_leidas: Record<'inmuebles'|'hogares'|'eventos'|'estaciones'|'lluvia'|'costos', number>;
  hallazgos: number; corregidos: number; imputados: number; excluidos: number; marcados: number;
  inmuebles_con_hallazgos: number; confiabilidad_global_pct: number;
  por_tipo: Record<'duplicados'|'coordenadas'|'ids_huerfanos'|'valores_imposibles'|'categorias_mal_escritas'
    |'nulos_campos_clave'|'fechas'|'fuera_de_su_zona'|'observaciones', { registros, corregidos, imputados, excluidos, marcados }>;
  por_regla: { tabla, regla, tipo, nombre, registros, corregidos, imputados, excluidos, marcados, ejemplo? }[]; // ejemplo: solo funcionario
  confiabilidad_por_zona: { id_zona, nombre_zona, inmuebles, con_hallazgos, excluidos, confiable_pct, nivel: 'alta'|'media'|'baja' }[]; // de menor a mayor
  impacto: { sin_validar: Cifras; validado: Cifras; diferencia: Partial<Cifras> };   // mismo modelo con y sin las reglas
  reglas: Record<string, string>;                       // id de regla → nombre legible
  contraste_real: ContrasteReal | { error } | null;     // contraste con la geografía real, solo marca (docs/contraste-muestra.md); público: sin `casos`
  // Solo funcionario:
  total_registro: number;
  registro: { tabla, id_registro, regla, campo, valor_original, valor_corregido, accion: 'corregido'|'imputado'|'excluido'|'marcado', motivo }[];
}
interface Cifras { inmuebles, personas, criticos, criticos_despues_del_plan, personas_criticas, altos_y_criticos, reubicar, mitigar, personas_que_bajan, costo_total_cop, primera_zona }
```

```bash
curl -s localhost:4321/api/calidad                                                    # público: agregados
curl -s -H 'X-Rol: funcionario' 'localhost:4321/api/calidad?zona=ZI-06&accion=imputado' # casos de una zona
```

## Base de conocimiento del chat (`/api/kb`, solo Prevención)

Normas, guías, planes y protocolos con los que responde el chat. Cada documento es un Markdown con metadatos. La carpeta se elige con `KB_DIR`, luego con `kb` en el territorio y finalmente con `data/kb/`. Las rutas requieren el rol de datos `funcionario` (403 para `campo` y `publico`). El registro toma el usuario de la sesión. Solo en demo sin sesión se usan `X-Rol` y el `X-Usuario` opcional (si falta, se anota el rol). [Permisos y auditoría](../server/api/permisos.js).

| Método y ruta | Qué hace |
|---|---|
| `GET /api/kb` | Lista con metadatos, `hash`, `fragmentos`, `indexado` y el estado del índice. Filtros: `tipo`, `visibilidad`, `activo`, `q` |
| `GET /api/kb/:id` | Documento con su `texto` en Markdown |
| `POST /api/kb` | Crea. JSON con `titulo`, `tipo` (norma, guia, plan, protocolo, metodologia, otro), `fuente`, `url`, `fecha`, `vigencia` (vigente, derogada, en_revision), `visibilidad` (publica, interna; por defecto **interna**), `resumen` y `texto`; o `archivo: { nombre, base64 }` (PDF, Word .docx, Excel .xlsx, CSV, PowerPoint .pptx, HTML, MD o TXT, hasta 15 MB) que se convierte a Markdown en el servidor, sin internet; si además llega `texto`, se guarda ese texto (la vista previa ya revisada) y el archivo queda como original. Excel y CSV: una tabla Markdown por hoja con su título (hasta 2000 filas por hoja). Los .xls antiguos se rechazan con 415 y se pide guardarlos como .xlsx o .csv. PDF escaneados (sin texto) e imágenes (PNG, JPG o BMP; WEBP y TIFF se rechazan con 415 pidiendo convertirlas) pasan por el OCR local de QVAC (`extraerTextoOCR` en `server/ia/ocr.js`), con texto por página; si el OCR no está disponible responde 415 con el motivo, y si el OCR falla, 422. 201 |
| `POST /api/kb/convertir` | Vista previa: `{ archivo }` → `{ markdown, titulo, formato, hojas?, ocr?: { motor, ms, paginas }, caracteres, fragmentos }`. No guarda nada |
| `PUT /api/kb/:id` | Edita texto y/o metadatos; `activo: false` desactiva (el chat deja de usarlo) |
| `DELETE /api/kb/:id` | Mueve el archivo a `data/kb/_papelera/` (no borra) |
| `GET /api/kb/registro` | Quién, cuándo y qué: `{ fecha, accion: crear|editar|desactivar|activar|eliminar, id, usuario, rol, campos? }`. Filtros: `id`, `limite` |
| `GET /api/kb/estado` · `POST /api/kb/reindexar` | Estado del índice (`al_dia`, `indexando`, `esperando_modelo`, `solo_palabras`, `error`) y reindexado manual |

Tras cada cambio se reindexa solo: los fragmentos de la base se reemplazan en el corpus y GTE-Large calcula embeddings **solo para el texto nuevo o cambiado** (caché por hash en `data/derivados/embeddings_cache.json`). Los errores de validación son 400 y un formato no admitido, 415.

Para editar con una sesión activa de Prevención o admin, reemplaza las credenciales de ejemplo y `ID_DOCUMENTO` por un ID de `GET /api/kb`. El login guarda `tp_sesion` y `tp_csrf` en el archivo de cookies, y el `PUT` devuelve el valor de `tp_csrf` en `X-CSRF`.

```bash
B=http://127.0.0.1:4321
cookies=$(mktemp)
curl -fsS -c "$cookies" -H 'Content-Type: application/json' \
  -d '{"usuario":"USUARIO","clave":"CLAVE"}' "$B/api/auth/login"
curl -fsS -b "$cookies" -X PUT \
  -H "X-CSRF: $(awk '$6 == "tp_csrf" {print $7}' "$cookies")" \
  -H 'Content-Type: application/json' -d '{"activo":false}' "$B/api/kb/ID_DOCUMENTO"
rm "$cookies"
```

## Propagación en cascada (`GET /api/propagacion`)

Dónde empieza el riesgo y hasta dónde puede llegar en cada zona. **No cambia el puntaje ni la meta.** Método y supuestos: `docs/modelo.md`, sección «Propagación en cascada».

- **Inundación**: el origen es el punto de desborde del cauce (`origen.tipo = 'punto_desborde'`, `coords`), y se cuentan las viviendas a 30 m o menos del cauce aguas abajo (ronda hídrica, Decreto 2811 de 1974, art. 83).
- **Deslizamiento**: los orígenes son viviendas críticas o altas en amenaza alta; el alcance va ladera abajo dentro de un radio `20 m + 1 m × pendiente`, con tope de 80 m.
- **Incendio forestal**: los orígenes son viviendas a 30 m o menos de la vegetación; el fuego salta a vecinas a 10 m o menos (15 m si hay madera o materiales recuperados), hasta 3 saltos.

**Rol `funcionario`** (respuesta completa):

```ts
{
  id_zona, nombre_zona, tipo_amenaza,
  origen: { tipo: 'punto_desborde', coords: [lon, lat], criterio, abscisa_m, n: 1 }
        | { tipo: 'viviendas', ids: string[], n, centroide_amenaza_alta? },
  expuestas: { id_inmueble, lat, lon, salto, distancia_m, nivel, id_zona, medida,
               desde?, aguas_abajo_m?, distancia_cauce_m_fuente?, radio_m?, distancia_vegetacion_m? }[],
  inmuebles_expuestos, viviendas_expuestas, personas_expuestas,
  vulnerables_expuestos: { menores_5, adultos_mayores, discapacidad, total },
  fuera_de_la_zona, por_nivel: { critico, alto, medio, bajo }, por_propagacion,
  tramo_aguas_abajo_m?,                       // solo inundación
  historico: { eventos, tipos_evento, prom_viviendas_afectadas, max_viviendas_afectadas, expuestas_vs_max, lectura },
  corta_la_cadena: { medida, descripcion, fuente, en_el_plan, ... },
  supuestos: string[],
  geojson: FeatureCollection
}
```

`geojson`, por `properties.tipo` (la interfaz pinta con esta propiedad; `properties.capa` se conserva con el nombre detallado):

- `'origen'` (Point): el punto de desborde (`origen: 'punto_desborde'`) o una vivienda de origen (`origen: 'vivienda'`, con `id_inmueble`).
- `'expuesta'` (Point): vivienda expuesta, con `id_inmueble`, `salto` (desde 1) y `nivel`. Los orígenes (salto 0) no se repiten aquí.
- `'cauce'` (LineString): tramo del cauce aguas abajo del desborde, con `largo_m` y `ronda_m`.
- `'salto'` (LineString): de la vivienda origen a la vivienda alcanzada, con `desde`, `hasta`, `salto` y `distancia_m`.
- `'radio'` (Polygon, solo ladera): radio de alcance de cada origen.
- `'area'` (Polygon, solo rol público en ladera e incendio): polígono de la zona.

- `salto`: 0 = vivienda de origen; 1, 2, 3 = pasos de la cadena. En inundación todas las expuestas tienen `salto = 1`.
- `distancia_m`: inundación, distancia al cauce medida con la geometría (`distancia_cauce_m_fuente` es la del CSV); deslizamiento, distancia a la vivienda de origen; incendio, distancia a la vivienda desde la que salta.

**Rol `publico`** (Ley 1581): los mismos conteos, `historico`, `supuestos` y `corta_la_cadena` (sin los campos por inmueble). `origen` trae solo `tipo` y `n` (y `coords` del punto de desborde, que es un punto del cauce y no una vivienda). Sin `expuestas`, sin ids y sin coordenadas de inmuebles. El `geojson` va sin puntos de vivienda: solo el punto de desborde (`tipo: 'origen'`) y el tramo del cauce aguas abajo (`tipo: 'cauce'`) en inundación, o el polígono de la zona (`tipo: 'area'`) en ladera e incendio.

```bash
curl -s localhost:4321/api/propagacion?zona=ZI-01 -H 'X-Rol: funcionario'
curl -s localhost:4321/api/propagacion                       # público: agregados
```

Las rutas de IA aceptan `"regenerar": true` en el cuerpo para ignorar la caché.

Errores: `400` (parámetros o JSON inválidos), `403` (rol insuficiente), `404` (no existe), `405` (método). Cuerpo: `{ "error": "mensaje" }`.

### Streaming NDJSON

Una línea JSON por evento (`Content-Type: application/x-ndjson`):

```
{"tipo":"fuentes","fuentes":[{"n":1,"fuente":"Plan por zona ZI-01"}]}
{"tipo":"texto","t":"El plan de la zona "}
{"tipo":"texto","t":"ZI-01 …"}
{"tipo":"fin","ms":12358,"origen":"qvac","ms_ia":12358,"modelo":"Qwen3 1.7B Instruct Q4 (QVAC, CPU)"}
```

`origen` en el evento `fin`: `qvac` (generado con QVAC local o Fabric), `cache` (respuesta guardada) o `plantilla` (por ejemplo, mientras carga la IA). La caché se comparte entre proveedores y modelos. En una respuesta de caché, `modelo` refleja el estado actual y puede diferir del modelo que generó el texto. Para comprobar una generación local nueva en estas rutas, fija el proveedor `local` y envía `regenerar: true`. En `/api/ia/preguntar` las fuentes traen también `id`, `extracto` y `score`, y el primer evento trae `rol` y `busqueda` (`embeddings` o `palabras` mientras se construye el índice).

En el navegador:

```js
const r = await fetch('/api/ia/explicar', { method: 'POST', headers: { 'X-Rol': 'funcionario', 'Content-Type': 'application/json' }, body: JSON.stringify({ id_inmueble: 'INM-00062' }) });
const lector = r.body.pipeThrough(new TextDecoderStream()).getReader();
let resto = '';
for (;;) {
  const { value, done } = await lector.read(); if (done) break;
  const lineas = (resto + value).split('\n'); resto = lineas.pop();
  for (const l of lineas) if (l) { const e = JSON.parse(l); if (e.tipo === 'texto') pintar(e.t); }
}
```

## Notificaciones y canales

Canales de aviso: WhatsApp, SMS y llamada (`server/notificaciones/canales.js`). Ya no existe un modo que finja envíos: el texto se arma con plantillas locales y solo sale por el proveedor configurado (ZommIA, Sendblue o Twilio) tras la aprobación de una persona de Prevención. Si falta configuración, el borrador responde **503** `{ codigo: 'MENSAJERIA_SIN_CONFIGURAR', faltantes: [nombres de variables] }` con el mensaje «Falta configurar …».

Mapeo de `canal_contacto_preferido` de los hogares: `WhatsApp` → whatsapp, `SMS` → sms, `Llamada` → llamada; `Visita presencial`, vacío o desconocido → sin canal (se cubren con visita o alerta general). Formato: WhatsApp hasta 1024 caracteres, SMS 306 sin tildes (2 segmentos GSM-7) y llamada como guion de voz (300 en ZommIA), que empieza con «Mensaje de la Alcaldía.» y lee el 123 cifra por cifra.

Destinatarios: los hogares del territorio con `acepta_notificaciones` y teléfono verificado, y los ciudadanos inscritos en la página pública (`POST /api/publico/alertas`, con consentimiento). En modo `prueba` van solo a `NOTIF_NUMEROS_PRUEBA`. Los hogares de la muestra sintética nunca reciben.

### Flujo de avisos con aprobación

- Cree un borrador con `{ "id_zona": "ZI-01", "nivel": "alto" }`. Los niveles disponibles son `critico`, `alto`, `medio` y `bajo`. La respuesta incluye `id`, `modo`, `destinatarios` (hogares con consentimiento), `numeros_prueba` (conteo de números autorizados), `intentos` (solicitudes previstas a Twilio), `limite`, `vence_en`, `requiere_sesion`, `requiere_confirmacion` y `vista_previa[]` con `{ canal, nombre, mensaje, hogares }`. Los textos se construyen con plantillas locales.
- Apruebe o cancele con un POST sin cuerpo. Use la cookie de sesión y `X-CSRF` en las mutaciones de navegador. La aprobación exige inicio de sesión con rol efectivo de Prevención, que incluye a Admin. Campo, Ciudadanía y el selector de rol de la demo reciben 403 al aprobar. El modo demo permite revisar borradores. Un borrador puede aprobarse una sola vez, vence en 30 minutos y debe generarse de nuevo tras un reinicio o un cambio en el alcance del envío.
- En `simulado` la aprobación queda registrada y se realizan cero solicitudes a Twilio. En `prueba` se usa exclusivamente la lista E.164 de `NOTIF_NUMEROS_PRUEBA`. En `real` el servidor exige además `NOTIF_REAL_CONFIRMADO=1`. Los hogares de la muestra quedan excluidos de los envíos. La llamada se muestra como guion de voz.
- Cada aprobación admite hasta 20 solicitudes a Twilio. Los destinos duplicados en el mismo canal y los que exceden el límite quedan como rechazados. El servicio permite hasta 15 borradores y 3 aprobaciones por minuto en total. Al superar el límite devuelve 429 con `Retry-After`. Si el aviso ya se tramitó, si venció o si cambió el plan, responde 409.
- `GET /api/notificaciones` devuelve `{ avisos, sms_entrantes }`, con hasta 30 registros de cada clase. Cada aviso aprobado registra fecha y usuario, y `resultados[]` incluye `{ canal, telefono, estado, motivo? }`. Los teléfonos están enmascarados. Los estados por destino son `enviado` (Twilio aceptó la solicitud), `rechazado`, `error`, `simulado` y `pendiente` (aprobación en curso). Los envíos inciertos tras una interrupción se muestran como errores y no se reintentan automáticamente.
- El webhook se habilita con `NOTIF_ENTRANTES=1`, recibe `application/x-www-form-urlencoded` y verifica `X-Twilio-Signature` contra la URL pública exacta. Responde 404 si está apagado y 403 si la firma es inválida. [Configuración de Twilio y del webhook](integracion-anexo.md#sms-entrantes).

## Ciclo de alertas, predios y plan territorial

| Ruta | Rol | Qué hace |
|---|---|---|
| `GET /api/monitoreo` | Prevención | Último ciclo: pasos (analizar, medir, alertar, avisar), zonas en alerta y resultado de cada aviso |
| `POST /api/monitoreo/ciclo` | Prevención | Corre el ciclo ahora. En modo prueba envía solo a `NOTIF_NUMEROS_PRUEBA`; en modo real no envía |
| `GET /api/predios?direccion=` | Prevención y Campo | Predios de una dirección (`exacta` o `cercana`), para abrir su tarjeta |
| `GET /api/plan/territorial` | Prevención y Campo | Proyección por zona y plan de acción por proceso de la Ley 1523 |
| `GET /api/documentos/plan` | Prevención y Campo | PDF del plan territorial completo (A4). `?formato=html` devuelve la página |
| `GET /api/documentos/plan/:id_zona` | Prevención y Campo | PDF del plan de una zona |
| `POST /api/documentos/ficha` | Prevención | PDF de la ficha para la familia. Cuerpo: `{id_inmueble, texto, formato}`; `texto` es el de la IA local |
| `POST /api/canales/sendblue/entrante` | SendBlue (cabecera `sb-signing-secret`) | Chat ciudadano por SendBlue: el agente responde por la misma línea |

Detalle y cómo probarlo en [flujo-alertas.md](flujo-alertas.md).

## Escenarios del plan y casos por muestra

| Ruta | Rol | Qué hace |
|---|---|---|
| `GET /api/escenarios?monto=&criterio=&zona=&caso=` | Prevención y Campo | Proyección del plan; con `monto` y rol Prevención, también lo que alcanza, la comparación de criterios y la curva monto → críticos |
| `GET /api/casos` | Prevención | Casos guardados (la muestra del reto primero) con su resumen |
| `POST /api/casos` | Prevención | Crea un caso. Cuerpo: `{nombre, archivos: [{nombre, base64}]}` (un `.zip` o los CSV y el GeoJSON sueltos; `inmuebles.csv` es obligatorio) |
| `GET /api/casos/:id` | Prevención | Plan por zona y contorno de las zonas (las propuestas llevan `propuesta: true`) |
| `GET /api/casos/comparar?ids=a,b` | Prevención | Resumen lado a lado de hasta 4 casos |
| `DELETE /api/casos/:id` | Prevención | Borra un caso (la muestra base no se borra) |

Detalle en [escenarios.md](escenarios.md).

## Campañas, alerta temprana urgente y agente ciudadano

Solo Prevención. Código en `server/campanas/` y `server/canales/`.

**Plantillas** (`/api/campanas/plantillas`): `{ id, nombre, tipo: 'prevencion' | 'alerta', descripcion, textos: { sms?, whatsapp?, llamada? }, urgente?, fabrica, editada? }`. Hay 7 de fábrica (alerta temprana urgente, alerta preventiva, fin de alerta, temporada de lluvias, arroyos limpios, grietas y laderas, no quemar). Las de fábrica se editan y `DELETE` las restaura; las propias se crean y se borran. Se guardan en `data/campanas/plantillas.json` (fuera de git; `CAMPANAS_ARCHIVO` para otra ruta). Variables, todas por barrio: `{barrio}`, `{zonas}`, `{amenaza}`, `{nivel}`, `{accion}`, `{lluvia_mm_h}` (lluvia real de Open-Meteo, ahora o en 24 h), `{umbral_mm_h}`, `{linea_emergencia}` y `{responder}` (cómo escribirle al agente; vacío si `NOTIF_ENTRANTES` no es 1). Una variable desconocida da 400.

**Borrador y aprobación** (`/api/campanas/borrador`, `/api/campanas/:id/aprobar`): mismas reglas que los avisos por zona (vigencia de 30 min, una sola aprobación con sesión y CSRF, 409 si cambió algo, tope diario y límites por minuto). Cada destinatario recibe el texto de su barrio. Con una plantilla `urgente` el orden es llamada, SMS y WhatsApp. La respuesta trae `tipo: 'campana'`, `plantilla`, `barrios`, `canales`, `inscritos`, `hogares`, `intentos`, `rechazados` y `vista_previa[]` con `{ canal, mensaje, ejemplo_barrio, caracteres, max, proveedor, configuracion }`. La campaña queda en la misma bitácora de `GET /api/notificaciones` y se cancela con `POST /api/notificaciones/:id/cancelar`.

**Alerta temprana urgente** (`GET /api/campanas/alerta-urgente`): `{ disponible, zonas: [{ id_zona, nombre_zona, lluvia_mm_h, max_24h_mm_h, umbral_mm_h }], barrios, plantilla: 'alerta-temprana-urgente', canales, mensaje }`. Sin datos de clima: `disponible: false` y el motivo. No envía nada: el panel la usa para llenar el borrador.

**Agente ciudadano** (`server/canales/agente-ciudadano.js`): responde por SMS y WhatsApp (webhook de Twilio en `/api/notificaciones/entrante`) y por llamada (menú por teclado).
- Reglas fijas primero: emergencia (llame al 123), menú (`AYUDA`), `BAJA` (borra el número de las inscripciones, Ley 1581), consejos antes, durante o después por amenaza, riesgo y alerta del barrio (nombrado, deducido de una dirección por el tramo de vía, o el de su inscripción) y cómo reportar.
- Lo demás va a la tarea `preguntar` del rol público, con tope de `AGENTE_CIUDADANO_MS` (9 s por defecto): QVAC Fabric si está elegido y el texto no trae datos de vivienda, hogar, teléfono ni dirección; si no, el modelo local. Si no llega a tiempo, responde con el menú. El número nunca entra al texto de la IA.
- Llamada: `<Gather input="dtmf">` y `<Play>` con audio de la voz local (Supertonic, QVAC); nunca `<Say>` ni reconocimiento de voz en la nube. Opciones: 1 riesgo y alerta del barrio, 2 inundación, 3 deslizamiento, 4 incendio, 9 repetir. Requiere `NOTIF_ENTRANTES=1`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` y `NOTIF_VOZ_URL` (origen público HTTPS); la firma se verifica en cada webhook y sin la voz local responde 503.

## Ejemplos con curl

```bash
B=http://localhost:4321
curl $B/api/estado
curl "$B/api/agregados?por=barrio"
curl "$B/api/alertas/lluvia?fecha_hora=2026-09-20%2013:00"
curl -H "X-Rol: funcionario" "$B/api/inmuebles?zona=ZI-01&nivel=critico"
curl -H "X-Rol: funcionario" $B/api/inmuebles/INM-00062
curl $B/api/inmuebles/INM-00062                     # 403 para el rol público
curl -X POST -H "X-Rol: funcionario" -H "Content-Type: application/json" -d '{"canal":"sms","texto":"riesgo El Mirador"}' $B/api/canales/agente/probar
curl -N -X POST -H "X-Rol: funcionario" -d '{"id_inmueble":"INM-00062"}' $B/api/ia/explicar
curl -N -X POST -H "X-Rol: funcionario" -d '{"id_zona":"ZI-01"}' $B/api/ia/plan-zona
curl -N -X POST -H "X-Rol: funcionario" -d '{"id_inmueble":"INM-00062"}' $B/api/ia/ficha-familia
curl -N -X POST -d '{"pregunta":"¿Cuántas personas están en riesgo crítico en Las Garzas?"}' $B/api/ia/preguntar
```

## IA local con QVAC

Con `QVAC_PROVEEDOR=fabric` (lo recomendado), el texto apto sale a QVAC Fabric del evento y lo de esta sección es el respaldo y la vía de todo lo sensible. Ver [README → IA: QVAC Fabric y local](../README.md#ia-qvac-fabric-y-local).

- Motor: `@qvac/sdk` 0.26, forzado a CPU (`gpuLayers: 0, device: 'cpu'`; la GPU Radeon 780M hace caer el worker).
- Texto: `QWEN3_1_7B_INST_Q4` (ctx 8192) con `/no_think`; se filtran los bloques `<think>`. Contexto corto (menos de ~1.500 tokens) y `predict` ≤ 350.
- Embeddings: `GTE_LARGE_FP16`, máximo ~700 caracteres por documento. QVAC acepta una petición a la vez por modelo, así que embeddings y LLM van en colas separadas.
- Corpus del RAG (`server/ia/corpus.js`): indicadores, modelo, fichas de las 14 zonas (plan + agregados + eventos), barrios, eventos agregados por tipo y año, lluvia, costos y la Ley 1523 de 2012 por artículo (`server/ia/docs/ley1523.txt`). Solo para funcionarios: fichas de los inmuebles críticos (sin hogares ni teléfonos).
- Las explicaciones usan solo los datos del modelo (contribuciones, componentes, medida) y piden al LLM no inventar cifras. La ficha familiar se apoya en una guía fija de preparación por tipo de amenaza.
- Cachés en disco (ignoradas por git): `data/derivados/embeddings_cache.json` y `data/derivados/respuestas_ia.json`. La clave de cada respuesta incluye un hash del prompt: si cambian los datos, se regenera sola.

Tiempos medidos en este equipo (CPU, Ryzen con Radeon 780M):

| Paso | Primera vez | Con caché |
|---|---|---|
| Carga del LLM | 4,0–4,5 s | — |
| Carga de embeddings | 4–11 s | — |
| Índice (257 documentos) | 120 s | 7,8 s |
| Explicar inmueble | 8,5–17 s | ~0 s |
| Plan de zona | 12–21 s | ~0 s |
| Ficha familiar | 19 s | ~0 s |
| Pregunta (RAG) | 4–9 s | ~0 s |

## Voz, reranking, OCR y robustez (QVAC, CPU)

Los modelos base suman **1,73 GB** según los descriptores del SDK. `loadModel()` puede descargarlos al arrancar. Para voz, OCR y reranking, `server/ia/catalogo.js` comprueba la disponibilidad en disco antes de cargar el modelo opcional. Para prepararlo, usa `node scripts/modelos-qvac.js --descargar <id>` o habilita `IA_PERMITIR_DESCARGA=1`. Consulta la [preparación y las pruebas](../README.md#comprobación-desde-cero).

| Función | Archivo | Modelo por defecto | Alternativa (env) | Estado |
|---|---|---|---|---|
| Voz a texto | `server/ia/voz.js` → `transcribir(wav)` | Whisper tiny español Q8_0 (43,5 MB) | `IA_STT_MODELO=small` (264,5 MB) | Tiny medido. Small sin probar |
| Texto a voz | `server/ia/voz.js` → `hablar(texto)` | Supertonic 2 Q8_0, `language: 'es'`, voz `F1` (251,8 MB) | `IA_TTS_MODELO=chatterbox` (T3 + S3Gen Q4_0, 1.133,4 MB) | Supertonic medido. Chatterbox sin probar |
| Reranking | `server/ia/rerank.js` → `reordenar(q, candidatos)` | BGE reranker v2 m3 Q4_K_M (438,4 MB, HF) | `IA_RERANK=auto\|on\|off`, `IA_RERANK_K=12`, `IA_RERANK_UMBRAL=` | Medido |
| OCR | `server/ia/ocr.js` → `extraerTextoOCR(buffer, { tipo, nombre })` | docTR (12,6 MB) | `IA_OCR_MODELO=easyocr` (98,5 MB) | docTR y EasyOCR medidos. EasyOCR sigue como alternativa experimental |
| LLM | `server/ia/recursos.js` → `elegirLLM()` | Qwen3 1.7B | `IA_LLM=auto\|1.7b\|4b`; auto usa 4B solo si está en disco y `assessModelFit` dice que cabe | 1.7B medido. 4B sin probar (2.497,3 MB) |

Consulta las [mediciones de voz, OCR y reranking](arquitectura.md#ia-local-medida-en-este-equipo-cpu-ryzen-7-137-gb-de-ram) y la [suite con QVAC real (`npm run test:qvac`)](../pruebas/README.md).

- **Audio:** el navegador graba con `MediaRecorder`, decodifica y remuestrea a WAV PCM 16 kHz mono (`web/src/lib/voz.ts`). El servidor lo lee en memoria (`server/ia/audio.js`), lo pasa a Whisper como PCM `s16le` y lo descarta. No se guarda el audio ni se registra el texto.
- **Llamadas (simulado):** «Escuchar» en la alerta de lluvia y en la notificación simulada usa `uso: 'alerta' | 'notificacion'`; la respuesta indica que es el audio que ZommIA usaría en las llamadas. No se llama ni se envía nada.
- **Detener:** `stop()` de `useChat` cierra la conexión; `/api/chat` y `/api/ia/*` lo detectan (`res.on('close')`) y llaman a `cancel({ requestId })` de QVAC. Lo generado a medias no entra en la caché.
- **Errores tipados:** `server/ia/errores.js` traduce `ContextOverflowError` (reintento con la mitad del contexto), `WorkerCrashedError` / `ModelHandleInvalidatedError` / `WorkerShutdownError` (recarga del modelo y un reintento), `RequestRejectedByPolicyError` (espera y reintento) y otros a un mensaje en español. Solo se reintenta si todavía no se mostró texto.
- **Card QVAC** (`GET /api/servicios` → `ia`): `modelos[]` con `estado` (`no_descargado | no_cargado | cargando | listo | error | apagado`) y `experimental`, `recursos` (RAM total y libre por `getSystemResources`; con `IA=off`, `node:os`), `llm_elegido`, `rerank`, `cancelaciones`, `reintentos`. Sin rutas de disco ni secretos.
- **Proveedor del LLM:** `QVAC_PROVEEDOR=local` (por defecto) o `fabric`. Para tareas elegibles, Fabric usa HTTPS con SSE hacia `/v1/chat/completions`, con el token en `Authorization`. El protocolo de llama-server es un supuesto nuestro y está **sin probar contra el servidor real**.
- **Medir el reranker:** `node scripts/medir-rerank.js` (top-1 con y sin rerank sobre la base de conocimiento).

## Visitas técnicas (rol campo)

- `estado_estructural`: `Bueno`, `Regular` o `Malo`. `material`: `Bloque/concreto`, `Mixto`, `Bahareque`, `Madera` o `Materiales recuperados`. `tiene_muro` y `requiere_reubicacion`: booleanos. `observaciones`: texto opcional de hasta 1000 caracteres (sin datos personales).
- Se guarda en `data/visitas/visitas.json` (ignorado por git; otra ruta con `VISITAS_ARCHIVO`). Las escrituras van en cola y se reemplaza el archivo de forma atómica.
- Incluya `fotoId` en el registro para asociar una foto previamente guardada del mismo inmueble. Las visitas anteriores conservan su formato.

```bash
curl -s -H "X-Rol: campo" "$B/api/visitas/pendientes?zona=ZD-01"
curl -s -X POST -H "X-Rol: campo" -H "Content-Type: application/json" \
  -d '{"id_inmueble":"INM-00532","estado_estructural":"Malo","material":"Madera","tiene_muro":false,"observaciones":"Grieta en muro posterior","requiere_reubicacion":true}' $B/api/visitas
curl -s -H "X-Rol: campo" $B/api/hogares          # 403
```

## Fotos de visitas y reportes

| Método y ruta | Resultado |
|---|---|
| `POST /api/fotos` | **201** con los metadatos de la foto. Recibe JSON `{ foto, id_inmueble?, compartir_ubicacion?, ubicacion? }`. El análisis se ejecuta en segundo plano |
| `GET /api/fotos?id_inmueble=INM-00532` | Hasta 20 fotos de Campo del inmueble, ordenadas de más reciente a más antigua. Devuelve `[{ id, fecha }]` |
| `GET /api/fotos/:id` | Metadatos, `analisis` y `revision`. Incluye el tipo `campo` o `reporte`, dimensiones, tamaño y ubicación si se compartió |
| `GET /api/fotos/:id/imagen` | Imagen saneada con su tipo MIME |
| `PATCH /api/fotos/:id/revision` | `{ confirmar: true }` para confirmar un resultado automático, o `{ resultado }` para guardar una corrección o revisión manual. Conserva el resultado automático y registra la persona y la fecha de revisión |

Las cinco rutas son internas para Campo y Prevención, incluido Admin. Las peticiones con sesión a `POST` y `PATCH` requieren `X-CSRF`. La imagen y sus metadatos se sirven con `Cache-Control: no-store`. Una foto inexistente devuelve 404. El adjunto al reporte público usa el mismo formato de foto y las mismas reglas de origen y CSRF del servidor.

Envíe `foto` como base64 puro en un cuerpo JSON. El servidor valida la firma y la estructura de JPEG, PNG o WebP estático. Guarda la imagen con nombre aleatorio en `data/fotos/` y elimina EXIF, GPS y otros bloques de metadatos de la imagen. La foto admite hasta 10 MiB y 40 megapíxeles. Los excesos devuelven 413, los formatos no admitidos 415 y una estructura inválida 400. La ubicación se conserva por separado solo al enviar `compartir_ubicacion: true` con `ubicacion: { lat, lon }` numérica y válida.

`analisis` empieza como `{ estado: 'en_proceso' }`. Si faltan los archivos del modelo o se desactiva la visión, pasa a `{ estado: 'sin_modelo' }`. Si se agota el tiempo, se interrumpe un trabajo o el resultado es inválido, queda `{ estado: 'pendiente_revision' }`. En ambos casos la foto sigue disponible para revisión manual. Un resultado automático válido tiene esta forma.

```ts
{
  hallazgos: [{
    tipo: 'grieta' | 'arroyo_obstruido' | 'basura_en_cauce' | 'erosion' |
          'agua_acumulada' | 'humo_o_quema' | 'otro',
    confianza: number // estimación del modelo entre 0 y 1
  }],
  descripcion: string,
  recomendacion: string,
  requiere_visita: boolean
}
```

Visión usa VisionPsy Nano Flash 460M Q4_K_M con proyector Q8_0 en CPU. Sus **411,9 MB** (303,1 MB de pesos y 108,8 MB de proyector) lo colocan entre los pares de visión más pequeños del registro instalado. El ejemplo multimodal del SDK usa SmolVLM2 500M Q8_0, que suma 545,6 MB con su proyector Q8_0. El registro de esta instalación se exporta desde `@qvac/sdk/dist/src/models/registry/index.js`. [Ficha y licencia Apache 2.0 del modelo](https://huggingface.co/qvac/VisionPsy-Nano-460M-Flash).

Los pesos se preparan de forma explícita mediante `node scripts/modelos-qvac.js --descargar visionpsy_nano`. El servidor comprueba ambos archivos en `QVAC_MODELOS_DIR` (por defecto `~/.qvac/models`) y abre rutas locales. Queda por verificar la inferencia real con el modelo descargado, incluida la decodificación de WebP cuando un cliente lo envía directamente por API. El adjuntador web envía JPEG.

- `IA_VISION_MODELO=visionpsy_nano` selecciona el modelo registrado por defecto. Use `off` para desactivar visión. `IA=off` desactiva toda la IA.
- `IA_VISION_TIMEOUT_MS=120000` limita la operación local, incluida la espera de turno y la carga del modelo.
- `FOTOS_DIR` cambia la carpeta de almacenamiento privado.

Para probarlo desde la app, inicie con `IA_VISION_MODELO=off`, entre como Campo, abra **Mapa** y seleccione un inmueble. Guarde una foto en **Evidencia de visita** y compruebe el estado «Pendiente de revisión humana». Use **Confirmar o corregir** para registrar lo observado. El navegador conserva la orientación al comprimir la foto a JPEG con un máximo de 2048 px por lado. Para comprobar la inferencia real, repita con el modelo descargado, una foto no sensible y `IA_VISION_MODELO=visionpsy_nano`.

## GET /api/servicios (solo funcionario)

Estado de servicios e integraciones para la vista **Configuración**. Nunca devuelve el valor de una variable de entorno: solo `{nombre, configurada}`. Campo y público reciben 403.

- `servidor`: estado, activo desde, versión de Node.
- `ia`: motor QVAC, modelos, estado del LLM y de los embeddings, índice, tiempos de carga y `latencia` (media en memoria de las respuestas del chat desde el arranque; `ms_media_ia` solo cuenta las que generó el modelo).
- `territorio`: id, DIVIPOLA, fuente, última carga, registros, resumen de calidad y capas abiertas del POT declaradas en `territorios/<id>.json`.
- `adaptadores`: fuentes de la plantilla con `estado` = `conectado` | `disponible` | `convenio`. Open-Meteo aparece en uso y publica la `fuente` efectiva y `actualizado_en` después de la primera consulta de clima.
- `datos_abiertos`: última consulta de cada fuente de datos.gov.co, sin volver a consultar el portal: `estado` = `en_uso` | `sin_datos` | `sin_respuesta` | `requiere_convenio` | `consultando`, con `dataset`, `licencia` y `actualizado_en`.
- `notificaciones`: modo (`prueba` o `real`), proveedor por canal (ZommIA, Sendblue o Twilio para SMS), si está configurado y los nombres de las variables que faltan (nunca sus valores).
- `cap`: versión CAP 1.2, `status=Exercise` y endpoint de exportación.
- `pwa`: manifest y service worker.

## GET /api/datos-abiertos (solo Prevención)

Contexto del municipio activo con datos abiertos de datos.gov.co, siempre agregados (ver la tabla de fuentes en [integracion.md](integracion-anexo.md#datos-abiertos-conectados-datosgovco)). Campo y Ciudadanía reciben 403.

```json
{ "divipola": "08001", "municipio": "Barranquilla", "portal": "https://www.datos.gov.co",
  "fuentes": [{ "id": "dnp_sisben_grupos", "nombre": "Sisbén IV por grupo (muestra anonimizada)", "entidad": "DNP",
    "dataset": "hq2v-5umk", "licencia": "CC BY-SA 4.0", "url": "https://www.datos.gov.co/d/hq2v-5umk",
    "estado": "en_uso", "consultado_en": "…", "actualizado_en": "2022-06-22T08:57:45.000Z", "origen": "portal",
    "desactualizado": false, "datos": { "corte": "SIV_2022", "personas": 647644, "por_grupo": [{ "grupo": "A", "pct": 14.1 }] } }],
  "convenio": [{ "id": "sisben_nominal", "estado": "requiere_convenio" }, { "id": "catastro_predio", "estado": "requiere_convenio" }] }
```

`estado`: `en_uso` (hay dato), `sin_datos` (el portal respondió sin registros del municipio), `sin_respuesta` (no respondió y no hay copia guardada; `datos` es `null`). `origen`: `portal`, `cache` o `cache_vencida` (copia guardada cuando el portal no responde; `desactualizado: true`). Sin DIVIPOLA en el territorio responde 503 `DATOS_ABIERTOS_SIN_TERRITORIO`.

`GET /api/datos-abiertos/:fuente` devuelve una sola fuente con la misma forma (404 si no existe).

## Login, sesiones y usuarios (`server/auth/`)

Todo local: usuarios, sesiones y auditoría en SQLite (`node:sqlite`, archivo `AUTH_DB`, por defecto `data/auth/auth.db`, fuera de git). Contraseñas con scrypt y sal por usuario. Sin proveedor externo.

- **Cookie** `tp_sesion`: `HttpOnly; SameSite=Lax; Path=/; Max-Age` = `SESION_HORAS` (8 h por defecto). En la base solo queda el sha256 del token. `COOKIE_SEGURA=1` agrega `Secure` (detrás de HTTPS).
- **CSRF.** Con sesión, `POST`, `PATCH`, `PUT` y `DELETE` requieren **`X-CSRF`** con el valor de `tp_csrf` (accesible a JavaScript), salvo `POST /api/auth/login`. Un token ausente o incorrecto responde **403**. Si la petición incluye `Origin`, debe coincidir con el host de la petición o figurar en `CORS_ORIGINS`.
- **Sesión vencida, cerrada, de un usuario desactivado o al que le cambiaron el rol** → **401** `{ error, sesion_vencida: true }` en cualquier ruta `/api` y se borran las cookies. Sin cookie se sigue como público.
- **Límite de intentos:** 5 fallos por usuario e IP (o 30 por IP) en 15 min → **429** con `Retry-After`.
- **Clave temporal:** el usuario creado o reseteado por el admin entra con `debe_cambiar: true` y rol de datos `publico` hasta cambiarla.
- **Cabeceras de seguridad** en todas las respuestas: `X-Frame-Options: DENY`, `Content-Security-Policy: frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self'`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: same-origin`, `Permissions-Policy` (cámara, micrófono y ubicación solo para la propia app) y `Cross-Origin-Opener-Policy: same-origin`. Con `COOKIE_SEGURA=1`, además `Strict-Transport-Security`. Resumen en [seguridad.md](seguridad.md).
- **Primer admin:** `node scripts/crear-admin.js` (la contraseña se escribe en la terminal, sin eco). Opcional: `ADMIN_USUARIO`/`ADMIN_CLAVE` en `.env` (solo si no hay ningún admin; debe cambiarla al entrar).

| Método y ruta | Quién | Cuerpo → respuesta |
|---|---|---|
| `GET /api/auth/yo` | todos | `{ autenticado, usuario, rol, demo, admin, debe_cambiar }` |
| `POST /api/auth/login` | todos | `{ usuario, clave }` → lo mismo que `yo` + `csrf`, `expira_en`. 401 si falla, 429 si está bloqueado |
| `POST /api/auth/logout` | todos | `{ ok: true }`; invalida la sesión en el servidor |
| `POST /api/auth/clave` | con sesión | `{ actual, nueva }` (mínimo 10 caracteres) → `yo` |
| `GET /api/usuarios` | admin | `Usuario[]` (nunca el hash) |
| `POST /api/usuarios` | admin | `{ usuario, nombre, rol }` → 201 `{ usuario, clave_temporal }` (la clave se muestra una sola vez). 409 si existe |
| `PATCH /api/usuarios/:id` | admin | `{ nombre?, rol?, activo? }` → `Usuario`. No puede quitarse su propio admin ni dejar el sistema sin admin activo |
| `POST /api/usuarios/:id/reset` | admin | → `{ usuario, clave_temporal }`; cierra sus sesiones |
| `GET /api/auditoria?n=200` | admin | `[{ fecha, actor, accion, objetivo, detalle, ip }]`: login, login_fallido, login_bloqueado, logout, clave_cambiada, usuario_creado/editado/desactivado/activado, clave_reseteada, admin_inicial |

`Usuario = { id, usuario, nombre, rol: 'admin'|'prevencion'|'campo', activo, debe_cambiar, creado_en, actualizado_en, ultimo_ingreso }`. Sin sesión, `/api/usuarios` y `/api/auditoria` → 401; con sesión que no es admin → 403.

```bash
B=http://localhost:4321
curl -c c.txt -H 'Content-Type: application/json' -d '{"usuario":"ana.perez","clave":"…"}' $B/api/auth/login
curl -b c.txt $B/api/inmuebles                                  # rol desde la sesión
curl -b c.txt -X POST -H "X-CSRF: $(awk '/tp_csrf/{print $7}' c.txt)" $B/api/auth/logout
```

## Historial de conversaciones del Asistente (`/api/conversaciones`)

Cada conversación del chat guarda sus mensajes y los paneles que abrió (`server/conversaciones/`, SQLite local en `CONV_DB`, por defecto `data/conversaciones/conversaciones.db`, fuera de git).

- **Dueño:** con sesión, el usuario; en modo demo sin sesión, el rol de la cabecera `X-Rol`. Sin sesión y fuera de demo → **401** (la app guarda en el navegador).
- **Atada al rol de datos con que se creó:** si a un usuario le cambian el rol, no vuelve a ver respuestas que su rol nuevo no puede ver.
- **CSRF y origen:** las mutaciones pasan por las mismas reglas de `server/auth` (cabecera `X-CSRF` con sesión).
- Límites: título de 120 caracteres, 200 mensajes y 12 paneles por conversación, 300 conversaciones por dueño, cuerpo de 1 MB. Una conversación ajena o inexistente responde **404**.

| Método y ruta | Cuerpo → respuesta |
|---|---|
| `GET /api/conversaciones` | `[{ id, titulo, fijada, creada_en, actualizada_en, n_mensajes }]`, fijadas primero y luego por fecha |
| `POST /api/conversaciones` | `{ titulo?, mensajes?, paneles? }` → 201 conversación completa |
| `GET /api/conversaciones/:id` | `{ id, titulo, fijada, creada_en, actualizada_en, mensajes, paneles }` |
| `PATCH /api/conversaciones/:id` | `{ titulo?, fijada?, mensajes?, paneles? }` → conversación. Solo cambiar `mensajes` actualiza la fecha |
| `DELETE /api/conversaciones/:id` | `{ ok: true }` |

`paneles = [{ id, params }]`, por ejemplo `[{ "id": "plan", "params": { "zona": "ZI-06" } }]` (solo valores simples).
