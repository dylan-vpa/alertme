# Contrato común: Territorio Previene

Este documento es la base compartida para trabajar en paralelo. **Solo lo cambia el integrador.**
Si un worktree necesita un cambio, lo pide en su informe final y no lo edita.

## Reto (resumen de lo que exige el jurado)
- Cargar y limpiar el sample: duplicados, lat/lon invertidas, barrios en MAYÚSCULAS, vacíos en `material_predominante` y `estado_estructural`, y construcciones de 2026 sin visita técnica.
- Mapa con las zonas (polígonos alta/media y cauces) y los inmuebles coloreados por nivel de riesgo.
- Modelo explicable: Riesgo = Amenaza × (w1·VulnFísica + w2·VulnSocial) × Exposición, con puntaje de 0 a 100 y nivel crítico, alto, medio o bajo.
- Lista priorizada de inmuebles, con filtros por localidad, barrio, zona y tipo de amenaza, y explicación de cada inmueble.
- Plan por zona: medida (`mitigar`, `reubicar`, `vigilar`, `comunicar`), inmuebles y personas que cubre, orden, regla que lo justifica y meta de reducción.
- Indicadores: inmuebles y personas por nivel; menores de 5 años, adultos mayores y personas con discapacidad en riesgo crítico; meta de reducción.
- Privacidad (Ley 1581): rol `publico` solo ve agregados por zona o barrio; rol `campo` ve datos físicos de inmuebles y solo conteos de personas; rol `funcionario` ve inmuebles y hogares (teléfono enmascarado). A un hogar concreto solo se le envían mensajes si `acepta_notificaciones = True`.
- Bonus: alerta por lluvia según el umbral de la zona, ficha para la familia, costeo mitigar vs. reubicar, notificaciones simuladas, interfaz estética.
- Requisito propio del equipo: usar **QVAC** (IA local de Tether).

## Estructura y dueños

| Ruta | Dueño |
|---|---|
| `contrato/` | integrador |
| `data/sample/` | nadie: es de solo lectura (datos sintéticos de los mentores) |
| `server/datos/`, `scripts/`, `docs/modelo.md` | worktree **datos-modelo** |
| `server/ia/`, `server/api/`, `server/index.js` | worktree **qvac-api** |
| `web/` | worktree **interfaz** |
| `docs/integracion.md`, `docs/pitch.md`, `README.md` | integrador |

## Módulo de datos (`server/datos/index.js`)
Exporta `cargarTodo(): Promise<Datos>`. Lo implementa datos-modelo; hay un stub con datos de ejemplo para que nadie se bloquee.

```ts
type Nivel = 'critico' | 'alto' | 'medio' | 'bajo';
type Medida = 'reubicar' | 'mitigar' | 'vigilar' | 'comunicar';

interface Contribucion { variable: string; etiqueta: string; valor: string | number; aporte: number } // aporte en puntos del puntaje

interface InmuebleRiesgo {
  id_inmueble: string; barrio: string; localidad: string; id_zona: string;
  tipo_amenaza: 'inundacion' | 'deslizamiento' | 'incendio_forestal';
  nivel_amenaza: 'alta' | 'media' | 'baja';
  lat: number; lon: number;
  num_personas: number; menores_5: number; adultos_mayores: number; personas_discapacidad: number;
  tipo_ocupacion: string; material_predominante: string | null; estado_estructural: string | null;
  anio_construccion_aprox: number; fecha_ultima_visita: string | null;
  puntaje: number;              // 0-100
  nivel: Nivel;
  posicion: number;             // 1 = más urgente
  componentes: { amenaza: number; vuln_fisica: number; vuln_social: number; exposicion: number }; // 0-1
  contribuciones: Contribucion[];   // de mayor a menor aporte
  medida: Medida;                    // medida recomendada para el inmueble
  puntaje_post: number; nivel_post: Nivel; // después de aplicar la medida
  alertas_calidad: string[];         // p. ej. "coordenadas invertidas corregidas", "construcción 2026 sin visita"
}

interface ZonaPlan {
  id_zona: string; nombre_zona: string; tipo_amenaza: string; localidad: string; barrios: string[];
  orden: number; medida_principal: Medida;
  medidas: { medida: Medida; inmuebles: number; personas: number; costo_cop: number }[];
  inmuebles: number; personas: number; criticos: number; criticos_post: number;
  personas_vulnerables_criticas: { menores_5: number; adultos_mayores: number; discapacidad: number };
  regla: string;            // texto que justifica la medida y el orden
  costo_total_cop: number;
  umbral_lluvia_mm_h: number | null;
}

interface Indicadores {
  por_nivel: Record<Nivel, { inmuebles: number; personas: number }>;
  por_nivel_post: Record<Nivel, { inmuebles: number; personas: number }>;
  criticos_vulnerables: { menores_5: number; adultos_mayores: number; discapacidad: number };
  meta: { criticos_antes: number; criticos_despues: number; personas_que_bajan: number };
  calidad_datos: { regla: string; filas: number }[];
}

interface Datos {
  inmuebles: InmuebleRiesgo[];         // ya limpios y ordenados por posicion
  hogares: Hogar[];                    // filas de hogares.csv (datos sensibles: nunca van al rol publico)
  zonas: GeoJSON.FeatureCollection;    // zonas_amenaza.geojson tal cual
  plan: ZonaPlan[];                    // ordenado por orden
  indicadores: Indicadores;
  eventos: any[]; estaciones: any[]; lluvia: any[]; costos: any[];
  modelo: { version: string; pesos: Record<string, number>; rangos: Record<Nivel, [number, number]>; descripcion: string };
}
```

