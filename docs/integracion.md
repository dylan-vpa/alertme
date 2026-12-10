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

### Datos abiertos conectados (datos.gov.co)

`server/datos_abiertos/` consulta el portal con la API Socrata (SODA) y filtra por el DIVIPOLA de `territorios/<id>.json`, así que sirve en cualquier municipio. El cliente solo habla con `https://www.datos.gov.co` (GET, sin cuerpo, sin redirecciones, 15 s de tiempo máximo), guarda en `data/datos_abiertos/` (fuera de git) **solo el resultado agregado** de cada consulta, lo reutiliza un día (15 minutos la lluvia) y, si el portal no responde, muestra la última copia marcada como guardada. `SOCRATA_APP_TOKEN` es opcional. Rutas: `GET /api/datos-abiertos` y `GET /api/datos-abiertos/:fuente`, solo Prevención.

Verificado con consultas reales el 9 de diciembre de 2026 para Barranquilla (08001):

| Fuente | Conjunto | Columnas usadas | Licencia | Actualizado | Muestra real (08001) |
|---|---|---|---|---|---|
| Sisbén IV por grupo, DNP (muestra anonimizada) | `hq2v-5umk` | `cod_mpio`, `grupo`, `fex`, `corte` (agregado en el portal con `count` y `sum(fex)`) | CC BY-SA 4.0 | 22 jun 2022 (corte SIV_2022) | 3.470 encuestas, unas 647.644 personas: A 14,1 %, B 36,7 %, C 37,8 %, D 11,4 % |
| Viviendas estimadas 2018-2035 (Gobernación del Atlántico con base en el CNPV 2018 del DANE) | `3rqn-95jx` | `c_digo_municipio`, `rea`, `_2018` … `_2035` | CC BY-SA 4.0 | 3 nov 2020 | 439.319 viviendas en 2026; 530.393 en 2035. Solo municipios del Atlántico |
| Población de 5 a 16 años, MEN con proyecciones del DANE | `nudc-7mev` | `c_digo_municipio`, `a_o`, `poblaci_n_5_16`, `tasa_matriculaci_n_5_16` | CC BY-SA 4.0 | 13 nov 2025 | 240.304 en 2024 |
| Emergencias UNGRD V2 | `2343-nuqp` | `codificaci_n_segun_divipola`, `fecha`, `evento` | CC BY 4.0 | 6 nov 2026 | 2025: 2 eventos (creciente súbita 1, fuga 1). El conjunto trae errores de DIVIPOLA (otras filas «BARRANQUILLA» con códigos de otros municipios); se usa el código, no el nombre |
| Precipitación del IDEAM (datos de estaciones) | `57sv-p2fu` | `departamento`, `municipio`, `codigosensor = 0240`, `valorobservado`, `fechaobservacion` | CC BY-SA 4.0 | cada 10 min | 161 lecturas de 3 estaciones en 48 h, máximo 0 mm |
| Estaciones del IDEAM | `hp9r-jxuu` | `departamento`, `municipio`, `estado` | CC BY-SA 4.0 | 9 dic 2026 | 68 estaciones, 24 activas |
| DIVIPOLA (para resolver el nombre que usa el IDEAM) | `gdxc-w37w` | `cod_mpio`, `dpto`, `nom_mpio` | CC BY-SA 4.0 | 24 ene 2025 | ATLÁNTICO, BARRANQUILLA |

Descartadas o con convenio:
- **Población total del DANE por municipio:** no hay un conjunto nacional del DANE en datos.gov.co (solo proyecciones publicadas por algunas alcaldías). Se usan las viviendas estimadas y la población escolar.
- **Estadísticas catastrales:** no hay conjunto para Barranquilla, que es gestor catastral propio; los «Registro Uno» publicados son de otros municipios (por ejemplo `qdbg-jqav`: Galapa, Juan de Acosta, Puerto Colombia). **Requiere convenio**, igual que el catastro por predio.
- **Sisbén nominal:** datos personales (Ley 1581 de 2012). **Requiere convenio**; en el portal solo está la muestra anonimizada.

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
  - El envío real es por **SMS** (ZommIA por defecto; Sendblue o Twilio como alternativa) y solo después de que una persona de Prevención apruebe el aviso con su cuenta.
  - Ciudadanos que se inscriben en la landing (barrio, canal y celular, con consentimiento) también reciben los avisos aprobados de las zonas de su barrio. El número se guarda solo en la bitácora local y nunca sale en una respuesta.
