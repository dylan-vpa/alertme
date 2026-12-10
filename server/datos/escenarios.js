// Escenarios del plan de prevención sobre la muestra del reto:
//  - simularPresupuesto: qué se financia con un presupuesto limitado y cuánto baja el riesgo (manejo presupuestal);
//  - proyectarPlan: qué pasa si el plan se aplica (antes y después, por componente de R = A × V × E);
//  - planVisitas: el plan del funcionario de Campo según su capacidad de visitas por día, en rutas cortas.
// Todo se calcula con los niveles y costos que ya trae cada inmueble (server/datos/plan.js): nada se inventa aquí.
import { proyeccionZona } from './territorial.js';
import { motivosPendiente } from '../api/visitas.js';

const RANGO = { critico: 3, alto: 2, medio: 1, bajo: 0 };
const NIVELES = ['critico', 'alto', 'medio', 'bajo'];
const vuln = (x) => (x.menores_5 || 0) + (x.adultos_mayores || 0) + (x.personas_discapacidad || 0);
const suma = (xs, f) => xs.reduce((a, x) => a + (Number(f(x)) || 0), 0);
const r1 = (v) => Math.round(v * 10) / 10;
export const CRITERIOS = {
  orden: 'Orden del plan (críticos, personas vulnerables y emergencias históricas)',
  eficiencia: 'Más críticos y altos que bajan por cada peso invertido',
  vulnerables: 'Más menores de 5, adultos mayores y personas con discapacidad en riesgo crítico primero',
};

/** Costo de la obra colectiva de cada zona: lo que el plan carga a la zona y no a una vivienda (limpieza de cauce, franja cortafuego). */
export function obrasPorZona(datos) {
  const m = new Map();
  for (const z of datos.plan) {
    const viviendas = suma(datos.inmuebles.filter((x) => x.id_zona === z.id_zona), (x) => x.costo_medida_cop);
    m.set(z.id_zona, Math.max(0, Math.round(z.costo_total_cop - viviendas)));
  }
  return m;
}

/** Resumen por nivel de un conjunto de inmuebles con el nivel que se elija (antes o después). */
function conteo(xs, nivelDe) {
  const por = Object.fromEntries(NIVELES.map((n) => [n, { inmuebles: 0, personas: 0 }]));
  const vulnerables = { menores_5: 0, adultos_mayores: 0, discapacidad: 0 };
  for (const x of xs) {
    const n = nivelDe(x);
    por[n].inmuebles++; por[n].personas += x.num_personas;
    if (n === 'critico') { vulnerables.menores_5 += x.menores_5 || 0; vulnerables.adultos_mayores += x.adultos_mayores || 0; vulnerables.discapacidad += x.personas_discapacidad || 0; }
  }
  return { por_nivel: por, criticos: por.critico.inmuebles, altos: por.alto.inmuebles, personas_criticas: por.critico.personas,
    personas_alto_o_critico: por.critico.personas + por.alto.personas, vulnerables_criticos: vulnerables,
    vulnerables_criticos_total: vulnerables.menores_5 + vulnerables.adultos_mayores + vulnerables.discapacidad };
}

/**
 * Qué se financia con `monto` (COP) y cuánto baja el riesgo. Supuestos, a la vista en `supuestos`:
 *  - una vivienda baja a su nivel después del plan solo si se financia su medida y, si su zona tiene obra colectiva
 *    (limpieza de cauce o franja cortafuego) y la vivienda no se reubica, también la obra: la obra baja la amenaza
 *    de toda la zona y el mejoramiento la vulnerabilidad de cada casa;
 *  - comunicar no cuesta; las zonas se atienden en el orden del criterio y, dentro de cada zona, primero la obra y
 *    luego las viviendas de mayor nivel, más personas vulnerables y mayor puntaje;
 *  - si algo no cabe se salta y se sigue con lo que sí cabe (lo más barato que quede).
 */
