# Territorios

Cada municipio es un archivo JSON. El servidor y los scripts leen el territorio de la variable de entorno `TERRITORIO` (por defecto `barranquilla`):

```bash
TERRITORIO=barranquilla node server/index.js
```

`server/datos/index.js` toma del JSON el directorio y los nombres de los archivos de datos, los rangos de nivel (`modelo.rangos`) y los supuestos de costeo (`modelo.supuestos_costeo`). Con `barranquilla.json` los resultados son los mismos que antes: 110 → 5 críticos, 91 reubicaciones y $34.626 millones.

| Archivo | Qué es |
|---|---|
| `barranquilla.json` | Barranquilla (DIVIPOLA 08001), sobre el sample sintético del reto y con las capas abiertas oficiales ya verificadas |
| `_plantilla.json` | Plantilla para un municipio nuevo. Los archivos que empiezan por `_` no se pueden cargar como territorio |

## Cómo agregar otro municipio de Colombia

1. Copie `_plantilla.json` a `territorios/<municipio>.json`. Use un `id` en minúsculas, sin tildes ni espacios.
2. Llene `municipio`, `departamento` y `divipola`: 5 dígitos, 2 del departamento y 3 del municipio. Por ejemplo, Barranquilla es `08001`. El código sale de la codificación DIVIPOLA del DANE.
3. Deje los datos en `data/<municipio>/` con las mismas columnas que el sample (`data/sample/diccionario_de_datos.csv`) y escriba los nombres en `datos.archivos`. El modelo no cambia: solo cambian los datos de entrada.
4. Revise `validacion`: `caja_municipio` (o el polígono del MGN; sin ella se usa la caja de las zonas), `fecha_corte` y, si los datos del municipio lo piden, `tablas.<tabla>` para cambiar catálogos, rangos, campos clave o qué hacer con coordenadas fuera del municipio. Las reglas por defecto están en `server/datos/validacion.js` (`TABLAS_POR_DEFECTO`) y corren en cada carga; el resultado se ve en `GET /api/calidad`.
5. Revise `modelo.rangos` y `modelo.supuestos_costeo`. Son supuestos nuestros; ajústelos con la Oficina de Gestión del Riesgo del municipio.
6. Opcional: `"kb": "data/<municipio>/kb"` para que el chat use la base de conocimiento propia del municipio (por defecto `data/kb`). Cada documento es un Markdown con metadatos; ver `data/kb/README.md`.
7. Registre en `capas_abiertas` las capas oficiales del municipio. Si no verificó un endpoint, escriba `"url": "por verificar"`.
8. Compruebe:

   ```bash
   TERRITORIO=<municipio> node scripts/verificar-contrato.js
   TERRITORIO=<municipio> node scripts/modelo.js
   ```

## Fuentes nacionales por código DIVIPOLA

Cada fuente necesita un **adaptador**: un lector que filtra por el código DIVIPOLA y deja los datos en el formato del contrato (`contrato/CONTRATO.md`). En este repositorio todavía no hay adaptadores para fuentes externas: el modelo corre sobre el sample. La tabla dice cuál corresponde a cada fuente.

| Fuente | Qué aporta | Archivo de destino | Filtro | Endpoint |
|---|---|---|---|---|
| **DANE, MGN** (Marco Geoestadístico Nacional) | Límites del municipio, barrios o sectores y manzanas | Capa base del mapa; manzanas para la exposición | Código DIVIPOLA del municipio | por verificar |
| **DANE, CNPV 2018** (censo) | Población por manzana, para estimar la exposición donde no hay catastro | Exposición agregada por manzana | DIVIPOLA + código de manzana | por verificar. En Barranquilla ya está publicada como capa `ManzanasDaneNueva` del ArcGIS de la Alcaldía, verificada el 2026-12-09 |
| **IDEAM** (precipitación observada) | Lluvia por estación, para la alerta temprana | `estaciones` y `lluvia` | Estaciones del municipio (`codigoestacion`) | datos.gov.co, dataset `s54a-sgyg`, verificado: `https://www.datos.gov.co/resource/s54a-sgyg.json` |
| **SGC, SIMMA** (Sistema de Información de Movimientos en Masa) | Inventario de movimientos en masa | `eventos` (deslizamientos) | Municipio o código DIVIPOLA | por verificar |
| **UNGRD** (consolidado de emergencias) | Emergencias por tipo, fecha y afectación | `eventos` | Departamento y municipio | datos.gov.co, dataset `2343-nuqp` (2025), verificado: `https://www.datos.gov.co/resource/2343-nuqp.json` |
| **datos.gov.co** (otros conjuntos del municipio) | Planes comunitarios, otros años de la UNGRD y capas locales | Según el conjunto | Normalmente por municipio o departamento | API Socrata (`/resource/<id>.json`); cada dataset, por verificar |
| **Alcaldía o POT** (amenaza) | Polígonos de amenaza por inundación, remoción e incendio | `zonas` | Del propio municipio | En Barranquilla: `Inundación2024` y `Remoción2024`, verificados (ver `barranquilla.json`) |

## Llaves de cruce y adaptadores (ver `_plantilla.json`)

| Nivel | Llave |
|---|---|
| Municipio | DIVIPOLA (5 dígitos) |
| Predio | Número predial nacional (30 dígitos; del 1 al 5 es el DIVIPOLA) |
| Manzana | COD_DANE_A del MGN (22 caracteres), unida al predio por cruce espacial |
| Hogar | Dirección geocodificada → SISBÉN/RUI y RUD, solo con convenio |

**Con datos abiertos:** catastro IGAC (base catastral pública del gestor IGAC, corte mensual: tipo de construcción, pisos y terreno; exposición y vulnerabilidad física. Solo para municipios con gestor IGAC: Barranquilla tiene gestor propio y no está publicada ahí; endpoints en `_plantilla.json`); DANE MGN + CNPV por manzana (estrato, servicios, tipo de vivienda, edades: vulnerabilidad social agregada); amenaza del POT 1:5.000 o, si falta, SGC SIMMA e IDEAM `vnzc-4d6e`; UNGRD `2343-nuqp` para calibrar eventos.

**Opcionales, por convenio:** SISBÉN/RUI, estrato por predio, RUD y matrícula SNR.

**Segundo territorio de ejemplo:** Cartagena (13001) publica catastro R1 y R2 en datos.gov.co (`szb3-hhbi`, `yk9q-cw89`). Por verificar antes de usarlo. Ningún adaptador está implementado todavía: hoy solo corre el del sample del reto.

## Datos de vivienda y hogar: catastro y SISBÉN del municipio

Los datos por inmueble y por hogar **no salen de fuentes abiertas** y no deben salir de ellas: los entrega el propio municipio.

- **Inmuebles** (material, estado, pisos, avalúo): del **catastro** municipal o del gestor catastral.
- **Hogares** (grupo SISBÉN, menores de 5, adultos mayores, personas con discapacidad, tenencia y consentimiento para notificaciones): del **SISBÉN** del municipio.

Son datos personales protegidos por la **Ley 1581 de 2012** (habeas data):

- Se reciben por convenio de intercambio de datos, con un identificador de hogar seudonimizado.
- El sistema guarda grupos y conteos, nunca nombres ni documentos.
- El rol `publico` solo ve agregados.
- Solo se notifica a un hogar si `acepta_notificaciones = True`.

Ver `docs/integracion.md`, secciones 2 y 5.
