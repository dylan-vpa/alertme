# AlertMe: cómo nos calificaría el jurado

Revisión hecha el 10 de diciembre de 2026 (11:30 a. m., hora de Barranquilla) sobre `main` 18a513b, con el papel de juez de los dos retos. Se leyeron las dos bases, el repositorio y su documentación, se corrieron las pruebas (`npm test`: 302 pasan, 0 fallan, 1 omitida) y se usaron la landing (escritorio y celular) y la app con el rol Prevención.

**Actualización, 11:45 a. m.:** ya se resolvieron el documento de integración (ahora 2 páginas, con anexo), el pitch (2 minutos de láminas + 3 de demo, con el dato de vulnerables y 303 pruebas) y se validó que WhatsApp sale y entra por la API oficial de Meta, con respuesta del agente de AlertMe. Siguen pendientes hacer público el repositorio y el ensayo cronometrado.

**Resumen:** el producto está para ganar en los dos retos. Lo que puede costar puntos no está en el código sino en la entrega: el repositorio sigue privado, el documento de integración pasa de 3 páginas, el pitch de 14 láminas no deja tiempo para la demo en vivo y la pregunta central del reto todavía tiene una respuesta floja en el chat.

## 1. Reto QVAC (Tether Caribe Hack 2026)

Escala de 1 a 5 por criterio, con su peso.

| Criterio | Peso | Nota | Puntos | Por qué |
|---|---|---|---|---|
| Problema e impacto | 25 % | 4,5 | 22,5 | Problema real de Barranquilla (arroyos, laderas) y una solución que la Alcaldía podría operar. Pesa a favor que sea el mismo proyecto del reto de la Alcaldía. |
| Implementación de QVAC | 25 % | 4,3 | 21,5 | Seis modelos QVAC (Qwen3 1.7B, GTE-Large, reranker, Whisper, Supertonic y OCR), un filtro que deja en el equipo todo lo que trae datos de un hogar, Fabric del evento con respaldo local y la prueba `sin-nube`. Resta: el repositorio privado (el reto pide «repositorio abierto») y el riesgo del agente de WhatsApp de ZommIA (nube cerrada). |
| Diseño y experiencia | 15 % | 4,3 | 12,9 | Landing clara y responsive, app con chat que mueve el mapa, paneles limpios y PDF de imprenta. Resta: el chat local tarda unos 20 s y repite cuatro veces la misma fuente. |
| Creatividad y originalidad | 15 % | 3,8 | 11,4 | Original: el enrutador por privacidad (lo sensible siempre local y lo demás a Fabric) y la voz generada en el PC. Falta lo P2P que el reto sugiere: Holesail quedó evaluado y sin implementar. |
| Presentación | 15 % | 3,6 | 10,8 | Las láminas son muy buenas, pero el guion de 5 minutos no deja tiempo para la demo en vivo y ese criterio pide justamente «explicación de la ejecución en hardware local». |
| Arquitectura técnica | 5 % | 4,5 | 4,5 | Diagrama de la ruta de datos e inferencia, instalación desde cero en Bash y PowerShell y 303 pruebas. |
| **Total estimado** | | | **≈ 84 / 100** | Con las mejoras del plan puede llegar a unos 90. |

**Regla de descalificación.** No vimos inferencia hacia nubes cerradas en el código: el paquete `ai` es solo el streaming hacia la interfaz, y la prueba `sin-nube` revisa las dependencias y los destinos. El único riesgo real está fuera del repositorio: si el agente de WhatsApp de ZommIA sigue contestando con su propia IA y un juez escribe a ese número, eso se ve como inferencia en una nube cerrada.

## 2. Reto «Territorio Previene» (Alcaldía de Barranquilla)

Escala de 1 a 5; se promedia sobre 100 y se suman hasta 5 puntos de bonus.