export function simularPresupuesto(datos, monto, { criterio = 'orden', zonas = null } = {}) {
  if (!CRITERIOS[criterio]) criterio = 'orden';
  const obras = obrasPorZona(datos);
  const plan = datos.plan.filter((z) => !zonas?.length || zonas.includes(z.id_zona));
  const xsDe = new Map(plan.map((z) => [z.id_zona, datos.inmuebles.filter((x) => x.id_zona === z.id_zona)]));
  const beneficio = (z) => (z.criticos - z.criticos_post) + 0.5 * ((z.altos ?? 0) - (z.altos_post ?? 0));
  const vulnZ = (z) => suma(Object.values(z.personas_vulnerables_criticas ?? {}), (v) => v) - suma(Object.values(z.personas_vulnerables_criticas_post ?? {}), (v) => v);
  const orden = [...plan].sort(criterio === 'eficiencia'
    ? (a, b) => (beneficio(b) / Math.max(b.costo_total_cop, 1) - beneficio(a) / Math.max(a.costo_total_cop, 1)) || a.orden - b.orden
    : criterio === 'vulnerables' ? (a, b) => vulnZ(b) - vulnZ(a) || a.orden - b.orden
      : (a, b) => a.orden - b.orden);

  let queda = Math.max(0, Number(monto) || 0);
  const financiado = new Set(), obraOk = new Map();
  const filas = [];
  for (const z of orden) {
    const xs = [...xsDe.get(z.id_zona)].sort((a, b) => RANGO[b.nivel] - RANGO[a.nivel] || vuln(b) - vuln(a) || b.puntaje - a.puntaje);
    const obra = obras.get(z.id_zona) ?? 0;
    let gastado = 0;
    const okObra = obra === 0 || obra <= queda;
    if (obra > 0 && okObra) { queda -= obra; gastado += obra; }
    obraOk.set(z.id_zona, okObra);
    for (const x of xs) {
      // Sin la obra, mitigar o vigilar una casa no la baja de nivel: no se gasta en eso.
      if (!okObra && x.medida !== 'reubicar') continue;
      const c = x.costo_medida_cop || 0;
      if (c <= queda) { queda -= c; gastado += c; financiado.add(x.id_inmueble); }
    }
    const fin = xs.filter((x) => financiado.has(x.id_inmueble));
    const baja = (x) => financiado.has(x.id_inmueble) && (x.medida === 'reubicar' || okObra);
    const despues = xs.filter((x) => (baja(x) ? x.nivel_post : x.nivel) === 'critico').length;
    filas.push({
      id_zona: z.id_zona, nombre_zona: z.nombre_zona, tipo_amenaza: z.tipo_amenaza, orden: z.orden,
      costo_total_cop: z.costo_total_cop, asignado_cop: Math.round(gastado), cobertura_pct: z.costo_total_cop ? Math.round(gastado / z.costo_total_cop * 100) : 100,
      completa: fin.length === xs.length && okObra, obra_cop: obra, obra_financiada: obra > 0 ? okObra : null,
      viviendas_financiadas: fin.filter((x) => (x.costo_medida_cop || 0) > 0).length,
      reubicaciones: fin.filter((x) => x.medida === 'reubicar').length,
      criticos: z.criticos, criticos_con_presupuesto: despues, criticos_con_plan_completo: z.criticos_post,
    });
  }
  const todos = plan.flatMap((z) => xsDe.get(z.id_zona));
  const nivelCon = (x) => (financiado.has(x.id_inmueble) && (x.medida === 'reubicar' || obraOk.get(x.id_zona)) ? x.nivel_post : x.nivel);
  const antes = conteo(todos, (x) => x.nivel), con = conteo(todos, nivelCon), completo = conteo(todos, (x) => x.nivel_post);
  const costoPlan = suma(plan, (z) => z.costo_total_cop);
  const usado = Math.max(0, Number(monto) || 0) - queda;
  const pendientes = filas.filter((f) => !f.completa).map((f) => ({ id_zona: f.id_zona, nombre_zona: f.nombre_zona, falta_cop: Math.max(0, f.costo_total_cop - f.asignado_cop) }));
  return {
    monto_cop: Math.round(Number(monto) || 0), usado_cop: Math.round(usado), sobrante_cop: Math.round(queda),
    criterio, criterio_texto: CRITERIOS[criterio], costo_plan_completo_cop: Math.round(costoPlan),
    cubre_pct: costoPlan ? Math.round(Math.min(usado, costoPlan) / costoPlan * 100) : 100,
    antes, con_presupuesto: con, plan_completo: completo,
    criticos_que_bajan: antes.criticos - con.criticos,
    personas_que_salen_de_critico: antes.personas_criticas - con.personas_criticas,
    vulnerables_que_salen_de_critico: antes.vulnerables_criticos_total - con.vulnerables_criticos_total,
    logro_de_la_meta_pct: antes.criticos - completo.criticos ? Math.round((antes.criticos - con.criticos) / (antes.criticos - completo.criticos) * 100) : 100,
    costo_por_critico_evitado_cop: antes.criticos - con.criticos ? Math.round(usado / (antes.criticos - con.criticos)) : null,
    zonas: filas, pendientes,
    supuestos: [
      'Una vivienda baja de nivel solo si se financia su medida y, si su zona tiene obra colectiva y no se reubica, también la obra.',
      'Dentro de cada zona se financian primero la obra y luego las viviendas de mayor nivel, con más personas vulnerables y mayor puntaje.',
      'Costos de referencia ficticios del reto (costos_referencia.csv); comunicar no tiene costo.',
    ],
  };
}

