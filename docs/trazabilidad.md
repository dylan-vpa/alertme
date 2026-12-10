# Trazabilidad de AlertMe frente a los dos documentos del reto

AlertMe responde a dos documentos:

- **Reto «Territorio Previene»**, de la Alcaldía de Barranquilla y la hackathon Territorios Inteligentes. Archivo: `Hackaton Territorios Inteligentes - Reto Prevencion del Riesgo v3`.
- **Desafío QVAC de Tether**, del Tether Caribe Hack 2026. Archivo: `QVAC challenge_final`.

Cada requisito tiene un ID: `R-` para el reto y `Q-` para QVAC. Lleva una cita breve del documento, su estado (Cumple, Parcial, En desarrollo o No cumple) y la evidencia verificable: archivo y línea, endpoint o prueba. El avance de cada frente se sigue en los issues del repositorio.

Las matrices las armaron dos agentes revisores independientes, con verificación cruzada sobre `main`. Se actualizan con cada integración.

**Estado al 9 de diciembre de 2026, después de la integración `acccb63`:**

- Las 5 brechas del reto R-41, R-53, R-55, R-56 y R-57 ya están cerradas en `8ec084d`. Estos son los vulnerables en riesgo crítico antes y después del plan:

  | Grupo | Antes | Después |
  |---|---|---|
  | Menores de 5 años | 149 | 3 |
  | Adultos mayores | 77 | 8 |
  | Personas con discapacidad | 13 | 0 |

- Hay trabajo en curso en las ramas `codex/*` y `claude/*`: clima real, avisos reales, visión local, apps nativas, datos abiertos, chat como centro y ajustes del agente.
- **Trabajo futuro, declarado así:**
  - datos de un segundo municipio, con la plantilla `territorios/_plantilla.json` ya lista;
  - Sisbén nominal y catastro por predio, que requieren convenio (DNP y gestor catastral);
  - Holesail, bloqueado por Smart App Control de Windows. La alternativa es una LAN con HTTPS y login.

---

## Parte 1. Reto «Territorio Previene» (Alcaldía)

Repo: el repositorio, rama `main` (c59b67d). Fecha: 2026-12-09.
Rutas de la evidencia relativas al repo. «E2E» = Playwright en `pruebas/` (no se corrió: necesita el servidor levantado). «Unit» = `node --test test/`.

**`npm test` corrido sin cambios: 126 pruebas, 126 pasan, 0 fallan, 0 omitidas (7,8 s).**

> **Actualización del 10-dic-2026.** Se revisaron las brechas de abajo contra el código de hoy:
>
> - **R-41 y R-53:** `indicadores()` ya trae `criticos_vulnerables_post` (149 → 3 menores de 5, 77 → 8 adultos mayores, 13 → 0 personas con discapacidad). El chat suma `/proyeccion`, que muestra antes y después por zona o en todo el territorio, los vulnerables en riesgo crítico y cómo actúa cada medida sobre R = A × V × E ([escenarios.md](escenarios.md)).
> - **R-55:** `test/modelo.test.js` existe, `test/escenarios.test.js` es nueva y la suite corre 291 pruebas en verde.
> - **R-56 y R-57:** ya están cubiertos. `docs/roadmap.md` menciona imágenes satelitales y de drones, y `docs/integracion.md` §6 trae el costo anual.
> - **Costeo (bonus) e Impacto:** el chat suma `/presupuesto`, que dice qué se financia con un monto limitado y cuánto baja el riesgo, y compara tres criterios: orden del plan, eficiencia y vulnerables primero.
> - **Usuarios:** el agente cambia según el rol. En Campo, `/plan` y `/ruta` arman las jornadas de visitas según la capacidad diaria, en rutas cortas.
> - **R-51 sigue Parcial:** la visibilidad del repositorio la cambia el equipo.
>
> La matriz de abajo conserva la revisión del 9-dic.

## Resumen

| Estado | Conteo |
|---|---|
| Cumple | 75 |
| Parcial | 6 (R-41, R-51, R-53, R-55, R-56, R-57) |
| En desarrollo | 0 |
| No cumple | 0 |
| **Total** | **81** |

R-62 y R-64 cuentan como Cumple porque el reto acepta lo simulado; sus mejoras reales están En desarrollo.

### Brechas priorizadas por impacto en el puntaje

1. **R-41 / R-53 Meta de reducción sobre la población vulnerable (Impacto, 25 %, y desempate).** `indicadores()` da menores, adultos mayores y discapacidad en crítico *antes* (`criticos_vulnerables`), pero no *después* del plan. El jurado puntúa con 5 «la meta de reducción muestra un efecto claro sobre la población más vulnerable». Acción: en `server/datos/plan.js:388` (`indicadores`) calcular `criticos_vulnerables_post` con `por_nivel_post`; mostrar «149 → x menores» en `web/src/components/VistaIndicadores.tsx:103` y añadir la columna `vulnerables_criticos_post` en `plan_por_zona.csv`. Regenerar con `node scripts/modelo.js` y `npm run mocks`. **~40 min.**
2. **R-55 Pruebas del modelo y del plan (Calidad técnica, 25 %).** Ninguna prueba unitaria fija los cortes de nivel, las reglas R1–R5 ni la meta 110 → 5. Hoy solo hay pruebas de auditoría (cifras de la documentación y mocks iguales al cálculo) y el contrato E2E de `/api/plan`. Acción: crear `test/modelo.test.js` con casos para `nivelDe` en 75/65/50, para `decidirMedida` (un caso por regla R1, R1L, R2, R3, R3F, R4 y R5) y para el total `criticos_antes=110, criticos_despues=5`. **~30 min.**
3. **Transversal: E2E no verificado en esta revisión.** Las suites `pruebas/e2e/demo.spec.ts` y `pruebas/api/contrato.spec.ts` existen, pero no se corrieron. Acción: correr `npm run test:e2e` con el servidor levantado antes del pitch y guardar el reporte. **~15 min.**
4. **R-56 Mención de imágenes satelitales o de drones.** No aparece en `docs/` ni en el README. Es opcional, pero suma en escalabilidad. Acción: agregar un párrafo en `docs/roadmap.md`: detección de construcciones nuevas con imágenes, que alimenta la regla R2 «vigilar». **~10 min.**
5. **R-03 Respuesta rápida a «¿qué zonas atiendo primero…?».** La respuesta existe (vista Plan y chat), pero el orden depende de la demo. Acción: dejar fijada la pregunta inicial en el guion de `docs/demo.md` y verificar el tiempo. **~10 min.**
6. **R-62 Notificaciones reales con números de prueba.** Hoy son simuladas, lo que el reto permite. El envío real con Twilio está en el worktree `codex/mensajeria`. No es necesario para el bonus.
7. **R-57 Viabilidad: costo de operación en pesos.** `docs/integracion.md` §6 habla de costos, pero conviene una cifra anual explícita (servidor, personal). Acción: agregar una tabla de 3 filas en `docs/integracion.md` §6. **~15 min.**
8. **R-52 Prototipo desplegado.** No hay URL pública; se cumple con «ejecutable en local con instrucciones claras». Es opcional.
9. **R-81 Pitch en vivo.** El material está listo (`docs/pitch.md`, `docs/deck/index.html`, `docs/pitch-jurado.md`); la ejecución depende del equipo y no se puede verificar en el código.

