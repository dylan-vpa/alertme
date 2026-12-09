# Documento de integración: Territorio Previene

*Entregable 4 del reto. Ocupa como máximo 3 páginas.*

## 1. Arquitectura
Territorio Previene es una aplicación web que se instala **dentro de la entidad**. Tiene tres capas:

1. **Datos y modelo** (`server/datos`): carga, limpieza trazable, modelo de riesgo explicable y plan por zona. Son reglas en JavaScript que se pueden auditar línea por línea.
2. **API REST local** (`server/index.js`, documentada en `docs/api.md`): JSON y GeoJSON, con control de acceso por rol.
3. **IA local con QVAC (Tether)**: un modelo de lenguaje (Qwen3 1.7B) y otro de embeddings (GTE-Large).
   - Corren en el computador de la entidad, en CPU.
   - No hay nube, ni claves de API, ni costo por consulta.
   - Explican puntajes, justifican el plan, redactan la ficha para la familia y responden preguntas citando sus fuentes.

Todo corre en un solo equipo con Node.js. Para crecer basta con un servidor institucional con 8 a 16 GB de RAM, sin GPU.

## 2. Conexión con los sistemas institucionales

| Sistema | Qué aporta | Cómo se conecta | Formato |
|---|---|---|---|
| **Catastro** (IGAC o gestor catastral) | Predios, código predial, área, avalúo y material | Carga periódica por `codigo_predial`. Los inmuebles informales, sin código, se identifican con un ID propio y coordenadas. | CSV, Shapefile o GeoJSON, o un servicio WFS o REST del gestor |
| **SISBÉN IV** | Grupo SISBÉN y composición del hogar (vulnerabilidad social) | Convenio de intercambio de datos. Se cruza por un identificador del hogar **seudonimizado**: el sistema guarda el grupo y los conteos, nunca nombres ni documentos. | CSV cifrado o servicio web del DNP |
| **POT** (mapas de amenaza) | Polígonos de amenaza por inundación, remoción en masa e incendio | Reemplazar `zonas_amenaza.geojson` por las capas oficiales. Por ejemplo, Barranquilla publica *Inundación2024* y *Remoción2024* en su ArcGIS público; ya probamos su consulta en GeoJSON (`outSR=4326`). | GeoJSON, ArcGIS REST o WFS |
| **Atención de emergencias** (Bomberos, 123, UNGRD) | Eventos históricos que alimentan la amenaza de la zona | Importación periódica. La UNGRD publica en datos.gov.co, con API Socrata en JSON. | JSON o CSV |
| **Red hidrometeorológica** (IDEAM o red propia) | Lluvia horaria por estación para alertas | Consulta horaria. El IDEAM publica en datos.gov.co; también sirve un pronóstico abierto como Open-Meteo. | JSON |

## 3. Actualización de los datos
- Cada fuente tiene un **lector** que deja los datos en el formato del contrato (`contrato/CONTRATO.md`). Para agregar una fuente nueva se escribe un lector; el modelo no cambia.
- **Frecuencia sugerida:**
  - Lluvia: cada hora.
  - Eventos: diario.
  - Catastro y visitas de campo: mensual.
  - SISBÉN y POT: cuando haya una nueva versión.
- Cada vez que se cargan datos, el sistema vuelve a calcular los puntajes y el plan, y genera un **informe de calidad** con duplicados, coordenadas invertidas, vacíos imputados y construcciones nuevas sin visita.
- El modelo tiene **versión** (`/api/modelo`). Si se cambian pesos o reglas, sube la versión y se pueden comparar los resultados.
- **Escalabilidad:**
  - El cálculo es lineal en número de inmuebles: una ciudad completa, del orden de 10⁵ predios, se procesa en segundos.
  - Una amenaza nueva (vendaval, sismo) se agrega con su bloque de variables de amenaza y sus reglas de medida.

## 4. Canales de notificación
- **Alertas por zona** (sin datos personales): cuando la lluvia horaria de la estación supera el `umbral_lluvia_mm_h` de una zona, se genera una alerta general.
  - Puede salir por redes, emisoras comunitarias o líderes de las JAC.
  - No necesita consentimiento.
