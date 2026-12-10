# Datos abiertos reales de Barranquilla

AlertMe corre con datos de muestra sintéticos, y la simulación sigue usando solo esa muestra. Estas capas reales se suman
como **referencia** en el mapa: no entran al cálculo de riesgo ni reemplazan la muestra. Revisado el 10 de diciembre de 2026.

Se encienden desde el botón de capas del mapa (abajo a la derecha, encima del zoom), en la web, la página pública y la app
de escritorio. Al hacer clic en un elemento sale su ficha. Cada archivo se descarga solo cuando se enciende su capa.

Para actualizar todos los archivos: `node scripts/datos-barranquilla.mjs`.

## Capas integradas

Los archivos quedan en `web/public/abiertos/`.

| Capa | Fuente | Contenido | Licencia |
|---|---|---|---|
| Arroyos | Portal ArcGIS de la Alcaldía Distrital, servicio público [`Arroyos`](https://services3.arcgis.com/oGYAc07w6wsvgUYr/arcgis/rest/services/Arroyos/FeatureServer) | 264 tramos, unos 310 km, con nombre, código, estado (canalizado, en obra, sin canalizar), sección y cuenca | Servicio público sin licencia declarada (ver nota) |
| Barrios | Mismo portal, [`Mapa Capas POT`](https://services3.arcgis.com/oGYAc07w6wsvgUYr/arcgis/rest/services/Mapa_Capas_POT_WFL1/FeatureServer), capa Barrios. También en datos.gov.co: [Barrios de Barranquilla según POT](https://www.datos.gov.co/d/qui6-qeux) | 189 barrios con localidad y área | CC BY-SA 4.0 (datos.gov.co) |
| Planes comunitarios de gestión del riesgo | datos.gov.co: [Planes comunitarios de gestión del riesgo Barranquilla](https://www.datos.gov.co/d/9hmq-wa9y) | 21 planes (barrios y colegios) con fenómenos, puntos de encuentro, rutas de evacuación y acciones. 12 quedan enlazados a su barrio y salen en la ficha; todos están en `planes-comunitarios-barranquilla.json` | CC BY-SA 4.0 |
| Sectores | Secretaría de Salud de Barranquilla, tomado de [panchicore/barranquilla_geojson](https://github.com/panchicore/barranquilla_geojson) | 1.202 sectores dentro de los barrios. Solo se copian barrio, localidad y sector: el archivo original trae conteos de salud por sector, que se descartan | MIT el repositorio; el dato es de la Alcaldía |
| Suelo de protección y cuencas | `Mapa Capas POT`, capas de suelo de protección y POMCA Mallorquín 2007 | 37 áreas de suelo de protección y 22 zonas de manejo de la cuenca Mallorquín | Sin licencia declarada (ver nota) |
| Ciénagas y cuerpos de agua | `Mapa Capas POT`, recortado al entorno de la ciudad | 32 cuerpos de agua | Sin licencia declarada (ver nota) |
| Perímetro urbano | `Mapa Capas POT` | Suelo urbano, de expansión y rural | Sin licencia declarada (ver nota) |

**Nota de licencia.** Las capas del portal ArcGIS de la Alcaldía son públicas pero el servicio no declara licencia. El plan
de apertura de datos del Distrito fija CC BY 4.0 para sus datos abiertos. Para la demo se usan con atribución; antes de un
uso en producción conviene confirmarlo por escrito con la Alcaldía.

## Encontrado y útil, sin integrar

| Fuente | Qué tiene | Licencia | Para qué serviría |
|---|---|---|---|
| datos.gov.co, Alcaldía: [manzanas](https://www.datos.gov.co/d/u7tz-b2pk), [uso de suelos](https://www.datos.gov.co/d/mxne-hzdq), [edificabilidad](https://www.datos.gov.co/d/pecm-nrmt), [vías](https://www.datos.gov.co/d/56v4-pqkp) | Mapas por manzana y por vía | CC BY-SA 4.0 | Exposición por manzana. La exportación geográfica del portal sale vacía, así que hay que pedir el archivo o bajarlo a mano |
| [Medio Ambiente](https://services3.arcgis.com/oGYAc07w6wsvgUYr/arcgis/rest/services/Medio_Ambiente_WFL1/FeatureServer) (Alcaldía) | Otra capa de arroyos (419 tramos, con barrio y localidad) y cobertura de árboles | Sin licencia declarada | Cruzar arroyos con barrios |
| DANE, Marco Geoestadístico Nacional y Censo 2018 | Manzanas censales con población y viviendas | Abierta, con atribución al DANE | Población expuesta por manzana |
| [juanochoa-bot/proyecto-inundaciones-barranquilla](https://github.com/juanochoa-bot/proyecto-inundaciones-barranquilla) (GitHub) | CSV de lluvia georreferenciada y un modelo de riesgo de inundación | Sin licencia | Solo consulta: sin licencia no se puede reutilizar |

## Direcciones y ubicaciones (largo plazo)

Hoy la búsqueda de direcciones usa la lista de calles y carreras de OpenStreetMap (`scripts/calles-osm.mjs`). Con estas capas
ya se puede saber en qué barrio, sector y localidad cae un punto. Lo que falta para ubicar una dirección exacta es la
nomenclatura predial (placas) del Distrito o del catastro, que no está publicada como dato abierto.

## No encontrado

- Sensores de lluvia o de nivel de arroyos en tiempo real con acceso abierto.
- Estratos por manzana o predio como capa descargable.
- Nomenclatura de direcciones (placas) como dato abierto.

## Contraste con la muestra

Las capas de barrios, sectores, perímetro, ciénagas y arroyos también se usan para contrastar la muestra del reto con la
geografía real en cada carga (solo marca, no cambia el modelo). Resultados y reglas en `docs/contraste-muestra.md`.
