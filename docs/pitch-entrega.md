# Checklist de entrega

Contra el documento del reto («Entregables» y «Criterios de evaluación»). Se entrega al cierre del día 2, **a mediodía**, en un repositorio público o un ZIP. **El reto no pide video**; se recomienda uno corto solo como respaldo de la demo.

Estado revisado el 9 de diciembre de 2026 sobre `main` 5b5572c.

## Los cinco entregables

| # | Qué pide el reto | Dónde está | Estado |
|---|---|---|---|
| 1 | Prototipo funcional: URL desplegada o ejecutable en local con instrucciones claras | `README.md` (requisitos, instalación, arranque) | ☐ Probar las instrucciones desde un clon limpio, con `npm install` y sin `web/dist` |
| 2 | Modelo: variables, pesos, rangos de nivel y justificación | `docs/modelo.md` | ☐ Revisar que las cifras sean las finales |
| 2 | Archivo de resultados `id_inmueble, puntaje, nivel, posicion` | `data/derivados/resultados_riesgo.csv` | ☐ **Hoy no está en git** (`data/derivados/` está en `.gitignore`). Incluirlo en el ZIP o versionar ese archivo para la entrega |
| 3 | Plan por zona: medida, inmuebles y personas, orden, justificación y meta de reducción | Vista «Plan por zona» y `data/derivados/plan_por_zona.csv` | ☐ Mismo problema: el CSV no está en git |
| 4 | Documento de integración, **máximo 3 páginas** | `docs/integracion.md` (unas 960 palabras) | ☐ Exportar a PDF y comprobar que no pase de 3 páginas |
| 5 | Pitch: 5 minutos con demo en vivo, más 5 de preguntas | `docs/deck/index.html`, `docs/pitch.md`, `docs/demo.md`, `docs/pitch-jurado.md` | ☐ Ensayo cronometrado |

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

- ☐ **No hay remoto configurado.** Crear el repositorio en GitHub y decidir si es público. *Requiere el OK de Dylan: no se publica nada sin él.*
- ☐ Integrar en `main` las ramas que vayan a la entrega (`feat/roles`, validación de datos, pruebas, esta rama de pitch). Lo hace el integrador.
- ☐ Revisar que no haya secretos ni datos reales: `.env` está ignorado; `data/sample/` es sintético.
- ☐ README: la tabla de entregables apunta a `docs/pitch.md`; añadir el deck y el guion (`docs/deck/index.html`, `docs/demo.md`).
- ☐ `node scripts/verificar-contrato.js` sin errores en la versión final.
- ☐ Licencia: el README dice «código del equipo para el hackatón». Si el repositorio será público, decidir una licencia abierta (por ejemplo MIT); suma en interoperabilidad. *Decisión de Dylan.*

## ZIP de respaldo

Generarlo desde la versión final de `main`, después de `node scripts/modelo.js`:

```powershell
git archive --format=zip -o territorio-previene.zip HEAD
```

`git archive` no incluye lo ignorado. Añadir a mano `data/derivados/resultados_riesgo.csv`, `data/derivados/plan_por_zona.csv` e `indicadores.json`, más el PDF de `docs/integracion.md`. **No** incluir `node_modules`, los modelos de QVAC (1,5 GB) ni `respuestas_ia.json`.

## Día de la demo

- ☐ Modelos de QVAC descargados y la app probada **sin wifi**.
- ☐ Caché de respuestas calentada con la versión final (`docs/demo.md`).
- ☐ Capturas de respaldo en `docs/demo-capturas/`.
- ☐ Video corto de respaldo (opcional).
- ☐ Cargador y adaptador HDMI o USB-C.