## API REST local (`server/index.js`, puerto **4321**)
El rol sale de la sesión (login en `/app/login`; usuarios `admin` y `prevencion` → `funcionario`, `campo` → `campo`). Sin sesión el rol es `publico`. Con `DEMO=1` (apagado por defecto), sin sesión también se acepta la cabecera `X-Rol: funcionario | campo | publico`. Detalle en `docs/api.md` («Login, sesiones y usuarios»).

| Método y ruta | Rol | Respuesta |
|---|---|---|
| `GET /api/estado` | ambos | `{ ia: {llm, embeddings}, modelos, datos: {inmuebles, zonas} }` |
| `GET /api/zonas` | ambos | GeoJSON de zonas y cauces |
| `GET /api/indicadores` | ambos | `Indicadores` |
| `GET /api/plan` | ambos | `ZonaPlan[]` |
| `GET /api/agregados?por=barrio\|zona` | ambos | `{ clave, inmuebles, personas, por_nivel }[]`: lo que ve el público en el mapa |
| `GET /api/inmuebles?zona=&barrio=&localidad=&tipo=&nivel=` | funcionario, campo | funcionario: `InmuebleRiesgo[]` sin hogares. campo: `InmuebleCampo[]` (ver «Roles») |
| `GET /api/inmuebles/:id` | funcionario | `InmuebleRiesgo & { hogares: HogarSinTelefono[] }` |
| `GET /api/modelo` | ambos | `Datos['modelo']` |
| `GET /api/propagacion?zona=` | ambos* | Propagación en cascada por zona (ver sección «Propagación»). *El rol público solo recibe agregados |
| `GET /api/alertas/lluvia?fecha_hora=` | ambos | `{ id_zona, estacion, lluvia_mm_h, umbral, en_alerta }[]` |
| `GET /api/alertas/lluvia/cap?fecha_hora=&zona=` | ambos | XML **CAP 1.2** (OASIS), `application/xml`: un `<info>` por zona en alerta; sin zonas en alerta, `<alert>` sin `<info>` con `<note>` (ver `docs/api.md`) |
| `POST /api/notificaciones/simular` `{id_zona}` | funcionario | `{ enviados, omitidos_sin_consentimiento, canales, por_canal, proveedor, via? }`: simulado, no envía nada. `por_canal: [{canal, nombre, hogares, mensaje_formateado}]`; `proveedor: {id: zommia\|simulado, nombre, modo: simulado}`; `via: "ZommIA"` solo con el proveedor zommia |
| `POST /api/ia/explicar` `{id_inmueble}` | funcionario | NDJSON en streaming (ver abajo) |
| `POST /api/ia/plan-zona` `{id_zona}` | funcionario | NDJSON |
| `POST /api/ia/ficha-familia` `{id_inmueble}` | funcionario | NDJSON (texto en lenguaje sencillo para la familia) |
| `POST /api/ia/preguntar` `{pregunta}` | ambos* | NDJSON. *Para el rol público, el contexto solo lleva agregados |

**NDJSON en streaming** (una línea JSON por evento):
`{"tipo":"fuentes","fuentes":[{n,fuente}]}` → `{"tipo":"texto","t":"..."}`… → `{"tipo":"fin","ms":1234}`

