# Pitch: AlertMe (5 minutos con demo en vivo, más 5 de preguntas)

> **Versión anterior.** El guion vigente es [pitch/guion-5-min.md](pitch/guion-5-min.md) y las láminas vigentes están en [pitch/](pitch/).

> **AlertMe** es nuestra solución al reto «Territorio Previene» de la Alcaldía de Barranquilla y al reto QVAC de Tether. Actualizado el 10 de diciembre de 2026: nombre, uso honesto de QVAC Fabric y flujo de alertas por SMS, WhatsApp y llamada. Láminas en PDF: `docs/auditoria/slides-alertme.pdf`.

> Las cifras salen del modelo 1.2.0 sobre el sample de los mentores, que son datos sintéticos.
> Si el modelo cambia, se regeneran con `node scripts/modelo.js`.
>
> Material del pitch: láminas en `docs/deck/index.html` (abre sin internet; flechas para avanzar, F pantalla completa, N notas), guion de la demo con plan B en `docs/demo.md`, preguntas del jurado en `docs/pitch-jurado.md` y checklist de entrega en `docs/pitch-entrega.md`.

## Dos jurados, dos premios (reto QVAC de Tether)

- **Alcaldía, 750 USDT:** el proyecto con más impacto o potencial de implementación real. Lámina «Plan de implementación en la Alcaldía»: quién lo opera, en qué equipo y con qué costo, cada cifra con fuente o marcada «supuesto nuestro».
- **Tether, 750 USDT:** la mejor implementación tecnológica. Láminas «Toda la IA es QVAC» e «IA con QVAC».
- **Regla de descalificación:** inferencia enrutada a una API **cerrada** en la nube (OpenAI, Anthropic, OpenRouter…). Decir en voz alta: **«toda la IA es QVAC: el SDK en este portátil y Fabric del evento; cero IAs cerradas»**. El reto permite expresamente el servidor Fabric del evento (punto 3). Lo verifica `test/sin-nube.test.js`.
- **Cuidado con los canales:** SendBlue, Twilio y Meta solo transportan el texto; quien contesta es nuestro agente con QVAC. Un agente de IA propio del proveedor (por ejemplo el agente de WhatsApp de ZommIA) sería inferencia en una nube cerrada y no debe usarse.

| Criterio del reto QVAC | Peso | Lámina |
|---|---|---|
| Problema e impacto | 25 % | Problema, modelo, dónde y por qué, plan y meta |
| Implementación de QVAC | 25 % | IA local con QVAC: Qwen3 1.7B y GTE-Large en CPU, LLM según la RAM, «Detener», errores con reintento; dictado por voz (Whisper tiny, 9,8 s de audio en 1,7 s), «Escuchar» (Supertonic 2, 0,57 s), OCR de escaneados (docTR, 1,9 s por imagen) y rerank (BGE): búsqueda top-1 de 12/13 a 13/13. Cifras en `docs/arquitectura.md` |
| Diseño y experiencia | 15 % | Tres roles, landing `/`, app `/app`, comandos «/», PWA |
| Creatividad y originalidad | 15 % | Alerta y propagación; qué existe y qué hacemos distinto; mapa offline, IA local y PWA |
| Presentación | 15 % | «Todo corre en este portátil» y la demo con el wifi apagado |
| Arquitectura técnica | 5 % | Ruta de datos e inferencia, `docs/arquitectura.md`, README; túnel Holesail evaluado y no habilitado (Smart App Control, modo demo expuesto); inferencia P2P en el roadmap porque el SDK 0.26 no la trae |

## Guion

**Frase obligatoria en los primeros 40 segundos:** «Toda la IA que van a ver es QVAC: en este portátil y en el servidor Fabric del evento. Lo que trae datos de un hogar nunca sale del equipo, y si apagamos el wifi sigue funcionando. Cero IAs cerradas en la nube.»

**0:00 – 0:30 · El problema**
Hoy la información para prevenir está dispersa: fichas de visita, predios, eventos y mapas de amenaza, cada uno en un formato distinto.
La pregunta es simple y nadie la responde rápido: **¿qué zonas atiendo primero, con qué medida y por qué?**

**0:30 – 1:00 · La solución**
*AlertMe* junta todo en un mapa y le da a cada uno de los 910 inmuebles un **puntaje de riesgo de 0 a 100 que se puede explicar**.
- Fórmula, según la Ley 1523: amenaza × vulnerabilidad × exposición.
- Con ese puntaje arma un **plan por zona** con medida, orden, costo y meta.
- Lo explica una **IA con QVAC de Tether**: en este portátil o en Fabric del evento. Ningún dato de los hogares sale del equipo.
- Y cuando llueve, **el aviso llega solo** al celular de las familias que aceptaron recibirlo: SMS, WhatsApp o llamada leída con la voz local de QVAC.

