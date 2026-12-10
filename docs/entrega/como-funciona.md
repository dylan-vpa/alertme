# AlertMe: cómo funciona todo (para las preguntas del jurado)

Resumen técnico al día del 10 de diciembre de 2026 (`main` d3e456c, 317 pruebas automáticas: 316 pasan y 1 se omite). Cada sección dice dónde está el detalle.

## 1. En una frase

AlertMe le dice a la Oficina de Gestión del Riesgo **qué viviendas atender primero, con qué medida, en qué orden y cuánto cuesta**. Cuando llueve más que el umbral de una zona, **avisa** a las familias que aceptaron recibir alertas. Toda la IA es **QVAC de Tether**, y lo que trae datos de un hogar nunca sale del equipo.

## 2. Quién lo usa

| Usuario | Dónde entra | Qué hace |
|---|---|---|
| **Prevención** (funcionario) | App interna (`/app`, con usuario y contraseña) | Ve el mapa de riesgo, el plan por zona, indicadores, escenarios de presupuesto, finanzas, alertas y ciudadanía. Le pregunta al asistente en español. |
| **Campo** (funcionario de visitas) | La misma app, con otro rol | Ve qué visitar y qué revisar, y registra la visita desde el celular. No ve hogares, SISBÉN ni teléfonos. |
| **Ciudadanía** | Página pública, SMS, WhatsApp, Telegram y llamada | Escribe su dirección y sabe si está en zona de amenaza y qué hacer. Se inscribe a alertas, reporta un caso con foto y consulta su radicado. Nunca ve una vivienda ni un hogar. |

## 3. Arquitectura en un párrafo

Un solo proceso **Node.js** (`server/index.js`) sirve la página pública, la app interna, la API REST y el fondo del mapa. Corre en un PC de la Alcaldía (16 GB de RAM, sin GPU). La IA local corre en un **worker de QVAC** en un proceso aparte, en CPU, con los modelos en `~/.qvac/models`. El texto que no tiene datos sensibles puede ir a **QVAC Fabric** (el servidor de inferencia del evento). Sin red, todo sigue funcionando en el equipo. Detalle y diagrama de la ruta de datos e inferencia: [arquitectura.md](../arquitectura.md).

```
Navegador / celular ──HTTP──▶ Node (API + roles + filtros de privacidad)
                                 ├─ Modelo de riesgo y plan (reglas en JS, auditables)
                                 ├─ Alertas cada 15 min ─▶ SMS, WhatsApp, Telegram, voz, push
                                 ├─ Filtro ¿trae datos de un hogar?
                                 │     sí ─▶ QVAC local (Qwen3 1.7B en este PC)
                                 │     no ─▶ QVAC Fabric del evento (si no responde, QVAC local)
                                 └─ Disco local: datos, base de conocimiento, bitácoras
```

## 4. Tecnologías

| Capa | Tecnología | Por qué |
|---|---|---|
| Servidor | Node.js 26, JavaScript con módulos ES, sin framework web | Un solo proceso fácil de instalar y mantener |
| IA | **QVAC SDK 0.26 de Tether** (local) y **QVAC Fabric** (servidor del evento) | IA abierta sin pagar por consulta; lo sensible no sale del PC |
| Modelos QVAC | Qwen3 1.7B (chat y explicaciones), GTE-Large (búsqueda semántica), BGE (reranking), Whisper (dictado), Supertonic (voz) y docTR (OCR) | Seis modelos abiertos en CPU |
| Interfaz | React, Vite, Tailwind y shadcn/ui; MapLibre GL con fondo Protomaps (OpenStreetMap); Recharts; `@ai-sdk/react` solo para el stream del chat | Interfaz moderna; el mapa funciona sin internet |
| Datos | CSV y GeoJSON del reto; SQLite y JSON locales para bitácoras, reportes y casos | Formatos abiertos, sin base de datos externa |
| Documentos | PDF generado por Chrome o Edge del equipo, sin ventana y sin internet | Plan por zona, plan territorial y ficha para la familia |
| Canales | WhatsApp Cloud API de Meta, SendBlue y Twilio (SMS y llamada), bot de Telegram, Web Push y correo (Resend) | Los proveedores solo transportan; el texto lo escribe AlertMe |
| Apps | Web instalable (PWA), escritorio para Windows con Electron y Android con Capacitor | La misma interfaz en todas |
| Estándares | GeoJSON, WGS84, API REST con JSON, CAP 1.2 para alertas y datos.gov.co (Socrata) | Interoperable con la UNGRD, el catastro y el POT |
| Pruebas | `node --test` (317 pruebas) y Playwright para la prueba real con QVAC | Incluye la prueba `sin-nube` |

