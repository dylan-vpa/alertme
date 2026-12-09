# Avance del desarrollo (pendientes del 9 de diciembre de 2026)

Registro de las 10 tareas de `alertme-pendientes-para-codex.md`: estado, commit, cómo se probó y qué quedó pendiente.

| # | Tarea | Estado | Commit en `main` | Cómo se probó | Pendiente |
|---|---|---|---|---|---|
| 1 | Ajustes del agente: motor, bandeja y aprobación humana | Terminada | ver merge «ajustes del agente» | `npm test` (159 pruebas), build web, servidor real con `DEMO=1` en `127.0.0.1:4401`: 403 para Campo y Ciudadanía, `/api/agente/conexiones` dice qué falta, vista previa sin envío, ejecución de «Priorización de visitas» publicada en la app | El clima llega con la tarea 2 y la mensajería con la tarea 3 |
| 2 | Clima real en main (CAP, estado público, /lluvia, umbral del agente) | Terminada | `33b115c` | `npm test` (167), build web, servidor real en `127.0.0.1:4402` contra Open-Meteo: `/api/publico/estado` con `fuente: open-meteo` en 1,0 s, CAP con `<status>Actual</status>`, chat `/lluvia` con fuente y hora, `/api/agente/conexiones` con clima listo (14 zonas) | — |
| 3 | Mensajería real: SMS por ZommIA con aprobación humana | Terminada (falta la llave) | `8b2d6b0` | `npm test` (184), build web, servidor real en `127.0.0.1:4403`: el borrador responde `503 MENSAJERIA_SIN_CONFIGURAR` con `ZOMMIA_API_KEY` y `NOTIF_NUMEROS_PRUEBA`, Campo recibe 403, la inscripción ciudadana guarda el número y no lo devuelve, Servicios muestra «Prueba · ZommIA · falta configurar». Pruebas con `fetch` simulado: texto desde la plantilla del agente, inscritos en modo real, 429 de ZommIA | Prueba de envío real cuando Dylan ponga la llave y su número |
| 4 | Fotos con análisis local (visita, chat y reporte ciudadano) | Terminada | `19c3d10` | `npm test` (191), build web, VisionPsy Nano real en este CPU: grieta detectada con confianza 0,8 en 22 a 25 s; en imágenes sin indicios no inventa hallazgos. Servidor real en `127.0.0.1:4404`: reporte público con foto (201, la respuesta no trae la foto ni la ubicación; el público recibe 403 en `/api/fotos/:id`), imagen servida sin EXIF, análisis listo en 51 s, chat de Campo con la foto (43 s) y visita con `fotoId`. Con `IA=off`, `sin_modelo` | La descripción del modelo sale en inglés (en español inventa frases); la UI lo dice |

## Requiere a Dylan

- **Llave de ZommIA (SMS):** `ZOMMIA_API_KEY` y `ZOMMIA_API_URL=https://sales.ikoodi.com/api/ext/v1` en el `.env`.
- **Número de prueba:** `NOTIF_MODO=prueba` y `NOTIF_NUMEROS_PRUEBA=+57…` en el `.env`.
- **Teléfonos del equipo para el agente (opcional):** `AGENTE_TELEFONOS_PREVENCION` y `AGENTE_TELEFONOS_CAMPO` (E.164, separados por coma).
- **Primer admin:** `node scripts/crear-admin.js dylan`. La aprobación de avisos exige iniciar sesión con una cuenta de Prevención.
- **Repo público** antes de entregar (el desafío QVAC exige repo abierto).
