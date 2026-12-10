# AlertMe: guion del pitch de 5 minutos

Para el Tether Caribe Hack 2026 (reto QVAC) y el reto «Territorio Previene» de la Alcaldía de Barranquilla. Hay una sola idea que el jurado tiene que llevarse: **que el aviso llegue antes que el arroyo, sin que la Alcaldía gaste lo que no tiene.**

Esta es la estructura que pidió Dylan:
- **45 s de historia**, con el globo que hace zoom desde el mundo hasta Soledad y Barranquilla.
- **15 s para el problema en una frase**, la del reto: saber qué familias están en riesgo antes del desastre, no después.
- **AlertMe en vivo:** lo que puede hacer la ciudadanía (conocer su riesgo, reportarlo y saber qué hacer) y lo que tiene el equipo de gestión del riesgo (el plan y un agente de IA 24/7 que ellos configuran).
- **Llega a todos:** accesibilidad (hasta en un Nokia por SMS, llamada con voz, sin descargar nada) y QVAC. Un proyecto de ciudad, no de hackatón.
- **45 s de cierre**, que termina en «seguir llevando a Barranquilla a otro nivel», como el Plan de Desarrollo 2024–2027 «Barranquilla a Otro Nivel».

El detalle técnico se deja para las preguntas.

- **Láminas:** [pitch-alertme.pptx](pitch-alertme.pptx) (textos editables, con este guion en las notas del orador) y [pitch-alertme.pdf](pitch-alertme.pdf). Se presentan las láminas 1 a 11; de la 12 a la 30 son el **anexo**: las 12 a 16 sirven de respaldo si la demo en vivo falla.
- **Fuente:** [deck/index.html](deck/index.html). Para presentar, se abre en el navegador **con internet**: en la lámina 1, el globo hace zoom en vivo desde el mundo hasta Barranquilla, en unos 9 segundos. Sin internet se ve la foto satelital fija. Se avanza con las flechas o con clic, y F pone pantalla completa. `python docs/pitch/generar_pitch.py` vuelve a crear el PPTX y el PDF; en el PPTX la lámina 1 es la foto fija.
- **Foto:** si se guarda una foto en `docs/pitch/capturas/equipo.jpg` (vertical, por ejemplo exponiendo), aparece en la lámina 10.
- **Demo y plan B:** [../demo.md](../demo.md). **Preguntas difíciles:** [../pitch-jurado.md](../pitch-jurado.md).

## Cómo decirlo

- **El momento de los cinco segundos** es «ese día entendí que el arroyo llega en minutos, y que el aviso, cuando llega, llega tarde». El primer minuto lleva a esa frase y a «esta vez no se quedó en papel». Antes de cada una va una pausa de dos segundos.
- **Ideas, no libreto.** Lo que va entre comillas es una guía: hay que saberse las ideas y las cifras, no las palabras. Si una frase se olvida, se pasa a la siguiente lámina.
- **El primer minuto, sin mirar la pantalla.** Las láminas 1 a 3 solo acompañan. Se cuenta mirando al jurado.
- **La historia no se adorna.** Solo se dice lo que pasó: los estudiantes contaron cómo perdieron sus electrodomésticos por un arroyo. No se inventan nombres ni detalles.

## Antes de empezar (T − 10 min)

1. Arrancar el servidor con la versión final de `main` y `QVAC_PROVEEDOR=local`, para que la barra diga «IA local · QVAC · sin internet». Calentar la caché con las preguntas de la demo.
2. Abrir tres pestañas: el deck en la lámina 1, la landing (`http://localhost:4321`) y la app con el rol **Prevención** y «Nueva conversación».
3. Tener abiertas la landing y la app (rol Prevención) en pestañas. Si se quiere probar que funciona sin internet, se apaga el wifi después de la lámina 1, una vez cargado el globo.

## Minuto a minuto