- **Ficha para la familia**: la redacta la IA local en lenguaje sencillo y se imprime para entregarla en la visita de campo.

### Avisos por SMS, llamada y WhatsApp

**Proveedor por canal.** `NOTIF_PROVEEDOR_SMS=zommia|sendblue|twilio` (por defecto `zommia`). El texto sale **solo** de las plantillas locales del flujo «Aviso a hogares» (Configuración → Agente) con las cifras de la zona; ningún proveedor ni modelo lo redacta.

**ZommIA (Voice API).** Base `ZOMMIA_API_URL=https://sales.ikoodi.com/api/ext/v1`, cabecera `Authorization: Bearer ${ZOMMIA_API_KEY}` (la llave empieza por `zk_` y nunca se imprime).
- SMS: `POST /message-campaigns` con `{ name, channel: "sms", body: "{{mensaje}}", perMinute, contacts: [{ nombre, telefono, mensaje }] }` → `201 { campaignId: "mcp_…", queued, skipped[] }`.
- Estado: AlertMe consulta `GET /campaigns/:cid` cada 15 s hasta el estado final y lo guarda en la bitácora (ZommIA no tiene webhooks).
- Límites: 1.500 peticiones cada 15 minutos. Un 429 trae otro cuerpo (y a veces `Retry-After`): AlertMe lo lee, anota «Reintente en N s» en la bitácora y pausa el seguimiento ese tiempo.

**Llamadas de voz: desactivadas durante la competencia** (`NOTIF_LLAMADAS_ZOMMIA=0`). ZommIA hace las llamadas con un agente de voz conversacional que usa IA propia en la nube, y el reto prohíbe la inferencia de IA en la nube. La interfaz dice: «Llamadas de voz desactivadas durante la competencia: el proveedor usa un agente de voz con IA externa». El botón «Escuchar» de las alertas es una vista previa local (Supertonic con QVAC) y no llama a nadie.

**WhatsApp: desactivado** mientras `NOTIF_WHATSAPP_PLANTILLA` esté vacía. La interfaz dice «Falta una plantilla de WhatsApp aprobada por Meta». La única línea de WhatsApp disponible es de un cliente (RAC Seguros) y no se usa.

**Modos** (no existe un modo que finja envíos):
- `NOTIF_MODO=prueba` (por defecto): solo envía a `NOTIF_NUMEROS_PRUEBA` (E.164 separados por coma), con el texto precedido de «PRUEBA.» y un tope diario `NOTIF_TOPE_DIARIO` (por defecto 20).
- `NOTIF_MODO=real` con `NOTIF_REAL_CONFIRMADO=1`: envía a los hogares con consentimiento y teléfono verificado (padrón institucional fuera de `data/sample/`, con `datos.contactos_reales: true`) y a los ciudadanos inscritos. La muestra sintética del reto nunca recibe avisos.
- Si faltan credenciales, la API responde `503 { codigo: "MENSAJERIA_SIN_CONFIGURAR", faltantes: [...] }` con los nombres de las variables (nunca sus valores) y la interfaz explica qué configurar.

**Uso.** Inicie sesión en Prevención, abra **Alerta por lluvia** (o la tarjeta de lluvia del chat), pulse **Preparar aviso**, elija el nivel, revise el texto por canal y apruebe o cancele. La bitácora está en la misma vista. Las pruebas automáticas usan `fetch` simulado y nunca envían un SMS real.

La bitácora SQLite se guarda en `data/notificaciones/bitacora.db` (fuera de git) y conserva teléfonos enmascarados.

### SMS entrantes

