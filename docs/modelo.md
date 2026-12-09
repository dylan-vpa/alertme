# Modelo de riesgo, plan por zona y tratamiento de datos

**Territorio Previene** · módulo `server/datos/` · versión del modelo 1.0.0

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
| Latitud y longitud invertidas | 3 | **3** (INM-00067, 00142, 00259) | Si \|lat\| > 30 y \|lon\| ≤ 30 se intercambian (la zona está en lat ≈ 10,9 y lon ≈ −74,8) |
| Barrios en MAYÚSCULAS | 6 | **6** | Se compara sin tildes ni mayúsculas y se reemplaza por la escritura correcta más frecuente ("LA ESPERANZA" → "La Esperanza") |
| `material_predominante` vacío | 15 | **15** | Para el cálculo se usa el material más común entre las viviendas del **mismo tipo de ocupación en la misma zona**. Es conservador: una vivienda informal vacía toma el material típico informal del vecindario (precario), no el promedio de la ciudad. Queda la alerta "confirmar en visita" |
| `estado_estructural` vacío | 22 | **22** | Moda del estado entre viviendas del mismo material, **sin bajar nunca de "Regular"**: no suponemos que una vivienda sin dato está en buen estado |
| Construcciones de 2026 en zona de amenaza | 41 | **41** (todas informales; **30 sin visita técnica**; 21 en amenaza alta) | Alerta "construcción nueva … SIN visita técnica" y medida **vigilar** (visita y control de ocupación), salvo las 6 que cumplen la regla de reubicación |
| *Adicional:* ubicación fuera del polígono de su zona | — | **2** (INM-00065, INM-00860) | Alerta "revisar georreferenciación"; no cambia el cálculo |
| *Adicional:* inmuebles sin ninguna visita técnica | — | **290** | Se suma una visita técnica al costo de mitigar o reubicar |
| *Adicional:* inmuebles sin hogares | — | **23** (uso comercial, 0 residentes) | Vulnerabilidad social 0 y exposición mínima de 0,15 por los bienes |

`hogares.csv` no tiene duplicados (1.220 filas, 1.220 `id_hogar`) y la suma de personas por inmueble coincide con `num_personas` en todos los casos.

---

## 2. Modelo de riesgo

### 2.1 Fórmula

La Ley 1523 de 2012 (art. 4) define el riesgo como los daños o pérdidas que pueden ocurrir por la **amenaza** sobre elementos **expuestos** y **vulnerables**. Lo llevamos a una fórmula multiplicativa:

```
R = Amenaza × (0,6 · VulnFísica + 0,4 · VulnSocial) × Exposición      (cada factor entre 0 y 1)
puntaje = 100 · ∛R
```

- **Por qué se multiplica:** sin amenaza, sin vulnerabilidad o sin personas expuestas no hay riesgo. Por eso una familia reubicada (exposición 0) sale del riesgo.
- **Por qué la raíz cúbica:** es la media geométrica de los tres factores. **No cambia el orden** de los inmuebles, pero deja el puntaje en la misma escala que cada componente: 75 significa "amenaza, vulnerabilidad y exposición alrededor de 0,75". Sin la raíz, el producto de tres números menores que 1 aplasta todo hacia abajo y un "45" sería crítico, lo que confunde.
- **Por qué 0,6 / 0,4:** la vulnerabilidad física decide si la vivienda resiste el evento (colapso, arrastre). La social decide cuánto le cuesta a la familia protegerse y recuperarse. Pesa más la física porque es la que causa víctimas en el momento del evento.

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

**Exposición (0–1):** `máx(0,15; mín(1; √(personas/9)))`. La raíz hace que pasar de 1 a 4 personas pese más que pasar de 12 a 15. Nueve o más personas = 1. El mínimo de 0,15 representa los bienes expuestos en locales sin residentes.

### 2.3 Niveles y por qué esos cortes