**1:00 – 1:30 · Demo 1: los datos se limpian solos y quedan trazados**
Mostrar el panel de calidad de datos. El sistema detectó y trató:
- 5 duplicados;
- 3 coordenadas invertidas;
- 6 barrios escritos en mayúsculas;
- 37 vacíos, imputados y marcados;
- 41 construcciones de 2026 en zona de amenaza, 39 de ellas sin visita técnica vigente;
- y además, lo que no decía el README: 27 visitas técnicas con fecha anterior a la construcción (no evaluaron la casa actual), 3 viviendas dentro del polígono de amenaza alta que decían «media» (se usa alta), 6 viviendas dentro de otra zona de amenaza y 1 evento con fecha futura (excluido).
- La validación corre sola en cada carga y deja registro de cada corrección: regla, registro, valor original y valor corregido. Nada se borra en silencio.

**1:30 – 2:30 · Demo 2: dónde y por qué**
- En el mapa, los inmuebles aparecen coloreados por nivel. Hay **110 críticos, donde viven 705 personas**.
- Abrimos INM-00352 en El Porvenir: puntaje 90,1, crítico. Las barras muestran qué lo sube:
  - 15 personas;
  - amenaza alta y a 55 m del cauce;
  - estructura en mal estado;
  - 3 menores de 5 años y 1 adulto mayor;
  - SISBÉN A/B.
- Pulsamos **«Explicar con IA local»**: QVAC lo redacta en este equipo (es un inmueble, así que nunca sale a Fabric).
- Pulsamos **«Ficha para la familia»**: lenguaje sencillo, qué hacer antes y durante la emergencia, lista para imprimir.

**2:30 – 3:30 · Demo 3: el plan**
- Las 14 zonas salen ordenadas. **La medida depende de la amenaza**:
  - en las laderas, **reubicar**;
  - en los cauces, **mitigar** con limpieza del cauce y mejoramiento de viviendas;
  - en las zonas de incendio, **vigilar** con franja cortafuego.
- Ejemplo: la zona 1 es ZI-01, San Isidro – La Esperanza. Sus críticos pasan **de 20 a 1**.
- Comparación de costos:
  - canalizar todos los cauces costaría $252.741 millones;
  - reubicar todo lo que está en riesgo alto o crítico, $67.905 millones;
  - **el plan cuesta $34.705 millones**.
- Alineado con la norma: aplicamos una aproximación de la prueba de mitigabilidad (SGC 2016 §6.3; Decreto 1807 de 2014, art. 18). Si mitigar no saca al inmueble del riesgo alto según el puntaje, se propone reubicar: 91 reubicaciones. La viabilidad técnica, financiera y urbanística que exige el art. 18 la confirma el estudio detallado.
- Capa oficial: con la matriz MinAmbiente, 419 inmuebles quedan en riesgo alto y 90 son no mitigables. La norma no dice por cuál empezar; **nuestro puntaje ordena dentro de cada categoría** (sus pesos son supuesto nuestro, y lo decimos).

**3:30 – 4:15 · Demo 4: la meta y los más vulnerables**
- **Los inmuebles críticos pasan de 110 a 5 (−95 %)** y **1.791 personas bajan al menos un nivel**.
- Mostramos cuántos menores de 5 años, adultos mayores y personas con discapacidad viven hoy en riesgo crítico.
- Bonus de alerta por lluvia: el 20 de septiembre a la 1 p. m. caen 47 mm/h en la Estación Norte, y **ZI-06 llega al 188 % de su umbral**.
- «Simular notificación»: se envían mensajes solo a los hogares que aceptaron recibirlos (46 en ZI-06, la zona en alerta) y se omiten los 7 que no, como exige la Ley 1581. Los 6 hogares sin canal digital reciben visita o la alerta general.

**4:15 – 4:45 · Privacidad y viabilidad**
- Tres roles: **prevención** (todo, hogares sin teléfono), **campo** (datos físicos y checklist de visita, sin hogares) y **ciudadanía**.
- Cambiamos al rol **Consulta pública**: solo se ven agregados por zona, sin inmuebles ni hogares.
- Costo de la IA para la entidad: **$0 por consulta**. Corre en CPU, con software libre y estándares abiertos (GeoJSON y API REST documentada).
- La integración con catastro, SISBÉN, POT y atención de emergencias está en el documento de integración.
- Ejemplo real: ya probamos las capas oficiales de amenaza de Barranquilla (Inundación2024 y Remoción2024 en el ArcGIS público de la Alcaldía). Además, los datos de la UNGRD del Atlántico respaldan el modelo: hay 552 incendios de cobertura vegetal y 160 inundaciones registrados.

**4:45 – 5:00 · Cierre**
Prevenir es decidir antes. Con *AlertMe*, el equipo de gestión del riesgo sabe dónde, con qué y en qué orden, y puede explicarlo inmueble por inmueble.

## Lámina: qué existe y qué hacemos distinto
Revisión de proyectos open source hecha el 9 de diciembre de 2026 con la API de GitHub y la web.