/** Comparación de los tres criterios con el mismo presupuesto: cuál baja más críticos y cuál protege más vulnerables. */
export function compararCriterios(datos, monto) {
  return Object.keys(CRITERIOS).map((c) => {
    const s = simularPresupuesto(datos, monto, { criterio: c });
    return { criterio: c, texto: CRITERIOS[c], criticos_que_bajan: s.criticos_que_bajan, vulnerables_que_salen_de_critico: s.vulnerables_que_salen_de_critico, personas_que_salen_de_critico: s.personas_que_salen_de_critico, usado_cop: s.usado_cop };
  });
}

/**
 * Qué pasa si se aplica el plan (o lo que alcance con `monto`): antes y después en una zona o en todo el territorio,
 * cómo actúa cada medida sobre R = A × V × E y las personas afectadas por año esperadas.
 */
export function proyectarPlan(datos, { idZona = null, monto = null } = {}) {
  const zonas = idZona ? datos.plan.filter((z) => z.id_zona === idZona) : datos.plan;
  if (!zonas.length) return null;
  const ids = new Set(zonas.map((z) => z.id_zona));
  const xs = datos.inmuebles.filter((x) => ids.has(x.id_zona));
  const sim = monto != null ? simularPresupuesto(datos, monto, { zonas: [...ids] }) : null;
  const antes = conteo(xs, (x) => x.nivel);
  const despues = sim ? sim.con_presupuesto : conteo(xs, (x) => x.nivel_post);
  const media = (f) => r1(suma(xs, f) / (xs.length || 1));
  const proy = zonas.map((z) => proyeccionZona(datos, z.id_zona)).filter(Boolean);
  const afectadas = suma(proy, (p) => p.proyeccion.personas_afectadas_por_anio);
  const emergencias = suma(proy, (p) => p.proyeccion.emergencias_por_anio);
  // Estimación: los afectados por año bajan en la misma proporción que las personas en riesgo alto o crítico.
  const factor = antes.personas_alto_o_critico ? despues.personas_alto_o_critico / antes.personas_alto_o_critico : 1;
  const conMedida = (m) => xs.filter((x) => x.medida === m);
  const reub = conMedida('reubicar'), mit = conMedida('mitigar'), vig = conMedida('vigilar'), com = conMedida('comunicar');
  const z = idZona ? zonas[0] : null;
  return {
    alcance: z ? { id_zona: z.id_zona, nombre_zona: z.nombre_zona, tipo_amenaza: z.tipo_amenaza, orden: z.orden } : { territorio: true, zonas: zonas.length },
    con_presupuesto: sim ? { monto_cop: sim.monto_cop, usado_cop: sim.usado_cop, cubre_pct: sim.cubre_pct } : null,
    antes, despues,
    puntaje_medio: { antes: media((x) => x.puntaje), despues: sim ? null : media((x) => x.puntaje_post) },
    inmuebles_que_bajan: sim ? null : xs.filter((x) => RANGO[x.nivel_post] < RANGO[x.nivel]).length,
    personas_que_bajan: sim ? null : suma(xs.filter((x) => RANGO[x.nivel_post] < RANGO[x.nivel]), (x) => x.num_personas),
    como_baja_el_riesgo: [
      { medida: 'reubicar', componente: 'Exposición (E → 0)', inmuebles: reub.length, personas: suma(reub, (x) => x.num_personas), texto: 'La familia sale del sitio: la exposición queda en cero.' },
      { medida: 'mitigar', componente: 'Amenaza (A↓) y vulnerabilidad física (V↓)', inmuebles: mit.length, personas: suma(mit, (x) => x.num_personas), texto: 'La obra colectiva (cauce, muro, drenaje o cortafuego) baja la amenaza y el mejoramiento baja la fragilidad de la casa.' },
      { medida: 'vigilar', componente: 'Control de la ocupación (evita que E crezca)', inmuebles: vig.length, personas: suma(vig, (x) => x.num_personas), texto: 'Visita técnica y control urbano a construcciones nuevas y casos en seguimiento.' },
      { medida: 'comunicar', componente: 'Preparación (respuesta más rápida)', inmuebles: com.length, personas: suma(com, (x) => x.num_personas), texto: 'Alertas, rutas de evacuación y simulacros para riesgo medio o bajo.' },
    ],
    por_anio: {
      emergencias_esperadas: r1(emergencias), probabilidad_pct: z ? proy[0]?.proyeccion.probabilidad_proximo_anio_pct ?? null : null,
      personas_afectadas_hoy: r1(afectadas), personas_afectadas_con_plan: r1(afectadas * factor),
      nota: 'Estimación: las emergencias siguen el ritmo de 2015–2026 (Poisson) y los afectados bajan en la misma proporción que las personas en riesgo alto o crítico.',
    },
    costo_cop: sim ? sim.usado_cop : suma(zonas, (q) => q.costo_total_cop),
  };
}

