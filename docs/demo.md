# Guion de la demo en vivo (5 minutos)

> **Guion vigente:** el pitch de 5 minutos con la demo dentro está en [pitch/guion-5-min.md](pitch/guion-5-min.md). De este archivo sirven la preparación («Antes de subir al escenario»), el plan B y las preguntas de respaldo; el minuto a minuto de abajo es un recorrido más largo, para ensayar o para las preguntas.

El pitch dura 5 minutos con demo en vivo y luego hay 5 minutos de preguntas. Ver `docs/pitch.md` (guion hablado), `docs/deck/index.html` (láminas) y `docs/pitch-jurado.md` (preguntas).

Cifras: modelo 1.2.0 sobre el sample sintético, con la validación de datos, comprobadas contra la API el 9 de diciembre de 2026 (`main` con `feat/roles` integrada). Interfaz: barra lateral con vistas, 3 roles (Prevención, Campo, Ciudadanía) y comandos «/» en el chat.

## Antes de subir al escenario (T − 30 min)

1. **Sin wifi**: apagar la red del portátil para probar que todo funciona sin internet. Los modelos ya deben estar en `~/.qvac/models` y el mapa base offline en `data/basemap` (`node scripts/basemap-offline.mjs`, con red, antes). Correr `node --test test/sin-nube.test.js` y dejar el resultado a mano para mostrarlo si lo piden.
   - **Decir en voz alta en la demo:** «Esto corre en este portátil, con el wifi apagado. Cero llamadas a IA en la nube.» Es criterio del reto QVAC (presentación, 15 %) y la regla de descalificación.
2. Generar los entregables y arrancar con la IA precalentada:

   ```powershell
   node scripts/modelo.js
   $env:IA_PRECALENTAR='20'; $env:DEMO='1'; node server/index.js
   ```

3. Esperar a que `http://localhost:4321/api/estado` diga que el LLM y los embeddings están listos (`ia.llm` y `ia.embeddings`).
4. **Calentar la caché**: hacer una vez cada pregunta del guion, en el mismo orden, con el rol Prevención (y las de Campo y Ciudadanía con su rol). Desde la segunda vez salen de la caché en menos de 5 ms (`docs/chat.md`, «Tiempos medidos»). La caché se guarda en disco (`data/derivados/respuestas_ia.json`) y se sirve **antes** de mirar si QVAC está cargado: sobrevive a un reinicio, incluso con `IA=off`. Se invalida sola si cambian los datos o el prompt, así que hay que calentarla **con la versión final de `main`**. Copiar ese archivo a una memoria USB como respaldo.
   - En la demo **no pulsar «Explicar de nuevo» ni «Reintentar»**: vuelven a generar con QVAC y pueden saltarse la caché.
   - El historial del chat se guarda por rol en el navegador: antes de empezar, pulsar **«Nueva conversación»** en cada rol para que la pantalla arranque limpia.
5. Abrir dos pestañas: la app interna (`http://localhost:4321/app`; con `DEMO=1` se cambia de rol en la barra lateral sin login) y el deck (`docs/deck/index.html`, tecla F para pantalla completa, N para notas).
6. Rol inicial: **Prevención**. Vista inicial: **Asistente**.
7. Tener abierta la carpeta de capturas de respaldo (ver plan B).
8. Cerrar todo lo demás: QVAC atiende una generación a la vez y en CPU compite con cualquier otro programa.

## Minuto a minuto