## Matriz

| ID | Requisito (cita) | Estado | Evidencia | Brecha y acción |
|---|---|---|---|---|
| **Objetivo y preguntas** |||||
| R-01 | «saber qué inmuebles y qué familias están en zonas de amenaza» | Cumple | `GET /api/inmuebles` y `GET /api/hogares` (`server/api/rutas.js:77,96`); vista Prioridad (`VistaPrioridad.tsx`) | — |
| R-02 | Plan por zona: «qué inmuebles intervenir, con qué medida … y en qué orden» | Cumple | `server/datos/plan.js:122` (`decidirMedida`), `:241` (`planPorZona`); `data/derivados/plan_por_zona.csv` | — |
| R-03 | «¿Qué zonas atiendo primero, con qué medida y por qué?» | Cumple | `VistaPlan.tsx:32,59-66` (orden, medida, regla); E2E `demo.spec.ts:93` «plan para San Isidro» | Parcial en la demo: fijar el guion (brecha 5) |
| R-04 | «¿Cuántos inmuebles críticos bajarían de nivel si se ejecuta el plan?» | Cumple | `indicadores.json` `meta.criticos_antes=110`, `criticos_despues=5`, `inmuebles_que_bajan=327`; `VistaIndicadores.tsx:30-41`; E2E `demo.spec.ts:101` «¿cómo vamos con la meta?» | — |
| R-05 | Riesgo según Ley 1523: «amenaza … exposición … vulnerabilidad» | Cumple | `server/datos/modelo.js:1-21`; `docs/modelo.md` §2.1 | — |
| R-06 | Tres amenazas: inundación, deslizamiento e incendio de cobertura vegetal | Cumple | Factores por tipo en `modelo.js:58`; reglas R1L y R3F por tipo en `plan.js:106-120` | — |
| R-07 | «cuánto bajaría el riesgo si el plan se ejecuta» | Cumple | `plan.js:161` (`aplicarMedidas`, recálculo); `plan_por_zona.csv` columnas `criticos_post` y `altos_post`; puntaje medio antes y después en `regla` | — |
| **Alcance obligatorio y mínimos** |||||
| R-08 | «Cargar el sample de datos» | Cumple | `server/datos/index.js` (`cargarTodo`); Unit `validacion.test.js` «cargarTodo: el modelo corre solo sobre datos validados» | — |
| R-09 | Limpiar «duplicados» (5) | Cumple | `validacion.js:235`; Unit «sample del reto: encuentra los errores sembrados» (`n('duplicado')=5`) | — |
| R-10 | «coordenadas invertidas» (3) | Cumple | `validacion.js:176`; Unit «coordenadas invertidas: se intercambian…» y conteo = 3 | — |
| R-11 | «vacíos» (37 en material o estado) | Cumple | `limpieza.js:70-89` (imputación conservadora y registrada); Unit: 15 + 22 = 37 | — |
| R-12 | «nombres de barrio inconsistentes» (6) | Cumple | `limpieza.js:41-56`, `validacion.js:244`; Unit conteo `barrio_mal_escrito=6` | — |
| R-13 | «41 construcciones de 2026 en zona de amenaza» | Cumple | `limpieza.js:92-107`; Unit `construccion_2026=41`; regla R2 «vigilar» en `plan.js:109` | — |
| R-14 | Mapa con «zonas de amenaza (polígonos y cauces)» | Cumple | `Mapa.tsx:120` (capa `zona-relleno`), `:135` (`cauces`); E2E `contrato.spec.ts:24` «GeoJSON con zonas y cauces» | — |
| R-15 | «inmuebles coloreados por nivel de riesgo» | Cumple | `Mapa.tsx:160-162` (`icon-image` `nivel-<nivel>`); E2E `demo.spec.ts:372` «se ven zonas y grupos» | — |
| R-16 | Mapa interactivo | Cumple | `Mapa.tsx` (MapLibre, clic en zona e inmueble); E2E `demo.spec.ts:85` «mapa centrado» | — |
| R-17 | Modelo que combine «amenaza, vulnerabilidad física y vulnerabilidad social» | Cumple | `modelo.js:4-21` (A, VF, VS con w1=0,6 y w2=0,4), términos en `:121-155` | — |
| R-18 | «puntaje (0–100) y un nivel» | Cumple | `modelo.js:5,40-43` (`RANGOS`, `nivelDe`); `resultados_riesgo.csv` | Sin prueba unitaria de cortes (brecha 2) |
| R-19 | Exposición en la fórmula; la reubicación «lleva la exposición a cero» | Cumple | `modelo.js:8` (E=0 ⇒ R=0); `docs/modelo.md` §4 | — |
| R-20 | «Lista priorizada de inmuebles» | Cumple | `VistaPrioridad.tsx:27` (orden por `posicion`) | — |
| R-21 | Filtros «por localidad, barrio, zona y tipo de amenaza» | Cumple | `VistaPrioridad.tsx:11,26-27,50-52`; E2E `contrato.spec.ts:103` «GET /api/inmuebles con filtros» | — |
| R-22 | «al abrir un inmueble se ve qué variables subieron su puntaje» | Cumple | `DetalleInmueble.tsx:40,78` (`contribuciones`); `modelo.js:106`; `docs/modelo.md` §2.4; E2E `demo.spec.ts:85` | — |
| R-23 | Plan por zona con las 4 medidas: mitigar, reubicar, vigilar y controlar, comunicar | Cumple | `plan.js:106-120` (R1–R5); `VistaPlan.tsx:66` | — |
| R-24 | Plan: «los inmuebles y personas que cubre» | Cumple | `plan_por_zona.csv` columnas `inmuebles`, `personas` y desglose por medida; `VistaPlan.tsx:36` | — |
| R-25 | Plan: «orden de intervención» | Cumple | `plan_por_zona.csv` `orden`; `VistaPlan.tsx:59`; E2E `contrato.spec.ts:47` «ZonaPlan[] ordenado» | — |
| R-26 | Plan: «la regla que justifica cada decisión» | Cumple | `plan_por_zona.csv` columna `regla` (cita SGC 2016 y Decreto 1807) | — |
| R-27 | Indicadores: «inmuebles y personas por nivel de riesgo» | Cumple | `indicadores.json` `por_nivel` y `por_nivel_post`; `VistaIndicadores.tsx:16,71` | — |
| R-28 | «menores de 5 años, adultos mayores y personas con discapacidad en riesgo crítico» | Cumple | `indicadores.json` `criticos_vulnerables` (149, 77 y 13); `VistaIndicadores.tsx:103` | — |
| R-29 | «meta de reducción … cuántos inmuebles críticos bajarían» | Cumple | `meta` 110 → 5 (−95,5 %); `VistaIndicadores.tsx:13-47` | — |
| R-30 | Recalcular suponiendo cada medida: «muro … mejoramiento … reubicación» | Cumple | `plan.js:41` (`EFECTOS`), `:161` (`aplicarMedidas`); `modelo.js` `mod.mejoramiento`; `docs/modelo.md` §4 | — |
| R-31 | Modelo «explicable» (fórmula ponderada o ML) | Cumple | Fórmula ponderada documentada en `docs/modelo.md` §2; Unit `modelo-auditoria.test.js` «las cifras titulares coinciden» | — |
| **Uso del sample (cada archivo)** |||||
| R-32 | `inmuebles.csv` (915 filas) | Cumple | `data/sample/inmuebles.csv`; Unit `inmuebles.length === 910` | — |
| R-33 | `hogares.csv` (1.220) | Cumple | Unit `v.hogares.length === 1220`; VS por hogar (`modelo.js:74-77`) | — |
| R-34 | `zonas_amenaza.geojson` (35 elementos), con umbral de lluvia por zona | Cumple | `GET /api/zonas`; `plan_por_zona.csv` `umbral_lluvia_mm_h`; E2E `contrato.spec.ts:24` | — |
| R-35 | `eventos_historicos.csv` (140) | Cumple | Término «Emergencias históricas en la zona» (`modelo.js:123`); Unit `eventos.length === 139` (EVT-0133 excluido por fecha inválida) | — |
| R-36 | `estaciones_lluvia.csv` y `lluvia_horaria_sep2026.csv` | Cumple | `VistaLluvia.tsx:38-62`; `GET /api/alertas/lluvia`; Unit `publico.test.js` «la hora pico pone en alerta al menos una zona» | — |
| R-37 | `costos_referencia.csv` (8) | Cumple | `plan.js:15` (`tablaCostos`); Unit «tarifas: una tarifa ausente no se toma como costo 0» | — |
| R-38 | `diccionario_de_datos.csv` y README del sample | Cumple | `data/sample/diccionario_de_datos.csv`; `docs/modelo.md` §1 | — |
| R-39 | Unir inmuebles–hogares por `id_inmueble` y zonas–eventos por `id_zona` | Cumple | Unit «ids huérfanos…» y «coherencia con la zona» | — |
| R-40 | «nivel_amenaza describe el sitio, no es el riesgo» | Cumple | `nivel_amenaza` es un término más de A (`modelo.js:121`); el riesgo se calcula aparte | — |
| **Entregables** |||||
| R-41 | Entregable 3: «cuántos inmuebles críticos y cuántas personas bajarían de nivel» | Parcial | `meta.personas_que_bajan=1791`, `personas_criticas` 705 → 36 | Falta el efecto sobre los vulnerables después del plan (brecha 1, ~40 min) |
| R-42 | Entregable 2: archivo «id_inmueble, puntaje, nivel y posición» | Cumple | `data/derivados/resultados_riesgo.csv` (encabezado exacto); README «Entregables» #2 | El archivo está en `.gitignore`: confirmar que va en el ZIP o generarlo en el arranque |
| R-43 | Entregable 2: «Variables usadas, ponderaciones … rangos de cada nivel y justificación» | Cumple | `docs/modelo.md` §2.2 y §2.3; `GET /api/modelo`; E2E `contrato.spec.ts:61` | — |
| R-44 | Entregable 3: tabla del plan por zona con justificación | Cumple | `plan_por_zona.csv`; vista Plan; `GET /api/plan` | — |
| R-45 | Entregable 4: integración con «catastro, SISBÉN, POT, sistemas de atención de emergencias» | Cumple | `docs/integracion.md:21-25` | — |
| R-46 | Entregable 4: formatos y estándares («GeoJSON, API REST») | Cumple | `docs/integracion.md:73-74` (GeoJSON RFC 7946, REST, CAP 1.2); `docs/api.md` | — |
| R-47 | Entregable 4: «cómo se actualizarían los datos» | Cumple | `docs/integracion.md` §3 (`:27-33`) | — |
| R-48 | Entregable 4: «cómo se conectarían los canales de notificación» | Cumple | `docs/integracion.md` §4 (`:40-58`) | El envío real está En desarrollo (R-62) |
| R-49 | Entregable 4: «cómo se protegen los datos personales» | Cumple | `docs/integracion.md` §5 (`:60-70`) | — |
| R-50 | Entregable 4: «Máximo 3 páginas» | Cumple | `docs/integracion.md`: 80 líneas y 1.143 palabras (≈2,5 páginas) | Verificar al exportar a PDF |
| R-51 | Entrega «en un repositorio público o un ZIP» | Parcial | El repo local existe; no se verificó si es público | Confirmar visibilidad del remoto o preparar el ZIP con `data/derivados` (~10 min) |
| R-52 | Entregable 1: «desplegado (URL) o ejecutable en local con instrucciones claras» | Cumple | `README.md` §«Instalación y arranque» y §«Comprobación desde cero» | Sin URL pública (opcional) |
| **Criterios de evaluación** |||||
| R-53 | Impacto (25 %): «tiene en cuenta niños, adultos mayores y personas con discapacidad» | Parcial | VS «personas_dependientes» (`modelo.js:155`); orden por vulnerables en la `regla` del plan; `criticos_vulnerables` | Falta la meta antes y después por grupo vulnerable (brecha 1) |
| R-54 | Calidad técnica (25 %): «Detectó y trató los errores del sample» | Cumple | Unit «sample del reto: encuentra los errores sembrados»; `VistaCalidad.tsx`; E2E «/calidad muestra 142 hallazgos y 94,5 %» | — |
| R-55 | Calidad técnica: «cada puntaje se explica»; calidad del código | Parcial | `contribuciones` por inmueble; 126 pruebas unitarias en verde | Sin pruebas unitarias de las reglas del plan ni de los cortes (brecha 2, ~30 min) |
| R-56 | Escalabilidad (10 %): «crecer a todo el territorio y a otras amenazas» | Parcial | `territorios/_plantilla.json` y `barranquilla.json` (configuración por municipio); `docs/roadmap.md` | Falta la mención de satélite o drones (brecha 4, ~10 min) |
| R-57 | Viabilidad (15 %): «Costos … mantenimiento, actualización … facilidad de uso» | Parcial | Local, SQLite y sin nube (Unit `sin-nube.test.js`); `docs/integracion.md` §6 | Falta el costo anual explícito (brecha 7, ~15 min) |
| R-58 | Privacidad (10 %): vistas públicas «solo información agregada» | Cumple | `server/api/publico.js`; Unit `publico.test.js` (×9), `celdas-pequenas.test.js`, `build-sin-fuga.test.js`; E2E `demo.spec.ts:187` | — |
| R-59 | Privacidad: «al menos dos roles (funcionario y consulta pública)» | Cumple | Roles `funcionario`, `campo` y `publico` más los de usuario `admin`, `prevencion` y `campo` (README «Roles y privacidad»); Unit `auth.test.js` «permisos…» y «público (sin login)…» | — |
| R-60 | Privacidad: mensajes por hogar solo con «acepta_notificaciones = True» | Cumple | `server/api/privacidad.js:17`, `alertas.js:66`; E2E `contrato.spec.ts:197` «solo con consentimiento» | — |
| R-61 | Privacidad: minimización y anonimización (teléfono enmascarado, sin nombres) | Cumple | `docs/integracion.md:61-66`; E2E `contrato.spec.ts:112` «hogares sin teléfono»; Unit `citas-publicas.test.js` y `reportes.test.js` | — |
| **Bonus (+5)** |||||
| R-62 | Notificaciones por canal (SMS, WhatsApp, correo, push o llamadas), simuladas o reales | Cumple (SMS real con aprobación humana; llamadas y WhatsApp desactivados con motivo) | `server/notificaciones/` (ZommIA, Sendblue, Twilio por canal), `POST /api/notificaciones/borrador` → `/:id/aprobar` (exige sesión de Prevención), bitácora SQLite con seguimiento por polling; inscripción ciudadana `POST /api/publico/alertas`; Unit `test/notificaciones-flujo.test.js`, `test/notificaciones.test.js`; servidor real en el puerto 4403: `MENSAJERIA_SIN_CONFIGURAR` con las variables que faltan, 403 para Campo | Falta la llave de ZommIA y el número de prueba en el `.env` (Requiere a Dylan) |
| R-63 | «ficha imprimible para la familia» | Cumple | `FichaFamilia.tsx:17,34` (`window.print`); `POST /api/ia/ficha-familia`; E2E `demo.spec.ts:137` «sin datos personales» | — |
| R-64 | «alerta cuando la lluvia supere el umbral de una zona» | Cumple | `GET /api/alertas/lluvia` y `/cap` (CAP 1.2); `VistaLluvia.tsx`; E2E `contrato.spec.ts:162,274` | El pronóstico con Open-Meteo está En desarrollo (`tp-codex/clima`) |
| R-65 | «costeo del plan y comparación entre mitigar y reubicar» | Cumple | `plan_por_zona.csv` `costo_total_cop`, `costo_reubicar_todos_cop`, `costo_mitigar_cop`, `mas_eficiente`; `VistaPlan.tsx:37,68`; `docs/modelo.md` §6 | — |
| R-66 | «registro de visitas de campo desde el celular» | Cumple | `GET/POST /api/visitas` (`rutas.js:106-116`); rol Campo; `TarjetaVisitas`; E2E «sin scroll horizontal» y «bienvenida de campo» | El registro por foto con visión local está En desarrollo (`tp-codex/fotos`) |
| R-67 | «detección de construcciones nuevas» | Cumple | `limpieza.js:92-107` y regla R2 «vigilar»; Unit conteo = 41 | — |
| R-68 | «interfaz estética y fácil de entender» | Cumple | Vistas en `web/src/components/*`; E2E `accesibilidad.spec.ts` (axe) y «cada vista abre sin errores» | — |
| R-69 | «Al menos un bonus funcionando en la demo» | Cumple | R-62 a R-67 con E2E | — |
| **Restricciones y fuera de alcance** |||||
| R-70 | «solo con el sample … o con datos abiertos»; «Cualquier dato externo debe citarse» | Cumple | `docs/modelo.md` §7 (UNGRD en datos.gov.co, sin entrar al puntaje); `data/kb/*` con fuente; `server/datos_abiertos/` cita entidad, conjunto, licencia y fecha en cada cifra (Indicadores, Configuración y chat), `test/datos-abiertos.test.js` | — |
| R-71 | «no se permite usar datos personales ni números de teléfono reales» | Cumple | Teléfonos enmascarados del sample; Unit `notificaciones.test.js` «simulado por defecto… sin NOTIF_MODO=real no envía» | — |
| R-72 | Fuera de alcance: sin integración institucional real ni imágenes | Cumple | Integración solo documentada; no se procesan imágenes satelitales | — |
| R-73 | «no exige diseños de ingeniería»: «reglas claras y justificadas» | Cumple | Reglas R1–R5 (`plan.js:106-120`) con cita normativa | — |
| **Usuarios y actores** |||||
| R-74 | Usuario principal: equipo de prevención que decide «zonas, medidas y orden» | Cumple | Rol Prevención con vistas Plan, Prioridad e Indicadores | — |
| R-75 | Funcionario de campo, «que programa visitas» | Cumple | `GET /api/visitas/pendientes` (`rutas.js:106`); Unit `auth.test.js` «campo ve inmuebles sin hogares» | — |
| R-76 | La familia, que necesita «entender su nivel de riesgo y qué hacer» | Cumple | Vista pública por barrio (`publico.js`, Unit `publico.test.js`); ficha para la familia | — |
| R-81 | Entregable 5: «5 minutos de presentación con demo en vivo» | Cumple (material) | `docs/pitch.md`, `docs/pitch-jurado.md`, `docs/pitch-entrega.md`, `docs/demo.md`, `docs/deck/index.html`; E2E `demo.spec.ts:126` (las 6 preguntas de la demo seguidas) | La ejecución en vivo no se puede verificar en el código: ensayar con cronómetro |
| **Trabajo en curso (no entra hasta el merge)** |||||
| R-77 | Chat como centro con paneles e historial (soporte de R-03 y R-04 en la demo) | Cumple | Paneles sobre el mapa desde tarjetas, «/» y Ctrl+K (`web/src/components/espacio/`), Esc los cierra, hoja inferior en móvil; historial en el servidor (`server/conversaciones/`, `GET/POST/PATCH/DELETE /api/conversaciones`, `test/conversaciones.test.js`) con buscar, renombrar, fijar, borrar y grupos Hoy/Ayer/7 días, migra el historial anterior del navegador; selector de capas Riesgo, Clima (Open-Meteo real) y Puntos de alerta (`SelectorCapas.tsx`), «/clima» enciende la capa; E2E `asistente.spec.ts` | — |
| R-78 | Ajustes del agente con flujos editables (facilidad de uso, R-57) | Cumple | `server/agente/` (flujos, motor, conectores); `GET/PUT /api/agente/*` solo Prevención; bandeja con aprobación humana obligatoria (`POST /api/agente/ejecuciones/:id/aprobar` exige sesión); Unit `test/agente.test.js` (403 Campo y Ciudadanía, vista previa no envía, validación); probado con el servidor real (DEMO, puerto 4401) | Integrado en `main` (tarea 1, `docs/avance-codex.md`) |
| R-79 | Clima con Open-Meteo (pronóstico para R-64) | Cumple | `server/clima/openmeteo.js` (14 zonas en un lote, caché 15 min, última descarga guardada); `GET /api/clima/zonas`, `/api/alertas/lluvia`, `/api/alertas/lluvia/cap` (status Actual), `/api/publico/estado`, chat `/lluvia`; umbral vigente del agente (`umbralesVigentes`); Unit `test/clima.test.js`; probado contra Open-Meteo real (puerto 4402, respuesta en 1,0 s) | Sin red: último dato con «desactualizado»; sin datos: `CLIMA_SIN_DATOS` |
| R-80 | Fotos con visión local (apoyo a R-66 y R-67) | Cumple | `server/fotos/` (EXIF y GPS borrados, tipo real del archivo, 10 MB y 40 MP), `server/ia/vision.js`, `server/api/fotos.js`; foto en la visita (`TarjetasRoles.tsx`), en el chat (`VistaChat.tsx`) y en el reporte ciudadano (`Reportar.tsx`); `test/fotos.test.js` (7 pruebas) | Commit `19c3d10`. Servidor real: reporte con foto → 201 sin foto ni ubicación en la respuesta; análisis local «Grieta 80 %, se recomienda visita»; chat de Campo con `fotoId`; visita con `fotoId` |

