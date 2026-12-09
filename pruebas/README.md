# Pruebas

Playwright, con el Chrome instalado en el equipo (`channel: 'chrome'`).

```bash
cd pruebas && npm install     # una vez
cd .. && npm run test:e2e     # API + recorrido de la demo a 1440 y 800 px
npm run test:qvac             # aparte: QVAC real contra el servidor de :4321 (solo lecturas)
npm --prefix pruebas run reporte   # reporte HTML con capturas y trazas de los fallos
```

- `test:e2e` levanta su propia instancia en **:4330 con `IA=off`** (respuestas de plantilla, sin esperar a QVAC) y la apaga al terminar. Si `web/dist` no existe, compila la interfaz; `TP_RECOMPILAR=1` la recompila siempre.
- `TP_URL=http://localhost:4321` corre la suite contra un servidor ya levantado. `TP_QVAC_URL` cambia el servidor de la prueba con QVAC. `TP_CANAL=msedge` usa Edge.
- El mapa se prueba sin teselas de OpenStreetMap (se bloquean): así la captura es estable y se compara antes y después de cada pregunta.

| Carpeta | Qué cubre |
|---|---|
| `api/` | Cada endpoint de `contrato/CONTRATO.md`, roles (403), errores (400/404/405), CAP 1.2, NDJSON y el enrutador de `/api/chat`, con un barrido de privacidad del rol público |
| `e2e/` | Las 6 preguntas sugeridas, reacción del mapa, ficha de la familia, exportación CAP, cambio de rol y privacidad de Consulta pública, diseño a 1440/800 px y uso sin internet |
| `qvac/` | Estado de QVAC, una respuesta nueva del LLM (sin caché, < 60 s, sin `<think>`), chat y chip «IA local QVAC» en la interfaz |
