# Preguntas difíciles del jurado

Respuestas de 20 a 30 segundos. Primero la frase en negrita; después, el respaldo si piden más. Cifras del modelo 1.2.0 sobre el sample sintético.

## 1. ¿Por qué esos pesos?

**Ninguna norma colombiana pondera amenaza, vulnerabilidad y exposición. Los pesos son supuesto nuestro, lo decimos, y por eso ponemos la categoría oficial al lado.**

- Revisamos el Decreto 1807 de 2014, la guía del SGC de 2016, el protocolo MinAmbiente de 2014 y la guía PMGRD de la UNGRD de 2025: ninguna da pesos.
- Vulnerabilidad 45 %, amenaza 35 %, exposición 20 %. La vulnerabilidad pesa más porque el impacto en niños, adultos mayores y personas con discapacidad es lo que más importa (y es el criterio con más peso del reto).
- La exposición tiene piso de 0,6 para que el número de personas no domine el puntaje.
- Los cortes (75 / 65 / 50) dejan el 12 % de los inmuebles en crítico.
- Al lado va la categoría oficial (matriz MinAmbiente × fragilidad SGC): 419 en riesgo alto, 90 no mitigables. 109 de los 110 críticos quedan en alto oficial. El puntaje solo ordena dentro de la categoría.
- Los pesos son configurables y tienen versión (`/api/modelo`). No los calibramos con daños, porque los eventos vienen por zona y no por vivienda.

## 2. ¿Por qué datos ficticios?

**Porque el reto lo exige: el sample es sintético y no se permiten datos personales ni teléfonos reales.**

- Todo el cálculo corre sobre el sample de los mentores (910 inmuebles, 1.220 hogares, 4.560 personas).
- Sí usamos datos abiertos reales para validar el diseño, no para el puntaje: en el Atlántico la UNGRD registra 552 incendios de cobertura vegetal, 184 vendavales, 160 inundaciones y 43 movimientos en masa. Eso respalda incluir las tres amenazas y darle peso a las emergencias históricas.
- Ya probamos las capas oficiales de Barranquilla (Inundación2024 y Remoción2024, ArcGIS público de la Alcaldía). Son el reemplazo directo de `zonas_amenaza.geojson`.
- Los costos también son de referencia del reto y ficticios. Lo decimos en cada lámina.
- **Con datos reales, el riesgo por vivienda sale solo de fuentes abiertas:** catastro del IGAC (R1 y R2, CC BY-SA, mensual: área, pisos, uso y tipificación de la construcción, sin propietarios), DANE por manzana (población por edad, estrato, servicios), UNGRD (emergencias con viviendas afectadas), SGC SIMMA (6.826 movimientos en masa) e IDEAM (lluvia y alerta de incendio). Cartagena ya publica su catastro en datos.gov.co.
- **El detalle por hogar** (SISBÉN, damnificados del RUD, matrícula, propietarios) **requiere convenio con la alcaldía**.

## 3. Privacidad (Ley 1581 de 2012)

**Minimización por rol en la API, no solo en la pantalla, y la IA no saca ningún dato del equipo.**

- Tres roles: prevención ve inmuebles y hogares sin teléfono; campo ve datos físicos y conteos, nunca hogares, SISBÉN ni teléfonos; ciudadanía ve solo agregados por zona o barrio.
- Las rutas por inmueble u hogar responden 403 al rol público. El mapa público no lleva puntos de vivienda; al GeoJSON se le quitan coordenadas e identificadores.
- Mensajes dirigidos solo a hogares con `acepta_notificaciones = True`: en ZI-06, la zona en alerta de la demo, se envían 46, 6 no tienen canal digital (se les avisa por visita o alerta general) y se omiten 7 sin consentimiento; en ZI-01, 96, 10 y 25. Las alertas generales por zona no tienen esa restricción, como dice el reto.
- Teléfonos siempre enmascarados. Sin nombres ni documentos.
- La IA es QVAC. Lo que trae datos de un inmueble u hogar se procesa en el equipo; a Fabric del evento solo va texto sin esos datos (filtro `aptaFabric`). Ninguna IA de terceros.
- **Base legal:** la Ley 1581, art. 10 a), permite a la entidad pública usar los datos para sus funciones (gestión del riesgo, Ley 1523) sin autorización individual. Si nosotros operamos la herramienta, lo hacemos como encargados del tratamiento por convenio con la alcaldía y solo para esa finalidad.
- Login local con usuarios, contraseñas con scrypt, sesiones, CSRF, límite de intentos y auditoría (`docs/seguridad.md`). El modo demo (rol en una cabecera, sin login) solo arranca en `127.0.0.1`.

