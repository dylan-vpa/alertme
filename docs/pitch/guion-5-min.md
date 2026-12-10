# AlertMe: guion del pitch de 5 minutos con demo en vivo

Para el Tether Caribe Hack 2026 (reto QVAC) y el reto «Territorio Previene» de la Alcaldía de Barranquilla. Los dos piden **demo en vivo dentro de los 5 minutos**, así que el pitch es: **unos 2 minutos de láminas y 3 de demo**, con el wifi apagado.

- **Láminas:** [pitch-alertme.pptx](pitch-alertme.pptx) (textos editables; las notas del orador traen este guion) y [pitch-alertme.pdf](pitch-alertme.pdf). Las láminas 1 a 7 se presentan; de la 8 a la 15 son **anexo para las preguntas**.
- **Fuente:** [deck/index.html](deck/index.html). Flechas o clic para avanzar, F para pantalla completa. `python docs/pitch/generar_pitch.py` vuelve a crear el PPTX y el PDF.
- **Preparación de la demo, caché y plan B:** [../demo.md](../demo.md) (sección «Antes de subir al escenario» y «Plan B»). **Preguntas difíciles:** [../pitch-jurado.md](../pitch-jurado.md).

## Antes de empezar (T − 10 min)

1. Servidor arrancado con la versión final de `main` y `QVAC_PROVEEDOR=local` (así la barra dice «IA local · QVAC · sin internet»), caché de la IA calentada con las cuatro preguntas de la demo y modelos QVAC listos (`/api/estado`).
2. Tres pestañas: deck (lámina 1), landing (`http://localhost:4321`) y app con rol **Prevención** y «Nueva conversación».
3. **Apagar el wifi** y dejar visible el icono de red sin conexión.

## Minuto a minuto

| Tiempo | Pantalla | Qué se dice o se hace |
|---|---|---|
| 0:00 – 0:10 | **Lámina 1 · AlertMe** | «Somos AlertMe. **La lluvia no avisa. AlertMe sí.**» *(pausa)* |
| 0:10 – 0:30 | **Lámina 2 · 188 %** | «20 de septiembre, una de la tarde. En Puerto Nuevo caen 47 milímetros por hora y el límite es 25: **188 % de su umbral**. ¿Quién vive ahí? ¿A quién aviso primero? Hoy esa respuesta está en fichas y mapas que no se hablan.» |
| 0:30 – 0:55 | **Lámina 3 · Cuatro trabajos** | «AlertMe **limpia** los datos, **mide** el riesgo de cada vivienda, **planea** y **avisa**.» Frase obligatoria: «**Toda la IA que van a ver es QVAC: en este portátil y en el servidor Fabric del evento. Lo que trae datos de un hogar nunca sale del equipo. Cero IAs cerradas en la nube.**» |
| 0:55 – 1:20 | **Lámina 4 · 110 → 5** | «Con el plan, las viviendas en riesgo crítico pasan **de 110 a 5**. Y donde más importa: los **niños menores de 5 años** en riesgo crítico pasan **de 149 a 3**, los adultos mayores **de 77 a 8** y las personas con discapacidad **de 13 a 0**.» |
| 1:20 – 1:25 | **Lámina 5 · Demo** | «Apagué el wifi. Todo lo que van a ver corre en este portátil.» Cambiar a la landing. |
| 1:25 – 1:50 | **Demo 1 · Landing** | Tocar el ejemplo de dirección o escribir una de Puerto Nuevo. «Cualquier persona escribe su dirección y sabe si está en zona de amenaza y qué hacer. La web pública nunca muestra una vivienda ni un hogar.» |
| 1:50 – 2:30 | **Demo 2 · App, Prevención** | Pulsar **«¿Por qué INM-00352 es crítico?»**. «90,1, crítico. Las barras dicen por qué: 15 personas, amenaza alta, cerca del cauce. El texto lo escribe Qwen3 aquí, sin internet.» Pulsar **«Ficha para la familia»**: «La misma explicación, en lenguaje sencillo, para imprimir y entregar en la visita.» |
| 2:30 – 3:15 | **Demo 3 · Plan** | Pulsar **«Plan para San Isidro»** y abrir el panel **Plan**. «La zona 1 de 14: mitigar con limpieza del cauce y mejoramiento, reubicar 15 viviendas. Críticos de 20 a 1. Cada zona trae su medida, su orden, su costo y la regla que lo justifica. Todo el plan cuesta 34.705 millones, la mitad de reubicar a todos.» |
| 3:15 – 4:00 | **Demo 4 · Lluvia** | Pulsar **«¿Qué pasa si llueve 47 mm?»** y en la tarjeta **«Simular notificación»** en ZI-06 Puerto Nuevo. «Puerto Nuevo al 188 %. Cada 15 minutos AlertMe hace esto solo. Avisa por SMS, WhatsApp, Telegram, llamada y push, **solo a quien aceptó**, como manda la Ley 1581. En modo real, Prevención aprueba antes de enviar.» Si hay tiempo, pulsar **«Escuchar»**: «Y la voz también la genera QVAC en este PC.» |
| 4:00 – 4:20 | Barra superior de la app | Señalar «IA local · QVAC · sin internet». «Todo esto pasó con el wifi apagado.» Volver al deck. |
| 4:20 – 4:45 | **Lámina 6 · Toda la IA es QVAC** | «Cada pregunta pasa por un filtro: si trae datos de un hogar, la responde Qwen3 en este PC; si no, puede ir a Fabric del evento. Sin red, sigue funcionando, como acaban de ver. **Seis modelos QVAC en CPU**: chat, búsqueda, rerank, dictado, voz y OCR.» |
| 4:45 – 5:00 | **Lámina 7 · Cierre** | *(Más lento, mirando al jurado.)* «**Prevenir es decidir antes.** AlertMe dice dónde, con qué y en qué orden. **Y cuando llueve, avisa.** Gracias.» |

## Si el tiempo aprieta

- En el minuto 4:00, si la demo no ha terminado, saltar directo a la lámina 6.
- Lo primero que se recorta es la landing (Demo 1): basta decirlo en una frase. Después, la ficha para la familia.
- **Nunca se recortan** la frase de QVAC (lámina 3), el dato de los vulnerables (lámina 4) ni la frase «todo esto pasó con el wifi apagado».
- En la demo no pulsar «Explicar de nuevo» ni «Reintentar»: vuelven a generar y se saltan la caché.

## Anexo para las preguntas (láminas 8 a 15)

| Lámina | Para responder |
|---|---|
| 8 · ¿A quién aviso primero? | El problema: datos dispersos |
| 9 · R = A × V × E | ¿Cómo se calcula el riesgo? ¿Qué pesos usan? |
| 10 · La mitad del costo | ¿Cuánto cuesta? ¿Por qué no reubicar a todos? |
| 11 · Vigila solo | ¿Cómo funciona la alerta por lluvia? |
| 12 · Seis canales | ¿Por dónde avisa? ¿Los proveedores usan IA? (No: solo transportan) |
| 13 · Le llega al celular | ¿Qué recibe la familia? |
| 14 · Esto ya funciona | 303 pruebas, seis modelos QVAC, tres apps |
| 15 · Para la Alcaldía | ¿Quién lo opera? ¿Sirve para otro municipio? |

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