| Tiempo | Lámina | Qué se dice o se hace |
|---|---|---|
| 0:00 – 0:45 | **1 a 3 · Historia (el globo hace zoom hasta Soledad)** | *Sin saludo, mirando al jurado. Pasar a la 2 en «117» y a la 3 en «prototipo».* «Hace cuatro años me senté con estudiantes de un colegio de Soledad. Nos contaron cómo un arroyo se les metió a la casa y se llevó sus electrodomésticos. *(pausa)* **Ese día entendí que el arroyo llega en minutos, y que el aviso, cuando llega, llega tarde.** En un siglo, los arroyos de Barranquilla han matado al menos a 117 personas, y en junio, en Soledad, 1.260 familias quedaron con agua de hasta un metro dentro de la casa. Con lo que nos contaron diseñamos un prototipo de alerta temprana y lo presentamos en la Americana. Se quedó en una presentación. *(pausa)* Cuatro años después volví por esa idea. **Y esta vez no se quedó en papel.**» |
| 0:45 – 1:00 | **4 · El problema** | *Despacio; es la frase del reto.* «El problema cabe en una frase: **hoy sabemos qué casas se inundaron, pero no cuáles se van a inundar.** *(pausa)* Saber qué familias están en riesgo antes del desastre, y no después, es la diferencia entre prevenir y lamentar.» |
| 1:00 – 1:10 | **5 · AlertMe** | *Al terminar, cambiar a la landing en vivo.* «Por eso creamos **AlertMe**: un sistema de prevención que conecta a la ciudadanía con el equipo de gestión del riesgo, antes de que caiga la primera gota. Se los muestro.» |
| 1:10 – 2:00 | **6 · Ciudadanía (EN VIVO: la landing)** | *Escribir una dirección mientras se habla.* «Para la ciudadanía, tres cosas. **Primero, conocer su riesgo:** cualquier persona escribe su dirección y en segundos sabe si vive en zona de inundación, deslizamiento o incendio, y si hay alerta por lluvia ahora mismo. **Segundo, reportarlo:** si ve un arroyo desbordado o una casa en peligro, lo reporta por la web, WhatsApp, SMS o Telegram y recibe un radicado. **Y tercero, saber qué hacer:** antes, durante y después. Cuando llueve fuerte, el aviso le llega por donde ya vive, solo si aceptó recibirlo.» |
| 2:00 – 3:20 | **7 · Gestión del riesgo (EN VIVO: la app, rol Prevención)** | *Abrir el plan; luego preguntar «¿Qué zonas atiendo primero?»; luego la alerta por lluvia y Configuración → Agente.* «Para el equipo de gestión del riesgo, dos herramientas. **La primera es el plan:** las 910 viviendas con su riesgo de 0 a 100, explicado, y las 14 zonas con qué intervenir, con qué medida, en qué orden y cuánto cuesta. **La segunda es lo que lo vuelve vivo: un agente de IA que los acompaña las 24 horas.** Le preguntan «¿qué zonas atiendo primero?» y responde con el plan. Revisa la lluvia cada 15 minutos, cruza los datos y les propone decisiones con indicadores: cuántas viviendas críticas, cuántos niños, cuánto baja el riesgo. Y lo más importante: **son ustedes quienes definen cómo el agente usa la información.** Arman sus propios flujos, ponen las reglas y nada sale sin su aprobación.» |
| 3:20 – 4:05 | **8 · Llega a todos (accesibilidad)** | *Volver a las láminas. Frase obligatoria de QVAC.* «¿Qué hace que un sistema de alertas funcione de verdad? **Que llegue a todos.** AlertMe corre hasta en un Nokia: el aviso llega por SMS, sin datos ni smartphone. Y si la persona no puede leerlo, una llamada le lee el aviso con una voz generada aquí. Por WhatsApp, Telegram o la web, sin descargar nada ni registrarse. **Toda la IA es QVAC: en este portátil y en el servidor Fabric del evento. Lo que trae datos de un hogar nunca sale del equipo. Cero IAs cerradas en la nube.** Por eso no es un proyecto más de hackatón: **es un proyecto de ciudad.**» |
| 4:05 – 4:20 | **9 · El impacto** | *Más lento desde aquí.* «Con el plan, las viviendas en riesgo crítico pasan **de 110 a 5**. Y los **niños menores de cinco años** en riesgo crítico, **de 149 a 3**. Son 146 niños que dejan de dormir en riesgo crítico.» |
| 4:20 – 4:40 | **10 · Soy Dylan** | «Soy **Dylan Peña**, activista y líder juvenil de Barranquilla. AlertMe no nació para ganar un hackatón. Nació en un salón de Soledad, y quiere terminar en manos del equipo de gestión del riesgo de la Alcaldía: con datos reales, conectado a toda la ciudadanía y funcionando la próxima temporada de lluvias.» |
| 4:40 – 5:00 | **11 · Cierre** | *Mirando al jurado, despacio, con pausa antes de «a otro nivel».* «Barranquilla aprendió a domar sus arroyos con obras. Ahora puede ganarles con información: que el aviso llegue antes que el arroyo, a cada casa, hasta al Nokia más viejo del barrio. *(pausa)* **Prevenir, para seguir llevando a Barranquilla… a otro nivel.** Gracias.» |

## Si el tiempo aprieta

- Hablado, el guion tiene unas 620 palabras, unos 4:25 a ritmo de pitch, y deja aire para mostrar la app en vivo. Lo que más tiempo consume es la parte en vivo de gestión del riesgo: si se alarga, no se abre Configuración → Agente y basta con decir la frase.
- Si la demo en vivo falla, se usan las láminas 12 a 16 como respaldo, que tienen las mismas pantallas.
- **Nunca se recortan** «el aviso, cuando llega, llega tarde», «esta vez no se quedó en papel», el problema en una frase, «hasta en un Nokia», la frase de QVAC ni el cierre «a otro nivel».

## Anexo para las preguntas (láminas 12 a 30)

