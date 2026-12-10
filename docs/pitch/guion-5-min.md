# AlertMe: guion del pitch de 5 minutos

Para el Tether Caribe Hack 2026 (reto QVAC) y el reto «Territorio Previene» de la Alcaldía de Barranquilla. Hay una sola idea que el jurado tiene que llevarse: **que el aviso llegue antes que el arroyo, sin que la Alcaldía gaste lo que no tiene.**

Esta es la estructura que pidió Dylan:
- **45 s de historia**, con el globo que hace zoom desde el mundo hasta Soledad y Barranquilla.
- **15 s para el problema.**
- **5 hits** de la app: dos para la ciudadanía y tres para el equipo de gestión del riesgo. Cada uno con su pantalla real.
- **Los diferenciadores.**
- **45 s de cierre:** el impacto, quién es Dylan y la frase final, que termina en «a otro nivel», como el lema del Plan de Desarrollo 2024–2027 de la Alcaldía, «Barranquilla a Otro Nivel».

El detalle técnico se deja para las preguntas.

- **Láminas:** [pitch-alertme.pptx](pitch-alertme.pptx) (textos editables, con este guion en las notas del orador) y [pitch-alertme.pdf](pitch-alertme.pdf). Se presentan las láminas 1 a 14; de la 15 a la 27 son el **anexo para las preguntas**.
- **Fuente:** [deck/index.html](deck/index.html). Para presentar, se abre en el navegador **con internet**: en la lámina 1, el globo hace zoom en vivo desde el mundo hasta Barranquilla, en unos 9 segundos. Sin internet se ve la foto satelital fija. Se avanza con las flechas o con clic, y F pone pantalla completa. `python docs/pitch/generar_pitch.py` vuelve a crear el PPTX y el PDF; en el PPTX la lámina 1 es la foto fija.
- **Foto:** si se guarda una foto en `docs/pitch/capturas/equipo.jpg` (vertical, por ejemplo exponiendo), aparece en la lámina 13.
- **Demo y plan B:** [../demo.md](../demo.md). **Preguntas difíciles:** [../pitch-jurado.md](../pitch-jurado.md).

## Cómo decirlo

- **El momento de los cinco segundos** es «ese día entendí que esto no se trata de números, se trata de vidas». Todo el primer minuto lleva a esa frase y a «hasta hoy». Antes de cada una, una pausa de dos segundos.
- **Ideas, no libreto.** Lo que va entre comillas es una guía: hay que saberse las ideas y las cifras, no las palabras. Si una frase se olvida, se pasa a la siguiente lámina.
- **El primer minuto, sin mirar la pantalla.** Las láminas 1 a 3 solo acompañan. Se cuenta mirando al jurado.
- **La historia no se adorna.** Solo se dice lo que pasó: los estudiantes contaron cómo perdieron sus electrodomésticos por un arroyo. No se inventan nombres ni detalles.

## Antes de empezar (T − 10 min)

1. Arrancar el servidor con la versión final de `main` y `QVAC_PROVEEDOR=local`, para que la barra diga «IA local · QVAC · sin internet». Calentar la caché con las preguntas de la demo.
2. Abrir tres pestañas: el deck en la lámina 1, la landing (`http://localhost:4321`) y la app con el rol **Prevención** y «Nueva conversación».
3. Si los hits 01 y 05 se muestran en vivo, se apaga el wifi después de la lámina 1, para que el globo cargue y la demo pruebe que funciona sin internet.

## Minuto a minuto