| Nivel | Puntaje | Qué significa | Inmuebles | Personas |
|---|---|---|---|---|
| **Crítico** | ≥ 75 | Los tres factores altos a la vez (media geométrica ≥ 0,75) | **100 (11 %)** | 822 |
| **Alto** | 65 – 75 | Dos factores altos y uno intermedio | **234 (26 %)** | 1.428 |
| **Medio** | 50 – 65 | Factores intermedios | **386 (42 %)** | 1.795 |
| **Bajo** | < 50 | Al menos un factor bajo (lejos de la amenaza, vivienda sólida o pocas personas) | **190 (21 %)** | 515 |

Los cortes son redondos y se interpretan en la escala de los componentes. Comprobamos que la distribución es creíble: **solo 1 de cada 9 inmuebles es crítico**. Que todos estén en zona de amenaza explica que haya pocos en "bajo". No hay inmuebles en amenaza baja que sean críticos: 85 críticos están en amenaza alta y 15 en media. Hay 22 inmuebles en amenaza alta que quedan en "bajo" (vivienda sólida, lejos del cauce y con pocas personas). Eso muestra que el modelo no se limita a copiar `nivel_amenaza`.

Por tipo de amenaza, los críticos son 61 de inundación, 36 de deslizamiento y 3 de incendio.

### 2.4 Explicación por inmueble (`contribuciones`)

El puntaje se reparte entre Amenaza, Vulnerabilidad y Exposición **en proporción al valor de cada factor**. Dentro de cada factor se reparte según el aporte (peso × valor) de cada variable. Así **la suma de los aportes es igual al puntaje** (± 1 punto por redondeo y por omitir aportes menores de 0,05) y lo que más pesa es lo que está más alto. Ejemplo real, el inmueble n.º 1 (INM-00352, 92,1 puntos):

> Personas que viven en el inmueble (15) +33,2 · Amenaza alta del sitio +16,6 · Cercanía al cauce (55 m) +7,8 · Emergencias históricas en la zona (15 eventos) +6,6 · Estado estructural malo +5,5 · Menores de 5, adultos mayores y personas con discapacidad +5,3 · Pobreza del hogar (Sisbén B, A) +4,3 · Material: bahareque +3,9 · Ocupación informal +3,3 · Tenencia insegura +3,0 · Emergencias previas (3) +2,5

`componentes` entrega los cuatro factores en la escala 0–1 (amenaza, vuln_fisica, vuln_social, exposicion). La posición (`posicion`) ordena por puntaje. Los empates se resuelven así: primero el inmueble con más personas vulnerables y después el que tiene más personas.

---

## 3. Medida por inmueble

Las reglas se aplican en orden y gana la primera que se cumple. Cada inmueble trae `medida`, `regla_medida` (R1–R5) y `motivo_medida` en lenguaje sencillo.

| Regla | Medida | Condición | Por qué | Inmuebles |
|---|---|---|---|---|
| **R1** | **reubicar** | Crítico **y** amenaza alta **y** riesgo no mitigable en el sitio: (a) vivienda informal en mal estado **y** de material precario (madera, bahareque, materiales recuperados), o (b) ladera con pendiente ≥ 30 % sin muro de contención, o (c) ocupación informal a ≤ 30 m del cauce (ronda hídrica, Decreto 2811 de 1974, art. 83) | Mejorar una vivienda precaria o levantar un muro en una ladera muy empinada no baja el riesgo lo suficiente, y la ronda hídrica no se puede ocupar | **45** (315 personas, 78 hogares): 16 por ladera sin muro, 7 por ronda, 10 por vivienda precaria y 12 que cumplen dos condiciones |
| **R2** | **vigilar** | Construcción nueva de 2026 que no cumple R1 | No se invierte en obra sobre una ocupación reciente en zona de amenaza: primero visita técnica y control urbano (Ley 1523, arts. 40 y 41: la gestión del riesgo entra en el ordenamiento territorial y en el control de la ocupación) | **35** |
| **R3** | **mitigar** | Riesgo crítico o alto | La obra baja la amenaza y el mejoramiento baja la vulnerabilidad física | **269** (50 críticos y 219 altos) |
| **R4** | **vigilar** | Riesgo medio en amenaza alta | Seguimiento con visita técnica y monitoreo en lluvias | **118** |
| **R5** | **comunicar** | Riesgo medio o bajo | Información, plan familiar de emergencia y alerta temprana | **443** |