| Lámina | Para responder |
|---|---|
| 12 a 16 · Los cinco hits con pantallas | Respaldo de la demo en vivo |
| 17 · 188 % | El escenario de lluvia de la demo |
| 18 · Lo que recibe la Secretaría | Los cuatro bloques con sus pantallas |
| 19 · Prevenir cuesta menos | ¿Cuánto cuesta? ¿Sirve para otro municipio? |
| 20 · Demo en vivo | Los tres pasos sin wifi |
| 21 · Cuatro trabajos | Limpia, mide, planea y avisa |
| 22 · Toda la IA es QVAC | ¿Qué modelos usan? ¿Qué pasa sin internet? |
| 23 · ¿A quién aviso primero? | Datos dispersos |
| 24 · R = A × V × E | ¿Cómo se calcula el riesgo? |
| 25 · La mitad del costo | ¿Por qué no reubicar a todos? |
| 26 · Vigila solo | ¿Cómo funciona la alerta por lluvia? |
| 27 · Seis canales | ¿Los proveedores usan IA? (No, solo transportan) |
| 28 · Le llega al celular | ¿Qué recibe la familia? |
| 29 · Esto ya funciona | 303 pruebas, seis modelos QVAC, tres apps |
| 30 · Para la Alcaldía | ¿Quién lo opera? |

## De dónde sale la historia

| Dato | Fuente |
|---|---|
| «Hoy sabemos qué casas se inundaron…» | Reformula el contexto del reto: «saber qué inmuebles y qué familias están en zonas de amenaza antes de que ocurra el desastre, no después». |
| «Barranquilla a Otro Nivel» | Nombre del Plan de Desarrollo 2024–2027 de la Alcaldía ([El Heraldo, 24-may-2024](https://www.elheraldo.co/barranquilla/2024/05/24/alcalde-de-barranquilla-alejandro-char-destaca-la-aprobacion-del-plan-de-desarrollo-2024-2027-1097033/)). |
| Más de 710.000 millones invertidos en canalizar arroyos (2015–2016) | [Infobae, 20-jul-2026](https://www.infobae.com/colombia/2026/07/20/asi-evolucionaron-los-famosos-y-peligrosos-arroyos-de-barranquilla-117-personas-fueron-arrastradas-en-el-ultimo-siglo/). |
| Al menos 117 muertes por arroyos en Barranquilla | Observatorio ciudadano Proyecto Arroyos de Barranquilla, conteo hasta octubre de 2025, citado por [Infobae, 20-jul-2026](https://www.infobae.com/colombia/2026/07/20/asi-evolucionaron-los-famosos-y-peligrosos-arroyos-de-barranquilla-117-personas-fueron-arrastradas-en-el-ultimo-siglo/). El sitio del proyecto decía 115 en junio de 2024 ([estadísticas](https://www.arroyosdebarranquilla.co/estadisticas/estadisticas-y-cifras)); los arroyos más letales son el de Rebolo (Cra. 21), con 32 muertes, y el de la Calle 84, con 15. |
| 1.260 familias damnificadas en Soledad, agua de hasta un metro, colchones y electrodomésticos | Oficina de Gestión del Riesgo de Soledad, citada por [El Espectador, 19-jun-2026](https://www.elespectador.com/colombia/barranquilla/lluvias-dejaron-a-mas-de-1200-familias-damnificadas-en-soledad/) (se desbordaron los arroyos Platanal, Villegas y El Salao). |
| Reunión en el colegio de Soledad, prototipo en la Americana, COP16 en Cali | Lo cuenta Dylan. No hay fuente pública: decirlo tal como pasó. |
| Activista y líder juvenil (ya no es consejero de juventud), presidente de semillero, COP16, agentes de IA de voz y chat | Perfil de Dylan según la memoria de su ChatGPT (10-dic-2026). Confirmarlo antes de decirlo. |

## De dónde sale cada cifra (modelo 1.2.0 sobre el sample sintético)

| Cifra | Fuente |
|---|---|
| 910 viviendas, 14 zonas, 142 hallazgos | `docs/modelo.md`, panel de calidad de datos |
| 110 → 5 críticos, −95 %, 1.791 personas | Panel «Indicadores y meta» |
| Niños menores de 5: 149 → 3; adultos mayores: 77 → 8; discapacidad: 13 → 0 | `data/derivados/indicadores.json` (`criticos_vulnerables` y `criticos_vulnerables_post`) |
| ZI-01 San Isidro: críticos de 20 a 1, reubicar 15 | `data/derivados/plan_por_zona.csv` |
| $34.705 M frente a $67.905 M y $252.741 M | `docs/pitch-jurado.md` §4 (costos de referencia del reto, ficticios) |
| 47 mm/h, umbral 25, 188 % | `docs/demo.md` (20 de septiembre, 1:00 p. m., ZI-06 Puerto Nuevo) |
| INM-00352: 90,1 crítico | `docs/modelo.md` §2.4 |
| Fabric 1–2 s, Supertonic 0,57 s, docTR 1,9 s, rerank 13/13 | `docs/pitch-jurado.md` §7 y `docs/arquitectura.md` |
| 303 pruebas | `npm test` del 10-dic-2026 (302 pasan, 1 omitida) |