/* ---------------- Plan de Campo: capacidad de visitas y rutas cortas ---------------- */
const RADIO_TIERRA = 6371;
export function km(a, b) {
  const rad = Math.PI / 180, dLat = (b.lat - a.lat) * rad, dLon = (b.lon - a.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * RADIO_TIERRA * Math.asin(Math.sqrt(h));
}
export const SUPUESTOS_CAMPO = { minutos_por_visita: 35, km_por_hora: 4, jornada_horas: 8, factor_calles: 1.3 };

/** Prioridad de una visita: nivel, personas vulnerables, sin visita, construcción nueva y puntaje. */
function prioridadVisita(x) {
  const m = motivosPendiente(x);
  return RANGO[x.nivel] * 100 + Math.min(vuln(x), 6) * 8 + (m.includes('Sin visita técnica') ? 25 : 0) + (m.some((s) => /Construcci/.test(s)) ? 20 : 0) + x.puntaje / 10;
}

/**
 * Plan de visitas para Campo: las `porDia × dias` visitas más prioritarias (sin visita técnica, construcciones de 2026
 * y viviendas en riesgo crítico o alto que deben confirmar su medida), agrupadas por cercanía en jornadas y ordenadas
 * como ruta (vecino más cercano). Las ya registradas se descuentan.
 */
export function planVisitas(datos, { zona = null, porDia = 8, dias = 5, registradas = [] } = {}) {
  porDia = Math.max(1, Math.min(30, Math.round(Number(porDia) || 8)));
  dias = Math.max(1, Math.min(20, Math.round(Number(dias) || 5)));
  const ya = new Set(registradas.map((v) => v.id_inmueble));
  const cand = datos.inmuebles
    .filter((x) => (!zona || x.id_zona === zona) && !ya.has(x.id_inmueble))
    .filter((x) => motivosPendiente(x).length || (RANGO[x.nivel] >= 2 && x.medida !== 'comunicar'))
    .map((x) => ({ x, p: prioridadVisita(x) }))
    .sort((a, b) => b.p - a.p);
  const total = cand.length;
  const pool = cand;
  const jornadas = [];
  const libres = new Set(pool.map((_, i) => i));
  for (let d = 0; d < dias && libres.size; d++) {
    // La jornada arranca en la visita más prioritaria que quede. Se completa con las de su misma zona entre las
    // 2 × capacidad más prioritarias que queden allí, eligiendo las más cercanas: rutas cortas sin soltar la prioridad.
    const semilla = Math.min(...libres);
    const s = pool[semilla].x;
    const mismaZona = [...libres].filter((i) => i !== semilla && pool[i].x.id_zona === s.id_zona).slice(0, porDia * 2);
    const otras = mismaZona.length < porDia - 1 ? [...libres].filter((i) => i !== semilla && pool[i].x.id_zona !== s.id_zona).slice(0, porDia * 2) : [];
    const dia = [semilla, ...[...mismaZona].sort((a, b) => km(s, pool[a].x) - km(s, pool[b].x)),
      ...otras.sort((a, b) => km(s, pool[a].x) - km(s, pool[b].x))].slice(0, porDia);
    dia.forEach((i) => libres.delete(i));
    // Ruta: vecino más cercano desde la más prioritaria.
    const resto = dia.filter((i) => i !== semilla).map((i) => pool[i]);
    const ruta = [pool[semilla]];
    while (resto.length) {
      const u = ruta[ruta.length - 1].x;
      resto.sort((a, b) => km(u, a.x) - km(u, b.x));
      ruta.push(resto.shift());
    }
    const distancia = ruta.slice(1).reduce((a, r, i) => a + km(ruta[i].x, r.x), 0) * SUPUESTOS_CAMPO.factor_calles;
    const horas = ruta.length * SUPUESTOS_CAMPO.minutos_por_visita / 60 + distancia / SUPUESTOS_CAMPO.km_por_hora;
    jornadas.push({
      dia: d + 1, zonas: [...new Set(ruta.map((r) => r.x.id_zona))], barrios: [...new Set(ruta.map((r) => r.x.barrio))],
      km: r1(distancia), horas: r1(horas), cabe_en_jornada: horas <= SUPUESTOS_CAMPO.jornada_horas,
      visitas: ruta.map(({ x }, i) => ({
        orden: i + 1, id_inmueble: x.id_inmueble, id_zona: x.id_zona, barrio: x.barrio, tipo_amenaza: x.tipo_amenaza,
        nivel: x.nivel, medida: x.medida, lat: x.lat, lon: x.lon, personas: x.num_personas, vulnerables: vuln(x),
        motivos: [...motivosPendiente(x), ...(RANGO[x.nivel] >= 2 && x.medida !== 'comunicar' ? [`Confirmar medida: ${x.medida}`] : [])],
      })),
    });
  }
  const programadas = jornadas.reduce((a, j) => a + j.visitas.length, 0);
  return {
    zona, por_dia: porDia, dias, pendientes_total: total, programadas,
    dias_para_todas: Math.ceil(total / porDia), semanas_para_todas: r1(total / porDia / 5),
    criticas_programadas: jornadas.reduce((a, j) => a + j.visitas.filter((v) => v.nivel === 'critico').length, 0),
    vulnerables_cubiertos: jornadas.reduce((a, j) => a + j.visitas.reduce((b, v) => b + v.vulnerables, 0), 0),
    jornadas, supuestos: SUPUESTOS_CAMPO,
  };
}

/**
 * Lee un monto en pesos escrito como lo diría una persona: «5.000 millones», «5 mil millones», «$12.500.000.000»,
 * «20 MM», «2,5 billones». Un número solo, menor de un millón, se lee en millones («presupuesto de 8000» = 8.000 millones).
 * null si no hay cifra.
 */
export function leerMonto(texto) {
  const t = String(texto ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\$/g, ' ');
  const m = t.match(/(\d{1,3}(?:\.\d{3})+(?:,\d+)?|\d+(?:[.,]\d+)?)\s*(mil\s+millones|millones|millon|mm|mill|m\b|billones|billon|mil\b)?/);
  if (!m) return null;
  let s = m[1];
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) s = s.replace(/\./g, '').replace(',', '.'); // 5.000.000 o 5.000,5
  else s = s.replace(',', '.');
  const v = Number(s);
  if (!Number.isFinite(v) || v <= 0) return null;
  const u = (m[2] ?? '').replace(/\s+/g, ' ');
  const mult = u === 'mil millones' ? 1e9 : /^(millones|millon|mm|mill|m)$/.test(u) ? 1e6 : /^billon/.test(u) ? 1e12 : u === 'mil' ? 1e3 : v < 1e6 ? 1e6 : 1;
  return Math.round(v * mult);
}