## Notas de método

- Los IDs de entregables (R-41 a R-52) y de criterios (R-53 a R-61) se cruzan porque el reto pide lo mismo en las dos tablas. Cada brecha se cuenta una sola vez.
- Las suites E2E (`pruebas/`) no se corrieron porque necesitan el servidor y Chrome; se citan como evidencia, pero hay que correrlas antes de la entrega (brecha 3).
- En las ramas `claude/chat-centro-564a5b` y `claude/ajustes-agente-fd9a10`, `git log main..rama` no muestra commits propios: el trabajo está sin commit en sus worktrees o aún no se ha empujado.

---

## Parte 2. Desafío QVAC (Tether)

Repo auditado: el repositorio, rama `main` (local, **4 commits por delante de `origin/main`**: 8ec084d, 23c9c00 PWA, bdc1406 herramientas, acccb63). Worktrees en desarrollo: `rama codex/{clima,mensajeria,fotos,nativas,datos-abiertos}`. Fecha: 9-dic-2026. Solo lectura; no se modificó nada.

Verificación ejecutada: `node --test test/sin-nube.test.js test/herramientas.test.js` → **13/13 pasan**. Grep de hosts de IA en la nube y dependencias sobre `main` y los 5 worktrees (detalle en «Riesgos de descalificación»).