- **Mensajes a un hogar**: solo a hogares con `acepta_notificaciones = True`, por su canal preferido (WhatsApp, SMS, llamada o visita).
  - En el prototipo el envío es **simulado**: la API cuenta enviados y omitidos.
  - En producción se conectaría a la API de WhatsApp Business, a un proveedor de SMS o a un sistema de llamadas automatizadas, mediante un adaptador con el mismo contrato.
- **Ficha para la familia**: la redacta la IA local en lenguaje sencillo y se imprime para entregarla en la visita de campo.

### Notificaciones y canales
> **Simulado.** Hoy no se envía ningún mensaje. La integración real con ZommIA va después del hackathon.

- Código: `server/notificaciones/`. Canales: WhatsApp, Telegram, SMS, llamada (voz) y app (push). Cada uno tiene su largo máximo y su formato.
- Proveedor por variables de entorno (ver `.env.example`; nunca claves en el código):
  - `NOTIF_PROVEEDOR=zommia|simulado` (por defecto `simulado`).
  - `NOTIF_MODO=real|simulado` (por defecto `simulado`). Aun con `zommia`, si no es `real` el envío se simula.
  - `ZOMMIA_API_URL`, `ZOMMIA_API_KEY`: para el modo real, que aún no existe (el código lanza «integración real pendiente»).
- Canal del hogar según `canal_contacto_preferido`: WhatsApp, SMS y Llamada van a su canal. «Visita presencial» o vacío queda como «sin canal» (lo atiende el equipo de campo). Telegram y App aparecen con 0 hogares: los datos no los traen.
- La interfaz muestra los hogares por canal y la línea «Simulado · vía ZommIA» (o «Simulado»).

## 5. Protección de datos personales (Ley 1581 de 2012)
- **Minimización:** solo se guarda lo que el modelo necesita (conteos por hogar, grupo SISBÉN, tenencia). No hay nombres ni documentos, y el teléfono llega enmascarado.
- **Separación:** los hogares están en una tabla aparte, unida al inmueble por `id_inmueble`. **Nunca se publican.**
- **Roles:**
  - `publico` ve solo agregados por zona o barrio: conteos y niveles, sin inmuebles ni hogares.
  - `funcionario` ve el detalle de cada inmueble y los hogares sin teléfono.
  - **Minimización por rol:** el funcionario de campo (`campo`) solo recibe datos físicos del inmueble y conteos de personas, nunca hogares, SISBÉN, tenencia ni teléfonos; el teléfono, cuando el equipo de prevención lo ve, va siempre enmascarado.
  - En producción, el rol sale del directorio de la entidad (LDAP o Azure AD); en la demo se elige con la cabecera `X-Rol`.
- **Consentimiento:** se respeta `acepta_notificaciones` en todo mensaje dirigido a un hogar.
- **IA local:** QVAC procesa los datos dentro del equipo. Ningún dato personal sale a servicios de IA de terceros, así que no hay transferencia internacional de datos.
- **Trazabilidad:** cada respuesta de la IA cita las fuentes que usó, y el puntaje se explica variable por variable.

## 6. Estándares y costos
- **Estándares abiertos:** GeoJSON (RFC 7946), WGS84 (EPSG:4326), CSV UTF-8, API REST con JSON y NDJSON para el streaming.
- **Alertas en CAP 1.2** (OASIS): `GET /api/alertas/lluvia/cap` exporta la alerta por lluvia en el formato interoperable con la UNGRD y la OMM (ver CAP Composer, https://github.com/wmo-raf/cap-composer).
- **Software libre:**
  - Node.js.
  - React y MapLibre o Leaflet.
  - QVAC (Apache 2.0) con modelos abiertos.
- **Costo de operación:** el del equipo donde corre; no hay licencias ni pago por consulta a una IA.
- **Equipo mínimo para operarlo:** un técnico SIG o de datos, y el personal de la Oficina de Gestión del Riesgo como usuario.
