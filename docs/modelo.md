# Modelo de riesgo, plan por zona y tratamiento de datos

**AlertMe** · módulo `server/datos/` · versión del modelo 1.2.0

Todas las cifras de este documento las produce el código. Para regenerarlas:

```bash
node scripts/modelo.js               # limpia, calcula, exporta data/derivados/ y muestra el resumen
node scripts/verificar-contrato.js   # comprueba la forma del contrato y que no haya NaN
node scripts/generar-mocks.js        # actualiza web/src/mocks/*.json con los datos reales
```

Entregables en `data/derivados/` (ignorado por git, se regenera):

- `resultados_riesgo.csv`: `id_inmueble, puntaje, nivel, posicion` (entregable obligatorio).
- `resultados_riesgo_detalle.csv`: componentes, tres factores principales, medida, puntaje después y alertas.
- `plan_por_zona.csv`: plan por zona con orden, medidas, costos y regla.
- `indicadores.json`.

Código: `limpieza.js` (errores de datos), `modelo.js` (puntaje y explicación), `plan.js` (medidas, efecto, costeo y plan), `index.js` (`cargarTodo()`).

---

## 1. Tratamiento de errores de datos

Cada corrección queda en dos sitios: en el inmueble (`alertas_calidad`) y en el informe de calidad (`indicadores.calidad_datos`). **No se inventan datos:** los campos vacíos se entregan como `null`. El valor imputado solo se usa para calcular el riesgo y queda escrito en la alerta y en la explicación (etiqueta "(imputado)").

| Regla | README | Encontrado | Tratamiento |
|---|---|---|---|
| Filas duplicadas | 5 | **5** (filas idénticas: INM-00033, 00122, 00210, 00307, 00739) | Se conserva una sola fila: 915 filas → **910 inmuebles** |
| Latitud y longitud invertidas | 3 | **3** (INM-00067, 00142, 00259) | Si el punto cae fuera de la caja del municipio y con lat/lon intercambiadas cae dentro, se intercambian (regla genérica, sirve en cualquier municipio) |
| Barrios en MAYÚSCULAS | 6 | **6** | Se compara sin tildes, mayúsculas ni espacios contra los barrios de las zonas (`zonas_amenaza.geojson`) ("LA ESPERANZA" → "La Esperanza"); sin esa lista, la escritura correcta más frecuente |
| `material_predominante` vacío | 15 | **15** | Para el cálculo se usa el material más común entre las viviendas del **mismo tipo de ocupación en la misma zona**. Es conservador: una vivienda informal vacía toma el material típico informal del vecindario (precario), no el promedio de la ciudad. Queda la alerta "confirmar en visita" |
| `estado_estructural` vacío | 22 | **22** | Moda del estado entre viviendas del mismo material, **sin bajar nunca de "Regular"**: no suponemos que una vivienda sin dato está en buen estado |
| Construcciones de 2026 en zona de amenaza | 41 | **41** (todas informales; **30 sin visita técnica**; 21 en amenaza alta) | Alerta "construcción nueva … SIN visita técnica" y medida **vigilar** (visita y control de ocupación), salvo las 10 que cumplen una regla de reubicación |
| *Adicional:* ubicación fuera del polígono de su zona | — | **2** (INM-00065, INM-00860) | Alerta "revisar georreferenciación"; no cambia el cálculo |
| *Adicional:* inmuebles sin ninguna visita técnica | — | **290** | Se suma una visita técnica al costo de mitigar o reubicar |
| *Adicional:* inmuebles sin hogares | — | **23** (uso comercial, 0 residentes) | Vulnerabilidad social 0 y exposición de 0,60 por los bienes (el piso de la exposición; ver 2.2) |

`hogares.csv` no tiene duplicados (1.220 filas, 1.220 `id_hogar`) y la suma de personas por inmueble coincide con `num_personas` en todos los casos.

---

## 1b. Validación en cada carga (`server/datos/validacion.js`)

La validación corre sola cada vez que se cargan los datos, en todas las tablas. Cada hallazgo queda en un registro con la regla, la tabla, el id del registro, el campo, el valor original, el valor corregido, la acción (corregido, imputado, excluido o marcado) y el motivo. Nada se borra en silencio. El modelo, el plan y los indicadores corren solo sobre los datos validados. Se consulta en `GET /api/calidad`.

Las reglas van en `territorios/<id>.json` → `validacion` (caja del municipio, rangos y catálogos), así aplican igual en cualquier municipio.

Orden: duplicados → espacios en ids → catálogos → sí/no → números y rangos → fechas → campos clave vacíos → coordenadas → ids huérfanos. Si un valor inválido está en un **campo clave**, el registro se excluye (una sola anotación); si no, el campo queda vacío y el modelo lo trata como «sin dato».