| Pieza que ya existe | Qué hace | Qué sumamos nosotros |
|---|---|---|
| [CLIMADA](https://github.com/CLIMADA-project/climada_python) (ETH Zürich, GPL-3.0) | Riesgo = amenaza × exposición × vulnerabilidad, con medidas que tienen costo y beneficio | El mismo marco, aterrizado a vivienda y hogar, con medidas amarradas al Decreto 1807 y una meta medible |
| [Delft-FIAT](https://github.com/Deltares/Delft-FIAT) (Deltares, MIT) | Daño de inundación por edificio a partir de la profundidad del agua | Vulnerabilidad social por hogar: menores, adultos mayores, discapacidad, SISBÉN |
| [Flow-R](https://www.flow-r.org) (UNIL; licencia por verificar) | Alcance de flujos ladera abajo | Propagación de tres amenazas (cauce, ladera, incendio) con la medida que corta la cadena |
| [CAP 1.2 / CAP Composer](https://github.com/wmo-raf/cap-composer) (OMM, MIT) | Formato estándar de alertas | Alerta por umbral de lluvia por zona, exportable en CAP |
| [ThinkHazard!](https://github.com/GFDRR/thinkhazard) (GFDRR, GPL-3.0) | Qué hacer según el nivel de amenaza | Ficha para la familia en lenguaje sencillo |

**Nuestra combinación, que no encontramos junta en ningún proyecto abierto:** riesgo por vivienda y hogar, plan normativo colombiano con costo y meta, alerta por umbral, propagación en cascada y un chat con IA local que funciona sin internet sobre el mapa, replicable en cualquier municipio.

En Colombia, lo más cercano es [SIAGRD-Meta](https://github.com/corpofuturo/siagrd-meta) (MIT); de ese proyecto solo leímos la descripción. Los sistemas de alerta temprana de arroyos de Barranquilla están publicados como artículos, sin código.

## Trabajo futuro (alineación oficial)
- **Fragilidad del SGC dentro del puntaje** (SGC 2016, Tablas 4-10 a 4-12): cambiaría los valores del material y del estado; los críticos pasarían de 110 a 97. Hoy la fragilidad solo alimenta la capa oficial.
- **Ronda hídrica de 30 m como motivo de reubicación en cualquier nivel** (Decreto 2811 de 1974, art. 83): sumaría 10 reubicaciones (40 personas). El ancho real lo fija la autoridad ambiental.
- **Datos que faltan para la amenaza oficial:** profundidad, velocidad y periodo de retorno por predio (IDEAM 2017), factor de seguridad de la ladera, y los estudios AFD/POT de Barranquilla.

## Canales (ya construidos)
- **Web pública:** cualquier dirección de Barranquilla → dentro, cerca o fuera de una zona de amenaza, e inscripción a alertas de la cuadra.
- **Ciclo de alertas cada 15 minutos:** analizar → medir → alertar → avisar (`docs/flujo-alertas.md`). En modo prueba solo a la lista blanca; en modo real, con aprobación de Prevención.
- **SMS** (SendBlue, ZommIA o Twilio), **WhatsApp** (línea oficial de Meta o sandbox de Twilio) y **llamada** de Twilio que lee el aviso con la voz local de QVAC.
- **Agente ciudadano:** responde por SMS y WhatsApp con QVAC; ante peligro, primero «llama al 123».
- **Apps:** PWA, Windows (Electron) y Android (Capacitor).
- **Pendiente:** Telegram, plantilla de WhatsApp aprobada por Meta, push en segundo plano y firma de código.

## Preguntas probables del jurado
- **¿Por qué esos pesos?**
  - Ninguna fuente oficial pondera amenaza, vulnerabilidad y exposición (Decreto 1807 de 2014, SGC 2016, protocolo MinAmbiente 2014, guía PMGRD de la UNGRD 2025): los pesos son **supuesto nuestro** y lo decimos.
  - Por eso mostramos al lado la **categoría oficial** (matriz MinAmbiente × fragilidad SGC) y usamos el puntaje solo para ordenar dentro de ella.
  - La vulnerabilidad pesa 45 %, la amenaza 35 % y la exposición 20 %. Le damos prioridad a la población vulnerable, que es el criterio de impacto.
  - Los pesos se pueden ajustar y el modelo tiene versión (`/api/modelo`).
  - Los cortes dejan el 12 % de los inmuebles en nivel crítico.
- **¿Y si la IA se equivoca?**
  - El puntaje y el plan no dependen de la IA: son reglas auditables.
  - La IA solo redacta a partir de esos datos y cita sus fuentes.
  - Cada texto lleva la advertencia «validar con un técnico».
- **¿Por qué QVAC?**
  - Por los datos sensibles de los hogares (Ley 1581): lo que los trae se procesa en el equipo, nunca en Fabric ni en terceros.
  - Funciona sin conexión durante la emergencia.
  - No tiene costo por consulta.
- **¿Cómo escala?**
  - El cálculo crece en línea recta con el número de inmuebles.
  - Para agregar una amenaza nueva basta con un bloque de variables y reglas.
  - Las fuentes nuevas entran con un lector que entrega los datos en el formato del contrato.
