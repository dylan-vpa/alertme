# Checklist de entrega

Contra el documento del reto («Entregables» y «Criterios de evaluación»). Se entrega al cierre del día 2, **a mediodía**, en un repositorio público o un ZIP. **El reto no pide video**; se recomienda uno corto solo como respaldo de la demo.

Estado revisado el 9 de diciembre de 2026 sobre `main` fc0a135; la parte de repositorio y auditoría, el 10 de diciembre (ver `docs/auditoria/README.md`).

## Los cinco entregables

| # | Qué pide el reto | Dónde está | Estado |
|---|---|---|---|
| 1 | Prototipo funcional: URL desplegada o ejecutable en local con instrucciones claras | `README.md` (requisitos, instalación, arranque) | ☐ Probar las instrucciones desde un clon limpio, con `npm install` y sin `web/dist` |
| 2 | Modelo: variables, pesos, rangos de nivel y justificación | `docs/modelo.md` | ☐ Revisar que las cifras sean las finales |
| 2 | Archivo de resultados `id_inmueble, puntaje, nivel, posicion` | `data/derivados/resultados_riesgo.csv` | ☑ Versionado en git desde `main` 11acdea. Regenerarlo con la versión final |
| 3 | Plan por zona: medida, inmuebles y personas, orden, justificación y meta de reducción | Vista «Plan por zona» y `data/derivados/plan_por_zona.csv` | ☑ Versionado en git (`main` 11acdea) |
| 4 | Documento de integración, **máximo 3 páginas** | `docs/integracion.md` y `docs/integracion.pdf` (2 páginas); detalle en `docs/integracion-anexo.md` | ☑ 10-dic-2026 |
| 5 | Pitch: 5 minutos con demo en vivo, más 5 de preguntas | `docs/pitch/guion-5-min.md` (2 min de láminas + 3 de demo), `docs/pitch/pitch-alertme.pptx`, `docs/demo.md`, `docs/pitch-jurado.md` | ☐ Ensayo cronometrado |

## Reto QVAC (Tether)

| Pide el reto | Dónde está | Estado |
|---|---|---|
| Repositorio abierto | github.com/dylan-vpa/alertme, hoy **privado** | ☐ **Hacerlo público: lo hace Dylan en GitHub** (también destraba Actions y el APK) |
| Desglose arquitectónico con la ruta de datos e inferencia | `docs/arquitectura.md` (integrador) y lámina «Todo corre en este portátil» | ☐ |
| Pasos de configuración | `README.md` | ☐ Probar desde un clon limpio |
| Demo en vivo en hardware local | `docs/demo.md`, con el wifi apagado | ☐ Ensayo |
| 0 inferencia en la nube | `test/sin-nube.test.js` (2 de 2 pasan el 9 de diciembre) | ☑ |
| Topología de red limpia (p. ej., Holesail) | Todo en un equipo, sin puertos abiertos | ☐ Holesail no implementado: se presenta como próximo paso |

## Requisitos mínimos del prototipo

| Requisito | Dónde se ve en la demo | ☐ |
|---|---|---|
| Cargar y limpiar el sample (duplicados, coordenadas invertidas, vacíos, barrios) | Indicadores → «Limpieza de datos» | ☐ |
| Mapa con zonas (polígonos y cauces) e inmuebles por nivel | Mapa completo | ☐ |
| Puntaje 0–100 y nivel con amenaza, vulnerabilidad física y social | Tarjeta del inmueble | ☐ |
| Lista priorizada con filtros por localidad, barrio, zona y amenaza | Lista priorizada | ☐ |
| Explicación por inmueble | «Qué sube el puntaje» | ☐ |
| Plan por zona con medida, cobertura, orden y regla | Plan por zona | ☐ |
| Indicadores y meta: niveles, menores de 5, mayores y discapacidad en crítico, críticos que bajan | Indicadores | ☐ |
| Dos roles como mínimo (funcionario y consulta pública) | Selector de rol | ☐ |
| Mensajes solo a hogares con `acepta_notificaciones = True` | «Simular notificación» | ☐ |

Bonus (al menos uno en la demo): notificaciones simuladas, ficha para la familia, alerta por lluvia, costeo y mitigar frente a reubicar, construcciones nuevas detectadas, interfaz cuidada. Todos están.

## Repositorio

- ☐ El repositorio existe (github.com/dylan-vpa/alertme) y es privado. Hacerlo público antes de entregar. *Lo decide y lo hace Dylan.*
- ☐ Integrar en `main` las ramas que vayan a la entrega (`feat/roles`, validación de datos, pruebas, esta rama de pitch). Lo hace el integrador.
- ☑ Secretos: revisado todo el historial el 10 de diciembre, sin llaves (`docs/auditoria/README.md`, sección 4). Rotar las llaves que pasaron por el chat.
- ☐ README: la tabla de entregables apunta a `docs/pitch.md`; añadir el deck y el guion (`docs/deck/index.html`, `docs/demo.md`).
- ☐ `node scripts/verificar-contrato.js` sin errores en la versión final.
- ☑ Licencia MIT en `LICENSE` (propuesta del 10 de diciembre; Dylan puede cambiarla).

## ZIP de respaldo

Generarlo desde la versión final de `main`, después de `node scripts/modelo.js`:

```powershell
git archive --format=zip -o territorio-previene.zip HEAD
```

Los tres entregables de `data/derivados/` ya están versionados y entran en el ZIP. Añadir a mano el PDF de `docs/integracion.md`. **No** incluir `node_modules`, los modelos de QVAC (1,5 GB) ni `respuestas_ia.json`.

## Día de la demo

- ☐ Modelos de QVAC descargados y la app probada **sin wifi**.
- ☐ Caché de respuestas calentada con la versión final (`docs/demo.md`).
- ☐ Capturas de respaldo en `docs/demo-capturas/`.
- ☐ Video corto de respaldo (opcional).
- ☐ Cargador y adaptador HDMI o USB-C.
