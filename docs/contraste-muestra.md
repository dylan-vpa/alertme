# Contraste de la muestra con la geografía real de Barranquilla

Revisado el 10 de diciembre de 2026 con la muestra del reto (`data/sample/`, idéntica al zip
`sample_datos_reto_prevencion.zip` que entregó el reto).

La muestra dice de sí misma que es **100 % sintética**: barrios, localidades, direcciones, zonas de amenaza, inmuebles,
hogares y eventos son inventados. Lo único "real" son las coordenadas, que caen en Barranquilla y alrededores. Para
saber cuánto de eso corresponde a un lugar de verdad, cada carga cruza la muestra con las capas reales que ya están en el
repositorio (ver `docs/datos-abiertos-barranquilla.md`):

| Capa | Archivo |
|---|---|
| Barrios del POT (189) | `web/public/abiertos/barrios-barranquilla.geojson` |
| Sectores (1.202, panchicore/barranquilla_geojson) | `web/public/abiertos/sectores-barranquilla.geojson` |
| Perímetro urbano, de expansión y rural | `web/public/abiertos/perimetro-barranquilla.geojson` |
| Ciénagas y cuerpos de agua | `web/public/abiertos/cienagas-barranquilla.geojson` |
| Arroyos (264 tramos) | `web/public/abiertos/arroyos-barranquilla.geojson` |
| Calles y carreras de OpenStreetMap | `data/calles/barranquilla.json.gz` |
| Límites municipales del Atlántico (DANE, MGN 2025, vía [ytolosa/mapas-colombia](https://github.com/ytolosa/mapas-colombia)) | `web/public/abiertos/municipios-atlantico.geojson` (se regenera con `node scripts/municipios-dane.mjs`) |

Las rutas se declaran en `territorios/barranquilla.json` → `capas_contraste`. Otro municipio que no las declare
simplemente no tiene contraste.

## Cómo funciona

`server/datos/contraste.js` corre después de la validación (`server/datos/index.js`) y deja el resultado en
`calidad.contraste_real` (`GET /api/calidad` y la vista **Calidad de datos → Contra la geografía real**).

- **Solo marca.** No corrige, no excluye, no entra al registro de calidad y no cambia el modelo, el plan ni la
  confiabilidad. La muestra original no se toca (lo verifica `test/contraste.test.js`).
- Reglas por punto (inmuebles, eventos y estaciones):
  - `en_cuerpo_de_agua`: el punto cae dentro de una ciénaga.
  - `fuera_del_distrito`: el punto cae fuera del límite municipal de Barranquilla según el DANE (y no en el agua); el
    detalle dice en qué municipio cae. Sin la capa del DANE se usa el perímetro del POT.
  - `fuera_del_perimetro_pot`: dentro del límite del DANE, pero fuera del perímetro del POT (urbano, expansión y rural).
    Es un borde entre las dos capas, no un error grave.
  - `direccion_no_cuadra` (inmuebles): la calle o la carrera de `direccion_aprox` pasa a más de 500 m del punto.
  - `localidad_no_cuadra` (inmuebles): la localidad escrita no es la localidad real del barrio donde cae el punto.
- Por zona: barrios reales donde caen sus puntos, y para inundación la distancia mediana al arroyo real frente a la
  mediana de `distancia_cauce_m`.
- El rol público recibe solo las cifras agregadas (sin `casos`, que traen ids).

## Lo que está bien

- **Coordenadas en Barranquilla.** 717 de 910 inmuebles caen dentro de un barrio real del POT y 654 dentro de un sector.
  Las zonas del centro y del sur (ZI-01 a ZI-04, ZD-01, ZD-02, ZD-04) caen completas en la ciudad, en barrios que de
  verdad se inundan o tienen ladera: Rebolo, La Luz y San Roque (ZI-01), Centro y Barrio Abajo (ZI-02), Chiquinquirá
  (ZI-03), La Sierrita, Las Américas y Kennedy (ZI-04), Por Fin (ZD-01), El Bosque y Evaristo Sourdis (ZD-02), Las
  Malvinas (ZD-05), Santo Domingo de Guzmán (ZD-04).
- **Coherencia interna.** `distancia_cauce_m` coincide al metro con la distancia a los cauces de `zonas_amenaza.geojson`.
  Las personas de cada inmueble cuadran con la suma de sus hogares; ninguna vivienda informal tiene código predial;
  `tiene_muro_contencion` solo aparece en deslizamiento y `distancia_cauce_m` solo en inundación.
- **Los errores que anuncia el README de la muestra** están y la validación los trata (abajo).

## Lo que está mal y por qué

| Hallazgo | Cuántos | Por qué |
|---|---|---|
| Barrio escrito ≠ barrio real | 910 de 910 | Los barrios son inventados ("Loma Verde", "Villa Linda"…). Ninguno coincide con el barrio real del punto. |
| Dirección que no corresponde al punto | 892 de 901 (98 %) | Las direcciones son ficticias: la calle o la carrera de la dirección pasa, en mediana por zona, a entre 1,5 y 7 km del punto. |
| Localidad distinta de la real | 531 de 910 | "Localidad Norte", "Centro" u "Occidente" no existen como tales; ZD-04, ZI-04 y parte de ZI-05 están en Metropolitana y la muestra dice Suroccidente; ZI-07 está en Riomar. |
| Puntos dentro de la Ciénaga de Mallorquín | 59 inmuebles (33 de ZF-02, 26 de ZI-06), 7 eventos, la estación EST-04 | La zona del "humedal norte" y la de Puerto Nuevo se dibujaron sobre el agua. |
| Puntos fuera del Distrito | 53 inmuebles: los 50 de ZF-01 en **Galapa** y 3 de ZI-06 en **Puerto Colombia**; 14 eventos en Galapa | La zona ZF-01 "Villa Linda" se dibujó completa en Galapa, al suroccidente. |
| Dentro de Barranquilla (DANE) pero fuera del perímetro del POT | 82 inmuebles (32 de ZD-03, 30 de ZI-05, 10 de ZD-05, 6 de ZI-07, 4 de ZI-06) y 9 eventos | Están en el borde suroccidental y norte, donde las dos capas oficiales no coinciden. Son del Distrito. |
| Cauces inventados | ZI-06 y ZI-07 | Con arroyos reales, la mediana a un arroyo es 1,4 km (ZI-06) y 580 m (ZI-07), aunque el dato dice ~60–80 m: allí la amenaza real es la ciénaga y el río, no un arroyo. En ZI-04 sí coincide (73 m frente a 82 m). |

## Fuentes y licencias de las capas

Las de la tabla de arriba están descritas en `docs/datos-abiertos-barranquilla.md`. Los municipios son del Marco
Geoestadístico Nacional 2025 del DANE, simplificados por ytolosa/mapas-colombia y publicados con licencia **CC BY 4.0**
(el código de ese repositorio es MIT). La atribución, que va en el archivo y en la vista de calidad, es:

> Cartografía: Marco Geoestadístico Nacional 2025, DANE (Fuente: Departamento Administrativo Nacional de Estadística:
> www.dane.gov.co). Simplificación: https://github.com/ytolosa/mapas-colombia, CC BY 4.0.

## Cómo trata hoy la app cada error de la muestra

La validación (`server/datos/validacion.js` y `limpieza.js`) ya cubría lo que la muestra anuncia como "errores
intencionales" y algunos más. Nada se borra en silencio: todo queda en el registro de calidad.

| Error | Cuántos | Qué hace la app |
|---|---|---|
| Filas duplicadas en `inmuebles.csv` | 5 | **Excluye** la copia y conserva la primera |
| Latitud y longitud invertidas | 3 (INM-00067, INM-00142, INM-00259) | **Corrige** (intercambia) |
| Barrios en MAYÚSCULAS | 6 | **Corrige** al nombre del catálogo de la zona |
| `estado_estructural` vacío | 22 | **Imputa** para el cálculo (nunca "Bueno"), marca para visita; la salida conserva el vacío |
| `material_predominante` vacío | 15 | **Imputa** la moda de la zona y la ocupación, marca para visita |
| Construcciones de 2026 | 41 | **Marca** (prioriza visita y control de ocupación) |
| Visita técnica anterior a la construcción | 27 | **Corrige**: se trata como sin visita vigente |
| Fecha futura (evento del 2026-12-13) | 1 | **Excluye** el evento (fecha de corte = hoy) |
| Punto fuera de su zona o en otra zona | 10 | **Marca** |
| Nivel de amenaza menor que el de su polígono | 3 | **Corrige** al nivel del polígono (criterio de prevención) |
| Barrio, dirección, ciénaga, fuera del Distrito | ver arriba | **Marca** en `contraste_real` (nuevo); no cambia el modelo |

Nota sobre la fecha de la demo: la demo corre en la fecha exacta 2026-09-20 13:00, pero la fecha de corte de la
validación es "hoy". Hay 10 inmuebles con visita o evento posterior al 20 de septiembre y 2 eventos posteriores
(EVT-0124, EVT-0133). Si se quiere que la demo no "vea el futuro", basta poner `validacion.fecha_corte` en
`territorios/barranquilla.json`; no se cambió porque altera las cifras del modelo.
