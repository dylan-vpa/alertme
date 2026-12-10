# AlertMe: guion del pitch de 5 minutos (historia + demo en vivo)

Para el Tether Caribe Hack 2026 (reto QVAC) y el reto «Territorio Previene» de la Alcaldía de Barranquilla. Hay una sola idea que el jurado tiene que llevarse: **que el aviso llegue antes que el arroyo, sin que la Alcaldía gaste lo que no tiene.**

El pitch sigue este orden: **primero la historia (1 min), luego el problema, la solución en cuatro golpes, la demo de 75 s, el impacto y el costo, el equipo y el cierre.** El detalle técnico se deja para las preguntas, en las láminas 12 a 21.

- **Láminas:** [pitch-alertme.pptx](pitch-alertme.pptx) (los textos son editables y las notas del orador traen este guion) y [pitch-alertme.pdf](pitch-alertme.pdf). Se presentan las láminas 1 a 11; de la 12 a la 21 son el **anexo para las preguntas**.
- **Fuente:** [deck/index.html](deck/index.html). Se avanza con las flechas o con clic, y F pone pantalla completa. `python docs/pitch/generar_pitch.py` vuelve a crear el PPTX y el PDF.
- **Foto del equipo:** si se guarda una foto en `docs/pitch/capturas/equipo.jpg` (vertical, por ejemplo exponiendo), aparece en la lámina 10. Si no hay foto, la lámina muestra la tarjeta de una vivienda.
- **Preparación de la demo y plan B:** [../demo.md](../demo.md). **Preguntas difíciles:** [../pitch-jurado.md](../pitch-jurado.md).

## Cómo decirlo

- **El momento de los cinco segundos** es «ese día entendí que esto no se trata de números, se trata de vidas». Todo el primer minuto lleva a esa frase y a «hasta hoy». Antes de cada una, una pausa de dos segundos.
- **Ideas, no libreto.** Lo que va entre comillas es una guía: hay que saberse las ideas y las cifras, no las palabras. Si una frase se olvida, se pasa a la siguiente lámina.
- **El primer minuto, sin mirar la pantalla.** Las láminas 1 a 3 solo acompañan. Se cuenta mirando al jurado.
- **La historia no se adorna.** Solo se dice lo que pasó: los estudiantes contaron cómo perdieron sus electrodomésticos por un arroyo. No se inventan nombres ni detalles.

## Antes de empezar (T − 10 min)

1. Arrancar el servidor con la versión final de `main` y `QVAC_PROVEEDOR=local`, para que la barra diga «IA local · QVAC · sin internet». Calentar la caché con las preguntas de la demo.
2. Abrir tres pestañas: el deck en la lámina 1, la landing (`http://localhost:4321`) y la app con el rol **Prevención** y «Nueva conversación».
3. **Apagar el wifi.**

## Minuto a minuto