/**
 * Cuánto dinero hace falta para lograr `metaPct` % de la meta de reducción de críticos (con el criterio dado).
 * Búsqueda binaria sobre simularPresupuesto: el resultado es monótono en el monto. Redondea a millones.
 */
export function montoParaMeta(datos, metaPct, { criterio = 'orden' } = {}) {
  const meta = Math.max(1, Math.min(100, Number(metaPct) || 50));
  let lo = 0, hi = Math.ceil(datos.plan.reduce((a, z) => a + z.costo_total_cop, 0) / 1e6) * 1e6;
  if (simularPresupuesto(datos, hi, { criterio }).logro_de_la_meta_pct < meta) return { meta_pct: meta, monto_cop: hi };
  while (hi - lo > 1e7) {
    const m = Math.round((lo + hi) / 2 / 1e6) * 1e6;
    if (simularPresupuesto(datos, m, { criterio }).logro_de_la_meta_pct >= meta) hi = m; else lo = m;
  }
  return { meta_pct: meta, monto_cop: hi };
}

/* ---------------- Cifras por año: histórico, ahora y proyección ---------------- */
// Referencias reales de Barranquilla y el área metropolitana (contexto; no entran en ninguna cuenta).
export const REFERENCIAS_REALES = [
  { cifra: 'Al menos 117 personas muertas por arroyos en un siglo', fuente: 'Proyecto Arroyos de Barranquilla, citado por Infobae (20-jul-2026)', url: 'https://www.infobae.com/colombia/2026/07/20/asi-evolucionaron-los-famosos-y-peligrosos-arroyos-de-barranquilla-117-personas-fueron-arrastradas-en-el-ultimo-siglo/' },
  { cifra: 'Más de 710.000 millones de pesos invertidos en canalizar arroyos (2015–2016)', fuente: 'Infobae (20-jul-2026)', url: 'https://www.infobae.com/colombia/2026/07/20/asi-evolucionaron-los-famosos-y-peligrosos-arroyos-de-barranquilla-117-personas-fueron-arrastradas-en-el-ultimo-siglo/' },
  { cifra: '1.260 familias damnificadas en Soledad por el desborde de arroyos (junio de 2026)', fuente: 'Gestión del Riesgo de Soledad, citada por El Espectador (19-jun-2026)', url: 'https://www.elespectador.com/colombia/barranquilla/lluvias-dejaron-a-mas-de-1200-familias-damnificadas-en-soledad/' },
];