| Regla | Qué revisa | Hallazgos en el sample | Acción |
|---|---|---|---|
| Duplicados | Mismo id en inmuebles, hogares, eventos, estaciones, lecturas de lluvia o costos | 5 inmuebles | Excluidos (se conserva la primera fila). Mismo id con datos distintos: `llave_repetida` |
| Coordenadas | Invertidas, en otro sistema (Web Mercator EPSG:3857, se convierte) o fuera de la caja del municipio | 3 invertidas | Corregidas. Fuera del municipio o en un sistema no reconocido: inmueble excluido, evento o estación marcados |
| Categorías mal escritas | Tildes, mayúsculas y espacios en todas las categorías (amenaza, nivel, uso, ocupación, material, estado, barrio, localidad, Sisbén, tenencia, canal, tipo de evento, sí/no) | 6 barrios | Corregidas al catálogo. Fuera del catálogo: campo vacío y marcado (o excluido si es campo clave) |
| Campos clave vacíos | `id_zona`, `tipo_amenaza`, `nivel_amenaza`, coordenadas, `id_inmueble` de un hogar, fecha de un evento… | 0 | Excluido |
| Vacíos en material y estado | Campos que el modelo necesita | 15 + 22 | Imputados (conservador) y marcados para visita |
| Valores imposibles | Rangos por campo (pendiente 0–100 %, estrato 1–6, año 1900–hoy, personas ≥ 0, lluvia 0–300 mm/h…); coma decimal | 0 | Campo vacío (o excluido si es clave); `12,5` → `12.5` |
| Ids huérfanos | Inmueble → zona, hogar → inmueble (también si el inmueble fue excluido), evento → zona, lluvia → estación, estación → zonas cubiertas | 0 | Excluidos; en la estación se quitan los ids malos |
| Coherencia con la zona | `tipo_amenaza` y `localidad` del inmueble frente a los de su zona | 0 | Se usa el de la zona |
| Personas ≠ hogares | Personas, hogares y vulnerables del inmueble frente a la suma de `hogares.csv` | 0 | Se usa la suma de los hogares |
| **Visita anterior a la construcción** | La fecha de la visita es de un año anterior al de la construcción | **27** | La visita no evaluó la casa actual: se trata como sin visita vigente |
| **Nivel de amenaza distinto al polígono** | El campo no coincide con el polígono de su zona | **5** | 3 decían «media» y están en el polígono alto: se usa alta (criterio de prevención; `nivel_vs_poligono: "marcar"` solo avisa). 2 decían «alta» y caen en el medio: se conserva alta y se marcan |
| Fuera de su zona | El punto no cae en ningún polígono de su zona | 2 | Marcados |
| **Dentro de otra zona** | El punto cae en el polígono de otra zona | **6** | Marcados (posible amenaza múltiple) |
| **Fechas inválidas o futuras** | Fechas que no existen o posteriores a la fecha de corte (hoy, o `fecha_corte`); `dd/mm/aaaa` se pasa a ISO | **1 evento** (EVT-0133, 2026-12-13) | Excluido (la fecha es campo clave del evento) |
| Grupos superpuestos | Más personas vulnerables que residentes | 1 inmueble y 8 hogares | Observación: una persona puede ser adulto mayor y tener discapacidad |
| Construcciones de 2026 | Ocupación reciente en zona de amenaza | 41 (39 sin visita vigente) | Observación para la visita |

En total hay 142 hallazgos: 92 errores y 50 observaciones; 39 corregidos, 37 imputados, 6 excluidos y 60 marcados. Cada zona recibe un **porcentaje de confiabilidad**: inmuebles sin hallazgos que afecten el dato (imputaciones, ubicación dudosa, valores fuera de rango) sobre inmuebles válidos más excluidos. Global: 94,5 % (50 inmuebles con hallazgos); la más baja es ZI-06, con 86,7 %. Las correcciones exactas (coordenadas invertidas, barrios) no bajan la confiabilidad.

El chat responde «¿qué errores tenía la data?» (intención `calidad`, `docs/chat.md`) con estas mismas cifras.

**Cómo cambian las cifras con la validación** (se recalcula en cada carga: `GET /api/calidad` → `impacto`, el mismo modelo con y sin las reglas):

| | Sin validar | Validado |
|---|---|---|
| Inmuebles / personas | 915 filas / 4.577 | 910 / 4.560 (5 duplicados fuera) |
| Críticos (meta) | 110 → 5 | 110 → 5 (sin cambio) |
| Altos y críticos hoy | 347 | 348 (3 inmuebles suben a amenaza alta por su polígono) |
| Altos y críticos después del plan | 37 | 36 |
| Personas que bajan al menos un nivel | 1.793 | 1.791 |
| Vigilar / mitigar / comunicar | 159 / 221 / 439 | 161 / 222 / 436 |
| Costo del plan | $34.626 M | $34.705 M (más visitas técnicas: 9 construcciones de 2026 quedaron sin visita vigente) |

## 2. Modelo de riesgo

### 2.1 Fórmula

La Ley 1523 de 2012 (art. 4) define el riesgo como los daños o pérdidas que pueden ocurrir por la **amenaza** sobre elementos **expuestos** y **vulnerables**. Lo llevamos a una fórmula multiplicativa:

```
R = Amenaza × (0,6 · VulnFísica + 0,4 · VulnSocial) × Exposición      (forma de la Ley 1523; cada factor entre 0 y 1)
puntaje = 100 · A^0,35 · V^0,45 · E^0,20                               (V = 0,6 · VulnFísica + 0,4 · VulnSocial)
```