## 5. Cómo funciona cada módulo

**Datos y limpieza** (`server/datos`). Carga el sample y deja cada corrección trazada: 5 duplicados, 3 coordenadas invertidas, 6 barrios en mayúsculas, 37 vacíos imputados y 41 construcciones de 2026. En total son 142 hallazgos y una confiabilidad por zona (94,5 % global). Además marca, sin tocar el modelo, los puntos que en la realidad caen en la Ciénaga o fuera del Distrito ([contraste-muestra.md](../contraste-muestra.md)). Detalle: [modelo.md §1](../modelo.md).

**Modelo de riesgo.** Riesgo = Amenaza × Vulnerabilidad × Exposición (Ley 1523). El puntaje va de 0 a 100: `100 · A^0,35 · V^0,45 · E^0,20`, con V = 0,6 · física + 0,4 · social. Niveles: crítico desde 75, alto de 65 a 75, medio de 50 a 65 y bajo por debajo de 50. La vulnerabilidad pesa más porque el reto premia proteger a la población vulnerable. Cada puntaje se reparte entre sus variables, así que el usuario ve por qué subió. Resultado: `data/derivados/resultados_riesgo.csv`. Detalle: [modelo.md §2](../modelo.md).

**Plan por zona.** Hay reglas en orden (R1 a R5) que asignan reubicar, mitigar, vigilar o comunicar según el tipo de amenaza, con norma citada: SGC 2016, Decreto 1807 y la ronda hídrica de 30 m. Las 14 zonas se ordenan por críticos, población vulnerable y eventos. La meta se calcula recalculando el puntaje con la medida aplicada: la reubicación lleva la exposición a cero y la obra baja la amenaza. El plan reubica 91 viviendas, mitiga 222, vigila 161 y comunica a 436. Archivo: `plan_por_zona.csv`.

**Escenarios, presupuesto y finanzas** ([escenarios.md](../escenarios.md)). «¿Qué pasa si aplico el plan?», «¿qué hago con 5.000 millones?» (por eficiencia o por vulnerables) y «¿cuánta plata necesito para bajar los críticos a la mitad?». El panel **Finanzas** muestra el costo del plan por etapas, el costo por persona, mitigar frente a reubicar, la inversión por año y el costo de operar. **Indicadores** trae cifras por año: histórico, año en curso y proyección con y sin plan. Cada cifra dice si viene de la muestra, de una proyección o de una fuente real.

**Ciclo de alertas** (`server/monitoreo`). Cada 15 minutos lee la lluvia, la compara con el umbral de cada zona y, si se pasa, arma la alerta, también en CAP 1.2. En **modo prueba** avisa solo a números de una lista blanca. En **modo real**, Prevención aprueba antes de enviar y solo se avisa a hogares con `acepta_notificaciones` y a ciudadanos inscritos. Detalle: [flujo-alertas.md](../flujo-alertas.md).

**Canales y agente ciudadano** (`server/canales`, `server/notificaciones`). Por SMS, WhatsApp o Telegram la persona puede preguntar por su barrio, inscribirse a alertas con consentimiento, **reportar un caso paso a paso** (puede ser anónimo, recibe un radicado) y consultar ese radicado. Contesta el agente de AlertMe con QVAC y, ante peligro, lo primero que dice es «llame al 123». WhatsApp va por la línea oficial de Meta. La llamada de alerta lee el aviso con la voz Supertonic generada en el PC.

**Validación de reportes ciudadanos.** Cada foto se revisa con sus metadatos (fecha, GPS, programas de edición y rastros de IA), la ubicación que comparte la persona y si la foto ya llegó antes. Así el reporte queda **verificado, dudoso o sin verificar**. Prevención lo ve en el panel Ciudadanía.

**Página pública** (`web/src/landing`). Pregunta «¿Su dirección está en riesgo?». Ubica cualquier dirección de Barranquilla (Nominatim y calles de OpenStreetMap guardadas en el equipo), dice si cae dentro, cerca o fuera de una zona de amenaza y si hay alerta por lluvia. Tiene un **chat en la esquina con texto y voz local**, que usa el mismo agente ciudadano. Solo muestra datos agregados.

