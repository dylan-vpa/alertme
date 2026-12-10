# AlertMe: guion del pitch de 5 minutos

Para el Tether Caribe Hack 2026 (reto QVAC) y el reto de Prevención del Riesgo de la Alcaldía de Barranquilla.

- **Láminas:** [pitch-alertme.pptx](pitch-alertme.pptx) (cada texto es un cuadro editable; las notas del orador traen este guion) y [pitch-alertme.pdf](pitch-alertme.pdf).
- **Fuente:** [deck/index.html](deck/index.html). Se abre en el navegador sin internet: flechas o clic para avanzar, F para pantalla completa. Después de editarla, `python docs/pitch/generar_pitch.py --revisar` vuelve a crear el PPTX y el PDF (requiere python-pptx, playwright y PyMuPDF).
- **Capturas** reales de la app en [capturas/](capturas/), con los datos sintéticos del reto y la fecha de muestra 20 de septiembre de 2026.
- **Preguntas difíciles:** [../pitch-jurado.md](../pitch-jurado.md). **Demo en vivo con plan B:** [../demo.md](../demo.md).

**Tono:** contar una historia, no leer una ficha. Frases cortas, pausa después de cada cifra grande. Son unas 600 palabras en 5 minutos.

**Para quién es cada parte:** las láminas 2, 3, 6, 7, 10 y 13 son para la Alcaldía (impacto, costo y operación). Las 5, 11 y 12 son para el jurado de Tether (QVAC, arquitectura y rigor). La 9 es para los dos. La frase obligatoria de QVAC se dice en la 4.

---

| Tiempo | Lámina | Qué se dice |
|---|---|---|
| 0:00 – 0:12 | **1 · AlertMe** | «Somos AlertMe. **La lluvia no avisa. AlertMe sí.**» *(pausa)* |
| 0:12 – 0:35 | **2 · 188 %** | «20 de septiembre, una de la tarde. En Puerto Nuevo caen 47 milímetros por hora y el límite de la zona es 25. **Está al 188 % de su umbral.**» |
| 0:35 – 0:55 | **3 · ¿A quién aviso primero?** | «¿Quién vive ahí? ¿En qué casas hay niños o adultos mayores? ¿A quién aviso primero? Hoy esa respuesta está repartida en fichas, predios, eventos y mapas que **no se hablan entre sí**.» |
| 0:55 – 1:20 | **4 · Cuatro trabajos** | «AlertMe hace cuatro trabajos: **limpia** los datos, **mide** el riesgo de cada vivienda, **planea** y **avisa**.» Frase obligatoria: «**Toda la IA que van a ver es QVAC: en este portátil y en el servidor Fabric del evento. Lo que trae datos de un hogar nunca sale del equipo. Cero IAs cerradas en la nube.**» |
| 1:20 – 1:50 | **5 · R = A × V × E** | «Riesgo es amenaza por vulnerabilidad por exposición, como dice la Ley 1523. Esta vivienda de El Porvenir tiene **90,1: crítico**. Las barras dicen por qué: 15 personas, amenaza alta, cerca del cauce. La explicación la redacta QVAC aquí mismo. Con reubicación, baja a cero.» |
| 1:50 – 2:10 | **6 · 110 → 5** | «Con el plan, las viviendas en riesgo crítico pasan **de 110 a 5**. Menos 95 %. 1.791 personas bajan de nivel.» |
| 2:10 – 2:30 | **7 · La mitad del costo** | «Canalizar todos los cauces costaría 252 mil millones. Reubicar a todos, 68 mil. **Nuestro plan: 34.705 millones. La mitad.**» |
| 2:30 – 2:55 | **8 · Vigila solo** | «Cada 15 minutos lee la lluvia y la compara con el umbral de cada zona. Si se pasa, arma la alerta, y en modo real **nada sale sin que Prevención lo apruebe**. Solo a quien aceptó recibirla, como manda la Ley 1581.» |
| 2:55 – 3:25 | **9 · Seis canales** | «Un aviso, seis canales: **SMS, WhatsApp oficial de Meta, Telegram, llamada, push al celular y la web pública**. Si la persona contesta, responde nuestro agente con QVAC. Y ante peligro, lo primero que dice es: **llame al 123**.» |
| 3:25 – 3:45 | **10 · El celular** | «Esto es lo que recibe la familia: qué hacer y a dónde llamar. Y **la llamada habla con una voz generada en este PC**, con QVAC, en medio segundo.» |
| 3:45 – 4:15 | **11 · Toda la IA es QVAC** | «Cada pregunta pasa por un filtro. Si trae datos de un hogar, **la responde Qwen3 en este PC**. Si no, va a Fabric del evento, que contesta en uno o dos segundos. Sin wifi, sigue funcionando. Y no es solo chat: búsqueda, rerank, dictado, voz y OCR. **Seis modelos QVAC en CPU.**» |
| 4:15 – 4:30 | **12 · Esto ya funciona** | «**249 pruebas automáticas.** Seis modelos QVAC, seis canales. Web, Windows y Android. Cero pesos en licencias.» |
| 4:30 – 4:48 | **13 · Para la Alcaldía** | «La Alcaldía lo opera mañana, en un portátil, sin nube obligatoria. Ya probamos las capas oficiales de amenaza de Barranquilla. Y llevarlo a otro municipio es un archivo de configuración.» |
| 4:48 – 5:00 | **14 · Cierre** | *(Más lento, mirando al jurado.)* «**Prevenir es decidir antes.** AlertMe dice dónde, con qué y en qué orden. **Y cuando llueve, avisa.** Gracias.» |

## Si el tiempo aprieta

- Primero se puede recortar la lámina 12: basta decir «249 pruebas y tres apps». Después la 10: pasarla en una frase. Juntas ahorran unos 25 segundos.
- La frase de QVAC de la lámina 4 no se recorta nunca: es la que protege frente a la regla de descalificación del reto.

## De dónde sale cada cifra (modelo 1.2.0 sobre el sample sintético)

| Cifra | Fuente |
|---|---|
| 910 viviendas, 14 zonas, 142 hallazgos | `docs/modelo.md`, panel de calidad de datos |
| 110 → 5 críticos, −95 %, 1.791 personas | Panel «Indicadores y meta» |
| $34.705 M frente a $67.905 M y $252.741 M | `docs/pitch-jurado.md` §4 (costos de referencia del reto, ficticios) |
| 47 mm/h, umbral 25, 188 % | `docs/demo.md` (20 de septiembre, 1:00 p. m., ZI-06 Puerto Nuevo) |
| INM-00352: 90,1 crítico | `docs/modelo.md` §2.4 |
| Fabric 1–2 s, Supertonic 0,57 s, docTR 1,9 s, rerank 13/13 | `docs/pitch-jurado.md` §7 y `docs/arquitectura.md` |
| 249 pruebas | `docs/auditoria/README.md` (corrida del 10-dic-2026) |
| Texto del SMS de la lámina 10 | Ejemplo armado con la plantilla «Alerta temprana urgente» de Campañas y alertas |