Qué incluye **mitigar**, según el tipo de amenaza:

- **Inundación:** limpieza y mantenimiento del tramo del cauce dentro de la franja de amenaza alta durante 4 años (obra colectiva de la zona). Se añade el mejoramiento estructural de la vivienda si el estado no es "Bueno" o el material es precario, con conexión a alcantarillado.
- **Deslizamiento:** muro de contención (si no lo tiene) y drenaje por vivienda (12 m lineales de cada uno), más el mejoramiento.
- **Incendio:** franja cortafuego de 30 m en el borde de amenaza alta (obra colectiva) y mejoramiento.

## 4. Meta de reducción (riesgo después de la medida)

Se recalcula el puntaje con la misma fórmula, cambiando solo lo que la medida modifica de verdad:

| Medida | Efecto en el modelo |
|---|---|
| Reubicar | Exposición = 0 → puntaje 0: la familia sale del riesgo y el predio no se vuelve a ocupar |
| Limpieza del cauce (zona) | Factor de cercanía al cauce × 0,75 para **todos** los inmuebles no reubicados de la zona (menos desbordamientos, pero la zona sigue siendo inundable; el nivel de amenaza no cambia) |
| Franja cortafuego (zona) | Factor de cercanía a la vegetación × 0,5 para todos los inmuebles de la zona |
| Muro + drenaje (vivienda) | Muro = sí y factor de pendiente × 0,6 |
| Mejoramiento (vivienda) | Estado → "Bueno", vulnerabilidad del material × 0,5 y alcantarillado conectado |
| Vigilar / comunicar | No cambia el puntaje: no reducen el riesgo físico (no inflamos la meta) |

**Resultado**

| Nivel | Antes: inmuebles / personas | Después: inmuebles / personas |
|---|---|---|
| Crítico | 100 / 822 | **6 / 70** |
| Alto | 234 / 1.428 | 90 / 722 |
| Medio | 386 / 1.795 | 571 / 2.904 |
| Bajo | 190 / 515 | 243 / 864 |

- **Meta: los inmuebles críticos pasan de 100 a 6 (−94 %)**, y los altos y críticos juntos de 334 a 96.
- **1.886 personas** (289 inmuebles) bajan al menos un nivel de riesgo.
- En los críticos de hoy viven **166 menores de 5 años, 90 adultos mayores y 14 personas con discapacidad**.
- Los 6 críticos que quedan no se esconden: 4 son construcciones de 2026 que solo se vigilan hasta que la visita técnica defina si se reubican, y 2 inmuebles mitigados siguen por encima de 75 (INM-00077: 86,2 → 76,6; INM-00841: 81,9 → 77,6). La regla de cada zona lo advierte.

## 5. Plan por zona (`ZonaPlan`)

**Orden de las zonas** (criterios en cascada): 1) número de inmuebles críticos; 2) personas vulnerables (menores de 5, mayores, discapacidad) en esos críticos; 3) personas vulnerables en inmuebles altos y críticos; 4) emergencias históricas de la zona. Primero va donde hay más vidas en riesgo crítico. Las emergencias históricas solo desempatan, porque ya están dentro de la amenaza.

**Medida principal:** la medida que cubre más personas en riesgo alto o crítico de la zona. `regla` es un texto para el funcionario: por qué la zona va en ese orden, qué se hace con cuántos inmuebles y personas, la meta de la zona y el costeo.

