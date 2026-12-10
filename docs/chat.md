# Chat que maneja el mapa: `POST /api/chat`

Contrato entre el servidor (`server/api/chat.js`) y la interfaz. Este ejemplo usa `useChat` de `@ai-sdk/react` en modo demo.

```ts
import { useChat } from '@ai-sdk/react';
import { DefaultChatTransport } from 'ai';

const { messages, sendMessage, status } = useChat<ChatMensaje>({
  transport: new DefaultChatTransport({ api: '/api/chat', headers: { 'X-Rol': rol } }),
  onData: (parte) => {            // llega ANTES que el texto: mover el mapa aquí
    if (parte.type === 'data-accion') aplicarAccion(parte.data);
  },
});
```

- **Petición**: el cuerpo estándar de `useChat`, `{ id, messages: UIMessage[], trigger, messageId }`. El servidor solo lee el **último mensaje `role: 'user'`** (sus partes `type: 'text'`, hasta 500 caracteres). Acepta cuerpos de hasta 4 MB, porque `useChat` reenvía todo el historial con las tarjetas.
- **Rol.** Con sesión se usa `tp_sesion` y el POST requiere `X-CSRF`. En demo sin sesión se admite `X-Rol: funcionario | campo | publico`. Sin sesión ni rol válido de demo, el rol es `publico`. La respuesta trae `X-Rol-Efectivo`. [Login y sesiones](api.md#login-sesiones-y-usuarios-serverauth).
- **Respuesta**: protocolo de stream de mensajes UI del AI SDK v7 (SSE, cabecera `x-vercel-ai-ui-message-stream: v1`), generado con `createUIMessageStream` + `pipeUIMessageStreamToResponse`.
- **Errores antes del stream.** Un mensaje de usuario ausente o un JSON inválido devuelve 400 con `{ error }`. Si se supera el límite del cuerpo, el lector marca 413 y puede cerrar la conexión antes de enviar el error.

## Orden de las partes

```
start → data-accion → data-tarjeta → data-fuentes → text-start → text-delta… → text-end → finish → [DONE]
```

- Las partes `data-*` salen **antes** del texto, en los primeros milisegundos. El mapa debe reaccionar en `onData`.
- No todas las intenciones emiten las tres partes `data-*` (ver la tabla).
- Cada parte `data-*` lleva `id` fijo (`'accion'`, `'tarjeta'`, `'fuentes'`), así que hay como máximo una de cada tipo por mensaje.
- El texto generado se transmite por fragmentos. QVAC usa el LLM local por defecto. Con Fabric, solo delega las tareas de texto elegibles. También puede resolver la respuesta con reglas, caché o una plantilla armada con los mismos datos. [Flujo local y Fabric](arquitectura.md#diagrama-ruta-de-datos-e-inferencia).
- El texto puede traer **negritas en Markdown** (`**así**`) y citas `[n]` que apuntan a `data-fuentes`.

## Intenciones (enrutador determinista, sin LLM)

Si el mensaje empieza con **«/»**, se lee como comando antes que cualquier palabra clave (ver «Comandos»). Si no, el texto se normaliza (sin tildes, en minúsculas) y se evalúa en este orden:

| # | Intención | Se activa con | Partes `data-*` | Texto |
|---|---|---|---|---|
| 1 | `inmueble` | `INM-00352`, `inm 352`, `inmueble 352`, `predio 352` | funcionario: `accion` + `tarjeta` (`inmueble`) + `fuentes`. publico: solo `tarjeta` (`aviso_privacidad`) | funcionario: explicación de QVAC (tarea `explicar`). publico: aviso de la Ley 1581 |
| 1b | `calidad` | `/calidad`, `¿qué errores tenía la data?`, `errores`, `la data`, `calidad de los datos`, `duplicados`, `validación`, `correcciones`, `confiable(s)`, `inconsistencias`; con zona o barrio (`¿qué tan confiables son los datos de ZI-06?`) se centra en esa zona | `accion` (`general`, o `zona` si se nombra) + `tarjeta` (`calidad`) + `fuentes` | Texto fijo con reglas (sin LLM): errores por tipo, corregidos/imputados/excluidos/marcados, cifras antes y después de validar y zona menos confiable |
| 2 | `propagacion` | `hasta dónde llega`, `si se desborda`, `si se incendia`, `si se derrumba`, `efecto cascada`, `en cascada`, `propagación`, `qué viviendas caen…` | `accion` + `tarjeta` (`propagacion`) + `fuentes`. Sin cálculo: solo `accion` de tipo `zona` | QVAC: dónde empieza, hasta dónde llega y qué medida corta la cadena. Sin cálculo: «Cálculo no disponible…» |
| 3 | `lluvia` | `llueve`, `lluvia`, `aguacero`, `alerta`, `precipitación`, `tormenta`, `47 mm`, `30 milímetros` | `accion` + `tarjeta` (`lluvia`) | Texto fijo con reglas (sin LLM) |
| 4 | `zona` | id `ZI-01`, `zi 1`, `ZD-03`; nombre de zona (`Humedal Norte`) o de barrio (`San Isidro`) | `accion` + `tarjeta` (`plan`) + `fuentes` | Justificación de QVAC (tarea `planZona`). Ambos roles |
| 5 | `filtrar` | `inundación`, `cauce`, `arroyo`, `río` / `ladera`, `deslizamiento`, `derrumbe` / `incendio`, `forestal`, `cobertura vegetal`; con una palabra como `zonas`, `muestra`, `ver`, `mapa`, `dónde`, o en un mensaje de 4 palabras o menos. `todas las zonas` | `accion` + `tarjeta` (`zonas`) + `fuentes` | Resumen de QVAC |
| 6 | `indicadores` | `indicadores`, `cómo vamos`, `meta`, `resumen`, `panorama`, `en general`, `balance` | `accion` + `tarjeta` (`indicadores`) + `fuentes` | Resumen de QVAC |
| 1b | `que_reviso` | `¿qué reviso en INM-00532?`, `checklist`, o cualquier inmueble en el rol campo | `accion` (`inmueble`) + `tarjeta` (`checklist`). publico: `aviso_privacidad` | Reglas: puntos a revisar según la amenaza. **Supuesto nuestro**, no el formato oficial del SGC |
| 2a | `calidad` | `calidad de datos`, `¿qué errores tenía la data?`, `qué se corrigió` | `tarjeta` (`calidad`, resumen sin ejemplos) | Reglas |
| 2b | `visitas` | `¿qué visito hoy en ZD-01?`, `visitas pendientes` (zona por id o por barrio) | `accion` (`filtrar`) + `tarjeta` (`visitas`, 10 primeras, con `total`). publico: solo texto | Reglas |
| 2c | `mi_barrio` | `mi barrio …`; en el rol publico, cualquier barrio nombrado | `accion` (`zona` o `filtrar`) + `tarjeta` (`mi_barrio`) | Reglas, lenguaje simple: viviendas en riesgo alto o muy alto, alerta de lluvia y qué hacer antes y durante |
| 0 | `herramienta` | Antes de todo: `decidirPorReglas` (server/ia/agente-chat.js) reconoce «pdf/descargar el plan», una dirección («calle 60 # 28-12»), «barrio X» y «abre la ficha de INM-…». Corre la herramienta con el motor local | `accion` + `tarjeta` (`documento`, `direccion` o `barrio`) + `herramienta` | Reglas; en barrio para Prevención, análisis con IA |
| 6b | `plan_territorial` | `/prevencion`, «plan de prevención», «plan territorial» | `accion` (`abrir_panel` plan-territorial) + `tarjeta` (`documento`) | Reglas: 3 zonas prioritarias |
| 6c | `ayuda` | `/ayuda`, «ayuda», «qué puedes hacer», «comandos» | — | Lista de comandos del rol |
| 7 | `preguntar` | Todo lo demás | solo `fuentes` | RAG de QVAC (tarea `preguntar`) con citas `[n]`. En rol publico el contexto solo tiene documentos agregados |

- Si el mensaje nombra un barrio y una amenaza, se elige la zona de esa amenaza (por ejemplo, «incendio en Puerto Nuevo» da `ZF-02`). Si el barrio está en varias zonas, gana la de mayor prioridad del plan.
- Inmueble o zona inexistente: solo texto, sin partes `data-*`.
- Propagación: la zona sale del mensaje (id, nombre o barrio). Si no se nombra ninguna, se usa la zona más prioritaria de la amenaza deducida del mensaje («si se desborda» → inundación, «si se incendia» → incendio, «si se derrumba» → deslizamiento) o, en último caso, la primera del plan.
- El cálculo de propagación viene de `datos.propagacion` (`server/datos/propagacion.js`, en construcción en main). Mientras no exista, la intención responde «Cálculo no disponible» y mueve el mapa a la zona.

### Pedirlo con palabras, sin «/»

Todo lo que hacen los comandos también se puede pedir con palabras. Las frases típicas las resuelve `decidirPorReglas` ([`server/ia/agente-chat.js`](../server/ia/agente-chat.js)) sin esperar a la IA, así que funcionan aunque QVAC no esté cargado. Algunos ejemplos:

- «¿qué alcanzo a hacer con 8 mil millones?»;
- «¿cuánta plata necesito para bajar los críticos a la mitad?»;
- «muéstrame el antes y después del plan en San Isidro» (la zona también se reconoce por su nombre o por un barrio suyo);
- «somos dos y alcanzamos 12 visitas diarias» (en Campo);
- «genera el documento del plan de prevención»;
- «háblame de Rebolo»;
- «quiero subir una muestra nueva».

Lo que las reglas no reconocen lo decide la IA: QVAC Fabric primero y el modelo local de respaldo. [`test/lenguaje-natural.test.js`](../test/lenguaje-natural.test.js) prueba 42 formas de pedir las herramientas. Las preguntas de presupuesto o proyección también abren el panel «Escenarios» junto al mapa ([escenarios.md](escenarios.md)).

## Formato de cada parte

### `data-accion`: qué hace el mapa

```ts
type Bbox = [minLon: number, minLat: number, maxLon: number, maxLat: number]; // WGS84, 5 decimales

type Accion =
  | { tipo: 'filtrar'; amenaza: 'inundacion' | 'deslizamiento' | 'incendio_forestal' | 'todas'; zonas: string[]; bbox: Bbox | null }
  | { tipo: 'inmueble'; id: string; lat: number; lon: number; id_zona: string }   // solo rol funcionario
  | { tipo: 'zona'; id_zona: string; bbox: Bbox | null }
  | { tipo: 'general' }                                                              // vista general, sin filtro
  | { tipo: 'propagacion'; id_zona: string; geojson: GeoJSON.FeatureCollection | null; bbox: Bbox | null }
  | { tipo: 'lluvia'; zonas_en_alerta: string[]; mm: number;
      origen: 'usuario' | 'estaciones';   // 'usuario': el mm vino en el mensaje; 'estaciones': hora de más lluvia del mes
      fecha_hora: string | null }         // 'YYYY-MM-DD HH:mm' cuando origen = 'estaciones'
  // Del agente (server/ia/herramientas.js):
  | { tipo: 'abrir_panel'; panel: string; id_zona?: string; direccion?: string }
  | { tipo: 'punto'; lon: number; lat: number; zoom?: number; bbox?: Bbox; etiqueta?: string } // dirección o centro de un barrio: pin en el mapa
  | { tipo: 'documento'; ruta: string; nombre: string; titulo: string }                       // la web descarga el PDF de /api/documentos
  // 'inmueble' puede traer abrir: true (herramienta abrir_inmueble): además abre el detalle.
```

- `zonas` en `filtrar` va en orden de prioridad del plan.
- `bbox` cubre los polígonos y cauces de las zonas (de `GET /api/zonas`).
- En `propagacion`, `bbox` cubre el `geojson` (o la zona si no hay geometría). En rol publico el `geojson` llega **sin** elementos `Point`/`MultiPoint` ni elementos con `id_inmueble`; a las propiedades restantes se les quitan `id_inmueble`, `lat`, `lon`, `latitud`, `longitud` y teléfonos.
- En `lluvia` con origen `estaciones`, `mm` es la lluvia más alta entre las estaciones en esa hora.

### `data-tarjeta`: tarjeta que se pinta en el chat

```ts
type Tarjeta =
  | { tipo: 'zonas'; datos: TarjetaZona[] }
  | { tipo: 'inmueble'; datos: InmuebleRiesgo }          // completo, sin `hogares`; solo rol funcionario
  | { tipo: 'aviso_privacidad'; datos: { mensaje: string } }
  | { tipo: 'plan'; datos: ZonaPlan }                    // completo, igual que en GET /api/plan
  | { tipo: 'indicadores'; datos: Indicadores }          // completo, igual que en GET /api/indicadores
  | { tipo: 'lluvia'; datos: FilaLluvia[] }
  | { tipo: 'propagacion'; datos: TarjetaPropagacion }
  | { tipo: 'calidad'; datos: TarjetaCalidad }
  | { tipo: 'documento'; datos: { ruta: string; nombre: string; titulo: string } }   // /pdf y /prevencion; no se pinta para Ciudadanía
  | { tipo: 'direccion'; datos: DireccionChat }   // /direccion: exposición del punto, zona, entorno real (barrio, arroyos, plan comunitario)
  | { tipo: 'barrio'; datos: BarrioChat }         // /barrio: POT real + cifras agregadas de la muestra + zonas. Tipos en web/src/lib/chat.ts
  | { tipo: 'presupuesto'; datos: Presupuesto }    // /presupuesto (solo Prevención)
  | { tipo: 'proyeccion'; datos: ProyeccionPlan }  // /proyeccion (Prevención y Campo)
  | { tipo: 'plan_visitas'; datos: PlanVisitas };  // /ruta y /plan en Campo       // GET /api/calidad sin `registro` ni `ejemplo` + id_zona; funcionario: + registro (máx. 50)

interface TarjetaZona {
  id_zona: string; nombre_zona: string; tipo_amenaza: string;
  criticos: number; inmuebles: number; personas: number;
  medida_principal: 'reubicar' | 'mitigar' | 'vigilar' | 'comunicar'; orden: number;
}

interface FilaLluvia {
  id_zona: string; nombre_zona: string; tipo_amenaza: string;
  umbral: number;            // mm/h de la zona (umbral_lluvia_mm_h)
  mm: number | null;         // lluvia comparada (null: la estación no tiene dato en esa hora)
  pct_umbral: number | null; // 100 * mm / umbral, redondeado
  en_alerta: boolean;        // mm >= umbral
  accion: string | null;     // ZonaPlan.alerta_temprana.accion (modelo 1.2.0)
  estacion?: string;         // solo si origen = 'estaciones'
  fecha_hora?: string;       // solo si origen = 'estaciones'
}

// Resultado de server/datos/propagacion.js más tres agregados que calcula el chat.
interface TarjetaPropagacion {
  id_zona: string; tipo_amenaza: string;
  origen: unknown;                       // tal cual lo entrega datos.propagacion
  expuestas?: { id_inmueble: string; lat: number; lon: number; salto: number; distancia_m: number; nivel: Nivel }[]; // SOLO funcionario
  viviendas_expuestas: number; personas_expuestas: number;
  vulnerables_expuestos: unknown; fuera_de_la_zona: unknown; historico: unknown;
  corta_la_cadena: { medida: string; descripcion: string; fuente: string };
  supuestos: unknown;
  geojson: GeoJSON.FeatureCollection | null; // en publico, el mismo filtrado que data-accion
  // agregados del chat (ambos roles):
  expuestas_por_salto: { salto: number; viviendas: number }[];
  expuestas_por_nivel: Partial<Record<Nivel, number>>;
  distancia_max_m: number;
}
```

- En rol publico la tarjeta de propagación no trae `expuestas`, y de cualquier objeto anidado se quitan `id_inmueble`, `id_hogar`, `lat`, `lon`, `latitud`, `longitud` y teléfonos. Para pintar el avance, usar `expuestas_por_salto` y `expuestas_por_nivel`.
- `InmuebleRiesgo`, `ZonaPlan` e `Indicadores` son los del contrato (`contrato/CONTRATO.md`), con los campos del modelo 1.2.0 (`categoria_oficial`, `fragilidad_sgc`, regla `R1M`, `alerta_temprana`, `categorias_oficiales` y `capa_oficial`).
- La tarjeta de lluvia solo trae zonas con umbral: las de incendio no lo tienen. Las filas en alerta van primero y, dentro de cada grupo, de mayor a menor `pct_umbral`.
- **Botón de notificaciones**: la tarjeta de lluvia puede mostrar, por zona, un botón que llame a `POST /api/notificaciones/simular` con `{ id_zona }` y la cabecera `X-Rol: funcionario`. El chat no simula nada. En rol publico ese endpoint responde 403: ocultar el botón.

### `data-fuentes`: fuentes del texto

```ts
type Fuentes = {
  n: number;          // número de la cita [n] en el texto
  fuente: string;     // nombre legible
  id?: string;        // solo en `preguntar` (id del documento del corpus)
  extracto?: string;  // solo en `preguntar` (primeros 200 caracteres)
  score?: number;     // solo en `preguntar` con embeddings (similitud coseno)
  tipo?: string;      // solo en `preguntar`: tipo del documento del corpus ('kb', 'zona', 'barrio', …)
  kb_id?: string;     // si viene de la base de conocimiento: id del documento en /api/kb
  url?: string | null;     // enlace a la fuente original (la interfaz lo abre desde la cita)
  entidad?: string | null; // entidad que emite el documento
}[];
```

**Base de conocimiento.** Las preguntas libres (`preguntar`) buscan también en `data/kb/` (normas, guías, protocolos; ver `GET /api/kb` en docs/api.md) y citan el documento y su sección, p. ej. «Ley 1523 de 2012, ARTÍCULO 3o». Ciudadanía (`publico`) solo recibe documentos con `visibilidad: publica`; Campo también ve los internos de la base, pero no fichas de inmuebles; Prevención ve todo. La regla está en `puedeVerDoc` (`server/api/permisos.js`).

### Metadatos del mensaje (`message.metadata`)

`start` y `finish` llevan `messageMetadata`. El cliente los ve fusionados en `message.metadata`:

```ts
interface ChatMetadata {
  intencion: 'filtrar' | 'inmueble' | 'zona' | 'indicadores' | 'lluvia' | 'propagacion' | 'preguntar';
  rol: 'funcionario' | 'publico';
  // los siguientes llegan con `finish`:
  origen?: 'qvac' | 'cache' | 'plantilla' | 'reglas' | 'privacidad' | 'sin_datos' | null;
  modelo?: string | null;        // 'Qwen3 1.7B Instruct Q4 (QVAC, CPU)' o null si fue plantilla
  busqueda?: 'embeddings' | 'palabras'; // solo en `preguntar`
  ms?: number;                   // tiempo total en el servidor
  ms_primer_data?: number | null;
  ms_primer_texto?: number | null;
}
```

### Tipo del mensaje para `useChat`

```ts
import type { UIMessage } from 'ai';

export type ChatMensaje = UIMessage<ChatMetadata, {
  accion: Accion;
  tarjeta: Tarjeta;
  fuentes: Fuentes;
}>;
// En message.parts: { type: 'data-accion', id: 'accion', data: Accion }, { type: 'data-tarjeta', ... }, { type: 'text', text }
```

## Privacidad (Ley 1581 de 2012)

En rol `publico`:

- Nunca se envía `InmuebleRiesgo`, hogares ni coordenadas de inmuebles. Una pregunta por un inmueble responde solo con `aviso_privacidad`, sin decir si el inmueble existe ni en qué zona está.
- `zonas`, `plan`, `indicadores` y `lluvia` son agregados por zona, los mismos que ya expone la API pública.
- En `preguntar`, el contexto de QVAC solo incluye documentos agregados (`publico: true`) y la instrucción de no dar datos de una vivienda concreta.

Los hogares nunca van en el chat, ni siquiera al funcionario: para ellos está `GET /api/inmuebles/:id`.

## Ejemplos

```bash
curl -N http://localhost:4321/api/chat -H 'Content-Type: application/json' -H 'X-Rol: funcionario' \
  -d '{"messages":[{"id":"1","role":"user","parts":[{"type":"text","text":"muéstrame las zonas de inundación"}]}]}'
```

```
data: {"type":"start","messageMetadata":{"intencion":"filtrar","rol":"funcionario"}}
data: {"type":"data-accion","id":"accion","data":{"tipo":"filtrar","amenaza":"inundacion","zonas":["ZI-01","ZI-07","ZI-05","ZI-04","ZI-02","ZI-03","ZI-06"],"bbox":[-74.86528,10.9282,-74.76737,11.04368]}}
data: {"type":"data-tarjeta","id":"tarjeta","data":{"tipo":"zonas","datos":[{"id_zona":"ZI-01","nombre_zona":"Inundación San Isidro - La Esperanza","tipo_amenaza":"inundacion","criticos":20,"inmuebles":95,"personas":497,"medida_principal":"mitigar","orden":1}, …]}}
data: {"type":"data-fuentes","id":"fuentes","data":[{"n":1,"fuente":"Plan por zona (modelo de riesgo)"}]}
data: {"type":"text-start","id":"texto-0"}
data: {"type":"text-delta","id":"texto-0","delta":"En el mapa quedan 7 zonas"}
…
data: {"type":"text-end","id":"texto-0"}
data: {"type":"finish","messageMetadata":{"intencion":"filtrar","rol":"funcionario","modelo":"Qwen3 1.7B Instruct Q4 (QVAC, CPU)","origen":"qvac","ms":12146,"ms_primer_data":3,"ms_primer_texto":4013}}
data: [DONE]
```

Rol publico preguntando por un inmueble:

```
data: {"type":"start","messageMetadata":{"intencion":"inmueble","rol":"publico"}}
data: {"type":"data-tarjeta","id":"tarjeta","data":{"tipo":"aviso_privacidad","datos":{"mensaje":"Por la Ley 1581 de 2012 (protección de datos personales), en el rol público solo se muestran cifras agregadas por zona o barrio. …"}}}
data: {"type":"text-start","id":"texto-0"}
data: {"type":"text-delta","id":"texto-0","delta":"Por la Ley 1581 de 2012 … Puedo mostrarle, en cambio, el plan y las cifras de una zona o de un barrio …"}
data: {"type":"text-end","id":"texto-0"}
data: {"type":"finish","messageMetadata":{"intencion":"inmueble","rol":"publico","origen":"privacidad", …}}
data: [DONE]
```

## Tiempos medidos (CPU, QVAC listo, en `localhost`)

| Intención | Primera parte `data-*` | Primer token de texto | Total |
|---|---|---|---|
| `filtrar` (QVAC) | 3–16 ms | 4,0–8,0 s | 12–19 s |
| `zona` (QVAC) | 4 ms | 11,7 s | 31 s |
| `indicadores` (QVAC) | 1 ms | 2,6 s | 14 s |
| `inmueble` (QVAC) | 1 ms | 5,2 s | 23 s |
| `preguntar` (QVAC + embeddings) | 90–200 ms | 6,7–8,9 s | 10–12 s |
| `lluvia` (reglas) | 1–3 ms | 1–3 ms | < 5 ms |
| `propagacion` sin cálculo (respaldo) | 7 ms | 7 ms | < 10 ms |
| Cualquiera ya en caché | 0–1 ms | 1–2 ms | < 5 ms |

Son tiempos medidos en el servidor (`messageMetadata`). Desde el cliente hay que sumar unos 60–120 ms de conexión. Antes del primer token, la mayor parte del tiempo se va en procesar el prompt (prefill) en CPU. QVAC atiende una generación a la vez, así que dos chats simultáneos se ponen en cola. Para la demo conviene arrancar con `IA_PRECALENTAR=n` o repetir antes las preguntas del guion: desde la segunda vez salen de la caché.

## Roles y lenguaje

- **funcionario** (Prevención): todo lo anterior. La tarjeta de lluvia trae «Descargar alerta CAP».
- **campo**: `inmueble` se responde como `que_reviso` (sin explicación de puntaje ni hogares). La tarjeta `visitas` trae «Registrar visita» (formulario en Sheet → `POST /api/visitas`).
- **publico** (Ciudadanía): sin jerga. `zona`, `indicadores` y `lluvia` responden con texto fijo en lenguaje simple (nada de «puntaje», «R1M», «exposición» ni «componentes»; niveles «muy alto», «alto», «medio» y «bajo»). «¿Qué hago…?» da consejos de antes y durante.
- Si QVAC no da el primer token en **45 s** (`CHAT_LIMITE_IA_MS`), se responde con la plantilla armada con los mismos datos.

### Tarjetas nuevas

```ts
| { tipo: 'visitas'; datos: (InmuebleCampo & { motivos: string[]; visita_registrada: {...} | null })[]; total: number; id_zona: string | null; nombre_zona: string | null }
| { tipo: 'checklist'; datos: { inmueble: InmuebleCampo & { motivos }; amenaza: string; items: { tema; pregunta; dato }[]; nota: string; visita_registrada: Visita | null } }
| { tipo: 'mi_barrio'; datos: { barrio; localidad; viviendas; personas; viviendas_alto_o_muy_alto; nivel: 'muy alto' | 'alto' | 'medio' | 'bajo';
    por_nivel: { muy_alto; alto; medio; bajo }; zonas: { id_zona; nombre_zona; tipo_amenaza; viviendas; alerta_lluvia; accion_alerta }[];
    fecha_lluvia; que_hacer: { tipo_amenaza; antes: string[]; durante: string[] }[]; linea_emergencias: '123' } }
| { tipo: 'ficha'; datos: InmuebleRiesgo }        // /ficha, solo funcionario: la interfaz abre la ficha imprimible
| { tipo: 'calidad'; datos: ResumenCalidad }      // sin registro ni ejemplos
```

`data-accion` admite además `{ tipo: 'descargar'; url: string; nombre: string }` (`/alerta-cap`): la interfaz descarga el XML.

El nivel del barrio es **supuesto nuestro**: muy alto si ≥ 50 % de sus viviendas está en riesgo alto o crítico, alto si ≥ 25 %, medio si ≥ 10 % y bajo en otro caso.

## Comandos

| Comando | Roles | Hace |
|---|---|---|
| `/zona ZI-01` o `/zona San Isidro` | todos | `zona` |
| `/inmueble INM-00352` | funcionario, campo | `inmueble` (campo: `que_reviso`) |
| `/plan [zona]` | todos | sin zona, `filtrar` todas; con zona, `zona` |
| `/indicadores` | todos | `indicadores` |
| `/lluvia [mm]` | todos | `lluvia` |
| `/propagacion [zona]` | todos | `propagacion` |
| `/ficha INM-00352` | funcionario | Ficha para la familia (tarea `fichaFamilia`) + tarjeta `ficha` |
| `/alerta-cap [zona]` | todos | `data-accion` `descargar` de `/api/alertas/lluvia/cap` |
| `/visitas [zona]` | funcionario, campo | `visitas` |
| `/reviso INM-00532` | funcionario, campo | `que_reviso` |
| `/calidad` | todos | `calidad` |
| `/barrio San Isidro` | todos | Ciudadanía con un barrio de la muestra: `mi_barrio`. Si no, herramienta `consultar_barrio` (POT real + cifras agregadas + zonas). Prevención recibe además un análisis del barrio con IA (tarea `analisisBarrio`, apta para Fabric) |
| `/direccion Calle 72 # 46-30` | todos | Herramienta `consultar_direccion`: el mapa marca el punto y la tarjeta `direccion` dice la exposición, la zona, los arroyos y el plan comunitario. Prevención y Campo pueden abrir desde ahí el panel «Predio por dirección» |
| `/pdf [zona]` | funcionario, campo | Herramienta `descargar_plan_pdf`: sin zona, el plan territorial completo; con zona (id o nombre), el plan de gestión del riesgo de esa zona. Acción `documento` (la descarga empieza sola) + tarjeta `documento` |
| `/prevencion` | funcionario, campo | `plan_territorial`: abre el panel «Plan territorial», resume las 3 zonas prioritarias y ofrece el PDF. Ciudadanía recibe un aviso de privacidad |
| `/proyeccion [zona] [monto]` | funcionario, campo | Herramienta `proyectar_plan`: qué pasa si se aplica el plan (antes y después por nivel, vulnerables en crítico, R = A × V × E por medida, afectados por año). Tarjeta `proyeccion`. Ver [escenarios.md](escenarios.md) |
| `/presupuesto 5.000 millones [eficiencia\|vulnerables]` | funcionario | Herramienta `simular_presupuesto`: qué zonas y viviendas alcanza a financiar el monto, cuántos críticos y vulnerables bajan, qué queda pendiente y la comparación de los 3 criterios. Tarjeta `presupuesto` + recomendación con IA (`analisisEscenario`) |
| `/ruta [zona] [visitas por día] [días]` | campo, funcionario | Herramienta `plan_visitas`: jornadas según la capacidad, en rutas cortas, con km y horas. Tarjeta `plan_visitas`. Solo modelo local (lleva `INM-`) |
| `/plan [zona]` en Campo | campo | En el rol Campo, «su plan» es el de visitas: va a `plan_visitas` |
| `/ayuda` | todos | Lista lo que puede hacer el asistente y los comandos del rol |

Un comando desconocido o no permitido para el rol responde solo con texto y la lista de comandos disponibles. La interfaz muestra un menú de autocompletado al escribir «/» (filtrado por rol) y guarda el historial del chat por rol en `localStorage`.

## Respuestas largas sin cortes

Antes, el `predict` de cada tarea (entre 170 y 400 tokens) también era un corte duro. Una respuesta larga quedaba a mitad de frase y la caché (`data/derivados/respuestas_ia.json`) la guardaba así. Ahora [`qvac.generar`](../server/ia/qvac.js) funciona así:

- usa un tope con holgura (`topeTokens`: el doble de lo que pide la tarea y al menos 600);
- muestra el texto frase por frase;
- si el modelo llega al tope (Fabric responde `finish_reason: "length"`, o el modelo local agota los tokens), entrega hasta la última frase completa.

Al cargar la caché se descartan las respuestas guardadas a medias (`pareceCortado`), y se vuelven a generar. Pruebas en [`test/respuestas-cortadas.test.js`](../test/respuestas-cortadas.test.js).

«¿Qué zonas atiendo primero?» y frases parecidas (`prioridades`) ya no pasan por la IA. Responden al instante con las 5 primeras zonas del plan, y cada una trae:

- inmuebles críticos;
- personas vulnerables;
- medida principal;
- críticos con el plan;
- costo.

## La Alcaldía y su presupuesto

El agente sabe que trabaja para la Alcaldía Distrital de Barranquilla y que el presupuesto es limitado. `CONTEXTO_ALCALDIA` en [`server/ia/tareas.js`](../server/ia/tareas.js) se suma a las respuestas de Prevención, al análisis del plan de una zona, al de un barrio, al de presupuesto y a la decisión de herramientas en Fabric. Les pide:

- prevención costo-efectiva: lo que protege a más personas por cada peso;
- reubicar solo cuando el riesgo no se puede reducir en el sitio;
- decir a cuántas personas protege cada costo.

«¿Es rentable?», «¿sirve para otros municipios?» o «¿cuánto cuesta implementar AlertMe?» (intención `rentabilidad`, Prevención y Campo) responden al instante, sin IA. La respuesta trae:

- el costo del plan y cuánto se logra por etapas (la mitad de la meta con unos 15.227 millones);
- el costo por persona y la diferencia entre mitigar y reubicar;
- las emergencias por año que se evitan;
- la referencia internacional: NIBS 2019 estima que cada dólar de fondos federales de mitigación en EE. UU. ahorra unos 6 dólares;
- el costo del sistema: 0 pesos en licencias y en IA, un PC de unos 2 millones de pesos y unos 207 pesos por SMS;
- cómo se replica: un archivo en `territorios/` y una muestra nueva.
