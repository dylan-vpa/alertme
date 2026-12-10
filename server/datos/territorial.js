// Plan de prevención y acción territorial: qué puede pasar y qué hacer, zona por zona.
//
// Proyección (todo sale de los datos del reto; nada se inventa):
//   · Frecuencia: emergencias por año en cada zona (eventos_historicos.csv, 2015–2026) y probabilidad de al menos una
//     el próximo año con un modelo de Poisson: P = 1 − e^(−λ). Es una aproximación: supone que el ritmo se mantiene.
//   · Lluvia: con qué lluvia del día ocurrieron (mediana), y cuántas horas de la serie de septiembre de 2026 pasaron
//     el umbral de la zona.
//   · Temporadas: meses con más emergencias en el histórico (en Barranquilla, las dos temporadas de lluvias).
//   · Impacto esperado: personas afectadas por año (promedio histórico) y población que hoy está en riesgo crítico o alto.
// Acción: por los tres procesos de la Ley 1523 de 2012 (conocimiento, reducción y manejo del desastre), con horizonte
// (antes de la temporada, durante, en el año), responsable y meta medible. Las medidas y costos son los del plan por zona.
import { aceptaNotificaciones } from '../api/privacidad.js';
import { entornoZona, textoEntorno } from '../datos_abiertos/barranquilla.js';

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const NOMBRE_AMENAZA = { inundacion: 'inundación', deslizamiento: 'deslizamiento', incendio: 'incendio de cobertura vegetal' };
const n = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const suma = (xs, f) => xs.reduce((a, x) => a + n(f(x)), 0);
const r1 = (v) => Math.round(v * 10) / 10;
const fmt = (v) => Math.round(v).toLocaleString('es-CO');
const fmtCop = (v) => (v >= 1e9 ? `$${(v / 1e9).toLocaleString('es-CO', { maximumFractionDigits: 1 })} mil millones` : `$${fmt(v / 1e6)} millones`);
const mediana = (xs) => {
  const s = xs.filter(Number.isFinite).sort((a, b) => a - b);
  if (!s.length) return null;
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

export const FUENTES_PLAN = [
  { titulo: 'Datos abiertos de Barranquilla: arroyos y capas del POT (Alcaldía), planes comunitarios de gestión del riesgo (datos.gov.co)', ref: 'docs/datos-abiertos-barranquilla.md' },
  { titulo: 'Ley 1523 de 2012: procesos de conocimiento, reducción del riesgo y manejo de desastres', ref: 'data/kb/ley-1523-2012.md' },
  { titulo: 'UNGRD 2025: guía para formular el Plan Municipal de Gestión del Riesgo de Desastres (PMGRD)', ref: 'data/kb/ungrd-2025-guia-pmgrd.md' },
  { titulo: 'Decreto 1807 de 2014: estudios de riesgo y riesgo no mitigable', ref: 'data/kb/decreto-1807-2014.md' },
  { titulo: 'SGC 2016: guía de movimientos en masa', ref: 'data/kb/sgc-2016-movimientos-en-masa.md' },
  { titulo: 'IDEAM 2017: amenaza por inundación', ref: 'data/kb/ideam-2017-inundacion.md' },
  { titulo: 'Alcaldía de Barranquilla, rendición de cuentas 2021 del sector Gestión del Riesgo (canalización de arroyos)', url: 'https://barranquilla.gov.co/documento/rendicion-de-cuentas-2021-sector-gestion-del-riesgo/?version=1' },
  { titulo: 'Radio Nacional: alertas por crecientes súbitas de arroyos y segunda temporada de lluvias en Barranquilla', url: 'https://radionacional.co/noticias-colombia/alerta-roja-barranquilla-crecientes-subitas-en-arroyos' },
  { titulo: 'El Heraldo: grupo operativo y plan de acción del Distrito para la temporada de lluvias', url: 'https://www.elheraldo.co/barranquilla/crean-grupo-operativo-de-respuesta-para-afrontar-ola-invernal-en-barranquilla-1083819' },
];

function rangoAnios(eventos) {
  const anios = eventos.map((e) => Number(String(e.fecha).slice(0, 4))).filter(Number.isFinite);
  if (!anios.length) return { desde: null, hasta: null, anios: 1 };
  const desde = Math.min(...anios), hasta = Math.max(...anios);
  return { desde, hasta, anios: hasta - desde + 1 };
}

function temporadas(eventos) {
  const por = Array(12).fill(0);
  for (const e of eventos) { const m = Number(String(e.fecha).slice(5, 7)); if (m >= 1 && m <= 12) por[m - 1]++; }
  const total = por.reduce((a, b) => a + b, 0) || 1;
  const pico = por.map((v, i) => ({ mes: MESES[i], eventos: v, pct: Math.round((100 * v) / total) }));
  const altos = pico.filter((x) => x.pct >= 10).map((x) => x.mes);
  return { por_mes: pico, meses_criticos: altos };
}

function horasSobreUmbral(datos, zona) {
  const umbral = zona.umbral_lluvia_mm_h == null || zona.umbral_lluvia_mm_h === '' ? null : Number(zona.umbral_lluvia_mm_h);
  const estaciones = datos.estaciones.filter((e) => String(e.zonas_cubiertas).split(',').map((x) => x.trim()).includes(zona.id_zona)).map((e) => e.id_estacion);
  const porHora = new Map();
  for (const l of datos.lluvia) {
    if (!estaciones.includes(l.id_estacion)) continue;
    porHora.set(l.fecha_hora, Math.max(porHora.get(l.fecha_hora) ?? 0, n(l.lluvia_mm)));
  }
  const valores = [...porHora.values()];
  return {
    umbral_mm_h: umbral,
    max_mm_h: valores.length ? r1(Math.max(...valores)) : null,
    horas_sobre_umbral: umbral == null ? null : valores.filter((v) => v >= umbral).length,
    horas_medidas: valores.length,
  };
}

/** Proyección y plan de acción de una zona. */
export function planZona(datos, zona, rango) {
  const ev = datos.eventos.filter((e) => e.id_zona === zona.id_zona);
  const lambda = ev.length / rango.anios;
  const prob = 1 - Math.exp(-lambda);
  const xs = datos.inmuebles.filter((x) => x.id_zona === zona.id_zona);
  const ids = new Set(xs.map((x) => x.id_inmueble));
  const hs = datos.hogares.filter((h) => ids.has(h.id_inmueble));
  const criticos = xs.filter((x) => x.nivel === 'critico'), altos = xs.filter((x) => x.nivel === 'alto');
  const enRiesgo = [...criticos, ...altos];
  const sinVisita = enRiesgo.filter((x) => !x.fecha_ultima_visita).length;
  const vulnerables = { menores_5: suma(enRiesgo, (x) => x.menores_5), adultos_mayores: suma(enRiesgo, (x) => x.adultos_mayores), discapacidad: suma(enRiesgo, (x) => x.personas_discapacidad) };
  const consentimiento = hs.filter(aceptaNotificaciones).length;
  const lluvia = horasSobreUmbral(datos, zona);
  const lluviaEventos = mediana(ev.map((e) => n(e.lluvia_mm_24h)).filter((v) => v > 0));
  const afectadasAnio = suma(ev, (e) => e.personas_afectadas) / rango.anios;
  const medida = Object.fromEntries((zona.medidas ?? []).map((m) => [m.medida, m]));
  const amenaza = NOMBRE_AMENAZA[zona.tipo_amenaza] ?? zona.tipo_amenaza;
  const prioridad = prob >= 0.95 && criticos.length >= 10 ? 'muy alta' : prob >= 0.8 || criticos.length >= 10 ? 'alta' : prob >= 0.5 || criticos.length ? 'media' : 'baja';

  const escenario = `Con el ritmo de 2015–2026 (${String(r1(lambda)).replace('.', ',')} emergencias por año), la probabilidad de al menos una emergencia por ${amenaza} en el próximo año es ${Math.round(prob * 100)} %.`
    + (lluviaEventos ? ` Las emergencias de esta zona ocurrieron con una lluvia mediana de ${fmt(lluviaEventos)} mm en el día.` : '')
    + (lluvia.horas_sobre_umbral != null ? ` En septiembre de 2026 la lluvia pasó el umbral de ${lluvia.umbral_mm_h} mm/h durante ${lluvia.horas_sobre_umbral} hora${lluvia.horas_sobre_umbral === 1 ? '' : 's'} (máximo ${lluvia.max_mm_h} mm/h).` : '')
    + ` Si ocurre, las ${fmt(suma(enRiesgo, (x) => x.num_personas))} personas de ${enRiesgo.length} viviendas en riesgo crítico o alto son las primeras expuestas.`;

  // Datos abiertos reales: arroyos que cruzan la zona y planes comunitarios de sus barrios (referencia; no cambian cifras).
  const abiertos = entornoZona(datos, zona.id_zona);
  const arroyosZona = (abiertos?.arroyos ?? []).slice(0, 3);
  const sinCanalizar = arroyosZona.filter((a) => /sin canalizar|en obra/.test(a.estado));
  const conPlan = abiertos?.planes_comunitarios ?? [];
  const tipoObra = zona.tipo_amenaza === 'inundacion'
    ? `limpieza y mantenimiento ${arroyosZona.length ? `de ${arroyosZona.map((a) => `el ${a.nombre} (${a.estado})`).join(', ')}` : 'del cauce y del arroyo'}, y revisión del drenaje${sinCanalizar.length ? `; priorizar los tramos sin canalizar o en obra de ${sinCanalizar.map((a) => a.nombre).join(', ')}` : ''}`
    : zona.tipo_amenaza === 'deslizamiento' ? 'manejo de aguas de escorrentía, drenajes y muros de contención'
      : 'franjas cortafuego y control de quemas';
  const acciones = [
    { proceso: 'Conocimiento del riesgo', horizonte: 'Antes de la temporada (0–30 días)', responsable: 'Oficina de Gestión del Riesgo de Barranquilla, equipo de Campo',
      accion: `Visita técnica a ${sinVisita} de ${enRiesgo.length} viviendas en riesgo crítico o alto que no tienen visita registrada; confirmar la medida de cada una.`,
      meta: `${sinVisita} visitas`, indicador: 'Visitas registradas en AlertMe / viviendas sin visita' },
    { proceso: 'Conocimiento del riesgo', horizonte: 'Permanente', responsable: 'Oficina de Gestión del Riesgo con IDEAM',
      accion: `Monitorear la lluvia con umbral de ${lluvia.umbral_mm_h ?? '—'} mm/h (ciclo automático de AlertMe cada 15 min) y revisar el umbral después de cada emergencia.`,
      meta: 'Umbral revisado cada temporada', indicador: 'Alertas emitidas vs. emergencias ocurridas' },
    ...(medida.mitigar?.inmuebles ? [{ proceso: 'Reducción del riesgo', horizonte: 'Antes de la temporada y durante el año', responsable: 'Secretaría de Infraestructura con Gestión del Riesgo',
      accion: `Mitigar ${medida.mitigar.inmuebles} viviendas (${fmt(medida.mitigar.personas)} personas): ${tipoObra}, y mejoramiento de las viviendas en mal estado.`,
      meta: `${medida.mitigar.inmuebles} viviendas mitigadas`, costo_cop: medida.mitigar.costo_cop, indicador: 'Viviendas que bajan de nivel de riesgo' }] : []),
    ...(medida.reubicar?.inmuebles ? [{ proceso: 'Reducción del riesgo', horizonte: 'En el año (gestión de suelo y vivienda)', responsable: 'Gestión del Riesgo, Secretaría de Planeación y vivienda; cofinanciación UNGRD',
      accion: `Iniciar el reasentamiento de ${medida.reubicar.inmuebles} viviendas (${fmt(medida.reubicar.personas)} personas) en riesgo no mitigable (Decreto 1807 de 2014).`,
      meta: `${medida.reubicar.inmuebles} hogares con ruta de reasentamiento`, costo_cop: medida.reubicar.costo_cop, indicador: 'Hogares reasentados' }] : []),
    { proceso: 'Manejo del desastre', horizonte: 'Antes de la temporada (0–30 días)', responsable: 'Gestión del Riesgo con juntas de acción comunal',
      accion: `Censo de evacuación prioritaria: ${vulnerables.menores_5} menores de 5 años, ${vulnerables.adultos_mayores} adultos mayores y ${vulnerables.discapacidad} personas con discapacidad en viviendas de riesgo crítico o alto. Definir punto de encuentro y ruta de evacuación por barrio (${(zona.barrios ?? []).join(', ')}).`
        + (conPlan.length ? ` Partir de ${conPlan.length === 1 ? 'el plan comunitario' : 'los planes comunitarios'} de gestión del riesgo de ${conPlan.map((p) => `${p.barrio}${p.fecha ? ` (${p.fecha})` : ''}`).join(', ')}, que ya fija${conPlan.length === 1 ? '' : 'n'} puntos de encuentro, y actualizarlo${conPlan.length === 1 ? '' : 's'}.` : ''),
      meta: 'Un punto de encuentro y una ruta por barrio', indicador: 'Barrios con ruta socializada' },
    { proceso: 'Manejo del desastre', horizonte: 'Durante la temporada', responsable: 'Gestión del Riesgo (aprobación) y AlertMe (envío)',
      accion: `Aviso temprano a ${consentimiento} de ${hs.length} hogares que aceptaron recibir alertas (SMS, WhatsApp o llamada) cuando la lluvia llegue al umbral; inscribir al resto en la web por dirección.`,
      meta: `${hs.length - consentimiento} hogares por inscribir`, indicador: 'Hogares avisados / hogares en la zona' },
    { proceso: 'Manejo del desastre', horizonte: 'Durante la temporada', responsable: 'Bomberos, Defensa Civil y Cruz Roja (línea 123)',
      accion: `Preposicionar respuesta para ${amenaza}${zona.tipo_amenaza === 'inundacion' ? ' y crecientes súbitas de arroyos: no cruzar arroyos, señalizar los pasos peligrosos' : ''}. Simulacro de evacuación antes del pico de la temporada.`,
      meta: 'Un simulacro por zona al año', indicador: 'Tiempo de evacuación medido en el simulacro' },
  ];

  return {
    id_zona: zona.id_zona, nombre_zona: zona.nombre_zona, tipo_amenaza: zona.tipo_amenaza, barrios: zona.barrios ?? [], orden_plan: zona.orden ?? null,
    prioridad,
    proyeccion: {
      emergencias_historicas: ev.length, emergencias_por_anio: r1(lambda), probabilidad_proximo_anio_pct: Math.round(prob * 100),
      personas_afectadas_por_anio: r1(afectadasAnio), lluvia_mediana_eventos_mm_24h: lluviaEventos == null ? null : r1(lluviaEventos), lluvia,
      viviendas_critico: criticos.length, viviendas_alto: altos.length, personas_en_riesgo: suma(enRiesgo, (x) => x.num_personas),
      vulnerables_en_riesgo: vulnerables, hogares: hs.length, hogares_con_consentimiento: consentimiento, viviendas_sin_visita: sinVisita,
      criticos_despues_del_plan: zona.criticos_post ?? null,
    },
    escenario, acciones,
    datos_abiertos: abiertos ? {
      texto: textoEntorno(abiertos, { zona: true, max: 700 }),
      barrios_pot: abiertos.barrios.map((b) => b.nombre),
      arroyos: abiertos.arroyos.slice(0, 5).map(({ nombre, codigo, estado, cuenca, distancia_m }) => ({ nombre, codigo, estado, cuenca, distancia_m })),
      planes_comunitarios: conPlan.map(({ barrio, fecha, puntos_de_encuentro, rutas_de_evacuacion }) => ({ barrio, fecha, puntos_de_encuentro, rutas_de_evacuacion })),
    } : null,
    costo_total_cop: suma(zona.medidas ?? [], (m) => m.costo_cop),
  };
}

const cacheProy = new WeakMap();
/** Proyección y acciones de una zona (lo mismo que trae planTerritorial), calculadas una vez por carga de datos. */
export function proyeccionZona(datos, idZona) {
  if (!cacheProy.has(datos)) cacheProy.set(datos, new Map());
  const c = cacheProy.get(datos);
  if (!c.has(idZona)) {
    const z = datos.plan.find((x) => x.id_zona === idZona);
    c.set(idZona, z ? planZona(datos, z, rangoAnios(datos.eventos)) : null);
  }
  return c.get(idZona);
}

/** Plan de prevención y acción territorial completo. */
export function planTerritorial(datos) {
  const rango = rangoAnios(datos.eventos);
  const t = temporadas(datos.eventos);
  const zonas = datos.plan.map((z) => planZona(datos, z, rango));
  const peso = { 'muy alta': 3, alta: 2, media: 1, baja: 0 };
  zonas.sort((a, b) => peso[b.prioridad] - peso[a.prioridad] || (a.orden_plan ?? 99) - (b.orden_plan ?? 99));
  const total = (f) => suma(zonas, f);
  const ind = datos.indicadores?.meta ?? {};
  const resumen = `Entre ${rango.desde} y ${rango.hasta} hubo ${datos.eventos.length} emergencias en las ${zonas.length} zonas, con ${t.meses_criticos.join(', ')} como los meses más críticos: las dos temporadas de lluvias del Caribe. `
    + `Para el próximo año se esperan unas ${fmt(total((z) => z.proyeccion.emergencias_por_anio))} emergencias si el ritmo se mantiene, con ${fmt(total((z) => z.proyeccion.personas_afectadas_por_anio))} personas afectadas por año en promedio. `
    + `Hoy ${fmt(total((z) => z.proyeccion.personas_en_riesgo))} personas viven en riesgo crítico o alto; el plan baja los inmuebles críticos de ${ind.criticos_antes ?? '—'} a ${ind.criticos_despues ?? '—'}, con un costo de ${fmtCop(total((z) => z.costo_total_cop))}.`;
  return {
    generado_en: new Date().toISOString(),
    periodo_historico: rango, temporadas: t, resumen,
    totales: {
      emergencias_esperadas_anio: r1(total((z) => z.proyeccion.emergencias_por_anio)),
      personas_afectadas_anio: r1(total((z) => z.proyeccion.personas_afectadas_por_anio)),
      personas_en_riesgo: total((z) => z.proyeccion.personas_en_riesgo),
      viviendas_sin_visita: total((z) => z.proyeccion.viviendas_sin_visita),
      hogares_por_inscribir: total((z) => z.proyeccion.hogares - z.proyeccion.hogares_con_consentimiento),
      costo_total_cop: total((z) => z.costo_total_cop),
    },
    calendario: [
      { cuando: `Antes de cada temporada (marzo y agosto)`, que: 'Visitas técnicas a viviendas sin visita, limpieza de cauces y arroyos, censo de evacuación y simulacros.' },
      { cuando: `Primera temporada (${t.por_mes.slice(3, 6).map((m) => m.mes).join(', ')})`, que: 'Ciclo automático de alertas cada 15 min, avisos a hogares y respuesta preposicionada.' },
      { cuando: `Segunda temporada (${t.por_mes.slice(8, 11).map((m) => m.mes).join(', ')})`, que: 'Igual que la primera; es la de más emergencias en el histórico.' },
      { cuando: 'Después de cada emergencia', que: 'Registrar el evento, revisar el umbral de la zona y actualizar el plan (proceso de conocimiento).' },
    ],
    zonas, fuentes: FUENTES_PLAN,
    nota: 'Proyección con los datos sintéticos del reto. La probabilidad supone que las emergencias siguen el ritmo de 2015–2026 (modelo de Poisson); no es un pronóstico oficial.',
  };
}