**App interna y asistente** ([chat.md](../chat.md)). El chat entiende lenguaje natural (42 formas probadas) y comandos «/», y usa herramientas: abre paneles, mueve el mapa, muestra la tarjeta de un inmueble, el plan de una zona o la propagación por el cauce. Las cifras salen del modelo, nunca las inventa la IA. La IA solo redacta y cita sus fuentes. Hay base de conocimiento con OCR: se suben PDF, Word, Excel o imágenes y se buscan con GTE-Large y BGE.

**Casos por muestra.** Se puede subir otra muestra (un .zip o los CSV) y AlertMe la modela con su propio plan para comparar casos. Si la muestra no trae mapa de amenaza, propone zonas: agrupa viviendas de la misma amenaza a menos de 400 m.

**PDF.** El plan de cada zona, el plan territorial completo y la ficha para la familia salen en A4 con diseño de imprenta. La ficha no lleva nombres, teléfonos ni dirección.

## 6. QVAC: lo que el jurado de Tether va a preguntar

- **Dos caminos, los dos QVAC.** El SDK en el PC (local) y Fabric del evento (inferencia delegada, que el reto permite en su punto 3). Se cambia en Configuración → Servicios.
- **Filtro de privacidad** (`server/ia/fabric.js`, `aptaFabric`). Solo pueden ir a Fabric cinco tareas sin datos de viviendas: plan de zona, zonas, indicadores, propagación y preguntas generales. Si el texto trae `INM-`, un hogar, un teléfono, una dirección o una cédula, se responde en el PC.
- **Respaldo.** Si Fabric no responde, contesta el modelo local (de 10 a 35 s); si tampoco está, sale una plantilla con los datos del modelo. Las respuestas se guardan en caché.
- **Medido:** Fabric responde en 1 a 2 s, la voz Supertonic en 0,57 s, el OCR docTR en 1,9 s por imagen y el reranking acierta 13 de 13.
- **Cero nube cerrada.** La prueba `test/sin-nube.test.js` revisa dependencias, destinos y tareas. El paquete `ai` trae `@ai-sdk/gateway`, que queda instalado pero sin uso: ningún archivo lo importa y la prueba falla si alguno lo hace. Los proveedores de mensajería no generan texto.
- **Sin internet:** con los modelos descargados y el mapa offline, funcionan el chat, el plan, las alertas y la consulta ciudadana. Es la demo con el wifi apagado.
- **P2P:** el túnel Holesail se evaluó, pero no está activo. Lo bloqueaba Smart App Control de Windows y dejaba abierto el modo demo; queda en [roadmap.md](../roadmap.md).

## 7. Datos y privacidad (Ley 1581 de 2012)

- Los hogares están en una tabla aparte y nunca se publican. La web pública solo muestra agregados por zona o barrio.
- Hay tres roles con accesos distintos. En producción el rol vendría del directorio de la entidad.
- Los teléfonos se ven enmascarados. Los mensajes a un hogar respetan `acepta_notificaciones`. Las alertas generales por zona no necesitan consentimiento.
- La muestra es sintética y la página lo dice. Nunca se envía nada a los teléfonos de la muestra.
- Las llaves van solo en `.env`, fuera de git. La revisión de secretos del historial está en [auditoria/README.md](../auditoria/README.md).

## 8. Cifras para tener a mano

| Cifra | Valor |
|---|---|
| Muestra | 910 viviendas, 1.220 hogares, 4.560 personas y 14 zonas |
| Críticos hoy → con el plan | 110 → 5 (−95 %); 1.791 personas bajan al menos un nivel |
| Vulnerables en riesgo crítico | Niños menores de 5: 149 → 3; adultos mayores: 77 → 8; personas con discapacidad: 13 → 0 |
| Costo del plan | $34.705 millones, frente a $67.905 millones si se reubica a todos y $252.741 millones si se canalizan los cauces (costos de referencia del reto) |
| Zona 1 del plan | ZI-01 San Isidro: mitigar; críticos de 20 a 1; reubicar 15 viviendas |
| Calidad de datos | 142 hallazgos y 94,5 % de confiabilidad |
| Software | 0 pesos en licencias y en consultas de IA; 317 pruebas |

## 9. Preguntas probables y respuesta corta

