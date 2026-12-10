# Datos abiertos reales de Barranquilla

AlertMe corre con datos de muestra sintéticos. Estas capas reales se suman como **referencia** en el mapa: no entran al
cálculo de riesgo ni reemplazan la muestra. Revisado el 10 de diciembre de 2026.

## Ya integrado

| Capa | Fuente | Contenido | Licencia |
|---|---|---|---|
| Arroyos (`web/public/abiertos/arroyos-barranquilla.geojson`) | Portal ArcGIS de la Alcaldía Distrital, servicio público [`Arroyos`](https://services3.arcgis.com/oGYAc07w6wsvgUYr/arcgis/rest/services/Arroyos/FeatureServer) | 264 tramos, unos 310 km, con nombre, código, estado (canalizado, sin canalizar, en ejecución), sección y cuenca | El servicio es público pero no declara licencia. La política de datos abiertos del Distrito fija CC BY 4.0; conviene confirmarlo con la Alcaldía antes de un uso en producción |
| Barrios (`web/public/abiertos/barrios-barranquilla.geojson`) | Mismo portal, [`Mapa Capas POT`](https://services3.arcgis.com/oGYAc07w6wsvgUYr/arcgis/rest/services/Mapa_Capas_POT_WFL1/FeatureServer), capa Barrios. También publicado en datos.gov.co como [Barrios de Barranquilla según POT](https://www.datos.gov.co/d/qui6-qeux) | 189 barrios con localidad y área | CC BY-SA 4.0 (datos.gov.co) |

Los arroyos se ven con el botón de ondas del mapa; al hacer clic en un tramo sale su nombre, estado y cuenca.
Los barrios quedan descargados, todavía sin capa en el mapa.

Para actualizar ambos archivos: `node scripts/datos-barranquilla.mjs`.

## Encontrado y útil, sin integrar

| Fuente | Qué tiene | Licencia | Para qué serviría |
|---|---|---|---|
| [Mapa Capas POT](https://services3.arcgis.com/oGYAc07w6wsvgUYr/arcgis/rest/services/Mapa_Capas_POT_WFL1/FeatureServer) (Alcaldía) | Perímetro urbano, límite distrital, suelo de protección, zonas de protección de las cuencas Magdalena y Mallorquín (POMCA 2007), ciénagas | Sin licencia declarada | Contexto de amenaza y suelo protegido |
| [Medio Ambiente](https://services3.arcgis.com/oGYAc07w6wsvgUYr/arcgis/rest/services/Medio_Ambiente_WFL1/FeatureServer) (Alcaldía) | Otra capa de arroyos (419 tramos, con barrio y localidad) y cobertura de árboles | Sin licencia declarada | Cruzar arroyos con barrios |
| datos.gov.co, Alcaldía de Barranquilla | [Manzanas](https://www.datos.gov.co/d/u7tz-b2pk), [uso de suelos](https://www.datos.gov.co/d/mxne-hzdq), [edificabilidad](https://www.datos.gov.co/d/pecm-nrmt), [vías](https://www.datos.gov.co/d/56v4-pqkp), [planes comunitarios de gestión del riesgo](https://www.datos.gov.co/d/9hmq-wa9y) | CC BY-SA 4.0 | Manzanas y uso de suelo para afinar la exposición; planes comunitarios para el panel de Ciudadanía |
| [panchicore/barranquilla_geojson](https://github.com/panchicore/barranquilla_geojson) (GitHub) | Sectores y manzanas de la Secretaría de Salud en GeoJSON | MIT el repositorio; el dato es de la Alcaldía | Alternativa lista para usar de manzanas |
| [juanochoa-bot/proyecto-inundaciones-barranquilla](https://github.com/juanochoa-bot/proyecto-inundaciones-barranquilla) (GitHub) | CSV de lluvia georreferenciada y un modelo de riesgo de inundación | Sin licencia | Solo consulta: sin licencia no se puede reutilizar |

## No encontrado

- Sensores de lluvia o de nivel de arroyos en tiempo real con acceso abierto.
- Estratos por manzana o predio como capa descargable.