## Resumen

**Conteos (23 requisitos), actualizados el 9-dic-2026 al cerrar las 10 tareas:** Cumple 18 · Parcial 4 · En desarrollo 0 · No cumple 1 (Q-09: el repo sigue privado; cambiar la visibilidad le toca a Dylan). La tabla de abajo tiene la evidencia de cada fila; las «Brechas priorizadas» que siguen son las de la auditoría inicial.

**Brechas priorizadas por puntaje en juego**

1. **Repo abierto: No cumple (Q-09, entregable obligatorio).** `gh repo view dylan-vpa/alertme` → `PRIVATE`, y `main` lleva 4 commits sin subir (PWA y herramientas incluidas). Acción: `git push origin main` y cambiar la visibilidad a pública antes de entregar (y revisar que no haya `.env`, `data/auth` ni tokens en el historial).
2. **Implementación QVAC, 25 % (Q-14, Q-08, Q-21).** La base cumple (LLM, embeddings, rerank, OCR, STT y TTS, todo con `@qvac/sdk`), pero el registro de herramientas (`server/ia/herramientas.js`) **no está conectado** al chat ni a `fabric.js` (ningún import fuera de su prueba), y la visión VisionPsy Nano vive solo en el worktree `fotos`. Acción mínima: en `server/api/chat.js`, cuando `proveedor()==='fabric'`, enviar `paraFabric(rol).tools` + `tool_choice:"auto"` en el cuerpo que arma `generarFabric`, acumular `delta.tool_calls` con `acumularToolCalls`, validar con `interpretarFabric` y ejecutar con `ejecutar`; es el mismo formato que el ejemplo `get_weather` del PDF. Fusionar `fotos` con `vision.js` y una prueba.
3. **Problema e Impacto, 25 % (Q-02 Parcial).** La integración con los servicios digitales de la Alcaldía es documental (`docs/integracion.md`) más la consulta probada al ArcGIS público y el CAP 1.2. Acción: fusionar `datos-abiertos` y mostrar en la demo una capa real de la Alcaldía cargada en vivo (Inundación2024), más una lámina con el punto de entrada concreto (quién lo opera, en qué equipo).
4. **Diseño y Experiencia, 15 % (Q-15 Parcial).** Latencia media del LLM local en CPU de **25,8 s**. Acción: precalentar la caché (`IA_PRECALENTAR`), mostrar el streaming del primer token y usar Fabric (1,8 s) para las tareas admitidas por `aptaFabric` durante la demo; documentar la cifra en `docs/arquitectura.md` (hoy no aparece).
5. **Presentación, 15 % (Q-12, Q-17 Parcial).** El Plan B de `docs/demo.md:53` arranca con `IA=off`: ante el jurado de Tether eso enseña la app **sin QVAC**. Acción: cambiar el Plan B a «pasar a Fabric» o «responder de caché QVAC», y ensayar la demo con `/api/estado` visible (muestra `llm_id` y proveedor).
6. **Arquitectura, 5 % (Q-18 Parcial).** Holesail no es viable (Smart App Control bloquea sus módulos nativos). Alternativa honesta: LAN con `HOST=0.0.0.0`, login obligatorio (DEMO se niega fuera de loopback, `server/index.js:28`), **HTTPS** con un proxy inverso local y certificado de la red (p. ej. Caddy con CA interna o `mkcert`) y `COOKIE_SEGURA=1`. Falta añadir el paso reproducible al README (hoy solo se describe en `docs/arquitectura.md`, sección «Red»), y decirlo así en el pitch: «evaluamos Holesail; en la demo, LAN cerrada con HTTPS y login».