- **Por qué se multiplica:** sin amenaza, sin vulnerabilidad o sin personas expuestas no hay riesgo. Por eso una familia reubicada (exposición 0) sale del riesgo.
- **Por qué una media geométrica ponderada:** es la misma estructura multiplicativa de R, pero cada factor entra con su peso y el puntaje queda en la escala de los componentes (75 ≈ "factores alrededor de 0,75"). Sin ella, el producto de tres números menores que 1 aplasta todo hacia abajo y un "45" sería crítico.
- **Por qué 35 / 45 / 20 % (amenaza / vulnerabilidad / exposición):** el reto evalúa el **impacto en poblaciones vulnerables (25 % de la calificación)**. Por eso la vulnerabilidad física y social juntas reciben el mayor peso (45 %). La amenaza sigue un peso alto (35 %) porque es la condición del sitio. La exposición (20 %) solo ajusta según el número de personas. En la versión 1.0, con pesos iguales, la exposición dominaba: en INM-00352, las 15 personas aportaban 33 de 92 puntos. Ahora aportan 20 de 90.
- **Por qué 0,6 / 0,4 dentro de la vulnerabilidad:** la vulnerabilidad física decide si la vivienda resiste el evento (colapso, arrastre). La social decide cuánto le cuesta a la familia protegerse y recuperarse. Pesa más la física porque es la que causa víctimas en el momento del evento.
- **Marco equivalente:** [CLIMADA](https://github.com/CLIMADA-project/climada_python) (ETH Zúrich, licencia GPL-3.0) usa la misma estructura: riesgo = amenaza × exposición × vulnerabilidad, y evalúa medidas de adaptación con su costo y su beneficio (riesgo evitado). Nuestro plan sigue esa lógica: cada medida tiene costo (`costo_medida_cop`) y beneficio (`puntaje_post`, críticos que bajan). No usamos su código; lo citamos como referencia metodológica.

### 2.2 Variables y pesos

**Amenaza (0–1)**

| Variable | Peso | Valor |
|---|---|---|
| `nivel_amenaza` del sitio | 0,50 | alta 1 · media 0,6 · baja 0,25 |
| Factor específico según el tipo | 0,30 | Inundación: `1 − distancia_cauce_m/250` (0 m → 1; ≥ 250 m → 0). Deslizamiento: `(pendiente − 5)/40` (≤ 5 % → 0; ≥ 45 % → 1). Incendio: `1 − distancia_vegetacion_m/200` |
| Emergencias históricas de la zona (`eventos_historicos.csv`) | 0,20 | eventos de la zona ÷ eventos de la zona con más (15, ZI-05) |

El nivel del sitio pesa la mitad porque ya resume el estudio de amenaza. El factor específico distingue dentro de la misma franja (no es lo mismo estar a 5 m que a 140 m del cauce). Los eventos históricos confirman que la amenaza se materializa.

**Vulnerabilidad física (0–1).** Los pesos se renormalizan cuando una variable no aplica: el muro solo cuenta en laderas y el alcantarillado no cuenta en incendio.

| Variable | Peso | Valor |
|---|---|---|
| `material_predominante` | 0,25 | Materiales recuperados 1 · Madera 0,85 · Bahareque 0,7 · Mixto 0,5 · Bloque/concreto 0,2 |
| `estado_estructural` | 0,25 | Malo 1 · Regular 0,55 · Bueno 0,1 |
| `tipo_ocupacion` informal | 0,15 | Informal 1 · Formal 0 (sin licencia ni diseño estructural) |
| Emergencias previas en el inmueble (`eventos_previos`) | 0,15 | mín(eventos/4, 1) |
| Sin alcantarillado (no aplica a incendio) | 0,10 | sin conexión 1 · con conexión 0 (agua que satura el suelo o se empoza) |
| Sin muro de contención (solo deslizamiento) | 0,10 | sin muro 1 · con muro 0 |

**Vulnerabilidad social (0–1)**, agregada desde `hogares.csv` por `id_inmueble` y ponderada por personas:

| Variable | Peso | Valor |
|---|---|---|
| Menores de 5, adultos mayores y personas con discapacidad | 0,40 | mín(total/3, 1): necesitan ayuda para evacuar |
| `grupo_sisben` | 0,35 | A 1 · B 0,7 · C 0,4 · D 0,15 · Sin encuesta 0,6 (sin información, se asume intermedio-alto) |
| `tenencia` | 0,25 | Posesión sin título 1 · Arriendo 0,6 · Familiar/cedida 0,6 · Propia 0,2 (menos capacidad de invertir y de acceder a subsidios) |

**Exposición (0–1):** `0,6 + 0,4 · √(mín(personas, 9)/9)`, con **piso alto**. Que el inmueble esté ocupado dentro de la zona ya es exposición (bienes y uso, también en los 23 locales sin residentes), y el número de personas solo la ajusta entre 0,6 y 1. Así no puede dominar el puntaje. Reubicar deja la exposición en 0.

**Datos faltantes (cómo los trata el código, `server/datos/modelo.js`).** No todos empujan el riesgo en la misma dirección, y conviene saberlo al leer una ficha:

| Dato faltante | Valor que toma | Efecto |
|---|---|---|
| Distancia al cauce, pendiente o distancia a la vegetación | 0,5 en el factor específico de amenaza | Intermedio |
| Muro de contención o alcantarillado | Se toma como **ausente** (1 en la variable) | Sube el riesgo (conservador) |
| Material o estado estructural | Imputados en la limpieza (sección 1b), con alerta «confirmar en visita» | Conservador |
| Hogares de un inmueble con residentes | Sisbén y tenencia aportan 0, con el hallazgo `sin_hogares` | Baja la vulnerabilidad social: revisar en visita |
| Residentes (0 personas, p. ej. locales) | Exposición 0,60 (el piso) | Los bienes siguen expuestos |
| Grupo Sisbén o tenencia con un valor desconocido | 0,6 | Intermedio-alto |

### 2.3 Niveles y por qué esos cortes

Se clasifica con el puntaje redondeado a 1 decimal, el mismo que ve el usuario (49,95 se muestra 50,0 y queda en medio). Decisión de diciembre de 2026: clasificar sin redondear no cambia 110 → 5, 91 ni el costo, pero mostraría «50,0» con nivel bajo.

| Nivel | Puntaje | Qué significa | Inmuebles | Personas |
|---|---|---|---|---|
| **Crítico** | ≥ 75 | Los factores altos a la vez (media ponderada ≥ 0,75) | **110 (12,1 %)** | 705 |
| **Alto** | 65 – 75 | Dos factores altos y uno intermedio | **238 (26,2 %)** | 1.248 |
| **Medio** | 50 – 65 | Factores intermedios | **379 (41,6 %)** | 1.888 |
| **Bajo** | < 50 | Al menos un factor bajo (lejos de la amenaza, vivienda sólida) | **183 (20,1 %)** | 719 |

Los cortes son redondos y se interpretan en la escala de los componentes. Los recalibramos tras cambiar los pesos y se mantienen: los críticos quedan en el **12 % del total**, dentro de la meta del 10–12 %. Que todos los inmuebles estén en zona de amenaza explica que haya pocos en "bajo". No hay inmuebles en amenaza baja que sean críticos: 98 críticos están en amenaza alta y 12 en media. Hay 15 inmuebles en amenaza alta que quedan en "bajo" (vivienda sólida, lejos del cauce). Eso muestra que el modelo no se limita a copiar `nivel_amenaza`.

Por tipo de amenaza, los críticos son 68 de inundación, 39 de deslizamiento y 3 de incendio.

### 2.4 Explicación por inmueble (`contribuciones`)

El puntaje se reparte entre Amenaza, Vulnerabilidad y Exposición **en proporción a peso × valor de cada factor** (35 / 45 / 20 %). Dentro de cada factor se reparte según el aporte (peso × valor) de cada variable. Así **la suma de los aportes es igual al puntaje** (± 1 punto por redondeo y por omitir aportes menores de 0,05). Ejemplo real, INM-00352 (90,1 puntos, posición 2; amenaza 0,93, vuln. física 0,76, vuln. social 0,95, exposición 1):

> Personas que viven en el inmueble (15) +19,9 · Amenaza alta del sitio +17,5 · Cercanía al cauce (55 m) +8,2 · Estado estructural malo +7,5 · Menores de 5, adultos mayores y personas con discapacidad (3 menores, 1 adulto mayor) +7,2 · Emergencias históricas en la zona (15 eventos) +7,0 · Pobreza del hogar (Sisbén B, A) +5,8 · Material: bahareque +5,2 · Ocupación informal +4,5 · Tenencia insegura +4,0 · Emergencias previas (3) +3,4

En la versión 1.0 este mismo inmueble tenía 92,1 puntos y la exposición aportaba 33,2 (36 %). Ahora aporta 19,9 (22 %), y la vulnerabilidad física y social suma 37,6 puntos (42 %).

`componentes` entrega los cuatro factores en la escala 0–1 (amenaza, vuln_fisica, vuln_social, exposicion). La posición (`posicion`) ordena por puntaje. Los empates se resuelven así: primero el inmueble con más personas vulnerables y después el que tiene más personas.

---

## 3. Medida por inmueble

Las reglas se aplican en orden y gana la primera que se cumple. **La medida depende del tipo de amenaza.** Cada inmueble trae `medida`, `regla_medida` y `motivo_medida` en lenguaje sencillo.

| Regla | Medida | Condición | Por qué | Inmuebles |
|---|---|---|---|---|
| **R1** | **reubicar** | Crítico **y** amenaza alta **y** riesgo no mitigable en el sitio: (a) vivienda informal en mal estado **y** de material precario (madera, bahareque, materiales recuperados), o (b) ladera con pendiente ≥ 30 % sin muro, o (c) ocupación informal a ≤ 30 m del cauce (ronda hídrica, Decreto 2811 de 1974, art. 83) | Mejorar una vivienda precaria o levantar un muro en una ladera muy empinada no baja el riesgo lo suficiente, y la ronda hídrica no se puede ocupar | **62**: 18 por ladera sin muro, 10 por ronda, 13 por vivienda precaria y 21 que cumplen dos condiciones |
| **R1M** | **reubicar** | Crítico al que mitigar (obra + mejoramiento) lo deja todavía en riesgo alto o crítico | **Aproximación de la prueba de mitigabilidad** (inspirada en SGC 2016 §6.3 y el Decreto 1807 de 2014, art. 18): si con la obra y el mejoramiento simulados el puntaje sigue en alto o crítico, se propone reubicar. **No es la prueba oficial completa**: el art. 18 exige evaluar la viabilidad técnica, financiera y urbanística de las alternativas, y aquí solo decide el puntaje simulado de una intervención. Se aplica solo a críticos asignados a mitigar; los 8 altos que siguen altos después de mitigar conservan «mitigar». La reubicación debe confirmarla el estudio detallado | **20** (casi todos por inundación) |
| **R1L** | **reubicar** | *Deslizamiento:* crítico con ocupación informal o sin muro en pendiente ≥ 30 %, en cualquier franja | En una ladera ocupada informalmente, un muro por vivienda no estabiliza el terreno | **9** |
| **R2** | **vigilar** | Construcción nueva de 2026 que no cumple R1 ni R1L | No se invierte en obra sobre una ocupación reciente en zona de amenaza: primero visita técnica y control urbano (Ley 1523, arts. 40 y 41: la gestión del riesgo entra en el ordenamiento territorial y en el control de la ocupación) | **31** |
| **R3F** | **vigilar** | *Incendio forestal:* riesgo crítico o alto | La vivienda no se interviene: franja cortafuego en el borde de la vegetación, vigilancia en temporada seca y plan de evacuación | **15** |
| **R3** | **mitigar** | *Inundación o deslizamiento:* riesgo crítico o alto | La obra baja la amenaza y el mejoramiento baja la vulnerabilidad física | **222** |
| **R4** | **vigilar** | Riesgo medio en amenaza alta | Seguimiento con visita técnica y monitoreo en lluvias | **115** |
| **R5** | **comunicar** | Riesgo medio o bajo | Información, plan familiar de emergencia y alerta temprana | **436** |

Total: 91 reubicar (555 personas, 141 hogares), 222 mitigar, 161 vigilar y 436 comunicar. De los 110 críticos: 91 se reubican (20 de ellos por la prueba de mitigabilidad), 11 se mitigan, 5 se vigilan por ser construcciones de 2026 y 3 se vigilan con franja cortafuego.

Qué incluye cada intervención, según el tipo de amenaza:

- **Inundación (mitigar):** limpieza y mantenimiento del tramo del cauce dentro de la franja de amenaza alta durante 4 años (obra colectiva de la zona), más el mejoramiento estructural de la vivienda si el estado no es "Bueno" o el material es precario, con conexión a alcantarillado.
- **Deslizamiento:** los críticos informales o sin muro en ladera empinada se **reubican**. Los altos se **mitigan** con muro de contención (si no lo tienen), drenaje (12 m lineales de cada uno por vivienda) y mejoramiento.
- **Incendio forestal (vigilar + comunicar):** franja cortafuego de 30 m en el borde de amenaza alta, con el costo por hectárea de `costos_referencia.csv`, más vigilancia y visita técnica. Las familias en riesgo medio o bajo reciben comunicación.

### Medida principal de cada zona

- **Incendio forestal → vigilar**, siempre: franja cortafuego más vigilancia, acompañada de comunicar.
- **Deslizamiento → reubicar** si al menos la mitad de los críticos de la zona son informales o están sin muro en pendiente ≥ 30 %. Ocurre en las 5 laderas, entre 12 de 13 y 100 % de los críticos.
- **Inundación → la medida que cubre más personas en riesgo alto o crítico.** En las 7 zonas es **mitigar** (limpieza del cauce más mejoramiento).

## 4. Meta de reducción (riesgo después de la medida)

Se recalcula el puntaje con la misma fórmula, cambiando solo lo que la medida modifica de verdad:

| Medida | Efecto en el modelo |
|---|---|
| Reubicar | Exposición = 0 → puntaje 0: la familia sale del riesgo y el predio no se vuelve a ocupar |
| Limpieza del cauce (zona) | Factor de cercanía al cauce × 0,75 para **todos** los inmuebles no reubicados de la zona (menos desbordamientos, pero la zona sigue siendo inundable; el nivel de amenaza no cambia) |
| Franja cortafuego (zona) | Factor de cercanía a la vegetación × 0,5 para todos los inmuebles de la zona |
| Muro + drenaje (vivienda) | Muro = sí y factor de pendiente × 0,6 |
| Mejoramiento (vivienda) | Estado → "Bueno", vulnerabilidad del material × 0,5 y alcantarillado conectado |
| Vigilar / comunicar sin obra | No cambia el puntaje: no reducen el riesgo físico (no inflamos la meta) |

**Resultado**

| Nivel | Antes: inmuebles / personas | Después: inmuebles / personas |
|---|---|---|
| Crítico | 110 / 705 | **5 / 36** |
| Alto | 238 / 1.248 | 31 / 177 |
| Medio | 379 / 1.888 | 576 / 3.001 |
| Bajo | 183 / 719 | 298 / 1.346 |

- **Meta: los inmuebles críticos pasan de 110 a 5 (−95 %)**, y los altos y críticos juntos de 348 a 36.
- **1.791 personas** (327 inmuebles) bajan al menos un nivel de riesgo.
- En los críticos de hoy viven **149 menores de 5 años, 77 adultos mayores y 13 personas con discapacidad**.
- Los 5 críticos que quedan no se esconden:
  - 4 son construcciones de 2026 en inundación que solo se vigilan hasta que la visita técnica defina si se reubican (INM-00329, 00440, 00063 y 00451).
  - 1 es una vivienda de Villa Linda (INM-00829) que sigue en 75,4 con la franja cortafuego.
  - La regla de cada zona lo advierte.

## 5. Plan por zona (`ZonaPlan`)

**Orden de las zonas** (criterios en cascada): 1) número de inmuebles críticos; 2) personas vulnerables (menores de 5, mayores, discapacidad) en esos críticos; 3) personas vulnerables en inmuebles altos y críticos; 4) emergencias históricas de la zona. Primero va donde hay más vidas en riesgo crítico. Las emergencias históricas solo desempatan, porque ya están dentro de la amenaza.