| Orden | Zona | Principal | Inmuebles | Personas | Críticos antes → después | Vulnerables en críticos | Eventos | Costo del plan (M$) | Mitigar (M$) | Reubicar alto+crítico (M$) | Canalizar (M$) |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | ZI-01 San Isidro - La Esperanza | mitigar | 95 | 497 | 16 → 1 | 53 | 11 | 3.081 | 1.859 | 9.585 | 38.130 |
| 2 | ZI-05 Villa Paraíso - El Porvenir | mitigar | 85 | 493 | 13 → 1 | 34 | 15 | 3.066 | 1.980 | 10.260 | 38.389 |
| 3 | ZD-01 Alto Bonito | mitigar | 70 | 360 | 12 → 0 | 37 | 10 | 3.050 | 886 | 5.940 | — |
| 4 | ZD-04 Nueva Vida - El Mirador | mitigar | 70 | 370 | 10 → 2 | 23 | 12 | 2.441 | 1.222 | 5.670 | — |
| 5 | ZI-07 Las Garzas | mitigar | 60 | 284 | 9 → 1 | 26 | 9 | 2.074 | 1.259 | 5.400 | 28.184 |
| 6 | ZI-04 Los Almendros - Brisas del Sur | mitigar | 90 | 462 | 9 → 0 | 24 | 11 | 2.390 | 1.842 | 7.560 | 38.474 |
| 7 | ZD-03 Los Pinos - La Colina | mitigar | 80 | 369 | 7 → 0 | 20 | 11 | 1.819 | 1.276 | 5.400 | — |
| 8 | ZI-03 Santa Inés - San Rafael | mitigar | 50 | 265 | 5 → 0 | 13 | 5 | 1.374 | 1.371 | 4.590 | 33.476 |
| 9 | ZI-02 El Carmen - El Centro | mitigar | 55 | 254 | 5 → 0 | 12 | 9 | 2.287 | 1.337 | 3.510 | 39.562 |
| 10 | ZI-06 Puerto Nuevo | mitigar | 45 | 243 | 4 → 0 | 10 | 7 | 1.860 | 1.452 | 4.320 | 36.525 |
| 11 | ZD-02 Loma Verde | mitigar | 75 | 342 | 4 → 0 | 6 | 11 | 1.740 | 927 | 3.645 | — |
| 12 | ZF-01 Villa Linda | mitigar | 50 | 231 | 3 → 1 | 8 | 14 | 332 | 330 | 3.375 | — |
| 13 | ZD-05 Las Palmas | mitigar | 45 | 191 | 3 → 0 | 4 | 10 | 1.117 | 305 | 1.755 | — |
| 14 | ZF-02 Humedal Norte | mitigar | 40 | 199 | 0 → 0 | 0 | 5 | 165 | 164 | 1.485 | — |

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

| Medida | Inmuebles | Personas | Costo |
|---|---|---|---|
| Reubicar | 45 | 315 | $10.535 M |
| Mitigar (con obras de zona) | 269 | 1.808 | $16.209 M |
| Vigilar | 153 | 595 | $54 M |
| Comunicar | 443 | 1.842 | $0 |
| **Total del plan** | 910 | 4.560 | **$26.797 M** |

**Mitigar vs. reubicar** (`ZonaPlan.costeo`):

- Para los 334 inmuebles en riesgo alto o crítico, reubicar a todos costaría **$72.495 M**. El plan cuesta $26.797 M y deja 6 críticos.
- En todas las zonas, mitigar cuesta menos por persona beneficiada (≈ $4 M por persona en ZI-01) que reubicar (≈ $32 M por persona). Por eso la reubicación se reserva para los 45 casos en los que la mitigación no alcanza.
- **Hallazgo:** canalizar los cauces (obra estructural de $18 M por metro) costaría **$252.741 M** en las 7 zonas de inundación. Es **3,5 veces** lo que cuesta reubicar a todos los inmuebles en riesgo alto o crítico. Con estos costos de referencia la canalización no es costo-eficiente, y por eso el plan usa limpieza del cauce más mejoramiento. El valor queda en `costeo.alternativa_canalizacion_cop` para discutirlo.

## 7. Limitaciones

- Los pesos son una decisión del equipo, basada en el criterio técnico y la Ley 1523. No se calibraron con daños observados, porque los eventos están por zona y no por inmueble. Están en `modelo.pesos` y se pueden ajustar en `server/datos/modelo.js`.
- Los efectos de las medidas son supuestos razonables y explícitos (`modelo.efectos_medidas`), no resultados de estudios de detalle.
- Los datos son sintéticos. Los costos son de referencia y ficticios.