/**
 * Cifras anuales para «Indicadores y meta»:
 *  - histórico: emergencias, personas y viviendas afectadas por año (eventos_historicos.csv de la muestra);
 *  - ahora: el año en curso hasta la fecha de la muestra y el riesgo de hoy;
 *  - proyección: los próximos `anios` años sin plan y con el plan ejecutado por etapas (el costo del plan repartido
 *    en partes iguales por año, priorizando por eficiencia). Los afectados por año bajan en la misma proporción que las
 *    personas en riesgo alto o crítico, igual que en proyectarPlan.
 */
export function serieAnual(datos, { anios = 4 } = {}) {
  const porAnio = new Map();
  for (const e of datos.eventos ?? []) {
    const y = Number(String(e.fecha).slice(0, 4));
    if (!Number.isFinite(y)) continue;
    const a = porAnio.get(y) ?? { anio: y, emergencias: 0, personas_afectadas: 0, viviendas_afectadas: 0, viviendas_destruidas: 0, por_tipo: {} };
    a.emergencias++;
    a.personas_afectadas += Number(e.personas_afectadas) || 0;
    a.viviendas_afectadas += Number(e.viviendas_afectadas) || 0;
    a.viviendas_destruidas += Number(e.viviendas_destruidas) || 0;
    const t = String(e.tipo_evento || 'Otro');
    a.por_tipo[t] = (a.por_tipo[t] ?? 0) + 1;
    porAnio.set(y, a);
  }
  if (!porAnio.size) return null;
  const ordenados = [...porAnio.values()].sort((a, b) => a.anio - b.anio);
  const actual = ordenados.at(-1);
  const historico = ordenados.slice(0, -1);
  const fechaCorte = (datos.eventos ?? []).map((e) => String(e.fecha)).filter((f) => f.startsWith(String(actual.anio))).sort().at(-1) ?? null;
  const n = historico.length || 1;
  const media = (f) => r1(suma(historico, f) / n);

  const p = proyectarPlan(datos, {});
  const emergencias = p.por_anio.emergencias_esperadas;
  const afectadasHoy = p.por_anio.personas_afectadas_hoy;
  const altoCritHoy = p.antes.personas_alto_o_critico || 1;
  const costoPlan = suma(datos.plan, (z) => z.costo_total_cop);
  const proyeccion = [];
  for (let k = 1; k <= anios; k++) {
    const monto = Math.round(costoPlan * k / anios);
    const s = simularPresupuesto(datos, monto, { criterio: 'eficiencia' });
    const altoCrit = (s.con_presupuesto.por_nivel.alto?.personas ?? 0) + (s.con_presupuesto.por_nivel.critico?.personas ?? 0);
    proyeccion.push({
      anio: actual.anio + k,
      emergencias_esperadas: emergencias,
      sin_plan: { personas_afectadas: r1(afectadasHoy), criticos: s.antes.criticos },
      con_plan: { personas_afectadas: r1(afectadasHoy * altoCrit / altoCritHoy), criticos: s.con_presupuesto.criticos, inversion_acumulada_cop: s.usado_cop, avance_pct: s.cubre_pct },
    });
  }
  const evitadas = suma(proyeccion, (x) => x.sin_plan.personas_afectadas - x.con_plan.personas_afectadas);
  return {
    historico: historico.map(({ por_tipo, ...a }) => ({ ...a, por_tipo })),
    promedio: { emergencias: media((a) => a.emergencias), personas_afectadas: media((a) => a.personas_afectadas), viviendas_afectadas: media((a) => a.viviendas_afectadas) },
    ahora: {
      anio: actual.anio, hasta: fechaCorte, emergencias: actual.emergencias, personas_afectadas: actual.personas_afectadas, viviendas_afectadas: actual.viviendas_afectadas,
      criticos: p.antes.criticos, personas_alto_o_critico: p.antes.personas_alto_o_critico,
    },
    proyeccion,
    resumen: { anios, costo_plan_cop: Math.round(costoPlan), inversion_por_anio_cop: Math.round(costoPlan / anios), personas_afectadas_evitadas: Math.round(evitadas) },
    origen: {
      historico: 'Muestra sintética del reto (eventos_historicos.csv). No son registros oficiales.',
      proyeccion: `Estimación: las emergencias siguen el promedio de ${historico[0]?.anio ?? actual.anio}–${actual.anio} (Poisson); el plan se ejecuta en ${anios} años con el mismo monto cada año, priorizando por eficiencia; los afectados bajan en la misma proporción que las personas en riesgo alto o crítico. Costos de referencia ficticios del reto. No es un pronóstico oficial.`,
    },
    referencias_reales: REFERENCIAS_REALES,
  };
}