**Riesgos de descalificación:** ninguno bloqueante. No hay host de inferencia externo salvo el Fabric del evento (permitido y fijado por allowlist). Dos puntos para blindar: la dependencia transitiva `@ai-sdk/gateway` del paquete `ai` y los proveedores de mensajería de los worktrees (ver la sección).

## Matriz

| ID | Requisito (cita del desafío) | Estado | Evidencia | Brecha y acción |
|---|---|---|---|---|
| Q-01 | Misión: «aborde un problema inmediato para la comunidad de Barranquilla» | Cumple | `README.md:3-13` (gestión del riesgo por vivienda, R = A × V × E, Ley 1523); plan baja críticos de 110 a 5 (`README.md:13`); `docs/pitch.md` | Los datos son sintéticos del reto (`README.md:15`). Decirlo y mostrar la capa oficial real (Q-02). |
| Q-02 | Misión: «se integre lo máximo posible con … servicios públicos digitales del Ayuntamiento» | Parcial | `docs/integracion.md:17-24` (POT, ArcGIS de Barranquilla, UNGRD vía datos.gov.co); `GET /api/alertas/lluvia/cap` (CAP 1.2, `docs/api.md:109`); `GET /api/servicios` (`server/api/servicios.js`); `GET /api/datos-abiertos` (6 conjuntos reales de datos.gov.co por DIVIPOLA: DNP, DANE/Gobernación, MEN, UNGRD, IDEAM; `docs/integracion.md`) | Falta enseñar en vivo una capa oficial de la Alcaldía cargada en el mapa; Sisbén nominal y catastro por predio requieren convenio. |
| Q-03 | «Utiliza IA 100% localmente - sin dependencias de API externas de inferencia» | Cumple | Proveedor por defecto `local` (`server/ia/fabric.js:51`); `@qvac/sdk` en `server/ia/qvac.js:7`; worker en CPU y modelos en `~/.qvac/models` (`docs/arquitectura.md:3`) | Ninguna. Las llamadas a internet que existen son datos (OSM, Open-Meteo, ArcGIS), no inferencia. |
| Q-04 | «en el propio dispositivo … vía la QVAC SDK o … QVAC Fabric» | Cumple | SDK: `loadModel/completion/embed` (`server/ia/qvac.js:7,55,90`); Fabric: `generarFabric` (`server/ia/fabric.js:114-155`); selector `POST /api/ia/proveedor` (`docs/api.md:103-107`) | Ninguna. |
| Q-05 | «Estrictamente prohibido utilizar nubes de inferencia externas o APIs de pago» | Cumple | Prueba `sin nube: ninguna dependencia…` y `…no llama a hosts de IA…` (`test/sin-nube.test.js:31-47`), pasa; grep sin hosts de IA en `server`, `web/src`, `scripts` | La prueba solo mira dependencias **directas**. Acción: ampliarla a `package-lock.json` o documentar por qué `@ai-sdk/gateway` es inerte (ver riesgos). |
| Q-06 | «Toda la inferencia de IA debe ejecutarse utilizando QVAC» | Cumple | LLM y embeddings `qvac.js:55,90`; rerank `server/ia/rerank.js:9`; OCR docTR `server/ia/ocr.js:14,82`; STT/TTS `server/ia/voz.js:5,108`; chat usa `ai` solo para el stream (`server/api/chat.js:9`) | Ninguna. La plantilla de respaldo no es IA. |
| Q-07 | Topología: «servidor de inferencia que ponemos a disposición de los hackers» | Cumple | Allowlist `HOSTS_FABRIC = {'64.226.114.64'}` y HTTPS obligatorio (`fabric.js:20,34-36`); prueba `QVAC Fabric: solo el servidor del evento, por HTTPS…` (`test/sin-nube.test.js:49`); medido: 1,8 s, modelo `qwen4-mtp`, certificado válido (`docs/arquitectura.md:76`) | Token por `.env` (`QVAC_FABRIC_TOKEN`), nunca en el repo. Mantenerlo así. |
| Q-08 | Ejemplo del PDF: «Ejemplo de una tool call» con `tools` y `tool_choice` | Cumple | `server/ia/fabric.js` (`decidirFabric`: `tools` + `tool_choice: "auto"`), `server/ia/agente-chat.js` (Fabric, Qwen local con JSON validado, reglas fijas), `server/api/chat.js`; `test/agente-chat.test.js` (9). Servidor real el 9-dic-2026: «Abre el plan de ZI-06» → Fabric elige `abrir_panel {plan, ZI-06}` en 1,8 s y la interfaz abre «Plan por zona · ZI-06»; Qwen3 1.7B local acierta en 4 a 8 s; latencias en `docs/arquitectura.md` | — |
| Q-09 | Entregable: «Envía tu repositorio abierto» | **No cumple** | `gh repo view dylan-vpa/alertme` → `isPrivate: true`; `main...origin/main [ahead 4]` | Acción: `git push origin main`, revisar secretos en el historial y hacer público el repo. |
| Q-10 | Entregable: «desglose arquitectónico que muestre la ruta de datos e inferencia» | Cumple | `docs/arquitectura.md:5-70` (diagrama mermaid con ruta local, filtro `aptaFabric` y Fabric por HTTPS SSE) | Añadir al diagrama visión (VisionPsy) y tool calling cuando se fusionen. |
| Q-11 | Entregable: «los pasos de configuración» | Cumple | `README.md:23-60` (instalación y «Comprobación desde cero»), `README.md:88` (descarga explícita de modelos), `.env.example:63-77` (variables de Fabric), `pruebas/README.md` | Faltan en el README los pasos para activar Fabric (`QVAC_PROVEEDOR=fabric`, URL y token) y los de red LAN/HTTPS. Añadir 6 líneas. |
| Q-12 | Entregable: «demostración en vivo funcionando que exhiba la ejecución en hardware local» | Cumple | `docs/demo.md`: guion de 5 min, Plan B «Fabric del evento» y Plan C «respuestas QVAC en caché» (probado el 9-dic-2026: con `IA=off`, INM-00352 responde `"origen":"cache"` con texto de Qwen3 1.7B). `pruebas/qvac/qvac-real.spec.ts`: 5/5 con QVAC real en :4321. Latencia medida en `docs/arquitectura.md` (primer texto a 2,7 s en streaming). `IA_PRECALENTAR` probado | Ensayo cronometrado con el portátil del evento |
| Q-13 | Criterio Problema e Impacto (25 %): «Relevancia, urgencia e impacto tangible» | Cumple | Riesgo explicable por inmueble, plan por zona con costeo ($34.705 M), propagación, alertas CAP, privacidad Ley 1581 (`README.md:5-13,140`) | Reforzar con la integración real (Q-02). |
| Q-14 | Criterio Implementación QVAC (25 %): «Cero dependencias de IA en la nube» | Cumple | 6 capacidades QVAC locales con mediciones: STT 1,7 s; TTS 9,8 s de audio en 0,57 s; OCR docTR 2,4 s/página; rerank 12/13 → 13/13 (`docs/arquitectura.md:88-108`); Fabric opcional | Subiría con tool calling (Q-08) y visión (Q-21) en `main`. |
| Q-15 | Criterio Diseño y Experiencia (15 %): «Usabilidad, calidad de la interfaz … accesibilidad» | Parcial | Pruebas axe y WCAG 2.2 (`pruebas/e2e/accesibilidad.spec.ts`, commits e3ebb64, a8650cc); voz para leer y dictar; streaming | 25,8 s de espera en CPU. Acción: precalentar caché, mostrar primer token y estado de carga; Fabric para tareas admitidas. |
| Q-16 | Criterio Creatividad y Originalidad (15 %): «resolución innovadora … dentro de las restricciones locales/P2P» | Cumple | Filtro de privacidad para elegir qué va a Fabric (`fabric.js:41-46`); mapa offline (`scripts/basemap-offline.mjs`); voz, OCR y rerank locales; CAP 1.2 | La parte P2P no existe (Holesail descartado, Q-18). Contarlo como restricción evaluada. |
| Q-17 | Criterio Presentación (15 %): «Claridad de la demostración en vivo … explicación de la ejecución en hardware local» | Parcial | `docs/pitch.md`, `docs/pitch-jurado.md`, `docs/pitch-entrega.md`, `docs/deck/`, `docs/demo.md` | Falta una lámina que muestre el hardware (Ryzen 7, 13,7 GB, sin GPU) y `/api/estado` en vivo; corregir Plan B. |
| Q-18 | Criterio Arquitectura (5 %): «topología de red limpia (p. ej., tunelización con Holesail)» | Parcial | Receta en `README.md` («Red local con HTTPS»): `HOST=0.0.0.0`, login obligatorio, Caddy + mkcert, `COOKIE_SEGURA=1`. Prueba de humo el 9-dic-2026: responde desde la IP de la red, `X-Rol` sin sesión da 403 y `DEMO=1` no arranca con `HOST=0.0.0.0` | Holesail no viable (Smart App Control). Caddy y mkcert no están instalados en este PC: falta probar el proxy HTTPS (Requiere a Dylan) |
| Q-19 | Premios: «750 USDT … impacto» y «750 USDT … mejor implementación tecnológica» | Cumple (alineación) | `docs/pitch.md:10-12` apunta a ambos jurados | Ninguna; las brechas Q-02 y Q-08 son las que mueven cada premio. |
| Q-20 | Juego limpio: «enrutando cargas de inferencia a API en la nube cerradas serán descalificadas» | Cumple | Allowlist + HTTPS + `redirect:'error'` (`fabric.js:20,34-36,129`); prueba de no-fetch con destino prohibido (`test/sin-nube.test.js:63-72`); grep limpio en `main` y worktrees | Ver riesgos: blindar `@ai-sdk/gateway` y mensajería. |
| Q-21 | Visión local con VisionPsy Nano | Cumple | `server/ia/vision.js` (`loadModel`/`completion` de `@qvac/sdk`, rutas de disco, sin descarga en la solicitud); `test/sin-nube.test.js` cubre `analizarFoto`; mediciones en `docs/arquitectura.md` (22 a 25 s por foto en CPU) | Commit `19c3d10`. Calidad limitada del modelo de 460M: por eso todo análisis exige revisión humana |
| Q-22 | PWA | Cumple | En `main` (subido): manifiestos, íconos, service worker; `pruebas/e2e/pwa.spec.ts` (Pixel 7 emulado: criterios de instalación, caché y consulta sin conexión) dentro de la suite E2E en verde del 9-dic-2026; `README.md` «Instalar como app» | Instalar en un teléfono real exige HTTPS por la LAN (Q-18) |
| Q-23 | Ramas `clima`, `mensajeria`, `fotos`, `nativas` y `datos-abiertos` | Cumple | Integradas en `main`: clima (`33b115c`), mensajería (`8b2d6b0`), fotos (`19c3d10`), apps nativas (`6ef4ee1`, `docs/apps.md`, `test/apps.test.js` abre la app empaquetada y consulta `/api/estado`), datos abiertos (`GET /api/datos-abiertos`, `test/datos-abiertos.test.js`) | El APK y el instalador los compila GitHub Actions, que hoy no arranca en la cuenta (ver `docs/avance-codex.md`). |