1. **¿Por qué esos pesos (35/45/20)?** Ninguna norma colombiana fija pesos. Le dimos más peso a la vulnerabilidad porque el reto premia proteger a los vulnerables, y con pesos iguales la exposición dominaba. Son configurables y tienen versión. Ver [pitch-jurado.md §1](../pitch-jurado.md).
2. **¿Por qué reubicar en unas zonas y mitigar en otras?** Se reubica solo si el riesgo no se puede mitigar en el sitio: vivienda precaria, ronda del cauce o ladera de 30 % o más sin muro, o si después de la obra seguiría en riesgo alto. En lo demás, mitigar es más barato por persona.
3. **¿Cómo se conecta con el SISBÉN sin exponer datos?** Por convenio, cruzando con un identificador seudonimizado. Solo se guardan el grupo y los conteos. Ver [integracion.pdf](../integracion.pdf).
4. **¿Cuánto cuesta operarlo y quién lo mantiene?** Un PC de 16 GB (unos 2 millones de pesos), un técnico SIG o de datos y cero licencias. La mensajería se paga por envío, unos 207 pesos por SMS.
5. **¿Sirve para otro municipio?** Sí: se cambia un archivo en `territorios/` y se cargan sus datos. Los datos abiertos se filtran por el código DIVIPOLA.
6. **¿Y si los datos están mal?** La limpieza deja cada hallazgo trazado y da una confiabilidad por zona. Las construcciones nuevas sin visita pasan a vigilar.
7. **¿La IA puede inventar cifras?** No: las cifras salen del modelo y la IA solo redacta. Cada respuesta cita sus fuentes y, sin IA, sale la misma información con plantilla.
8. **¿Por qué QVAC y no ChatGPT?** Por privacidad, porque no se paga por consulta y porque funciona sin internet. El reto además prohíbe la nube cerrada.
9. **¿Por qué usan Fabric si el reto se llama «Sé tu propio centro de datos»?** Fabric es QVAC y el reto lo permite. Lo sensible nunca va ahí, y sin red todo corre en el PC, como se vio en la demo.
10. **¿Cómo sé que no hay IA cerrada?** Con la prueba `sin-nube`, el código abierto, la guía de [auditoría](../auditoria/README.md) y la demo con el wifi apagado.
11. **¿WhatsApp usa la IA de otro proveedor?** No. Los avisos salen por la API oficial de Meta y las respuestas las da el agente de AlertMe con QVAC.
12. **¿Qué pasa con quien no tiene smartphone?** Recibe un SMS o una llamada con voz, y la alerta general por zona puede ir por emisoras o líderes comunales.
13. **¿Cómo evitan reportes falsos?** Con la validación de la foto (metadatos, GPS, edición o IA, repetidas) y la ubicación compartida. El reporte queda verificado, dudoso o sin verificar.
14. **¿Qué tan rápido responde la IA local?** De 10 a 35 s en CPU. Lo frecuente sale de la caché al instante y, con Fabric, en 1 a 2 s.
15. **¿Qué falta para producción?** Convenios de datos (catastro y SISBÉN), las capas oficiales del POT (ya probamos su consulta), una plantilla de WhatsApp aprobada por Meta, HTTPS en la red de la entidad y conectar el login con el directorio.
16. **¿Imágenes satelitales o drones?** Están fuera del alcance del reto. El camino está en [roadmap.md](../roadmap.md): detectar construcciones nuevas y alimentar con ellas la regla de vigilar.

## 10. Dónde está cada cosa

| Tema | Documento |
|---|---|
| Instalación y arranque | [README.md](../../README.md) |
| Arquitectura y ruta de inferencia | [arquitectura.md](../arquitectura.md) |
| Modelo, limpieza y reglas del plan | [modelo.md](../modelo.md) |
| Integración (2 páginas) y anexo | [integracion.pdf](../integracion.pdf) y [integracion-anexo.md](../integracion-anexo.md) |
| API | [api.md](../api.md) |
| Chat y herramientas | [chat.md](../chat.md) y [herramientas.md](../herramientas.md) |
| Alertas y canales | [flujo-alertas.md](../flujo-alertas.md) |
| Escenarios y finanzas | [escenarios.md](../escenarios.md) |
| Auditoría de Tether | [auditoria/README.md](../auditoria/README.md) |
| Más preguntas difíciles | [pitch-jurado.md](../pitch-jurado.md) |
| Uso paso a paso | [guía de usuario en PDF](../guia-usuario/guia-usuario-alertme.pdf) |