**Medida principal:** la medida que cubre más personas en riesgo alto o crítico de la zona. `regla` es un texto para el funcionario: por qué la zona va en ese orden, qué se hace con cuántos inmuebles y personas, la meta de la zona y el costeo.

> Las columnas de costo de esta tabla son de una versión anterior del costeo (antes de sumar las visitas técnicas sin vigencia). La fuente de verdad es `data/derivados/plan_por_zona.csv` (`costo_total_cop`); el total del plan sigue en $34.705 M.

| Orden | Zona | Principal | Inmuebles | Personas | Críticos antes → después | Vulnerables en críticos | Eventos | Costo del plan (M$) | Mitigar o franja (M$) | Reubicar alto+crítico (M$) | Canalizar (M$) |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | ZI-01 San Isidro - La Esperanza | mitigar | 95 | 497 | 20 → 1 | 51 | 11 | 3.543 | 1.916 | 9.585 | 38.130 |
| 2 | ZI-07 Las Garzas | mitigar | 60 | 284 | 14 → 2 | 28 | 9 | 2.828 | 1.203 | 6.075 | 28.184 |
| 3 | ZD-01 Alto Bonito | **reubicar** | 70 | 360 | 13 → 0 | 37 | 10 | 4.179 | 935 | 5.940 | — |
| 4 | ZI-05 Villa Paraíso - El Porvenir | mitigar | 85 | 493 | 12 → 1 | 30 | 15 | 2.840 | 1.755 | 7.560 | 38.389 |
| 5 | ZD-04 Nueva Vida - El Mirador | **reubicar** | 70 | 370 | 12 → 0 | 23 | 12 | 3.515 | 1.081 | 5.940 | — |
| 6 | ZI-04 Los Almendros - Brisas del Sur | mitigar | 90 | 462 | 10 → 0 | 18 | 11 | 2.254 | 1.841 | 6.885 | 38.474 |
| 7 | ZI-02 El Carmen - El Centro | mitigar | 55 | 254 | 6 → 0 | 12 | 9 | 2.423 | 1.336 | 3.240 | 39.562 |
| 8 | ZI-03 Santa Inés - San Rafael | mitigar | 50 | 265 | 5 → 0 | 11 | 5 | 1.453 | 1.314 | 3.645 | 33.476 |
| 9 | ZD-02 Loma Verde | **reubicar** | 75 | 342 | 5 → 0 | 7 | 11 | 1.950 | 1.002 | 3.915 | — |
| 10 | ZD-05 Las Palmas | **reubicar** | 45 | 191 | 5 → 0 | 5 | 10 | 1.741 | 794 | 3.240 | — |
| 11 | ZD-03 Los Pinos - La Colina | **reubicar** | 80 | 369 | 4 → 0 | 11 | 11 | 2.077 | 1.535 | 5.670 | — |
| 12 | ZF-01 Villa Linda | **vigilar** | 50 | 231 | 3 → 1 | 5 | 14 | 26 | 20 | 2.430 | — |
| 13 | ZI-06 Puerto Nuevo | mitigar | 45 | 243 | 1 → 0 | 1 | 7 | 1.748 | 1.339 | 2.700 | 36.525 |
| 14 | ZF-02 Humedal Norte | **vigilar** | 40 | 199 | 0 → 0 | 0 | 5 | 26 | 23 | 945 | — |

