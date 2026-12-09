# Territorio Previene

Herramienta para que una Oficina de Gestión del Riesgo sepa **qué viviendas atender primero, con qué medida y por qué**. Hace cinco cosas:

1. Limpia los datos del territorio de forma trazable.
2. Calcula un riesgo explicable de 0 a 100 por inmueble: Riesgo = Amenaza × Vulnerabilidad × Exposición (Ley 1523 de 2012).
3. Arma un plan por zona (reubicar, mitigar, vigilar o comunicar) con meta de reducción y costeo.
4. Muestra dónde empieza el riesgo y hasta dónde puede propagarse.
5. Explica todo con IA **100 % local** (QVAC, de Tether): ningún dato sale del equipo.

Con el sample del reto, el plan baja los inmuebles en riesgo crítico de **110 a 5**: reubica 91 inmuebles y cuesta **$34.626 millones**.

> **Datos sintéticos del reto.** Los barrios, zonas, inmuebles, hogares y eventos de `data/sample/` son inventados por los mentores con fines académicos (ver `data/sample/README.md`). No representan ningún mapa oficial.

## Requisitos

- **Node.js 26**.
- Unos 8 GB de RAM. No hace falta GPU: la IA corre en CPU.
- Conexión a internet la primera vez: QVAC descarga unos **1,5 GB de modelos** (Qwen3 1.7B y GTE-Large) en `~/.qvac/models`. Después funciona sin conexión.

## Instalación y arranque

```bash
npm install                 # en la raíz: servidor y @qvac/sdk
cd web && npm install       # interfaz (Vite + React)
npm run build               # compila la interfaz en web/dist
cd ..

node scripts/modelo.js      # limpia, calcula y exporta los entregables a data/derivados/
node server/index.js        # API e interfaz en http://localhost:4321
```

Abra **http://localhost:4321**. El servidor responde de inmediato; los modelos de IA cargan en segundo plano y `GET /api/estado` muestra el progreso. Mientras cargan, las explicaciones salen de una plantilla armada con los mismos datos del modelo.

Para comprobar que los datos cumplen el contrato:

```bash
node scripts/verificar-contrato.js
```

### Variables de entorno

| Variable | Por defecto | Uso |
|---|---|---|
| `PORT` | `4321` | Puerto del servidor |
| `IA` | encendida | `IA=off` arranca sin QVAC, para pruebas rápidas o equipos sin los modelos |
| `IA_PRECALENTAR` | `0` | `n`: al arrancar, genera y guarda las respuestas de los `n` inmuebles y zonas más urgentes |
| `TERRITORIO` | `barranquilla` | Municipio que se carga desde `territorios/<id>.json` (ver `territorios/README.md`) |
| `CORS_ORIGINS` | `http://localhost:5173,…` | Orígenes permitidos para la interfaz en desarrollo |

Ejemplos:

```bash
PORT=4323 IA=off node server/index.js                       # bash
$env:IA='off'; $env:PORT='4323'; node server/index.js       # PowerShell
```

## Roles y privacidad (Ley 1581 de 2012)

En la demo no hay login: el rol va en la cabecera `X-Rol`. Si falta, el rol es `publico`.

- **`publico`**: solo ve agregados por zona o barrio (mapa, indicadores, plan, alertas y propagación sin viviendas). Las rutas por inmueble u hogar responden 403.
- **`funcionario`**: además ve cada inmueble, la composición de sus hogares (sin teléfono), la explicación del puntaje y la ficha para la familia.
- Las notificaciones son simuladas. Solo van a hogares con `acepta_notificaciones = True`.

Detalle de las rutas: `docs/api.md`.

## Estructura del repositorio

```
contrato/CONTRATO.md      forma de los datos y de la API (base común del equipo)
data/sample/              datos sintéticos del reto (solo lectura)
data/derivados/           salidas de scripts/modelo.js (se regeneran; ignorado por git)
docs/                     modelo, API, integración y pitch
scripts/                  modelo.js, verificar-contrato.js, generar-mocks.js
server/
  datos/                  limpieza, modelo de riesgo, plan, capa oficial y propagación
  api/                    rutas REST, privacidad, alertas y exportación CAP 1.2
  ia/                     QVAC: LLM, embeddings, RAG y caché de respuestas
  index.js                servidor HTTP (API + interfaz compilada)
territorios/              configuración por municipio (DIVIPOLA, archivos, supuestos, capas abiertas)
web/                      interfaz (Vite + React + TypeScript + Tailwind + MapLibre)
```

## Entregables del reto

| # | Entregable | Dónde está |
|---|---|---|
| 1 | Código y documentación del modelo (variables, pesos, niveles, tratamiento de datos) | Este README y `docs/modelo.md` |
| 2 | Resultados de riesgo por inmueble (`id_inmueble, puntaje, nivel, posicion`) | `data/derivados/resultados_riesgo.csv` (lo genera `node scripts/modelo.js`) |
| 3 | Plan por zona (medida, cobertura, orden, regla y meta) | `data/derivados/plan_por_zona.csv` (lo genera `node scripts/modelo.js`) |
| 4 | Documento de integración con los sistemas institucionales | `docs/integracion.md` |
| 5 | Pitch | `docs/pitch.md` |

## Licencia

Código del equipo para el hackatón Territorios Inteligentes. Los datos de `data/sample/` son **datos sintéticos del reto**, entregados por los mentores con fines académicos. Las capas abiertas citadas en `territorios/barranquilla.json` conservan la licencia de su fuente.