## 4. ¿Cuánto cuesta?

**El plan: $34.705 millones con los costos de referencia del reto. La tecnología: $0 en licencias y $0 por consulta.**

- Plan: reubicar $19.048 M, mitigar con limpieza de cauces $15.558 M, vigilar con franjas cortafuego $99 M, comunicar $0.
- Comparación: reubicar todo lo alto y crítico costaría $67.905 M; canalizar todos los cauces, $252.741 M. El plan cuesta la mitad de reubicar todo y deja 5 críticos de 110.
- Tecnología: software libre (Node, React, MapLibre, QVAC), un servidor y un portátil con unos 8 GB de RAM, sin GPU ni nube obligatoria. La mensajería (SMS, WhatsApp, llamada) sí tiene costo por mensaje con el proveedor que elija la Alcaldía.
- Mantenimiento: un técnico actualiza los CSV o conecta los lectores y vuelve a correr `node scripts/modelo.js`.
- No damos cifras de hardware ni de personal: no las calculamos.

## 5. ¿Cómo escala a otro municipio?

**Un municipio es un archivo JSON. El modelo no cambia: cambian los datos de entrada.**

- `territorios/<municipio>.json` con el código DIVIPOLA, los archivos de datos, los rangos y los supuestos de costeo. `TERRITORIO=<municipio> node scripts/modelo.js`.
- Fuentes abiertas por DIVIPOLA: catastro del IGAC, DANE (MGN y censo 2018), IDEAM (lluvia), SGC SIMMA (movimientos en masa) y UNGRD (emergencias). Se cruzan por el número predial (sus 5 primeros dígitos son el DIVIPOLA) y espacialmente: predio con manzana y predio con amenaza.
- El detalle por hogar (SISBÉN, RUD) entra por convenio y por dirección geocodificada.
- Si preguntan por el SISBÉN: está en transición hacia un registro de ingresos. **No citar la norma exacta**: no está verificada.
- El cálculo crece en línea recta con el número de inmuebles. Una amenaza nueva es un bloque de variables y reglas.
- Estándares abiertos: GeoJSON, API REST documentada, CAP 1.2 para alertas.
- **Límite honesto:** los adaptadores de las fuentes nacionales están documentados pero todavía no construidos.

## 6. ¿Por qué QVAC y no ChatGPT o una API en la nube?

**Por los datos de los hogares, por la emergencia y por el costo.**

- Datos sensibles (Ley 1581): con QVAC, lo que trae datos de un hogar se procesa en el equipo.
- En una emergencia se cae internet; la herramienta sigue funcionando.
- $0 por consulta, sin contrato con un proveedor.
- Corre en CPU: Qwen3 1.7B y GTE-Large, unos 1,5 GB de modelos que se descargan una vez.
- La IA no decide: puntaje, medida y meta son reglas auditables. La IA redacta sobre esos datos, cita sus fuentes y pide validar con un técnico.

## 7. Jurado de Tether: ¿cómo sé que no hay IA cerrada en la nube?

**Toda la inferencia es QVAC: el SDK en este portátil y, para el texto sin datos de hogares, el servidor Fabric del evento, que el reto permite (punto 3). Cero IAs cerradas.**