## 6. Costeo (bonus)

Usa `costos_referencia.csv` (ficticio) con estos supuestos de cantidades (`modelo.supuestos_costeo`):

- **Reubicación:** $135 M por **hogar** (un inmueble con 3 hogares necesita 3 viviendas).
- **Mejoramiento:** $28 M por vivienda.
- **Muro:** 12 m × $3,2 M por vivienda en ladera sin muro.
- **Drenaje:** 12 m × $0,65 M.
- **Limpieza del cauce:** $120.000 por metro y año, durante 4 años, en el tramo dentro de la franja alta (medido sobre el GeoJSON).
- **Cortafuego:** perímetro de la franja alta × 30 m de ancho, a $4,5 M/ha.
- **Visita técnica:** $350.000 por inmueble sin visita que se mitiga o reubica, y por cada inmueble a vigilar.
- **Comunicar:** sin costo directo (usa los canales existentes).

La obra colectiva se carga a la medida que la ejecuta: la limpieza del cauce a *mitigar* y la franja cortafuego a *vigilar*.

| Medida | Inmuebles | Personas | Costo |
|---|---|---|---|
| Reubicar | 91 | 555 | $19.048 M |
| Mitigar (con limpieza de cauces) | 222 | 1.205 | $15.558 M |
| Vigilar (con franjas cortafuego) | 161 | 761 | $99 M |
| Comunicar | 436 | 2.039 | $0 |
| **Total del plan** | 910 | 4.560 | **$34.705 M** |

