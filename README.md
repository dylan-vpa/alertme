# AlertMe

Nuestra solución al reto «Territorio Previene» (Tether Caribe Hack, Barranquilla, 2026).

Herramienta para que una Oficina de Gestión del Riesgo sepa **qué viviendas atender primero, con qué medida y por qué**. Hace cinco cosas:

1. Limpia los datos del territorio de forma trazable.
2. Calcula un riesgo explicable de 0 a 100 por inmueble: Riesgo = Amenaza × Vulnerabilidad × Exposición (Ley 1523 de 2012).
3. Arma un plan por zona (reubicar, mitigar, vigilar o comunicar) con meta de reducción y costeo.
4. Muestra dónde empieza el riesgo y hasta dónde puede propagarse.
5. Explica todo con IA **100 % local** (QVAC, de Tether): ningún dato sale del equipo.

Con el sample del reto, el plan baja los inmuebles en riesgo crítico de **110 a 5**: reubica 91 inmuebles y cuesta **$34.705 millones**.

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

Abra **http://localhost:4321** (consulta ciudadana) y **http://localhost:4321/app/** (app de Gestión del Riesgo; ingreso en `/app/login`, o `DEMO=1` para elegir el rol sin login). El servidor responde de inmediato; los modelos de IA cargan en segundo plano y `GET /api/estado` muestra el progreso. Mientras cargan, las explicaciones salen de una plantilla armada con los mismos datos del modelo.

Para comprobar que los datos cumplen el contrato:

```bash
node scripts/verificar-contrato.js
```

Arquitectura, ruta de datos e inferencia y topología de red: [`docs/arquitectura.md`](docs/arquitectura.md). **Toda la inferencia es local (QVAC)**; `npm test` incluye una prueba que falla si aparece un proveedor de IA en la nube.

**Comprobación desde cero** (equipo limpio, Node 26):

```bash
git clone <repo> && cd territorio-previene
npm install && (cd web && npm install && npm run build)
node scripts/modelo.js && node scripts/verificar-contrato.js
npm test
DEMO=1 node server/index.js      # PowerShell: $env:DEMO='1'; node server/index.js
```

### Variables de entorno

| Variable | Por defecto | Uso |
|---|---|---|
| `PORT` | `4321` | Puerto del servidor |
| `IA` | encendida | `IA=off` arranca sin QVAC, para pruebas rápidas o equipos sin los modelos |
| `IA_PRECALENTAR` | `0` | `n`: al arrancar, genera y guarda las respuestas de los `n` inmuebles y zonas más urgentes |
| `TERRITORIO` | `barranquilla` | Municipio que se carga desde `territorios/<id>.json` (ver `territorios/README.md`) |
| `CORS_ORIGINS` | `http://localhost:5173,…` | Orígenes permitidos para la interfaz en desarrollo |
| `DEMO` | apagado | `1`: sin sesión, el rol puede venir de la cabecera `X-Rol` (demo del jurado, pruebas E2E) |
| `AUTH_DB` | `data/auth/auth.db` | Base local de usuarios, sesiones y auditoría (fuera de git) |
| `SESION_HORAS` | `8` | Duración de la sesión |

Ejemplos:

```bash
PORT=4323 IA=off node server/index.js                       # bash
$env:IA='off'; $env:PORT='4323'; node server/index.js       # PowerShell
```

### Mapa sin internet (opcional)

Sin internet, el mapa muestra el fondo de calles de Barranquilla desde el propio servidor (`/basemap`). Las teselas no se versionan: están en `.gitignore`. Para generarlas:

```bash
node scripts/basemap-offline.mjs            # último build de Protomaps, zoom hasta 15
node scripts/basemap-offline.mjs 20261209 15 # build y zoom fijos
```

El script descarga del build público de Protomaps solo las teselas de la caja del municipio (`validacion.caja_municipio` en `territorios/barranquilla.json`) y las guarda en `data/basemap/{z}/{x}/{y}.mvt`. Con el build 20261209 son 889 teselas (unos 21,5 MB). En `data/basemap/fuente.json` queda la fuente y la fecha.

Si `data/basemap` no existe, el mapa usa las teselas de OpenStreetMap en línea. Si tampoco hay red, queda un fondo liso y se siguen viendo zonas, cauces e inmuebles.

Los datos son © OpenStreetMap contributors (ODbL), en el esquema de Protomaps. La atribución aparece en el mapa.

## Roles y privacidad (Ley 1581 de 2012)

El equipo entra con usuario y contraseña en **`/app/login`**; la ciudadanía usa **`/app`** sin login. Todo es local (SQLite + scrypt, sin internet). Hay 3 roles de usuario: `admin` (todo lo de prevención + la vista **Usuarios**: crear, cambiar rol, desactivar, resetear clave y auditoría), `prevencion` y `campo`.

**Primer admin** (una vez, en su terminal; la contraseña no se muestra ni se guarda en ningún archivo):

```bash
node scripts/crear-admin.js
```

**Modo demo para el jurado:** `DEMO=1 node server/index.js` permite cambiar de rol en la barra lateral sin login (cabecera `X-Rol`). Está apagado por defecto. Detalle de sesiones, CSRF y límite de intentos en `docs/api.md`.

Los 3 roles de datos son los 3 actores del reto:

| Rol de datos | En la interfaz | Quién es | Qué ve | Qué no ve |
|---|---|---|---|---|
| `funcionario` | Prevención | Equipo que planea zonas, medidas y orden | Todo: inmuebles completos (puntaje, contribuciones, medida), hogares con el teléfono **enmascarado** (`GET /api/hogares`), plan, propagación con viviendas, registro completo de calidad. Simula notificaciones, descarga la alerta CAP y genera la ficha para la familia | — |
| `campo` | Campo | Funcionario que programa y registra visitas | Datos físicos del inmueble (material, estado, pendiente, muro, distancias al cauce y a la vegetación, año, visita, nivel, puntaje, medida y motivo) y **solo conteos** de personas (`num_personas`, `num_vulnerables`). Visitas pendientes y registro de visitas. Registro de calidad sin la tabla de hogares | Hogares, SISBÉN, tenencia, teléfonos, desglose por hogar, explicación del puntaje (IA) |
| `publico` | Ciudadanía | Familias | Agregados por zona o barrio: nivel de riesgo del barrio, alertas de lluvia, plan e indicadores en lenguaje simple, qué hacer antes y durante | Cualquier dato por inmueble u hogar (403) |

- Las visitas que registra el funcionario de campo quedan en `data/visitas/visitas.json` como **pendientes de revisión por el equipo de prevención**: no recalculan el modelo.
- El chat guarda el historial **por rol** en el navegador (`localStorage`) y tiene comandos con «/» (`/zona`, `/inmueble`, `/plan`, `/indicadores`, `/lluvia`, `/propagacion`, `/ficha`, `/alerta-cap`, `/visitas`, `/reviso`, `/calidad`, `/barrio`).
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