- El webhook permanece apagado con `NOTIF_ENTRANTES=0`. Para habilitarlo, exponga únicamente `POST /api/notificaciones/entrante` por HTTPS mediante el proxy de la entidad. Copie la URL pública completa a `NOTIF_ENTRANTE_URL` y al campo **A message comes in** del número SMS en Twilio. Seleccione POST y defina `NOTIF_ENTRANTES=1`.
- Con el webhook encendido, el **agente ciudadano** contesta cada SMS en el mismo TwiML (`<Message>`), con reglas fijas y la IA del rol público (`AGENTE_CIUDADANO=0` lo apaga). El mismo webhook sirve para un remitente de WhatsApp de Twilio: configure su «A message comes in» con la misma URL. «BAJA» borra el número de las inscripciones.
- **Llamadas entrantes:** defina `NOTIF_VOZ_URL` con el origen público HTTPS y apunte «A call comes in» del número a `<origen>/api/canales/voz/entrante` (POST). El menú es por teclado y el audio lo genera la voz local de QVAC (Supertonic), servido en `/api/canales/voz/audio/:id`; no se usa `<Say>` ni reconocimiento de voz de Twilio. Sin el modelo de voz descargado, el webhook responde 503.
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

**Costo anual de operación (COP).** Solo se ponen cifras que se pudieron verificar en una fuente publicada, consultada el 9 de diciembre de 2026. Las que no se pudieron verificar se dicen así, sin estimarlas. Conversión con la TRM del 8 de diciembre de 2026: **3.490,52 COP por USD** ([datos.gov.co, TRM](https://www.datos.gov.co/resource/32sa-8pi3.json?$order=vigenciadesde%20DESC&$limit=1)).

| Rubro | Valor | Base de cálculo | Fuente |
|---|---|---|---|
| Hardware: un PC de referencia (AMD Ryzen 5, 16 GB de RAM, SSD de 512 GB) | **1.969.990 COP** una vez; **≈ 492.500 COP/año** si se reparte en 4 años | Precio de lista de un portátil Lenovo V15 G4 en un vendedor del marketplace. Los 4 años de vida útil son un supuesto nuestro. Con 16 GB corre el servidor, la web y los modelos locales de QVAC. | [Falabella Colombia, portátiles](https://www.falabella.com.co/falabella-co/category/cat1361001/Computadores-Portatiles) (precio de un vendedor del marketplace, aviso patrocinado; puede cambiar) |
| Licencias de software y consultas a IA | **0 COP** | Todo es software libre y la IA corre en el equipo (QVAC) | «Software libre», arriba en esta sección |
| Energía del equipo | **No verificado** | Depende de la tarifa de Air-e por estrato o sector y de las horas de uso. No se consultó una tarifa publicada. | — |
| Operación y mantenimiento (técnico SIG o de datos) | **No verificado** | Es el costo del personal que ya tiene la Oficina de Gestión del Riesgo. No se consultó una escala salarial publicada. | — |
| Mensajería: SMS a Colombia | **0,0592 USD ≈ 206,6 COP por segmento** (≈ 206.640 COP por cada 1.000 SMS de un segmento) | Mensaje saliente de Twilio. Pueden sumarse cargos del operador. | [Twilio, precios de SMS para Colombia](https://www.twilio.com/en-us/sms/pricing/co) («Pricing current as of November 2026») |
| Mensajería: WhatsApp | **No verificado para Colombia** | Twilio cobra **0,005 USD ≈ 17,5 COP por mensaje**, y a eso se suma la tarifa de Meta por mensaje. La tarifa de Meta para Colombia solo está en su tabla de tarifas descargable, que no se pudo leer; además, Meta anuncia un alza para Colombia desde el 1 de enero de 2027. | [Twilio, precios de WhatsApp](https://www.twilio.com/en-us/whatsapp/pricing) · [Meta, precios de WhatsApp Business](https://developers.facebook.com/docs/whatsapp/pricing) |

El número de mensajes al año depende de cuántas alertas haya y de cuántos hogares acepten notificaciones (ver la sección 4). Por eso no se fija un total anual de mensajería: se multiplica el costo por mensaje por los envíos reales.
- **Equipo mínimo para operarlo:** un técnico SIG o de datos, y el personal de la Oficina de Gestión del Riesgo como usuario.