**Mitigar vs. reubicar** (`ZonaPlan.costeo`):

- Para los 348 inmuebles en riesgo alto o crítico, reubicar a todos costaría **$67.905 M**. El plan cuesta $34.705 M y deja 5 críticos.
- **Inundación:** mitigar cuesta mucho menos por persona beneficiada que reubicar (≈ $4 M frente a ≈ $32 M en ZI-01). La reubicación se reserva para la ronda hídrica y las viviendas precarias.
- **Deslizamiento:** para un crítico, muro + drenaje + mejoramiento ($74 M por vivienda) es más barato que reubicar ($135 M por hogar). Aun así se reubica, porque en ladera informal o empinada sin muro la obra individual no estabiliza el terreno. Los altos sí se mitigan.
- **Incendio:** la franja cortafuego cuesta unos $20 M por zona (unos $87.000 por persona protegida en Villa Linda). Es la intervención más eficiente del plan.
- **Hallazgo:** canalizar los cauces (obra estructural de $18 M por metro) costaría **$252.741 M** en las 7 zonas de inundación. Es **3,7 veces** lo que cuesta reubicar a todos los inmuebles en riesgo alto o crítico. Con estos costos de referencia la canalización no es costo-eficiente, y por eso el plan usa limpieza del cauce más mejoramiento. El valor queda en `costeo.alternativa_canalizacion_cop`.

## 6b. Alineación con la metodología oficial (modelo 1.2.0)

**Lo que dicen las fuentes oficiales.** Ninguna norma colombiana da pesos para combinar amenaza, vulnerabilidad física, vulnerabilidad social y exposición. Las categorías oficiales son **alto no mitigable, alto mitigable, medio y bajo**.