| Criterio | Peso | Nota | Puntos | Por qué |
|---|---|---|---|---|
| Impacto en prevención y poblaciones vulnerables | 25 % | 4,5 | 22,5 | Plan de 110 a 5 críticos. Lo más fuerte no está en el pitch: en riesgo crítico, los **menores de 5 años pasan de 149 a 3, los adultos mayores de 77 a 8 y las personas con discapacidad de 13 a 0** (`indicadores.json`). |
| Uso de datos y calidad técnica | 25 % | 4,8 | 24,0 | Encuentra los cinco errores sembrados en el sample (duplicados, coordenadas invertidas, barrios en mayúsculas, vacíos y construcciones de 2026), deja el registro de calidad y además contrasta con capas reales. Modelo explicable por variable y 303 pruebas. |
| Calidad del plan | 15 % | 4,7 | 14,1 | Cada zona trae medida, orden, regla escrita con norma (SGC 2016 y Decreto 1807), costeo y comparación entre mitigar y reubicar. |
| Viabilidad para una entidad pública | 15 % | 4,2 | 12,6 | Cero pesos en licencias, corre en un portátil y hay guía de usuario. Resta: tiene tantas funciones que un juez puede dudar de que un equipo pequeño lo mantenga. Hay que decir qué es lo mínimo para operarlo. |
| Interoperabilidad y escalabilidad | 10 % | 4,5 | 9,0 | GeoJSON, API REST documentada, datos.gov.co conectado, capas oficiales del POT probadas y otro municipio con un archivo de configuración. |
| Privacidad (Ley 1581) | 10 % | 4,5 | 9,0 | Roles Prevención, Campo y Ciudadanía; la web pública solo muestra agregados; los avisos solo van a hogares con `acepta_notificaciones`; la ficha no lleva nombres ni teléfonos. |
| Bonus | +5 | | +5 | Más que cubierto: alertas por seis canales, ficha para la familia, alerta por lluvia, costeo, comparación entre mitigar y reubicar y construcciones nuevas. |
| **Total estimado** | | | **≈ 91 + 5** | El riesgo es de forma: el documento de integración y el tiempo del pitch. |

**Entregables del reto.**

| # | Entregable | Estado |
|---|---|---|
| 1 | Prototipo con instrucciones | Listo (`README.md`). Falta probarlo desde un clon limpio. |
| 2 | Modelo y `resultados_riesgo.csv` | Listo (`docs/modelo.md`, `data/derivados/`). |
| 3 | Plan por zona con meta de reducción | Listo (`plan_por_zona.csv` y la vista Plan). |
| 4 | Documento de integración de **máximo 3 páginas** | **No cumple**: `docs/integracion.md` tiene unas 2.600 palabras, entre 6 y 7 páginas. |
| 5 | Pitch de 5 minutos con demo en vivo | Láminas listas. **Falta encajar la demo dentro de los 5 minutos.** |

## 3. Documentación del repositorio

**Lo bueno.** El README explica cómo instalar y arrancar desde cero, con comandos para Bash y PowerShell, y el JSON que se espera de `/api/estado`. `docs/auditoria/` es exactamente lo que un auditor de Tether necesita. `docs/modelo.md`, `docs/arquitectura.md` y `docs/api.md` son sólidos.

**Lo que confunde a un juez.**
- Hay demasiado: 22 documentos y unas 56.000 palabras, sin una página que diga «si eres juez de Tether lee esto, si eres de la Alcaldía lee esto otro». Ese índice ya existe en `docs/entrega/README.md`.
- Hay documentos viejos o repetidos: `docs/deck/` (láminas anteriores) junto a `docs/pitch/deck/`, `docs/pitch.md` junto a `docs/pitch/guion-5-min.md`, y `docs/avance-codex.md` y `docs/prompt-agente-whatsapp.md`, que son notas internas.
- Hay cifras desactualizadas: el pitch dice 249 pruebas y hoy son 303; `pitch-entrega.md` dice que la integración tiene «unas 960 palabras».
- El README dice «Node.js 26» y que 8 GB de RAM es un «supuesto nuestro, sin probar». Conviene medirlo o quitarlo.

