# Herramientas del agente (tool calling con QVAC)

Módulo: [`server/ia/herramientas.js`](../server/ia/herramientas.js) · pruebas: [`test/herramientas.test.js`](../test/herramientas.test.js).

Hay un solo registro de herramientas para los dos motores de QVAC:

| Motor | Cómo pide una herramienta | Funciones |
|---|---|---|
| **QVAC Fabric** (OpenAI-compatible) | `tools` nativas en `/v1/chat/completions`; la respuesta trae `tool_calls` | `paraFabric(rol)`, `acumularToolCalls()`, `interpretarFabric()` |
| **Modelo local** (Qwen3 1.7B, CPU) | El sistema lista el catálogo y el modelo responde una línea JSON `{"herramienta", "argumentos"}` | `promptLocal(rol)`, `interpretarLocal()`, `decidirLocal()` |

En los dos casos los argumentos pasan por el mismo `validar()`, que revisa:
- que la herramienta exista;
- que el rol la pueda usar;
- el formato de los códigos (`ZI-06`, `INM-00291`), los valores permitidos (`enum`) y el largo máximo;
- que no lleguen argumentos de más.

Ejecutar es siempre local, con `ejecutar(llamada, { datos, rol, clima? })`.

## Herramientas

| Nombre | Roles | Qué hace | Efecto |
|---|---|---|---|
| `consultar_plan_zona` | Prevención | Plan de la zona: orden, medida, personas, críticos antes y después, costo, umbral | lectura |
| `explicar_vivienda` | Prevención | Puntaje del inmueble, 3 factores principales, medida y puntaje después. **Solo local** | lectura |
| `abrir_panel` | todos (según panel) | Devuelve `{ accion: { tipo: 'abrir_panel', panel, id_zona?, direccion? } }` para que la interfaz abra el panel. Paneles: plan, indicadores, lluvia, calidad, mapa, prioridad, config, plan-territorial, ciclo, campañas, ciudadanía, agente-ciudadano y predio (con `direccion`) | interfaz |
| `mostrar_en_mapa` | todos | Enfoca una zona o filtra por amenaza en el mapa | interfaz |
| `descargar_plan_pdf` | Prevención, Campo | Devuelve la acción `documento` (`/api/documentos/plan[/ID]`) y la tarjeta para volver a bajarlo. Sin zona, el plan territorial completo | documento |
| `consultar_direccion` | todos | Ubica la dirección (índice de calles local y, si está activo, Nominatim) y devuelve exposición, zona, arroyos y plan comunitario del punto. Acción `punto` + tarjeta `direccion` | lectura |
| `consultar_barrio` | todos | Ficha real del barrio (POT: área, sectores, vecinos, arroyos, suelo de protección, ciénagas, plan comunitario) más las cifras agregadas de la muestra y sus zonas. Nunca datos de una vivienda | lectura |
| `simular_presupuesto` | Prevención | Con un monto («5.000 millones») o una meta (`meta: 50` = la mitad de la meta de críticos) y un criterio (orden, eficiencia, vulnerables): qué se financia, críticos y vulnerables que bajan, pendientes y comparación de criterios. Abre el panel «Escenarios» ([escenarios.md](escenarios.md)) | lectura |
| `proyectar_plan` | Prevención, Campo | Qué pasa si se aplica el plan (o lo que alcance un monto) en una zona o en todo el territorio | lectura |
| `plan_visitas` | Campo, Prevención | Jornadas de visitas según la capacidad diaria, en rutas cortas. **Solo local** | lectura |
| `abrir_inmueble` | Prevención | Mueve el mapa al inmueble y abre su detalle (`accion.abrir: true`). **Solo local**: lleva un `INM-` | interfaz |
| `consultar_clima_zona` | Prevención, Campo | Llama a `ctx.clima.zona(id_zona)`; sin servicio de clima responde `disponible: false` | lectura |
| `preparar_aviso` | Prevención | Crea un **borrador** (`estado: 'borrador'`, `requiere_aprobacion: true`, `enviado: false`) para WhatsApp, SMS o voz | borrador |

Reglas que no dependen del modelo:
- **Privacidad:** `explicar_vivienda` no se ofrece a Fabric y `validar(…, { motor: 'fabric' })` la rechaza. Va en línea con `aptaFabric`: los datos de un inmueble no salen del equipo. Su resultado tampoco lleva hogares, teléfonos ni coordenadas.
- **Envíos:** ninguna herramienta envía mensajes. `preparar_aviso` solo prepara el texto (plantilla de la zona si no viene `mensaje`, máximo 320 caracteres). El envío sigue en `server/notificaciones`, con aprobación de una persona.
- **Sin datos inventados:** si falta la zona, el inmueble o el servicio de clima, la herramienta lo dice (`encontrado: false`, `disponible: false`) en vez de rellenar.

## Integración en `server/api/chat.js` (pendiente)

No está conectado todavía: `chat.js` lo va a tocar la rama de clima. Al integrarlo:

1. **Fabric** (cuando `rutaDe(tarea).proveedor === 'fabric'` y la tarea pasa `aptaFabric`):
   - Agregar `...paraFabric(rol)` al cuerpo de la petición en `generarFabric`.
   - En el parser SSE, además de `delta.content`, llamar a `acumularToolCalls(acum, delta.tool_calls)`.
   - Al terminar, `interpretarFabric(acum, rol)` y, por cada llamada válida, `ejecutar(…, { motor: 'fabric' })`.
   - Devolver al modelo un mensaje `{ role: 'tool', tool_call_id, content: JSON.stringify(resultado) }` y pedir la respuesta final.
   - Si un resultado trae `soloLocal`, la respuesta final se genera con el modelo local y no se envía a Fabric.
2. **Local:**
   - `decidirLocal(pregunta, rol, ({ sistema, usuario, predict }) => generar({ sistema, usuario, predict, remoto: false }))`. Hace un reintento con el error y, si no valida, sigue sin herramienta.
   - Con la llamada, `ejecutar()` y luego la respuesta normal con el resultado como contexto.
3. **Interfaz:**
   - `efecto: 'interfaz'` → mandar `resultado.accion` al cliente (por ejemplo, en `messageMetadata`) para abrir el panel.
   - `efecto: 'borrador'` → mostrar el borrador con botón de aprobar; el envío lo hace la API de notificaciones con la sesión de Prevención.
4. **Clima:** pasar `clima: { zona: (id) => … }` en el contexto cuando exista la API de clima.

Estado: las pruebas cubren el registro, la validación, la ejecución con los datos del territorio, el armado de `tool_calls` partidas por SSE y la extracción del JSON local, con generadores de prueba. Sin probar todavía:
- el modelo local real decidiendo herramientas (Qwen3 1.7B, que es pequeño: el reintento y la validación existen por eso);
- `tools` contra el servidor Fabric del evento.