## Riesgos de descalificación

Método: grep de hosts de IA en la nube (`api.openai.com`, `api.anthropic.com`, `generativelanguage.googleapis`, `aiplatform.googleapis`, `openrouter`, `api.groq`, `api.mistral`, `cohere`, `huggingface.co`, `replicate`, `together`, `bedrock`, `openai.azure`, `deepseek`, `x.ai`, `fireworks`, `perplexity`) en `.js/.mjs/.ts/.tsx/.json` (sin `node_modules`, `dist`, `package-lock.json`) de `main` y de los 5 worktrees; inventario de URLs `https?://` en `server/`; revisión de dependencias en todos los `package.json` (raíz, `web/`, `apps/*`).

| Hallazgo | Dónde | Riesgo | Acción |
|---|---|---|---|
| Único host de inferencia externo: `https://64.226.114.64` (Fabric del evento) | `server/ia/fabric.js:20` en `main` y worktrees | Permitido por el reto. Bajo | Mantener allowlist y HTTPS; no ampliar `HOSTS_FABRIC`. |
| `huggingface.co/.../bge-reranker-v2-m3-Q4_K_M.gguf` | `server/ia/catalogo.js:23` (todas las copias) | Es **descarga de pesos** para correr local, no inferencia. Bajo, pero un revisor con grep lo verá | Comentario junto a la URL: «descarga de pesos; la inferencia corre con QVAC local». |
| Paquete `ai@7.1.3` trae como dependencia `@ai-sdk/gateway` (Vercel AI Gateway) | `node_modules/ai/package.json`; `ai` declarado en `package.json` y `web/package.json` | Inerte: solo se usan `createUIMessageStream`, `pipeUIMessageStreamToResponse`, `DefaultChatTransport` y tipos (`server/api/chat.js:9`, `web/src/lib/chat.ts:4`); la prueba prohíbe `generateText/streamText`. Riesgo **de percepción** medio | Documentarlo en `docs/arquitectura.md` y ampliar `sin-nube` para fallar si algún archivo importa `@ai-sdk/gateway` o usa un `model:` string con el paquete `ai`. |
| Mensajería: `https://sales.ikoodi.com/api/ext/v1` (ZommIA), `api.twilio.com`, `api.sendblue.co` | `tp-codex/clima/server/notificaciones/proveedores/http.js:3`, `tp-codex/mensajeria/server/notificaciones/proveedores/zommia.js:3`, worktrees `mensajeria` y `fotos` | No es inferencia, pero ZommIA es una plataforma comercial externa; si genera o reescribe texto con IA propia, sería inferencia fuera de QVAC. Medio | Confirmar que solo envía mensajes ya redactados por QVAC; dejarlo apagado (`simulado`) en la demo y anotarlo en `docs/integracion.md`. |
| Datos externos: Open-Meteo, ArcGIS, datos.gov.co, IGAC, SGC, OSM | `server/api/servicios.js`, worktree `clima` | Datos, no inferencia. Bajo | Ninguna. |
| Dependencias directas de IA en la nube | Todos los `package.json` revisados | Ninguna encontrada (`openai`, `@anthropic-ai/*`, `@google/genai`, `@ai-sdk/<proveedor>`, `langchain`, `ollama`, etc.) | Ejecutar `npm test` en cada worktree antes de fusionar. |
| Hosts de IA en la nube en el código (`main` y worktrees) | grep | Ninguno, salvo la lista de rechazo dentro de `test/sin-nube.test.js` | Ninguna. |

## Mediciones citadas

Fabric del evento: 1,8 s, modelo `qwen4-mtp`, HTTPS válido. LLM local Qwen3 1.7B en CPU: 25,8 s de media. Rerank: 12/13 → 13/13. Voz a texto: 1,7 s. Texto a voz: 9,8 s de audio en 0,57 s. OCR docTR: 2,4 s por página. Holesail: no viable por Smart App Control.
