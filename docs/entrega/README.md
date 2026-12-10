# AlertMe: entrega para el jurado

AlertMe participa con el mismo proyecto en dos retos: el **reto QVAC del Tether Caribe Hack 2026** y el **reto «Territorio Previene» de la Alcaldía de Barranquilla**. Esta página dice qué leer según quién evalúa.

**Resumen técnico de todo el proyecto:** [cómo funciona AlertMe](como-funciona.md) ([PDF](como-funciona.pdf)).

## Si evalúa el reto QVAC (Tether)

1. [Auditoría: qué hace la app, cómo reproducirla y cómo comprobar que toda la IA es QVAC](../auditoria/README.md), con la [metodología en PDF](../auditoria/metodologia-alertme.pdf).
2. [Arquitectura: ruta de datos e inferencia](../arquitectura.md).
3. [Instalación y comprobación desde cero](../../README.md#comprobación-desde-cero).
4. Prueba de cero nube: `node --test test/sin-nube.test.js`.

## Si evalúa el reto de la Alcaldía

| # | Entregable | Dónde |
|---|---|---|
| 1 | Prototipo funcional | [README](../../README.md) (instalación y arranque) y [guía de usuario en PDF](../guia-usuario/guia-usuario-alertme.pdf) |
| 2 | Modelo de clasificación de riesgo | [docs/modelo.md](../modelo.md) y [resultados_riesgo.csv](../../data/derivados/resultados_riesgo.csv) |
| 3 | Plan de prevención por zona | [plan_por_zona.csv](../../data/derivados/plan_por_zona.csv), [indicadores.json](../../data/derivados/indicadores.json) y la vista Plan de la app |
| 4 | Documento de integración (2 páginas) | [PDF](../integracion.pdf), [Markdown](../integracion.md) y [anexo técnico](../integracion-anexo.md) |
| 5 | Pitch | [Láminas en PDF](../pitch/pitch-alertme.pdf), [PPTX](../pitch/pitch-alertme.pptx), [guion de 5 minutos con la demo en vivo](../pitch/guion-5-min.md), [demo en vivo](../demo.md) y [preguntas del jurado](../pitch-jurado.md) |

## Las cifras que importan (modelo 1.2.0, sample sintético del reto)

- Inmuebles en riesgo crítico: **de 110 a 5** si se ejecuta el plan.
- En riesgo crítico, menores de 5 años: **de 149 a 3**; adultos mayores: **de 77 a 8**; personas con discapacidad: **de 13 a 0**.
- Costo del plan: **$34.705 millones**, frente a $67.905 millones si se reubica a todos y $252.741 millones si se canalizan todos los cauces.

## Análisis interno

[Cómo nos calificaría el jurado y plan de las últimas horas](analisis-jueces.md).