## 4. Experiencia de usuario

- **Landing:** muy buena. Una sola pregunta («¿Su dirección está en riesgo?»), ejemplos que se tocan, respuesta clara en el mapa, botón para recibir alertas y aviso visible de que los datos son de muestra. En celular se ve bien.
- **App:** el panel Plan es lo mejor que tiene (de 110 a 5, $34,7 mil millones y zonas en orden). El chat abre paneles y mueve el mapa.
- **Pregunta central del reto, floja.** A «¿Qué zonas atiendo primero, con qué medida y por qué?» el chat local responde con las reglas generales, pero no nombra San Isidro, Las Garzas ni el orden, y tarda 21 s. Es la primera pregunta que hará el jurado. «¿Cuántos críticos bajarían?» sí responde bien («de 110 a 5»).
- **Detalles:** cuatro fichas de fuente idénticas («Metodología…») encima de cada respuesta; la landing es oscura y la app y el pitch son claros (no molesta, pero se nota).

## 5. Plan para las 3 horas que quedan

En orden de puntos por minuto.

| # | Qué | Tiempo | Puntos que protege o suma |
|---|---|---|---|
| 1 | **Dylan:** hacer público el repositorio, confirmar que el agente de IA de ZommIA en WhatsApp está apagado y rotar las llaves que pasaron por el chat | 10 min | Evita la descalificación de QVAC y cumple «repositorio público o ZIP» de la Alcaldía |
| 2 | Recortar `docs/integracion.md` a 3 páginas (las tablas de datos.gov.co y el detalle de canales pasan a un anexo) y exportarlo a PDF | 30 min | Entregable 4: hoy no cumple |
| 3 | Pitch: 5 minutos = unos 2 minutos de láminas (1, 2, 4, 6, 11 y 14) + 3 minutos de demo en vivo con el wifi apagado. En la lámina 6 agregar **niños de 149 a 3, adultos mayores de 77 a 8 y discapacidad de 13 a 0**. Cambiar 249 por 303 pruebas | 40 min | Presentación (15 % en QVAC) e Impacto (25 % en la Alcaldía, que además es el desempate) |
| 4 | Chat: que «¿qué zonas atiendo primero?» conteste con datos del plan (las tres primeras zonas, su medida y la regla) y abra el panel Plan, y quitar las fuentes repetidas | 30 min | Diseño y experiencia; es la primera pregunta del jurado |
| 5 | Calentar la caché con las preguntas de la demo sobre el `main` final y ensayar dos veces cronometrado, con el wifi apagado | 30 min | Presentación; muestra la ejecución en hardware local |
| 6 | Archivar o mover a `docs/interno/` lo viejo (`docs/deck`, `docs/pitch.md`, `avance-codex.md`) y probar el README desde un clon limpio | 20 min | Arquitectura técnica y la primera impresión del juez |
| 7 | Grabar un video de 2 minutos como plan B de la demo | 15 min | Seguro si falla algo en vivo |
| 8 | Solo si sobra tiempo: túnel Holesail (`holesail --live 4321`) para abrir la app en el celular sin nube | 45 min o más | Creatividad P2P (15 %) y la «topología limpia» que cita el reto; tiene riesgo de no funcionar en el PC por Smart App Control |

No recomendamos añadir funciones nuevas: el puntaje que falta está en la entrega, no en el producto.

## 6. Preguntas probables del jurado

- **Tether:** «¿Qué pasa si apago el wifi?» Hay que mostrarlo en vivo. «¿Por qué usan Fabric si el reto se llama Sé tu propio centro de datos?» Respuesta: Fabric es QVAC y el reto lo permite; lo sensible nunca sale; sin red sigue funcionando con el modelo local.
- **Alcaldía:** «¿Cuánto cuesta operarlo y quién lo mantiene?» «¿Cómo se conecta con el SISBÉN sin exponer datos?» «¿Por qué reubicar en unas zonas y mitigar en otras?» Las respuestas están en `docs/pitch-jurado.md`.