| Tiempo | Pantalla | Qué se hace | Qué se dice | Qué debe pasar |
|---|---|---|---|---|
| 0:00–0:30 | Deck, láminas 1–2 | Avanzar con la flecha | El problema: la información está dispersa; la pregunta es dónde, con qué y en qué orden | — |
| 0:30–0:50 | App · **Calidad de datos** (barra lateral) | Mostrar los hallazgos y el bloque «Sin validar → validado». Alternativa: escribir `/calidad` en el chat | «El sistema detectó los errores del sample y los dejó trazados» | 5 duplicados, 3 invertidas, 6 mayúsculas, 37 vacíos, 41 construcciones de 2026 (39 sin visita vigente); además 27 visitas anteriores a la construcción, 5 niveles de amenaza distintos a su polígono y 1 evento con fecha futura: 142 hallazgos trazados (92 errores y 50 observaciones), confiabilidad 94,5 % |
| 0:50–1:20 | Deck, lámina 4 | — | Fórmula, oficial frente a supuesto nuestro | — |
| 1:20–2:00 | App · **Asistente** | Escribir o pulsar **«¿Por qué INM-00352 es crítico?»** | «Pregunto en español; la IA corre en este portátil» | El mapa vuela al inmueble; tarjeta con 90,1 crítico y las barras (personas +19,9, amenaza alta +17,5, cauce a 55 m +8,2…). Texto de QVAC (de caché, al instante) |
| 2:00–2:15 | App · tarjeta del inmueble en el chat | Pulsar **«Ficha para la familia»** (o escribir `/ficha INM-00352`) | «Lo mismo, en lenguaje sencillo para la familia, lista para imprimir» | Ficha con nivel, por qué, qué hacer antes y durante; sin datos personales |
| 2:15–2:50 | App · **Asistente** | Pulsar **«Plan para San Isidro»** | «La zona 1 del plan: críticos de 20 a 1» | Mapa en ZI-01; tarjeta del plan con medida *mitigar*, regla y costo |
| 2:50–3:10 | App · **Asistente** | Pulsar **«¿Cómo vamos con la meta?»** | «110 críticos pasan a 5; 1.791 personas bajan de nivel; $34.705 millones» | Tarjeta de indicadores con antes y después |
| 3:10–3:35 | App · **Asistente** | Pulsar **«¿Hasta dónde llega si se desborda San Isidro?»** | «Dónde empieza y hasta dónde llega» | Cauce resaltado; 22 inmuebles, 118 personas, 39 vulnerables aguas abajo; qué medida corta la cadena |
| 3:35–3:55 | App · **Asistente** | Pulsar **«¿Qué pasa si llueve 47 mm?»**; en la tarjeta, **«Simular notificación»** en ZI-06 Puerto Nuevo | «47 mm/h: Puerto Nuevo llega al 188 % de su umbral. Solo avisamos a quien aceptó» | ZI-06 al 188 %, ZI-07 al 118 % (solo esas dos entran en alerta). Simulación en ZI-06: 46 enviados, 6 sin canal digital (aviso por visita o alerta general) y 7 omitidos sin consentimiento. Si sobra tiempo: `/alerta-cap` descarga el XML CAP 1.2 |
| 3:55–4:03 | App · selector de rol | Cambiar a **Campo** y pulsar **«¿Qué visito hoy en ZD-01?»** | «El funcionario de campo ve qué visitar y qué revisar, sin datos de los hogares» | Pendientes de visita por puntaje; al tocar un inmueble en el mapa sale su checklist y el botón «Registrar visita». Mostrar el formulario y cerrarlo sin guardar |
| 4:03–4:10 | App · selector de rol | Cambiar a **Ciudadanía**, buscar «San Isidro» y luego escribir «INM-00352» | «La ciudadanía ve su barrio y qué hacer; nunca una vivienda. Ley 1581» | Nivel del barrio y consejos; para el inmueble, aviso de privacidad; el mapa sin puntos de vivienda |
| 4:10–4:50 | Deck, láminas 9–12 | Avanzar | QVAC sin internet, qué existe y qué sumamos, réplica en otro municipio, trabajo futuro | — |
| 4:50–5:00 | Deck, lámina 13 | — | «Prevenir es decidir antes» | — |

Mapa (`feat/mapa`): los inmuebles se agrupan y se separan al acercar; el popup del inmueble solo sale en Prevención. En Ciudadanía el mapa no muestra viviendas.