| Tiempo | Lámina | Qué se dice o se hace |
|---|---|---|
| 0:00 – 0:40 | **1 · Un arroyo se les metió a la casa** | *Sin saludo, mirando al jurado.* «Hace cuatro años me senté con estudiantes de un colegio de Soledad. Nos contaron cómo un arroyo se les metió a la casa y se llevó sus electrodomésticos. *(pausa)* Imagínenlo un segundo. Una tarde de lluvia. El agua que entra por debajo de la puerta. Y en minutos, lo que a una familia le costó años, se pierde. *(pausa)* Ese día entendí algo que no se me ha olvidado: **esto no se trata de números. Se trata de vidas.**» |
| 0:40 – 1:05 | **2 · 117 / 1.260** | «Y aun así, los números duelen. En un siglo, los arroyos de Barranquilla han matado **al menos a 117 personas**. La ciudad invirtió más de 710 mil millones de pesos en canalizarlos, y cambió. Pero no se puede canalizar todo. En junio de este año, en Soledad, **1.260 familias** quedaron damnificadas, con agua de hasta un metro dentro de la casa.» |
| 1:05 – 1:20 | **3 · Hasta hoy** | «Con lo que escuchamos en ese salón armamos un prototipo de alerta temprana. Lo presentamos en la Americana. Y ahí se quedó: nunca tomó forma. *(pausa larga)* **Hasta hoy.**» |
| 1:20 – 1:25 | **4 · AlertMe** | «Esto es AlertMe. **La lluvia no avisa. AlertMe sí.**» |
| 1:25 – 1:50 | **5 · 188 %** | «El problema no es saber que va a llover. Es que cuando llueve, nadie sabe a quién avisar primero. 20 de septiembre, una de la tarde: en Puerto Nuevo caen 47 milímetros por hora y el límite es 25. Está al 188 % del umbral. ¿Quién vive ahí? ¿Hay niños, adultos mayores? Hoy esa respuesta está en fichas, mapas y teléfonos que no se hablan. **La lluvia tarda minutos; la respuesta, horas.**» |
| 1:50 – 2:25 | **6 · Lo que recibe la Secretaría** | *Frase obligatoria de QVAC al final.* «AlertMe le entrega a la Secretaría cuatro cosas. **Una red de contactos**: SMS, WhatsApp, Telegram, llamada y push, solo a quien aceptó. **Un agente de IA con flujos propios**: ustedes ponen la regla, él prioriza, redacta y les pide aprobación. **Un mapa y un plan con costo** para cada zona, para decidir antes y no después. Y **toda la IA es QVAC: en este portátil y en el servidor Fabric del evento. Lo que trae datos de un hogar nunca sale del equipo. Cero IAs cerradas en la nube.**» |
| 2:25 – 3:40 | **7 · Demo en vivo (75 s)** | *Cambiar a la landing.* «Apagué el wifi. Todo lo que van a ver corre aquí.» **1)** Landing, tocar el ejemplo: «Cualquier persona de la ciudad escribe su dirección y sabe si está en riesgo y qué hacer.» **2)** App, «¿Por qué INM-00352 es crítico?»: «90,1, crítico. Las barras dicen por qué: 15 personas, amenaza alta, cerca del cauce. Lo escribe la IA aquí, sin internet.» **3)** «¿Qué pasa si llueve 47 mm?» y «Simular notificación»: «Esto es lo que AlertMe hace solo cada 15 minutos: detecta, prioriza y prepara el aviso por todos los canales. Prevención aprueba y sale.» Señalar «IA local · QVAC · sin internet» y volver al deck. |
| 3:40 – 3:55 | **8 · 110 → 5** | «Con el plan, las viviendas en riesgo crítico pasan **de 110 a 5**. Cada triángulo es una familia. Y los **niños menores de 5 años** en riesgo crítico pasan **de 149 a 3**.» |
| 3:55 – 4:20 | **9 · Prevenir cuesta menos** | *Mirando a la Alcaldía.* «Sabemos que no hay plata a la lata. Por eso AlertMe apuesta por la prevención: el plan cuesta **la mitad** de reubicar a todos. **Cero pesos** en licencias y por consulta de IA. Se opera desde **un portátil**. Y llevarlo a otro distrito o municipio es **un archivo** de configuración. No todo se arregla con concreto: se arregla sabiendo antes.» |
| 4:20 – 4:42 | **10 · Un equipo de uno** | «¿El equipo? Lo tienen enfrente. Soy Dylan Peña, **activista y líder juvenil** de Barranquilla. Joven investigador: presidí un semillero y estuve en la COP16 de Cali. Y construyo agentes de IA de voz y chat. No soy una empresa grande: soy uno. Y llevo cuatro años con ese salón de Soledad en la cabeza. **Lo que construyó una persona con QVAC, imagínenlo con la Secretaría detrás.**» |
| 4:42 – 5:00 | **11 · Cierre** | *Lento.* «Esos estudiantes no necesitaban un mapa bonito. Necesitaban que alguien les avisara a tiempo. *(pausa)* **Que el aviso llegue antes que el arroyo.** La lluvia no avisa. AlertMe sí. Gracias.» |

## Si el tiempo aprieta

- Lo primero que se recorta es la landing (Demo 1): basta decirla en una frase. Después se recorta el «¿A quién aviso primero?» de la lámina 5.
- **Nunca se recortan** el primer minuto, la frase de QVAC (lámina 6), «Apagué el wifi» ni la lámina 9 (el costo, que es lo que le importa a la Alcaldía).
- En la demo no se pulsa «Explicar de nuevo» ni «Reintentar», porque generan otra vez la respuesta y se saltan la caché.

## Anexo para las preguntas (láminas 12 a 21)

| Lámina | Para responder |
|---|---|
| 12 · Cuatro trabajos | ¿Qué hace exactamente? Limpia, mide, planea y avisa |
| 13 · Toda la IA es QVAC | ¿Qué modelos usan? ¿Qué pasa sin internet? |
| 14 · ¿A quién aviso primero? | El problema: datos dispersos |
| 15 · R = A × V × E | ¿Cómo se calcula el riesgo? ¿Qué pesos usan? |
| 16 · La mitad del costo | ¿Cuánto cuesta? ¿Por qué no reubicar a todos? |
| 17 · Vigila solo | ¿Cómo funciona la alerta por lluvia? |
| 18 · Seis canales | ¿Por dónde avisa? ¿Los proveedores usan IA? (No, solo transportan el mensaje) |
| 19 · Le llega al celular | ¿Qué recibe la familia? |
| 20 · Esto ya funciona | 303 pruebas, seis modelos QVAC, tres apps |
| 21 · Para la Alcaldía | ¿Quién lo opera? ¿Sirve para otro municipio? |

## De dónde sale la historia

| Dato | Fuente |
|---|---|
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