- Modelos: `QWEN3_1_7B_INST_Q4` (LLM) y `GTE_LARGE_FP16` (embeddings), cargados con `loadModel` de `@qvac/sdk` (`server/ia/qvac.js`).
- `test/sin-nube.test.js` falla si aparece un proveedor de IA en la nube en las dependencias o en el código, o si se llama un modelo con otra librería.
- **Fabric del evento** (`QVAC_PROVEEDOR=fabric`): responde en 1 a 2 s frente a unos 25 s del modelo local en CPU. El filtro `aptaFabric` (`server/ia/fabric.js`) solo deja salir tareas sin datos de viviendas u hogares y bloquea `INM-`, `id_hogar`, teléfonos, direcciones y cédulas. Si Fabric falla, responde el modelo local. Solo se admite el host del evento.
- **100 % local cuando se quiera:** Prevención lo cambia en Configuración → Servicios, y con el wifi apagado la app sigue respondiendo con el modelo local. La app elige el LLM según la RAM (`getSystemResources` y `assessModelFit`).
- **Canales:** SendBlue, Twilio y Meta solo transportan mensajes. Las respuestas del agente ciudadano y el audio de las llamadas los genera QVAC. Las llamadas con agente de voz de ZommIA están apagadas (`NOTIF_LLAMADAS_ZOMMIA=0`) porque usarían su IA en la nube.
- **Topología:** un solo equipo; para los mensajes entrantes solo se publica el webhook por HTTPS, con secreto de firma; otro equipo de la red usa la IA abriendo la app que sirve este PC. **Túnel Holesail: evaluado, no habilitado.** En este PC lo bloquea Smart App Control, el celular necesitaría la app Holesail Go y el túnel dejaría abierto el modo demo. **Inferencia P2P:** el SDK 0.26 no trae inferencia delegada (su RPC de GGML presta cómputo, pero el cliente necesita los pesos). Detalle en `docs/roadmap.md` y `docs/arquitectura.md`.
- **También con QVAC, medido en CPU sin GPU:** dictado por voz con Whisper tiny (9,8 s de audio transcritos en 1,7 s), «Escuchar» con Supertonic 2 (0,57 s; se avisa que es voz sintética; es el audio de las llamadas de alerta por Twilio), OCR de escaneados con docTR (1,9 s por imagen) y rerank con BGE.
- **Calidad de la búsqueda:** en 13 preguntas de prueba, la respuesta correcta sale primera en 12 con GTE y en 13 con rerank (`node scripts/medir-rerank.js`).

## Otras que pueden salir

- **¿Y si la IA se equivoca?** El puntaje y el plan no dependen de ella. Si la IA no está, sale una plantilla con los mismos datos.
- **¿Por qué quedan 5 críticos?** Cuatro son construcciones de 2026 que se vigilan hasta que la visita técnica decida si se reubican, y una vivienda de Villa Linda queda en 75,4 con la franja cortafuego. No inflamos la meta: vigilar y comunicar no bajan el puntaje.
- **¿Por qué reubicar en ladera si mitigar es más barato?** En ladera informal o empinada sin muro, una obra por vivienda no estabiliza el terreno. Además aplicamos una aproximación de la prueba de mitigabilidad (SGC 2016 §6.3, Decreto 1807 art. 18): si con la obra simulada el puntaje sigue alto, se propone reubicar. 20 de las 91 reubicaciones salen de ahí. No reemplaza la evaluación técnica, financiera y urbanística que pide el art. 18.
- **¿La propagación es una predicción?** No. Es la exposición potencial si el evento recorre todo el tramo; no cambia el puntaje ni la meta. Los supuestos (sentido del flujo, radio por pendiente, distancias de salto del fuego) están marcados.
- **¿Qué existe ya?** CLIMADA, Delft-FIAT, Flow-R, CAP Composer y ThinkHazard! son piezas sueltas. No encontramos un proyecto abierto que junte riesgo por hogar, plan normativo con costo y meta, alerta, propagación e IA local.
