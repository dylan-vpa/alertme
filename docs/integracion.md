# Documento de integración: AlertMe

*Entregable 4 del reto. Ocupa como máximo 3 páginas.*

## 1. Arquitectura
AlertMe es una aplicación web que se instala **dentro de la entidad**. Tiene tres capas:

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
  - El envío de SMS y WhatsApp usa Twilio tras la aprobación de Prevención. La llamada conserva una vista previa de voz.
- **Ficha para la familia**: la redacta la IA local en lenguaje sencillo y se imprime para entregarla en la visita de campo.

### Avisos por SMS y WhatsApp

1. Arranque con `NOTIF_MODO=simulado`. Inicie sesión en Prevención, abra **Alerta por lluvia**, seleccione una hora con alerta y pulse **Preparar aviso**. Elija un nivel, revise el texto por canal y apruebe o cancele. Consulte la bitácora en la misma vista.
2. Para una prueba con entrega, use un padrón institucional de prueba fuera de `data/sample/`. En la configuración del territorio indique `datos.contactos_reales: true` y añada al CSV privado de hogares la columna `telefono` con números E.164 verificados y el consentimiento correspondiente. El cargador separa esa columna antes de construir datos de API o de IA. Mantenga ese archivo fuera de git y con acceso restringido. La muestra del reto se bloquea incluso si un número coincide con la lista de pruebas.
3. Configure la cuenta mediante `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_SMS` y `TWILIO_FROM_WHATSAPP`. Use un remitente SMS habilitado y, en el sandbox, `whatsapp:+14155238886`. Cada contacto de prueba de WhatsApp debe unirse al sandbox y abrir la ventana de atención antes de recibir los textos libres de AlertMe. Los avisos iniciados por la entidad fuera de esa ventana requieren plantillas aprobadas por WhatsApp y una integración con Content Templates. [Sandbox de WhatsApp](https://www.twilio.com/docs/whatsapp/sandbox), [API de mensajes](https://www.twilio.com/docs/messaging/api/message-resource).
4. Seleccione `NOTIF_MODO=prueba` y configure `NOTIF_NUMEROS_PRUEBA` con números E.164 separados por comas. Los avisos se marcan como prueba. Para operar con el padrón habilitado en producción, el entorno exige `NOTIF_MODO=real` y `NOTIF_REAL_CONFIRMADO=1`. Antes de esa activación, la entidad debe validar con su responsable de datos el uso de Twilio para transferir el teléfono y el texto del aviso.

AlertMe registra la aceptación de la solicitud por Twilio. La confirmación de entrega al teléfono requeriría un callback de estado. La bitácora SQLite se guarda en `data/notificaciones/bitacora.db` por defecto y conserva teléfonos enmascarados.

### SMS entrantes

- El webhook permanece apagado con `NOTIF_ENTRANTES=0`. Para habilitarlo, exponga únicamente `POST /api/notificaciones/entrante` por HTTPS mediante el proxy de la entidad. Copie la URL pública completa a `NOTIF_ENTRANTE_URL` y al campo **A message comes in** del número SMS en Twilio. Seleccione POST y defina `NOTIF_ENTRANTES=1`.
- Twilio envía un formulario y la cabecera `X-Twilio-Signature`. AlertMe valida la firma con HMAC-SHA1 y el Auth Token de la cuenta, sobre la URL pública exacta y todos los campos recibidos en orden. El proxy debe preservar la ruta y la consulta. La firma autentica al proveedor en este intercambio sin cookies. Las solicitudes de navegador con sesión siguen pasando por el control CSRF habitual. [Validación de solicitudes de Twilio](https://www.twilio.com/docs/usage/security).
- La recepción registra fecha y remitente enmascarado, deduplica por `MessageSid` y devuelve un TwiML vacío. El texto libre del SMS se descarta tras validar la firma. Los mensajes entrantes no activan avisos.

## 5. Protección de datos personales (Ley 1581 de 2012)
- **Minimización:** solo se guarda lo que el modelo necesita (conteos por hogar, grupo SISBÉN, tenencia). No hay nombres ni documentos, y el teléfono llega enmascarado.
- **Separación:** los hogares están en una tabla aparte, unida al inmueble por `id_inmueble`. **Nunca se publican.**
- **Roles:**
  - `publico` ve solo agregados por zona o barrio: conteos y niveles, sin inmuebles ni hogares.
  - `funcionario` ve el detalle de cada inmueble y los hogares sin teléfono.
  - **Minimización por rol:** el funcionario de campo (`campo`) solo recibe datos físicos del inmueble y conteos de personas, nunca hogares, SISBÉN, tenencia ni teléfonos; el teléfono, cuando el equipo de prevención lo ve, va siempre enmascarado.
  - En producción, el rol sale del directorio de la entidad (LDAP o Azure AD); en la demo se elige con la cabecera `X-Rol`.
- **Consentimiento:** se respeta `acepta_notificaciones` en todo mensaje dirigido a un hogar.
- **IA local:** QVAC procesa los datos dentro del equipo. La integración de mensajería transmite a Twilio el número de destino y el texto cuando se autoriza un envío.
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