## QVAC
- `@qvac/sdk` 0.26. En este equipo hay que forzar la CPU (`modelConfig: { gpuLayers: 0, device: 'cpu' }`), porque la Radeon 780M hace caer el worker.
- Modelos: `QWEN3_1_7B_INST_Q4` (texto, ctxSize 8192) y `GTE_LARGE_FP16` (embeddings, modelType `'embeddings'`, entrada de 512 tokens como máximo, unos 700 caracteres).
- QVAC acepta **una sola petición de embeddings a la vez por modelo**, así que las llamadas van en cola.
- Hay una implementación probada en `C:\Users\dylan\repos\barranquilla-previene\server\ia.js`.
- Los modelos ya están descargados en `~/.qvac/models`.
- Si npm falla por la red, se instala con `npm i --maxsockets=2 --fetch-retries=6 --prefer-offline`.

## Interfaz (`web/`)
- Vite + React + TypeScript + Tailwind + shadcn/ui. El mapa va con MapLibre GL o Leaflet.
- En desarrollo, el puerto 5173 hace proxy de `/api` a `http://localhost:4321`.
- Mientras la API no exista, se usan mocks generados desde el stub (`web/src/mocks/*.json`).

## Campos adicionales (opcionales, ya implementados)
- `InmuebleRiesgo`: `regla_medida` (R1, R1L, R2, R3, R3F, R4, R5), `motivo_medida`, `costo_medida_cop`, `num_hogares`, `uso` y variables crudas de amenaza y vulnerabilidad.
- `ZonaPlan`: `eventos_historicos`, `altos`, `altos_post`, `puntaje_medio`, `puntaje_medio_post`, `construcciones_2026` y `costeo` (mitigar vs. reubicar, `alternativa_canalizacion_cop`).
- `Indicadores.meta`: `inmuebles_que_bajan`, `reduccion_criticos_pct`, `personas_criticas_antes`/`despues`, `altos_y_criticos_antes`/`despues`, `costo_total_cop` y `descripcion`.
- `modelo`: `pesos.peso_amenaza`, `peso_vulnerabilidad`, `peso_exposicion`, `supuestos_costeo`, `efectos_medidas` y `reglas_medida`.
- `hogares`, `eventos`, `estaciones`, `lluvia` y `costos` llegan como strings crudos del CSV; por ejemplo, `acepta_notificaciones` llega como `'True'` o `'False'`.
- NDJSON: el evento `fin` trae `origen` (`qvac`, `cache` o `plantilla`), `ms_ia` y `modelo`. Las fuentes del RAG traen `id`, `extracto` y `score`. Las rutas de IA aceptan `regenerar: true`.

### Modelo 1.2.0: campos adicionales (alineación oficial)

- `InmuebleRiesgo.regla_medida` admite también `R1M`: crítico que, con obra y mejoramiento, seguiría en riesgo alto o crítico; se reubica (SGC 2016 §6.3; Decreto 1807 art. 18).
- `InmuebleRiesgo.categoria_oficial`: `'alto_no_mitigable' | 'alto_mitigable' | 'medio' | 'bajo'`.
- `InmuebleRiesgo.fragilidad_sgc`: número de 0 a 1 (SGC 2016, ec. 4-4, sin edad).
- `ZonaPlan.alerta_temprana`: `{ umbral_lluvia_mm_h, accion, fuente } | null`.
- `ZonaPlan.categorias_oficiales` e `Indicadores.capa_oficial.por_categoria`: `{ [categoria]: { inmuebles, personas } }`.
- `Indicadores.capa_oficial`: incluye además `criticos_por_categoria`, `nota` y `fuentes[]` con `{ id, nombre, url, aplica }`.

## Propagación

`Datos.propagacion: Propagacion[]` (lo calcula `server/datos/propagacion.js` dentro de `cargarTodo()`). **No cambia el puntaje, la medida ni la meta.** Una entrada por zona, ordenada por viviendas expuestas.

```ts
interface Expuesta { id_inmueble: string; lat: number; lon: number; salto: number; distancia_m: number; nivel: Nivel; id_zona: string; medida: Medida; desde?: string }

interface Propagacion {
  id_zona: string; nombre_zona: string; tipo_amenaza: 'inundacion' | 'deslizamiento' | 'incendio_forestal';
  origen: { tipo: 'punto_desborde'; coords: [number, number]; n: 1 } | { tipo: 'viviendas'; ids: string[]; n: number };
  expuestas: Expuesta[];                 // salto 0 = origen; 1..3 = pasos de la cadena
  inmuebles_expuestos: number; viviendas_expuestas: number; personas_expuestas: number;
  vulnerables_expuestos: { menores_5: number; adultos_mayores: number; discapacidad: number; total: number };
  fuera_de_la_zona: number; por_nivel: Record<Nivel, number>; por_propagacion: number;
  historico: { eventos: number; prom_viviendas_afectadas: number | null; max_viviendas_afectadas: number | null };
  corta_la_cadena: { medida: string; descripcion: string; fuente: string; en_el_plan: boolean };
  supuestos: string[];
  geojson: GeoJSON.FeatureCollection;   // properties.tipo: origen | expuesta (salto ≥ 1, id_inmueble, nivel) | cauce | salto | radio | area
}
```

