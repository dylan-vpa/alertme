# Documento de integración: AlertMe

*Entregable 4 del reto «Territorio Previene». Máximo 3 páginas. El detalle técnico (datos abiertos verificados, proveedores, webhooks y costos con fuentes) está en el [anexo](integracion-anexo.md).*

## 1. Cómo está hecho

AlertMe se instala **dentro de la entidad**, en un PC o servidor con Node.js, y tiene tres capas:

1. **Datos y modelo** (`server/datos`): carga, limpieza trazable, riesgo explicable de 0 a 100 y plan por zona. Son reglas en JavaScript que se auditan línea por línea.
2. **API REST** (`docs/api.md`): JSON y GeoJSON, con acceso por rol.
3. **IA con QVAC (Tether)**: lo que trae datos de un hogar se procesa siempre en el equipo (Qwen3 1.7B y otros cinco modelos locales). Lo demás puede ir a QVAC Fabric; sin red, todo sigue funcionando en el equipo. No se usa ninguna IA cerrada en la nube ni se paga por consulta.

## 2. Conexión con los sistemas institucionales

| Sistema | Qué aporta | Cómo se conecta | Formato |
|---|---|---|---|
| **Catastro** (gestor catastral del Distrito) | Predio, área, material y avalúo | Carga periódica por `codigo_predial`; los inmuebles informales usan un ID propio y coordenadas | CSV, Shapefile, GeoJSON, WFS o REST |
| **SISBÉN IV** (DNP) | Grupo y composición del hogar | Convenio de intercambio; cruce por un identificador **seudonimizado**. Se guardan grupo y conteos, nunca nombres ni documentos | CSV cifrado o servicio web |
| **POT** (mapas de amenaza) | Polígonos de inundación, remoción en masa e incendio | Reemplazan `zonas_amenaza.geojson`. Ya probamos las capas públicas *Inundación2024* y *Remoción2024* del ArcGIS del Distrito | GeoJSON, ArcGIS REST o WFS |
| **Emergencias** (Bomberos, 123, UNGRD) | Eventos históricos | Importación diaria; la UNGRD publica en datos.gov.co con API Socrata | JSON o CSV |
| **Red hidrometeorológica** (IDEAM o propia) | Lluvia por estación para alertas | Consulta horaria; también sirve un pronóstico abierto (Open-Meteo) | JSON |

**Datos abiertos ya conectados.** `server/datos_abiertos/` consulta datos.gov.co (Sisbén IV agregado, viviendas estimadas, población escolar, emergencias UNGRD y lluvia del IDEAM) filtrando por el código DIVIPOLA del municipio. Guarda solo resultados agregados y, si el portal no responde, usa la última copia. Las fuentes, licencias y cifras verificadas están en el anexo.

## 3. Cómo se actualizan los datos

- Cada fuente tiene un **lector** que deja los datos en el formato del contrato (`contrato/CONTRATO.md`). Una fuente nueva solo necesita un lector: el modelo no cambia.
- **Frecuencia:** lluvia cada 15 minutos a una hora; eventos a diario; catastro y visitas de campo cada mes; SISBÉN y POT con cada versión nueva.
- En cada carga se recalculan puntajes y plan, y sale un **informe de calidad** con duplicados, coordenadas invertidas, vacíos imputados y construcciones nuevas sin visita.
- El modelo tiene **versión** (`/api/modelo`); si cambian pesos o reglas, sube la versión y los resultados se pueden comparar.
- **Escala:** el cálculo crece en línea recta con el número de inmuebles (una ciudad de unos 100.000 predios se procesa en segundos). Otra amenaza se agrega con su bloque de variables y sus reglas de medida. Otro municipio es un archivo en `territorios/`.

## 4. Canales de notificación

- **Alertas por zona** (sin datos personales): cada 15 minutos se compara la lluvia con el `umbral_lluvia_mm_h` de cada zona. Si lo supera, se arma la alerta, también en **CAP 1.2** (`GET /api/alertas/lluvia/cap`) para la UNGRD y emisoras.
- **Mensajes a un hogar:** solo a hogares con `acepta_notificaciones = True` y a ciudadanos que se inscriben en la web con su consentimiento. En modo real, nada sale sin que Prevención lo apruebe.
- **Canales:** SMS (SendBlue, Twilio o ZommIA), **WhatsApp por la línea oficial de Meta (Cloud API)**, llamada por Twilio con voz generada en el equipo, Telegram, push web y la página pública. Los proveedores solo **transportan** el texto: lo redactan las plantillas de AlertMe y, si la persona contesta, responde el agente de AlertMe con QVAC.
- **Modo prueba** (por defecto): solo envía a números de prueba en lista blanca, con un tope diario. La muestra sintética nunca recibe mensajes.
- **Ficha para la familia:** PDF con su nivel de riesgo y qué hacer, sin nombres, teléfonos ni dirección.

## 5. Protección de datos personales (Ley 1581 de 2012)

- **Minimización:** solo lo que el modelo necesita (conteos por hogar, grupo SISBÉN, tenencia). Sin nombres ni documentos; el teléfono llega enmascarado.
- **Separación:** los hogares están en una tabla aparte unida por `id_inmueble`, y **nunca se publican**.
- **Roles:**
    - **Ciudadanía** (web pública): solo agregados por zona o barrio.
    - **Campo:** datos físicos del inmueble y conteos de personas; nunca hogares, SISBÉN ni teléfonos.
    - **Prevención:** el detalle completo, con teléfonos enmascarados.
    - En producción el rol sale del directorio de la entidad (LDAP o Azure AD).
- **Consentimiento:** `acepta_notificaciones` se respeta en todo mensaje dirigido a un hogar.
- **IA:** lo que menciona un inmueble, hogar, teléfono, dirección o cédula se responde siempre en el equipo. A un proveedor de mensajería solo le llegan el número de destino y el texto aprobado.
- **Trazabilidad:** cada respuesta de la IA cita sus fuentes y cada puntaje se explica variable por variable. La bitácora de envíos guarda teléfonos enmascarados.

## 6. Estándares y costos

- **Estándares abiertos:** GeoJSON (RFC 7946), WGS84 (EPSG:4326), CSV UTF-8, API REST con JSON y CAP 1.2 (OASIS).
- **Software libre:** Node.js, React, MapLibre y QVAC con modelos abiertos. Licencia MIT.
- **Costo:** **0 pesos en licencias y en consultas de IA**. El hardware es un PC de 16 GB de RAM sin GPU (de referencia, unos 2 millones de pesos). La mensajería se paga por envío: un SMS a Colombia cuesta unos 207 pesos por Twilio.
- **Equipo para operarlo:** un técnico SIG o de datos, más el personal de la Oficina de Gestión del Riesgo como usuarios. La [guía de usuario](guia-usuario/guia-usuario-alertme.pdf) explica cada pantalla.