| Fuente | Parte que usamos | Qué tomamos |
|---|---|---|
| [Decreto 1807 de 2014](https://normas.cra.gov.co/Gestor/Docs/decreto_1807_2014.htm) (compilado en el Decreto 1077 de 2015, secc. 2.2.2.1.3) | Arts. 8–10, 18, 20 y 23 | Categorías alto/medio/bajo; mitigable o no mitigable; alertas tempranas como medida no estructural; reasentamiento y suelo de protección |
| [SGC 2016, guía de movimientos en masa](https://libros.sgc.gov.co/index.php/editorial/catalog/download/32/19/242?inline=1) | Tablas 4-10 a 4-12, ec. 4-4, §6.3 | Fragilidad por tipología (F 1,0 · E 0,9 · D 0,7 · C 0,5 · B 0,3) y prueba de mitigabilidad |
| [Protocolo MinAmbiente 2014, POMCA Mallorquín (CRA 2025)](https://www.crautonoma.gov.co/documentos/pomcas/mallorquin/diagnostico/03%20RIESGOS.pdf) | Tabla 6.2 | Matriz cualitativa amenaza × vulnerabilidad |
| [IDEAM 2017, mapas de inundación](https://ideam.gov.co/file-download/download/public/2879) | Tabla 5-5 | Umbrales hidráulicos (h > 1 m, v > 1 m/s); no hay esos datos en el sample: trabajo futuro |
| [UNGRD 2025, guía del PMGRD](https://repositorio.gestiondelriesgo.gov.co/bitstream/handle/20.500.11762/41623/Gu%c3%ada%20Metodol%c3%b3gica%20vf.pdf) | Págs. 59–65 | Poblaciones prioritarias (menores, adultos mayores, discapacidad, pobreza); no las pondera |

No pudimos abrir el PMGRD 2024, el estudio AFD ni el POT de Barranquilla (barranquilla.gov.co bloquea la descarga automática).

**Tres ajustes aplicados**

1. **Aproximación de la prueba de mitigabilidad (regla R1M).** Un crítico al que mitigar deja en alto o crítico según el puntaje se propone para reubicar (es una aproximación del art. 18, no la prueba oficial; ver la tabla de reglas): 20 inmuebles (150 personas). Las reubicaciones pasan de 71 a 91, los altos después del plan de 52 a 32 y el costo de $30.604 M a $34.626 M (con la validación de datos de la sección 1b, $34.705 M).
2. **Capa oficial junto al puntaje** (`categoria_oficial`, `fragilidad_sgc` en cada inmueble; `indicadores.capa_oficial`). Matriz MinAmbiente × fragilidad SGC: **90 alto no mitigable (545 personas), 329 alto mitigable, 305 medio y 186 bajo**. 109 de los 110 críticos quedan en riesgo alto oficial. El que no (INM-00010, reubicado por R1M) queda en riesgo medio oficial: su fragilidad SGC es 0,5 y la matriz no ve la vulnerabilidad social ni la exposición; la ficha lo explica. La matriz oficial deja 419 inmuebles en alto y no dice por cuál empezar: **el puntaje 0–100 ordena dentro de cada categoría**.
3. **Alerta temprana por zona** (`ZonaPlan.alerta_temprana`, Decreto 1807 art. 20): cada zona trae su `umbral_lluvia_mm_h` y una acción recomendada para el equipo (recorrer y visitar los inmuebles en riesgo alto o crítico, y comunicar la alerta a las familias que aceptaron notificaciones). Cuando la lluvia llega al umbral, `GET /api/alertas/lluvia` marca la zona con `en_alerta` (y el CAP la incluye). **Eso no activa nada por sí solo**: no cambia las medidas del plan ni envía mensajes. La notificación es una acción aparte que hace un funcionario (`POST /api/notificaciones/simular`, simulada). No cambia el puntaje ni la meta.

**Supuestos nuestros** (no están en ninguna fuente oficial):
- los exponentes 0,35 / 0,45 / 0,20, la mezcla 0,6 VF + 0,4 VS y todos los pesos internos;
- los cortes 75 / 65 / 50 y la categoría «crítico»;
- el mapeo de material a tipología SGC (recuperados F; madera y bahareque E; mixto D; bloque informal D; bloque formal B);
- los valores de conservación Regular 0,25 y Malo 0,75, los cortes de fragilidad 0,9 / 0,7 y no usar la edad;
- «no mitigable» en la capa oficial = el plan reubica (reglas R1, R1L y R1M).

## 6c. Propagación en cascada (`server/datos/propagacion.js`)

Responde dos preguntas por zona: **dónde empieza** el riesgo y **hasta dónde puede llegar**. Es una capa de lectura: **no cambia el puntaje, la medida ni la meta** (110 → 5 críticos, 91 reubicar, $34.705 M siguen iguales). Sale en `Datos.propagacion` y en `GET /api/propagacion` (ver `docs/api.md`).

| Amenaza | Origen | Cómo se propaga | Corta la cadena |
|---|---|---|---|
| Inundación | Punto de desborde: primer punto del cauce, en el sentido del flujo, que cruza o está dentro del polígono de amenaza alta | Aguas abajo por el cauce. Expuestas: inmuebles de cualquier zona de inundación cuya proyección sobre el cauce cae aguas abajo del desborde y están a **30 m o menos** de la línea (ronda hídrica, **Decreto 2811 de 1974, art. 83**) | Limpieza del cauce en el tramo del desborde (ya en el plan) y alerta por umbral de lluvia (`ZonaPlan.alerta_temprana`, Decreto 1807 de 2014, art. 20) |
| Deslizamiento | Inmuebles en riesgo crítico o alto dentro de la amenaza alta | Ladera abajo, dentro de un radio `r = 20 m + 1 m × pendiente_terreno_pct`, con tope de 80 m, en el sentido que se aleja del centroide del polígono de amenaza alta. Solo la misma zona | Muro y drenaje en la vivienda de origen (mitigar) o reubicación |
| Incendio forestal | Inmuebles a 30 m o menos de la vegetación (`distancia_vegetacion_m`) | De vivienda a vivienda: salto a vecinas a 10 m o menos, o a 15 m o menos si una de las dos es de madera o materiales recuperados. Hasta 3 saltos (búsqueda en anchura) | Franja cortafuego de 30 m (ya en el plan): separa los orígenes de la vegetación y la cadena vuelve a cero |

**Fuentes y supuestos.**

- Oficial: la banda de 30 m es la ronda hídrica (Decreto 2811 de 1974, art. 83, faja de hasta 30 m); la alerta por umbral es medida no estructural (Decreto 1807 de 2014, art. 20).
- Supuesto nuestro: el **sentido del flujo** es el orden de los puntos del cauce (LineString), porque el sample no trae elevación.
- Supuesto nuestro: el **radio por pendiente** y el sentido **«ladera abajo» = alejarse del centroide de la amenaza alta**. La metodología de referencia para el alcance de un movimiento en masa es **Flow-R** (Universidad de Lausana, UNIL, https://www.flow-r.org, licencia por verificar): propaga el material desde la fuente con la dirección de flujo de **Holmgren** (reparto entre las celdas vecinas según la pendiente de un modelo digital de terreno) y lo detiene con un **ángulo de alcance** (línea de energía). Nuestro radio es una simplificación de ese alcance porque **no tenemos modelo de terreno**; con un DEM del municipio se reemplaza por Flow-R. El SGC calcula el alcance con estudios de detalle que tampoco tenemos.
- Supuesto nuestro: las **distancias de salto del fuego** (10 m y 15 m) y los 3 saltos. No hay norma colombiana con esa distancia.
- La distancia al cauce se mide con la geometría (proyección local en metros), no con `distancia_cauce_m`. Se reportan las dos (`distancia_m` y `distancia_cauce_m_fuente`).
- Calibración con `eventos_historicos.csv`: inundación usa «Inundación» y «Arrastre por corriente» (no «Encharcamiento», que no es desborde); ladera usa «Deslizamiento», «Agrietamiento de viviendas» y «Caída de muro»; incendio usa «Incendio que alcanzó viviendas».

**Ejemplo real: ZI-01 (Inundación San Isidro - La Esperanza).**

- Punto de desborde: lon −74,781993, lat 10,969994, a 1 m del inicio del cauce. El cauce corre por dentro de la amenaza alta, así que el tramo aguas abajo es casi todo el cauce: 2.112 m.
- Expuestos en la ronda de 30 m aguas abajo: **22 inmuebles (21 viviendas), 118 personas, 39 vulnerables** (28 menores de 5, 10 adultos mayores, 1 con discapacidad). 8 están en riesgo crítico, 9 en alto y 5 en medio. Ninguno es de otra zona.
- Histórico: 10 eventos de inundación o arrastre (2015–2026), con 5 viviendas afectadas en promedio y 12 como máximo. Las 21 expuestas son 1,8 veces el peor evento registrado: es la exposición potencial si el desborde recorre todo el tramo, no una predicción.
- Corta la cadena: limpieza de 2.118 m de cauce durante 4 años (ya en el plan) y alerta a 25 mm/h. De las 22 expuestas, el plan reubica 7, mitiga 10 y vigila 5.
- Sanity check: la distancia geométrica al cauce difiere como máximo 0,5 m de `distancia_cauce_m` en las 22 expuestas, y en la zona hay exactamente 22 inmuebles con `distancia_cauce_m ≤ 30` en la fuente.

**Cifras de todas las zonas** (las produce `cargarTodo().propagacion`):

| Zona | Origen | Viviendas expuestas | Personas | Vulnerables | Por propagación | Histórico (prom / máx) |
|---|---|---|---|---|---|---|
| ZI-01 | desborde | 21 | 118 | 39 | 22 | 5 / 12 |
| ZI-07 | desborde | 20 | 102 | 36 | 20 | 4,1 / 12 |
| ZD-01 | 17 viviendas | 19 | 117 | 39 | 2 | 8,8 / 35 |
| ZD-03 | 12 viviendas | 16 | 70 | 24 | 4 | 8,9 / 35 |
| ZI-05 | desborde | 16 | 87 | 23 | 16 | 6,3 / 20 |
| ZD-04 | 13 viviendas | 15 | 63 | 21 | 3 | 5,2 / 20 |
| ZI-04 | desborde | 15 | 87 | 24 | 15 | 4,1 / 20 |
| ZD-05 | 8 viviendas | 10 | 45 | 12 | 2 | 4,7 / 20 |
| ZF-01 | 9 viviendas | 9 | 37 | 9 | 0 | 2,3 / 3 |
| ZI-03 | desborde | 9 | 50 | 15 | 9 | 4,7 / 8 |
| ZD-02 | 8 viviendas | 8 | 37 | 10 | 1 | 6,4 / 20 |
| ZI-02 | desborde | 8 | 34 | 12 | 8 | 5,5 / 12 |
| ZI-06 | desborde | 5 | 44 | 9 | 5 | 11,7 / 35 |
| ZF-02 | 2 viviendas | 2 | 14 | 4 | 0 | 35 / 35 |

Lectura del sanity check:

- Inundación: las expuestas quedan entre 0,1 y 2 veces el máximo histórico de la zona. Es razonable para una exposición potencial.
- Ladera: la propagación suma pocas viviendas (1 a 4 por zona) porque casi todas las vecinas ladera abajo ya son orígenes. ZD-01 y ZD-03 tienen 1 origen cada una sin medida que corte la cadena (construcción de 2026 en vigilancia).
- Incendio: **no hay saltos**. En el sample ningún inmueble de las zonas de incendio tiene una vecina a 15 m o menos, salvo los dos orígenes de ZF-02, que están a 8 m entre sí. El histórico de ZF-02 (35 viviendas en un evento) supera con creces lo que el modelo ve: con los supuestos de salto actuales la cadena de fuego está subestimada en zonas densas, y es el primer parámetro a revisar con datos reales.

## 7. Validación con datos abiertos

Los datos abiertos reales **no entran al puntaje**: el modelo se calcula solo con el sample sintético del reto. Los usamos para comprobar que el diseño es razonable:

- Los registros de emergencias de la **UNGRD para el Atlántico** (2019, 2020 y 2023–2025, publicados en datos.gov.co) muestran este orden de frecuencia:
  - **incendios forestales y de cobertura vegetal: 552 registros**;
  - vendaval: 184;
  - inundación: 160;
  - movimiento en masa: 43.
- En **Barranquilla** hay 14 inundaciones, 4 movimientos en masa y 4 incendios de cobertura vegetal.
- Esto respalda dos decisiones del modelo:
  - **incluir las tres amenazas** (inundación, deslizamiento e incendio forestal), aunque el incendio tenga pocos inmuebles en el sample;
  - **dar peso a las emergencias históricas de la zona** (20 % de la amenaza), porque la recurrencia es la señal más fuerte en los registros reales.
- En producción, las capas oficiales de la Alcaldía (**Inundación2024** y **Remoción2024**) son el reemplazo natural de `zonas_amenaza.geojson`. El código solo necesita polígonos con `id_zona`, `nivel_amenaza` y `tipo_amenaza`.

## 8. Limitaciones

- Los pesos son una decisión del equipo, basada en el criterio técnico y la Ley 1523. No se calibraron con daños observados, porque los eventos están por zona y no por inmueble. Están en `modelo.pesos` y se pueden ajustar en `server/datos/modelo.js`.
- Los efectos de las medidas son supuestos razonables y explícitos (`modelo.efectos_medidas`), no resultados de estudios de detalle.
- Los datos son sintéticos. Los costos son de referencia y ficticios.