- `GET /api/propagacion` devuelve todas las zonas; `?zona=ZI-01`, una sola.
- Rol `funcionario`: completo. Rol `publico`: sin `expuestas`, sin `origen.ids` y sin puntos de vivienda en `geojson` (solo punto de desborde, tramo de cauce o polígono de la zona). Ley 1581 de 2012.
- Reglas y supuestos: `docs/modelo.md`, sección «Propagación en cascada».

## Roles (Ley 1581 de 2012: minimización por rol)

| Rol (`X-Rol`) | En la interfaz | Quién es | Qué ve | Qué no ve |
|---|---|---|---|---|
| `funcionario` | Prevención | Equipo que planea zonas, medidas y orden | Todo: inmuebles completos (puntaje, contribuciones, medida), hogares con el teléfono **enmascarado** (`GET /api/hogares`), plan, propagación con viviendas, registro completo de calidad. Simula notificaciones, descarga la alerta CAP y genera la ficha para la familia | — |
| `campo` | Campo | Funcionario que programa y registra visitas | Datos físicos del inmueble (material, estado, pendiente, muro, distancias al cauce y a la vegetación, año, visita, nivel, puntaje, medida y motivo) y **solo conteos** de personas (`num_personas`, `num_vulnerables`). Visitas pendientes y registro de visitas. Registro de calidad sin la tabla de hogares | Hogares, SISBÉN, tenencia, teléfonos, desglose por hogar, explicación del puntaje (IA) |
| `publico` | Ciudadanía | Familias | Agregados por zona o barrio: nivel de riesgo del barrio, alertas de lluvia, plan e indicadores en lenguaje simple, qué hacer antes y durante | Cualquier dato por inmueble u hogar (403) |

```ts
// Lo que recibe el rol campo (server/api/privacidad.js, inmuebleCampo)
interface InmuebleCampo {
  id_inmueble; barrio; localidad; id_zona; tipo_amenaza; nivel_amenaza; lat; lon;
  material_predominante; estado_estructural; pendiente_terreno_pct; tiene_muro_contencion; tiene_alcantarillado;
  distancia_cauce_m; distancia_vegetacion_m; anio_construccion_aprox; fecha_ultima_visita; uso; tipo_ocupacion;
  nivel; puntaje; posicion; medida; motivo_medida; num_personas; alertas_calidad;
  num_vulnerables: number;  // menores_5 + adultos_mayores + personas_discapacidad
}

// POST /api/visitas (campo y funcionario). Se guarda en data/visitas/visitas.json; no recalcula el modelo.
interface NuevaVisita { id_inmueble: string; estado_estructural: 'Bueno' | 'Regular' | 'Malo'; material: 'Bloque/concreto' | 'Mixto' | 'Bahareque' | 'Madera' | 'Materiales recuperados'; tiene_muro: boolean; observaciones?: string; requiere_reubicacion: boolean }
interface Visita extends NuevaVisita { id_visita: string; fecha: string; registrada_por: 'campo' | 'funcionario'; id_zona: string; barrio: string; estado: 'pendiente_revision'; estado_texto: string }
```

| Método y ruta | Rol | Respuesta |
|---|---|---|
| `GET /api/inmuebles/:id` | funcionario, campo | funcionario: con `hogares` sin teléfono. campo: `InmuebleCampo` |
| `GET /api/hogares?inmueble=&zona=` | funcionario | Hogares con `telefono_enmascarado` re-enmascarado (3 primeros y 2 últimos dígitos). campo y publico: 403 |
| `GET /api/visitas/pendientes?zona=` | funcionario, campo | `InmuebleCampo & { motivos: string[], visita_registrada }[]`: sin visita técnica o construidos en 2026, por puntaje |
| `GET /api/visitas` | funcionario, campo | `Visita[]` |
| `POST /api/visitas` | funcionario, campo | 201 `Visita`; 400 con todos los errores de validación |
| `GET /api/calidad` | los 3 | funcionario: resumen + `registro`. campo: resumen + `registro` sin la tabla hogares. publico: solo resumen, sin ejemplos |