| Tiempo | Lámina | Qué se dice o se hace |
|---|---|---|
| 0:00 – 0:45 | **1 a 3 · Historia (el globo hace zoom hasta Soledad)** | *Sin saludo, mirando al jurado. Avanzar a la 2 en «117» y a la 3 en «prototipo».* «Hace cuatro años me senté con estudiantes de un colegio de Soledad. Nos contaron cómo un arroyo se les metió a la casa y se llevó sus electrodomésticos. *(pausa)* Ese día entendí que esto no se trata de números. **Se trata de vidas.** En un siglo, los arroyos de Barranquilla han matado al menos a 117 personas, y en junio, en Soledad, 1.260 familias quedaron con agua de hasta un metro dentro de la casa. Con esa historia armamos un prototipo de alerta temprana en la Americana. Nunca tomó forma. *(pausa larga)* **Hasta hoy.**» |
| 0:45 – 1:00 | **4 · 188 %** | «El problema no es la lluvia. Es que cuando llueve, nadie sabe a quién avisar primero. En Puerto Nuevo caen 47 milímetros por hora, el 188 % del umbral, y la respuesta está en fichas, mapas y teléfonos que no se hablan.» |
| 1:00 – 1:05 | **5 · AlertMe** | «Esto es AlertMe. Hace cinco cosas: dos para la ciudadanía y tres para el equipo de gestión del riesgo.» |
| 1:05 – 1:35 | **6 · 01 Sabe su riesgo** | *En vivo (opcional): la landing.* «Uno: **cualquier persona sabe su riesgo en diez segundos.** Escribe su dirección o toca el mapa, y AlertMe le dice si está en zona de inundación, deslizamiento o incendio, si hay alerta por lluvia ahora mismo y qué hacer. Sin registrarse, desde el celular. Y la página pública nunca muestra una casa ni una familia.» |
| 1:35 – 2:05 | **7 · 02 Recibe el aviso** | «Dos: **el aviso le llega por donde ya vive.** SMS, WhatsApp, Telegram, una llamada con voz y notificaciones en el celular. Y no es un mensaje que se pierde: la persona responde, pregunta qué hacer o reporta un caso y recibe un radicado. Solo le escribimos a quien aceptó, como manda la ley.» |
| 2:05 – 2:35 | **8 · 03 Ve quién está en riesgo** | «Tres, ya para el equipo de gestión del riesgo: **ve quién está en riesgo, casa por casa.** Las 910 viviendas en el mapa, cada una con un puntaje de 0 a 100, y la IA explica por qué: cuántas personas viven ahí, si hay niños, qué tan cerca está del cauce.» |
| 2:35 – 3:05 | **9 · 04 Plan con costo** | «Cuatro: **un plan de prevención con costo.** Las 14 zonas en orden de urgencia, con su medida, a quién cubre y cuánto cuesta. Y cuesta la mitad de reubicar a todos. Porque sabemos que no hay plata a la lata, y por eso apostamos por prevenir.» |
| 3:05 – 3:35 | **10 · 05 Vigila la lluvia** | *En vivo (opcional): «¿Qué pasa si llueve 47 mm?».* «Cinco: **un agente que vigila la lluvia por ustedes.** Cada 15 minutos cruza la lluvia con el umbral de cada zona, prioriza y deja listo el aviso. La Secretaría arma sus propios flujos, y nada sale sin su aprobación.» |
| 3:35 – 4:15 | **11 · Diferenciadores** | *Frase obligatoria de QVAC.* «¿Qué nos hace distintos? **Toda la IA es QVAC: en este portátil y en el servidor Fabric del evento. Lo que trae datos de un hogar nunca sale del equipo. Cero IAs cerradas en la nube.** Y sin internet sigue funcionando. Cero pesos en licencias y por consulta de IA. Se opera desde un portátil. Y llevarlo a otro distrito o municipio es un archivo de configuración.» |
| 4:15 – 4:30 | **12 · El impacto** | *Más lento desde aquí.* «¿Y el impacto? Con el plan, las viviendas en riesgo crítico pasan **de 110 a 5**. Los **niños menores de cinco años** en riesgo crítico, **de 149 a 3**. Son 1.791 personas que bajan de riesgo.» |
| 4:30 – 4:45 | **13 · Soy Dylan** | «Soy **Dylan Peña**, activista y líder juvenil de Barranquilla. Joven investigador: presidí un semillero y estuve en la COP16 de Cali. Y llevo cuatro años con ese salón de Soledad en la cabeza.» |
| 4:45 – 5:00 | **14 · Cierre** | *Mirando al jurado, despacio.* «Una ciudad no se mide por sus obras, sino por cuántas familias duermen tranquilas cuando llueve. *(pausa)* **Que el aviso llegue antes que el arroyo.** Eso es llevar la prevención en Barranquilla… **a otro nivel.** Gracias.» |

## Si el tiempo aprieta

- Hablado, el guion tiene unas 570 palabras, así que a ritmo de pitch queda en unos 4:20 y deja aire para las pausas. Si una demo en vivo se alarga, el hit 02 se dice en una sola frase.
- **Nunca se recortan** la frase «se trata de vidas», «hasta hoy», la frase de QVAC (lámina 11) ni el cierre «a otro nivel».

## Anexo para las preguntas (láminas 15 a 27)

| Lámina | Para responder |
|---|---|
| 15 · Lo que recibe la Secretaría | Los cuatro bloques con sus pantallas |
| 16 · Prevenir cuesta menos | ¿Cuánto cuesta? ¿Sirve para otro municipio? |
| 17 · Demo en vivo | Los tres pasos de la demo sin wifi |
| 18 · Cuatro trabajos | Limpia, mide, planea y avisa |
| 19 · Toda la IA es QVAC | ¿Qué modelos usan? ¿Qué pasa sin internet? |
| 20 · ¿A quién aviso primero? | El problema: datos dispersos |
| 21 · R = A × V × E | ¿Cómo se calcula el riesgo? |
| 22 · La mitad del costo | ¿Por qué no reubicar a todos? |
| 23 · Vigila solo | ¿Cómo funciona la alerta por lluvia? |
| 24 · Seis canales | ¿Los proveedores usan IA? (No, solo transportan) |
| 25 · Le llega al celular | ¿Qué recibe la familia? |
| 26 · Esto ya funciona | 303 pruebas, seis modelos QVAC, tres apps |
| 27 · Para la Alcaldía | ¿Quién lo opera? |

## De dónde sale la historia

| Dato | Fuente |
|---|---|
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