/* ---------------- Resumen financiero (apartado «Finanzas» de Prevención) ---------------- */
// Costo de operar AlertMe (docs/integracion.md §6): software libre y modelos QVAC en el equipo de la Alcaldía.
export const COSTO_SISTEMA = { licencias_cop: 0, ia_por_consulta_cop: 0, pc_referencia_cop: 2_000_000, sms_cop: 207,
  nota: 'Software libre (MIT) y modelos QVAC que corren en el equipo; un PC de 16 GB sin GPU. Los SMS se pagan por envío (Twilio, referencia).' };
export const REFERENCIA_AHORRO = { por_peso: 6, fuente: 'Natural Hazard Mitigation Saves (NIBS, EE. UU., 2019): cada dólar de los fondos federales de mitigación ahorra unos 6 dólares.', url: 'https://www.nibs.org/files/pdfs/ms_v3_federalgrants.pdf' };

/**
 * Todo lo que cuesta el plan, en un solo lugar: por zona, por medida, frente a reubicar a todos, por etapas, por año,
 * y el costo de operar el sistema. El presupuesto de la Alcaldía es limitado: por eso se muestra qué se logra con menos.
 */
export function resumenFinanciero(datos, { anios = 4 } = {}) {
  const costoPlan = suma(datos.plan, (z) => z.costo_total_cop);
  const mt = datos.indicadores.meta;
  const zonas = datos.plan.map((z) => {
    const xs = datos.inmuebles.filter((x) => x.id_zona === z.id_zona);
    const bajan = xs.filter((x) => RANGO[x.nivel_post] < RANGO[x.nivel]);
    const personas = suma(bajan, (x) => x.num_personas);
    return {
      id_zona: z.id_zona, nombre_zona: z.nombre_zona, orden: z.orden, medida_principal: z.medida_principal,
      costo_cop: z.costo_total_cop, criticos: z.criticos, criticos_post: z.criticos_post, personas_protegidas: personas,
      costo_por_persona_cop: personas ? Math.round(z.costo_total_cop / personas) : null,
      reubicar_todos_cop: z.costeo?.reubicar_todos_cop ?? null,
    };
  });
  const medidas = ['mitigar', 'reubicar', 'vigilar', 'comunicar'].map((m) => {
    const xs = datos.inmuebles.filter((x) => x.medida === m);
    const costo = suma(xs, (x) => x.costo_medida_cop || 0), personas = suma(xs, (x) => x.num_personas);
    return { medida: m, inmuebles: xs.length, personas, costo_cop: Math.round(costo), costo_por_persona_cop: personas && costo ? Math.round(costo / personas) : 0 };
  });
  const obras = costoPlan - suma(medidas, (m) => m.costo_cop);
  const reubicarTodos = suma(zonas, (z) => z.reubicar_todos_cop ?? 0);
  const etapas = [25, 50, 75, 100].map((pct) => {
    const { monto_cop } = montoParaMeta(datos, pct, { criterio: 'eficiencia' });
    const s = simularPresupuesto(datos, monto_cop, { criterio: 'eficiencia' });
    return { meta_pct: pct, monto_cop, criticos_que_bajan: s.criticos_que_bajan, vulnerables_que_salen_de_critico: s.vulnerables_que_salen_de_critico, costo_por_critico_evitado_cop: s.costo_por_critico_evitado_cop };
  });
  const anual = serieAnual(datos, { anios });
  return {
    costo_plan_cop: Math.round(costoPlan),
    personas_que_bajan: mt.personas_que_bajan,
    costo_por_persona_cop: mt.personas_que_bajan ? Math.round(costoPlan / mt.personas_que_bajan) : null,
    criticos: { antes: mt.criticos_antes, despues: mt.criticos_despues },
    reubicar_todos_cop: Math.round(reubicarTodos),
    ahorro_frente_a_reubicar_cop: Math.round(reubicarTodos - costoPlan),
    obras_colectivas_cop: Math.round(Math.max(0, obras)),
    medidas, zonas, etapas,
    por_anio: anual ? anual.proyeccion.map((p, i) => ({ anio: p.anio, inversion_cop: Math.round(costoPlan / anios), acumulado_cop: p.con_plan.inversion_acumulada_cop, avance_pct: p.con_plan.avance_pct, criticos: p.con_plan.criticos, afectados_evitados: Math.round(p.sin_plan.personas_afectadas - p.con_plan.personas_afectadas), i })).map(({ i, ...x }) => x) : [],
    afectados_evitados: anual?.resumen.personas_afectadas_evitadas ?? null,
    sistema: COSTO_SISTEMA,
    referencia_ahorro: REFERENCIA_AHORRO,
    nota: 'Presupuesto limitado: el plan se puede ejecutar por etapas, primero lo que más baja el riesgo por cada peso. Costos de referencia ficticios del reto (costos_referencia.csv); con los costos reales de la Alcaldía se recalcula solo.',
  };
}
