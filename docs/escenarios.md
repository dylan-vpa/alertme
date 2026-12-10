# Escenarios del plan: presupuesto, proyección y plan de Campo

Módulo: [`server/datos/escenarios.js`](../server/datos/escenarios.js) · textos del chat: [`server/ia/textos-escenarios.js`](../server/ia/textos-escenarios.js) · pruebas: [`test/escenarios.test.js`](../test/escenarios.test.js).

Todo se calcula con lo que el modelo y el plan ya dejaron en cada inmueble: nivel hoy (`nivel`), nivel con su medida aplicada (`nivel_post`), medida y costo (`costo_medida_cop`). Este módulo no inventa cifras nuevas: combina las existentes según el escenario.

## Qué pasa si se aplica el plan (`/proyeccion [zona] [monto]`)

`proyectarPlan(datos, { idZona?, monto? })` compara hoy con después, en una zona o en las 14:

- inmuebles y personas por nivel;
- personas en riesgo crítico, y entre ellas los menores de 5, los adultos mayores y las personas con discapacidad;
- puntaje medio de 0 a 100;
- cómo actúa cada medida sobre **R = A × V × E**:
  - reubicar lleva la exposición a cero;
  - mitigar baja la amenaza (con la obra colectiva) y la vulnerabilidad física (con el mejoramiento);
  - vigilar controla la ocupación;
  - comunicar mejora la preparación;
- por año, las emergencias esperadas (ritmo de 2015 a 2026, Poisson) y las personas afectadas hoy y con el plan.

Las personas afectadas con el plan son una estimación, y así se rotula: bajan en la misma proporción que las personas en riesgo alto o crítico.

Con un `monto`, el «después» es solo lo que ese dinero alcanza a financiar (ver abajo).

Con todo el plan, el territorio da los mismos números que la meta de `indicadores`: los críticos pasan de 110 a 5. La prueba `proyección: … en todo el territorio` lo comprueba.

## Presupuesto limitado (`/presupuesto 5.000 millones [eficiencia|vulnerables]`)

`simularPresupuesto(datos, monto, { criterio })` reparte el dinero en tres pasos:

1. Ordena las zonas según el criterio elegido:
   - `orden`: el orden del plan (críticos, personas vulnerables y emergencias);
   - `eficiencia`: más críticos y altos que bajan por cada peso;
   - `vulnerables`: más niños, adultos mayores y personas con discapacidad que salen de riesgo crítico.
2. Dentro de cada zona financia primero la **obra colectiva**, que es la limpieza del cauce o la franja cortafuego. Su costo es el de la zona menos lo que se carga a cada vivienda.
3. Después financia las viviendas: primero las de mayor nivel, luego las que tienen más personas vulnerables y luego las de mayor puntaje.

Si algo no cabe en el dinero que queda, lo salta y sigue con lo siguiente que sí cabe.

**Supuesto, a la vista en la respuesta:** una vivienda baja a su nivel después del plan solo si se financia su medida. Si su zona tiene obra colectiva y la vivienda no se reubica, también hace falta financiar la obra.

Por eso, una zona sin obra financiada solo recibe reubicaciones. No se gasta en mejorar casas que seguirían en riesgo.

La respuesta trae:

- qué parte del plan cubre el monto;
- cuántos críticos bajan y qué porcentaje de la meta representan;
- cuántas personas vulnerables salen de riesgo crítico;
- las zonas completas, las que quedan a medias y lo que falta para cada una;
- el costo por crítico evitado;
- una **comparación de los tres criterios con el mismo monto**.

Para Prevención, la IA agrega una recomendación con la tarea `analisisEscenario`. Esa tarea solo lleva cifras agregadas, así que puede ir a QVAC Fabric.

Ejemplos con la muestra del reto:

| Monto | Criterio | Críticos | Vulnerables que salen de crítico | Meta lograda |
|---|---|---|---|---|
| 5.000 millones | orden del plan | 110 → 89 | 58 | 20 % |
| 10.000 millones | orden del plan | 110 → 73 | 100 | 35 % |
| 20.000 millones | eficiencia | 110 → 40 | 147 | 67 % |
| 34.705 millones (plan completo) | — | 110 → 5 | 228 | 100 % |

## El agente cambia según el rol

| Rol | Qué es «su plan» | Comandos |
|---|---|---|
| Prevención | Estratégico: prioridad, medida, meta, costo y vulnerables. Puede preguntar qué alcanza con un presupuesto y qué pasa si se aplica el plan | `/presupuesto`, `/proyeccion`, `/pdf`, `/prevencion` |
| Campo | Práctico: sus visitas según cuántas alcanza a hacer por día, en rutas cortas | `/plan` o `/ruta [zona] [visitas por día] [días]`, `/proyeccion` |
| Ciudadanía | Qué hacer y cómo está su barrio, solo con cifras agregadas | `/barrio`, `/direccion` |

Las preguntas abiertas (`preguntar`) también cambian el tono según el rol (`ENFOQUE_ROL` en [`server/ia/tareas.js`](../server/ia/tareas.js)).

### Plan de visitas de Campo (`/ruta ZD-01 8`)

`planVisitas(datos, { zona?, porDia = 8, dias = 5, registradas })` arma las jornadas así:

1. **Candidatas:** viviendas sin visita técnica, construcciones de 2026 y viviendas en riesgo crítico o alto que deben confirmar su medida. Se descuentan las visitas ya registradas en la app.
2. **Prioridad:** nivel, personas vulnerables (hasta 6), si le falta la visita técnica, si es una construcción nueva y el puntaje.
3. **Jornadas:** cada día arranca en la visita más prioritaria que queda. Se completa con las de su misma zona que estén entre las 2 × capacidad más prioritarias de esa zona, eligiendo las más cercanas. El orden de la ruta es el del vecino más cercano.
4. **Tiempo:** 35 min por visita y a pie a 4 km/h, con calles 30 % más largas que la línea recta. Se avisa si una jornada pasa de 8 horas.

La respuesta dice cuántos días toma visitar todas las pendientes al ritmo elegido.

En la tarjeta:

- tocar una visita lleva el mapa a esa vivienda;
- los botones «6, 8, 10, 12 por día» vuelven a planear con otra capacidad;
- «Empezar» abre la lista de qué revisar en la primera visita.

El plan de visitas lleva códigos `INM-`. Por eso solo corre en este equipo y nunca va a Fabric.