## Plan B

| Falla | Señal | Qué hacer | Qué decir |
|---|---|---|---|
| QVAC tarda (no hay caché) | El texto no aparece en 3 s | **No esperar.** La tarjeta y el mapa ya salieron (llegan en milisegundos, sin LLM). Comentar las barras y seguir | «El puntaje y el plan no dependen de la IA; la IA solo redacta. Mientras escribe, sigo» |
| QVAC no cargó | `/api/estado` sin LLM listo | Seguir igual: las rutas de IA responden con la plantilla armada con los mismos datos (`"origen":"plantilla"`) | Lo mismo. No esconderlo si preguntan |
| QVAC local se cae o tarda demasiado | Error, o más de 20 s sin texto | **Plan B: Fabric del evento.** Reiniciar con `$env:QVAC_PROVEEDOR='fabric'; node --env-file-if-exists=.env server/index.js` (o elegir «Fabric del evento» en Configuración → IA). Sigue siendo QVAC: el mismo SDK en el servidor del evento, con respuestas en 1 a 2 s. Las preguntas con datos de un hogar (`INM-`, `HOG-`) nunca salen del equipo: esas siguen con el modelo local o la plantilla | «Cambio al servidor QVAC del evento; los datos de los hogares no salen de este equipo» |
| Tampoco hay Fabric (sin red o fuera de la lista de IP permitidas) | `/api/estado` sin Fabric listo | **Plan C: respuestas QVAC en caché.** Antes de subir, precalentar con `$env:IA_PRECALENTAR='5'` (genera con QVAC las explicaciones y planes de las 5 zonas e inmuebles más urgentes y las guarda en `data/derivados/respuestas_ia.json`). Si todo falla, reiniciar con `$env:IA='off'; node server/index.js`: arranca en segundos y esas preguntas salen de la caché, con el texto que escribió QVAC (`"origen":"cache"`); las demás, de la plantilla | «Estas respuestas las escribió QVAC antes de la presentación; el cálculo del riesgo no depende de la IA» |
| El portátil o el proyector fallan | — | Pasar al deck en otro equipo y, si hay, al video de respaldo | — |
| El chat no entiende la pregunta | Respuesta genérica | Usar los botones de sugerencia (texto exacto), un comando «/» (`/zona ZI-01`, `/indicadores`, `/propagacion ZI-01`) o ir a la vista **Plan por zona** / **Lista priorizada** | — |
| Se acaba el tiempo | Minuto 4:00 sin terminar demo | Saltar a la lámina 13 | — |

**Capturas de respaldo** (tomarlas cuando la versión final esté integrada en `main`, en `docs/demo-capturas/`, con el rol indicado):

1. Vista «Calidad de datos» (Prevención).
2. Chat con INM-00352: tarjeta, barras y texto de QVAC (Prevención).
3. Ficha para la familia de INM-00352.
4. Plan para San Isidro (ZI-01).
5. Meta: indicadores antes y después.
6. Propagación de San Isidro en el mapa.
7. Tarjeta de lluvia con ZI-06 al 188 % y el resultado de «Simular notificación» en ZI-06.
8. Campo: «¿Qué visito hoy en ZD-01?» y el checklist de un inmueble.
9. Ciudadanía: nivel de San Isidro, aviso de privacidad para INM-00352 y mapa sin viviendas.

Si se puede, grabar además un video de 3 minutos con el mismo recorrido como último respaldo.

## Preguntas de respaldo para el chat

Todas probadas contra el enrutador de `docs/chat.md`. Calentarlas también:

- «Muéstrame las zonas de inundación» (filtra el mapa).
- «Plan para Alto Bonito» (ZD-01, zona de ladera: medida *reubicar*).
- «¿Qué pasa si llueve 47 mm?» (reglas, sin LLM: siempre instantánea).
- «¿Cuántas personas están en riesgo crítico en Las Garzas?» (RAG con citas).
