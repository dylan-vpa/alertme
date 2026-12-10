// Tareas de IA: arman el contexto (corto, solo con datos del modelo) y el prompt para Qwen3.
// Cada tarea devuelve { clave, fuentes, sistema, usuario, predict, plantilla } y no toca la red.
// `plantilla` es un texto determinista con los mismos datos, para cuando el LLM aún está cargando.
import { amenazaTexto, nivelTexto, fmt, cop } from './corpus.js';
import * as qvac from './qvac.js';
import { normalizarTexto, redactarPublico } from '../api/privacidad.js';
import { puedeVerDoc } from '../api/permisos.js';
import { activo as rerankActivo, config as rerankConfig, reordenar } from './rerank.js';
import { entornoZona, entornoPunto, textoEntorno, FUENTE_ABIERTOS } from '../datos_abiertos/barranquilla.js';
import { lineaMunicipal } from '../datos_abiertos/index.js';
import { proyeccionZona } from '../datos/territorial.js';

// Contexto real de Barranquilla (datos abiertos), recortado al lugar. Nunca cambia las cifras del modelo.
const CABECERA_ABIERTOS = 'Datos abiertos de Barranquilla (referencia real; no cambian las cifras del modelo):';
const REGLA_ABIERTOS = 'Los datos abiertos del CONTEXTO (arroyos, barrios del POT, planes comunitarios) son reales: puedes nombrar un arroyo, un punto de encuentro o una ruta de evacuación tal como aparecen, sin inventar otros. No los mezcles con las cifras del modelo.';

const n2 = (x) => (x === null || x === undefined ? 's.d.' : Number(x).toFixed(2));
const pts = (x) => `${x >= 0 ? '+' : ''}${Number(x).toLocaleString('es-CO', { maximumFractionDigits: 1 })}`;
const COMPONENTES = { amenaza: 'amenaza', vuln_fisica: 'vulnerabilidad física', vuln_social: 'vulnerabilidad social', exposicion: 'exposición' };
const MEDIDA = {
  reubicar: 'reubicar a la familia en una vivienda segura',
  mitigar: 'hacer obras de mitigación (reforzar la vivienda o el entorno)',
  vigilar: 'vigilar con visitas técnicas y monitoreo',
  comunicar: 'informar y preparar a la familia',
};

function componenteMayor(c) {
  return Object.entries(c || {}).sort((a, b) => b[1] - a[1])[0];
}

// ---------- Explicar el puntaje de un inmueble ----------
// Regla R1M (modelo 1.2.0): crítico que con obra y mejoramiento seguiría en riesgo alto → reubicar.
const R1M_TEXTO = 'riesgo alto no mitigable (SGC 2016 §6.3, Decreto 1807 art. 18)';

export function explicar(datos, x) {
  const total = datos.inmuebles.length;
  const contrib = x.contribuciones.slice(0, 6);
  const r1m = x.regla_medida === 'R1M';
  const ctx = [
    `Inmueble ${x.id_inmueble}, barrio ${x.barrio}, zona ${x.id_zona}. Amenaza por ${amenazaTexto(x.tipo_amenaza)}, nivel de amenaza del sitio: ${x.nivel_amenaza}.`,
    `Puntaje de riesgo: ${x.puntaje}/100, nivel ${nivelTexto(x.nivel)}, posición ${x.posicion} de ${total}.`,
    `Componentes (de 0 a 1): ${Object.entries(x.componentes).map(([k, v]) => `${COMPONENTES[k] || k} ${n2(v)}`).join(', ')}.`,
    `El modelo combina amenaza, vulnerabilidad (física y social) y exposición; los puntos de cada factor ya están calculados abajo.`,
    `Factores que más aportan (en puntos del puntaje):`,
    ...contrib.map((c, i) => `${i + 1}. ${c.etiqueta} = ${c.valor ?? 'sin dato'}: ${pts(c.aporte)} puntos`),
    `Medida recomendada: ${x.medida}. Con esa medida el puntaje PASA DE ${x.puntaje} A ${x.puntaje_post} (nivel ${nivelTexto(x.nivel)} → ${nivelTexto(x.nivel_post)}).`,
    r1m ? `La medida es reubicar porque es ${R1M_TEXTO}: con obra y mejoramiento seguiría en riesgo alto o crítico.` : '',
    x.alertas_calidad?.length ? `Alertas de calidad del dato: ${x.alertas_calidad.join('; ')}.` : '',
  ].filter(Boolean).join('\n');
  const entorno = textoEntorno(entornoPunto(x.lon, x.lat), { max: 450 });
  const ctxCompleto = entorno ? `${ctx}\n${CABECERA_ABIERTOS}\n${entorno}` : ctx;
  const [cMax, vMax] = componenteMayor(x.componentes) || [];
  return {
    tipo: 'explicar', id: x.id_inmueble,
    fuentes: [{ n: 1, fuente: `Modelo de riesgo, inmueble ${x.id_inmueble}` }, { n: 2, fuente: `Modelo ${datos.modelo.version}` }, ...(entorno ? [{ n: 3, fuente: FUENTE_ABIERTOS }] : [])],
    sistema: `Eres analista de gestión del riesgo de desastres. Explicas en español, en 4 a 6 líneas de texto corrido (sin títulos ni viñetas), por qué un inmueble tiene su puntaje de riesgo.
Usa SOLO las cifras del CONTEXTO, tal como aparecen. No inventes cifras, nombres ni causas.
Menciona: el puntaje y el nivel, los 2 o 3 factores que más aportan con sus puntos, el componente más alto, la medida recomendada y su efecto con la frase "con esa medida el puntaje pasa de X a Y" usando los dos valores del CONTEXTO. No digas "reduce en". No menciones pesos ni exponentes.${r1m ? `\nAl explicar la reubicación di que es «${R1M_TEXTO}», con esas palabras.` : ''}${entorno ? `\nSi ayuda, cierra con una frase sobre el entorno real (por ejemplo, el arroyo más cercano). ${REGLA_ABIERTOS}` : ''}`,
    usuario: `CONTEXTO:\n${ctxCompleto}\n\nExplica el puntaje de este inmueble.`,
    predict: 300,
    plantilla: () => `El inmueble ${x.id_inmueble} (${x.barrio}) tiene ${x.puntaje}/100 puntos, nivel ${nivelTexto(x.nivel)}, y ocupa la posición ${x.posicion} de ${total}. ` +
      `Lo que más suma: ${contrib.slice(0, 3).map((c) => `${c.etiqueta.toLowerCase()} (${c.valor ?? 'sin dato'}, ${pts(c.aporte)} pts)`).join('; ')}. ` +
      (cMax ? `El componente más alto es ${COMPONENTES[cMax] || cMax} (${n2(vMax)}). ` : '') +
      `Medida recomendada: ${x.medida}${r1m ? `, porque es ${R1M_TEXTO}` : ''}; con ella el puntaje bajaría a ${x.puntaje_post} (${nivelTexto(x.nivel_post)}).`,
  };
}

// ---------- Justificar el plan de una zona ----------
export function planZona(datos, z) {
  const ctx = [
    `Zona ${z.id_zona} "${z.nombre_zona}", amenaza por ${amenazaTexto(z.tipo_amenaza)}, ${z.localidad}. Barrios: ${z.barrios.join(', ')}.`,
    `Orden de intervención: ${z.orden} de ${datos.plan.length}. Medida principal: ${z.medida_principal}.`,
    `Cubre ${fmt(z.inmuebles)} inmuebles y ${fmt(z.personas)} personas. Inmuebles críticos: ${fmt(z.criticos)} hoy y ${fmt(z.criticos_post)} después del plan.`,
    `Personas vulnerables en inmuebles críticos: ${fmt(z.personas_vulnerables_criticas.menores_5)} menores de 5 años, ${fmt(z.personas_vulnerables_criticas.adultos_mayores)} adultos mayores, ${fmt(z.personas_vulnerables_criticas.discapacidad)} con discapacidad.`,
    `Medidas: ${z.medidas.map((m) => `${m.medida}: ${fmt(m.inmuebles)} inmuebles, ${fmt(m.personas)} personas, ${cop(m.costo_cop)}`).join('; ') || 'sin desglose'}.`,
    `Costo total: ${cop(z.costo_total_cop)}.`,
    z.umbral_lluvia_mm_h ? `Umbral de lluvia para alerta temprana: ${z.umbral_lluvia_mm_h} mm/h.` : '',
    `Regla que justifica la medida y el orden: ${z.regla}`,
  ].filter(Boolean).join('\n');
  const e = entornoZona(datos, z.id_zona);
  const entorno = textoEntorno(e, { zona: true, max: 1000 });
  // Proyección del plan de prevención (eventos 2015-2026, Poisson): qué puede pasar el próximo año.
  const pz = proyeccionZona(datos, z.id_zona);
  const pr = pz?.proyeccion;
  const proy = pr ? `Proyección del plan de prevención: prioridad ${pz.prioridad}; probabilidad de al menos una emergencia el próximo año ${pr.probabilidad_proximo_anio_pct} % (${String(pr.emergencias_por_anio).replace('.', ',')} por año en 2015-2026); ${fmt(pr.personas_afectadas_por_anio)} personas afectadas por año en promedio; ${fmt(pr.viviendas_sin_visita)} viviendas en riesgo crítico o alto sin visita técnica${pr.lluvia?.horas_sobre_umbral != null ? `; en septiembre de 2026 la lluvia pasó el umbral ${pr.lluvia.horas_sobre_umbral} horas` : ''}.` : '';
  const municipal = lineaMunicipal(260);
  const ctxCompleto = [ctx, proy, entorno && `${CABECERA_ABIERTOS}\n${entorno}`, municipal].filter(Boolean).join('\n');
  const meta = z.criticos ? Math.round((100 * (z.criticos - z.criticos_post)) / z.criticos) : 0;
  return {
    tipo: 'plan-zona', id: z.id_zona,
    fuentes: [{ fuente: `Plan por zona ${z.id_zona}` }, { fuente: 'Costos de referencia' }, ...(proy ? [{ fuente: 'Plan de prevención y acción territorial (proyección 2015-2026)' }] : []), ...(entorno ? [{ fuente: FUENTE_ABIERTOS }] : []), ...(municipal ? [{ fuente: 'datos.gov.co (agregados del municipio)' }] : [])].map((f, i) => ({ n: i + 1, ...f })),
    sistema: `Eres asesor técnico de la Oficina de Gestión del Riesgo. Redactas en español una justificación del plan de una zona en 5 a 8 líneas de texto corrido, para presentarla a un comité.
Usa SOLO las cifras del CONTEXTO. No inventes cifras ni obras.
${CONTEXTO_ALCALDIA}
Explica: por qué la zona va en ese orden, por qué esa medida principal, a cuántas personas protege (destaca la población vulnerable), cuánto cuesta y cuál es la meta de reducción de inmuebles críticos.${proy ? ' Si el CONTEXTO trae la proyección, di la probabilidad de emergencia del próximo año y cuántas viviendas en riesgo faltan por visitar.' : ''}${entorno ? `\nCierra con una frase sobre el entorno real: el arroyo principal que la cruza y su estado, y, si un barrio tiene plan comunitario, su punto de encuentro. ${REGLA_ABIERTOS}` : ''}`,
    usuario: `CONTEXTO:\n${ctxCompleto}\n\nRedacta la justificación del plan de esta zona.`,
    predict: entorno ? 400 : 340,
    plantilla: () => `La zona ${z.nombre_zona} (${z.id_zona}) va en el puesto ${z.orden} de ${datos.plan.length}. ` +
      `Su medida principal es ${z.medida_principal}: cubre ${fmt(z.inmuebles)} inmuebles y ${fmt(z.personas)} personas. ` +
      `Hoy tiene ${fmt(z.criticos)} inmuebles críticos y, con el plan, quedarían ${fmt(z.criticos_post)}${z.criticos ? ` (reducción del ${meta}%)` : ''}. ` +
      `En los inmuebles críticos viven ${fmt(z.personas_vulnerables_criticas.menores_5)} menores de 5 años, ${fmt(z.personas_vulnerables_criticas.adultos_mayores)} adultos mayores y ${fmt(z.personas_vulnerables_criticas.discapacidad)} personas con discapacidad. ` +
      `Costo estimado: ${cop(z.costo_total_cop)}. Regla: ${z.regla}` +
      (pr ? ` Para el próximo año, la probabilidad de al menos una emergencia es ${pr.probabilidad_proximo_anio_pct} % y quedan ${fmt(pr.viviendas_sin_visita)} viviendas en riesgo sin visita técnica.` : '') + fraseEntornoZona(e),
  };
}

/** Una frase determinista con el arroyo principal y el plan comunitario (para la plantilla). */
function fraseEntornoZona(e) {
  if (!e) return '';
  const a = e.arroyos[0], p = e.planes_comunitarios[0];
  const partes = [];
  if (a) partes.push(`Según los datos abiertos de la Alcaldía, ${a.distancia_m === 0 ? 'por la zona pasa' : 'cerca de la zona pasa'} el ${a.nombre} (${a.estado})${e.arroyos.length > 1 ? ` y ${e.arroyos.length - 1} arroyo${e.arroyos.length > 2 ? 's' : ''} más` : ''}.`);
  if (p?.puntos_de_encuentro) partes.push(`El barrio ${p.barrio} ya tiene plan comunitario de gestión del riesgo, con punto de encuentro en ${p.puntos_de_encuentro.split(';')[0].trim()}.`);
  return partes.length ? ' ' + partes.join(' ') : '';
}

// ---------- Análisis de un barrio (Prevención) ----------
/**
 * Análisis de un barrio con los datos que ya devolvió consultar_barrio (herramientas.js): POT real, agregados de la
 * muestra y el plan y la proyección de sus zonas. Solo agregados y datos públicos: apto para QVAC Fabric.
 */
export function analisisBarrio(datos, b) {
  const n = b.muestra?.por_nivel ?? {};
  const zonas = b.zonas.map((z) => {
    const p = proyeccionZona(datos, z.id_zona);
    const plan = datos.plan.find((x) => x.id_zona === z.id_zona);
    return `${z.nombre_zona} (${z.id_zona}): amenaza por ${amenazaTexto(z.tipo_amenaza)}, prioridad ${z.orden} de ${datos.plan.length}, medida principal ${z.medida_principal}, ${fmt(plan?.criticos)} inmuebles críticos hoy y ${fmt(plan?.criticos_post)} después del plan, costo ${cop(plan?.costo_total_cop)}` +
      (p ? `; probabilidad de emergencia el próximo año ${p.proyeccion.probabilidad_proximo_anio_pct} %, ${fmt(p.proyeccion.viviendas_sin_visita)} viviendas en riesgo sin visita` : '') + '.';
  });
  const ctx = [
    `Barrio ${b.nombre}${b.localidad ? `, localidad ${b.localidad}` : ''}.`,
    b.muestra ? `Viviendas en zona de amenaza (muestra): ${fmt(b.muestra.viviendas)}, con ${fmt(b.muestra.personas)} personas. Por nivel: crítico ${fmt(n.critico)}, alto ${fmt(n.alto)}, medio ${fmt(n.medio)}, bajo ${fmt(n.bajo)}. Puntaje promedio ${b.muestra.puntaje_promedio}/100.` : 'El barrio no tiene viviendas en las zonas de amenaza de la muestra.',
    zonas.length ? `Zonas de amenaza que lo tocan:\n${zonas.join('\n')}` : 'Ninguna zona de amenaza de la muestra lo toca.',
    b.texto_pot ? `${CABECERA_ABIERTOS}\n${b.texto_pot}` : '',
  ].filter(Boolean).join('\n');
  return {
    tipo: 'analisis-barrio', id: b.nombre,
    fuentes: [...(b.muestra ? [{ fuente: `Agregado por barrio ${b.muestra.barrio}` }] : []), ...(zonas.length ? [{ fuente: 'Plan por zona y plan de prevención (proyección 2015-2026)' }] : []), ...(b.texto_pot ? [{ fuente: FUENTE_ABIERTOS }] : [])].map((f, i) => ({ n: i + 1, ...f })),
    sistema: `Eres analista de la Oficina de Gestión del Riesgo de Barranquilla. En español y en 4 a 6 líneas de texto corrido, analizas el riesgo de un barrio para decidir qué hacer.
Usa SOLO el CONTEXTO. No inventes cifras, obras ni lugares.
${CONTEXTO_ALCALDIA}
Di: qué tan expuesto está (viviendas críticas y altas, zonas y su probabilidad de emergencia), qué lo amenaza en el terreno (arroyos y su estado, suelo de protección, ciénagas), qué ya existe (plan comunitario y punto de encuentro) y las 2 o 3 acciones que priorizarías, empezando por las visitas pendientes y la medida principal de su zona. ${REGLA_ABIERTOS}`,
    usuario: `CONTEXTO:\n${ctx}\n\nAnaliza el riesgo de este barrio y qué priorizar.`,
    predict: 360,
    plantilla: () => {
      const z = b.zonas[0];
      const p = z ? proyeccionZona(datos, z.id_zona) : null;
      return [
        b.muestra ? `En ${b.nombre} hay ${fmt((n.critico ?? 0) + (n.alto ?? 0))} viviendas en riesgo crítico o alto de ${fmt(b.muestra.viviendas)} en zona de amenaza.` : `${b.nombre} no tiene viviendas en las zonas de amenaza de la muestra.`,
        z ? `La zona que más pesa es ${z.nombre_zona} (${z.id_zona}), prioridad ${z.orden}, con medida principal ${z.medida_principal}${p ? ` y ${p.proyeccion.probabilidad_proximo_anio_pct} % de probabilidad de emergencia el próximo año` : ''}.` : '',
        b.pot?.arroyos?.length ? `Por el barrio pasa el ${b.pot.arroyos[0].nombre} (${b.pot.arroyos[0].estado}).` : '',
        b.pot?.plan_comunitario?.puntos_de_encuentro ? `Ya tiene plan comunitario: el punto de encuentro es ${b.pot.plan_comunitario.puntos_de_encuentro.split(';')[0].trim()}.` : 'No tiene plan comunitario publicado: conviene formularlo con la junta de acción comunal.',
        p?.proyeccion.viviendas_sin_visita ? `Prioridad: visitar las ${fmt(p.proyeccion.viviendas_sin_visita)} viviendas en riesgo de la zona que no tienen visita técnica.` : '',
      ].filter(Boolean).join(' ');
    },
  };
}

/**
 * Recomendación sobre un escenario del plan (simular_presupuesto o proyectar_plan). Solo cifras agregadas por zona y
 * por territorio: sin inmuebles, hogares ni direcciones, así que puede ir a QVAC Fabric (aptaFabric).
 */
export function analisisEscenario(datos, herramienta, r) {
  const presupuesto = herramienta === 'simular_presupuesto';
  const v = (x) => x.vulnerables_criticos_total ?? 0;
  const lineas = presupuesto ? [
    `Presupuesto: ${cop(r.monto_cop)}; usado ${cop(r.usado_cop)}; el plan completo cuesta ${cop(r.costo_plan_completo_cop)} (cubre ${r.cubre_pct} %). Criterio: ${r.criterio_texto}.`,
    `Inmuebles críticos: hoy ${r.antes.criticos}, con este presupuesto ${r.con_presupuesto.criticos}, con el plan completo ${r.plan_completo.criticos} (logra el ${r.logro_de_la_meta_pct} % de la meta).`,
    `Personas vulnerables en riesgo crítico: hoy ${v(r.antes)}, con este presupuesto ${v(r.con_presupuesto)}, con el plan completo ${v(r.plan_completo)}.`,
    `Zonas financiadas: ${r.zonas.filter((z) => z.asignado_cop > 0).map((z) => `${z.nombre_zona} (${z.id_zona}, ${amenazaTexto(z.tipo_amenaza)}, prioridad ${z.orden}, ${z.cobertura_pct} %, críticos ${z.criticos} → ${z.criticos_con_presupuesto})`).join('; ') || 'ninguna'}.`,
    `Pendientes: ${r.pendientes.slice(0, 5).map((p) => `${p.id_zona} (faltan ${cop(p.falta_cop)})`).join('; ') || 'ninguna'}.`,
    `Comparación de criterios con el mismo monto: ${(r.comparacion ?? []).map((c) => `${c.texto}: ${c.criticos_que_bajan} críticos y ${c.vulnerables_que_salen_de_critico} vulnerables salen de riesgo crítico`).join('; ')}.`,
  ] : [
    `Alcance: ${r.alcance.territorio ? `${r.alcance.zonas} zonas` : `${r.alcance.nombre_zona} (${r.alcance.id_zona}), ${amenazaTexto(r.alcance.tipo_amenaza)}, prioridad ${r.alcance.orden}`}.`,
    `Críticos ${r.antes.criticos} → ${r.despues.criticos}; altos ${r.antes.altos} → ${r.despues.altos}; personas en riesgo crítico ${r.antes.personas_criticas} → ${r.despues.personas_criticas}; vulnerables en riesgo crítico ${v(r.antes)} → ${v(r.despues)}.`,
    `Medidas: ${r.como_baja_el_riesgo.map((m) => `${m.medida} ${m.inmuebles} inmuebles (${m.personas} personas), actúa sobre ${m.componente}`).join('; ')}.`,
    `Por año: ${r.por_anio.emergencias_esperadas} emergencias esperadas; personas afectadas ${r.por_anio.personas_afectadas_hoy} hoy y unas ${r.por_anio.personas_afectadas_con_plan} con el plan (estimación).`,
    `Costo: ${cop(r.costo_cop)}.`,
  ];
  const mejorVuln = [...(r.comparacion ?? [])].sort((a, b) => b.vulnerables_que_salen_de_critico - a.vulnerables_que_salen_de_critico || b.criticos_que_bajan - a.criticos_que_bajan)[0];
  return {
    tipo: 'analisis-escenario',
    id: `${herramienta}:${JSON.stringify(presupuesto ? [r.monto_cop, r.criterio] : [r.alcance.id_zona ?? '*', r.con_presupuesto?.monto_cop ?? null])}`,
    fuentes: [{ n: 1, fuente: 'Plan de prevención por zona y modelo de riesgo (muestra del reto)' }, { n: 2, fuente: 'Costos de referencia del reto (costos_referencia.csv)' }],
    sistema: `Eres asesor de planeación de la Oficina de Gestión del Riesgo de Barranquilla. En español, en 3 a 5 líneas de texto corrido, recomiendas qué hacer con este escenario del plan de prevención.
Usa SOLO las cifras del CONTEXTO; no inventes montos, zonas ni obras.
${CONTEXTO_ALCALDIA}
${presupuesto ? 'Di si el monto alcanza para lo más urgente, qué criterio conviene (y por qué, mirando críticos y personas vulnerables), qué zona queda pendiente y cuánto faltaría para completarla.' : 'Di qué cambia para la gente (críticos y vulnerables), qué medida pesa más en la reducción y qué riesgo queda después del plan.'}`,
    usuario: `CONTEXTO:\n${lineas.join('\n')}\n\n${presupuesto ? '¿Qué recomiendas hacer con este presupuesto?' : '¿Qué significa este escenario y qué recomiendas?'}`,
    predict: 300,
    plantilla: () => (presupuesto
      ? [
        r.logro_de_la_meta_pct >= 100 ? 'El monto alcanza para todo el plan.' : `El monto logra el ${r.logro_de_la_meta_pct} % de la meta de reducción de críticos.`,
        mejorVuln ? `Si la prioridad son los niños, los adultos mayores y las personas con discapacidad, conviene el criterio «${mejorVuln.texto.toLowerCase()}»: saca de riesgo crítico a ${mejorVuln.vulnerables_que_salen_de_critico} personas vulnerables.` : '',
        r.pendientes[0] ? `Lo siguiente por financiar es ${r.pendientes[0].nombre_zona} (${r.pendientes[0].id_zona}): faltan ${cop(r.pendientes[0].falta_cop)}.` : '',
      ].filter(Boolean).join(' ')
      : `Con el plan, los críticos pasan de ${r.antes.criticos} a ${r.despues.criticos} y las personas vulnerables en riesgo crítico de ${v(r.antes)} a ${v(r.despues)}. La mayor reducción viene de ${[...r.como_baja_el_riesgo].sort((a, b) => b.personas - a.personas)[0].medida}. Lo que queda en riesgo alto o crítico (${r.despues.personas_alto_o_critico} personas) se atiende con vigilancia, alertas y simulacros.`),
  };
}

// ---------- Ficha para la familia ----------
const GUIA = {
  inundacion: {
    antes: 'Tenga lista una mochila con documentos en bolsa plástica, agua, linterna, medicinas y cargador. Suba del piso los objetos de valor y los aparatos eléctricos. No bote basura al arroyo ni al caño. Conozca el camino hacia una zona alta y segura.',
    durante: 'Aléjese del cauce. No cruce calles ni arroyos con corriente, aunque el agua parezca baja. Si el agua entra a la casa, corte la luz y vaya a un lugar alto. Saque primero a los niños, a los adultos mayores y a las personas con discapacidad.',
  },
  deslizamiento: {
    antes: 'Revise si aparecen grietas en paredes o en el suelo, puertas o ventanas que se traban, árboles o postes que se inclinan o agua que brota del terreno, y avise. No haga cortes ni rellenos en la ladera. Lleve el agua lluvia a un desagüe.',
    durante: 'Si oye ruidos fuertes de la tierra o ve que el terreno se mueve, salga de inmediato hacia un lugar lejos de la ladera. No regrese por sus cosas. Avise a sus vecinos y llame al 123.',
  },
  incendio_forestal: {
    antes: 'No queme basura ni maleza. Mantenga limpio de hierba seca el espacio alrededor de la casa. No deje botellas ni vidrios en el monte. Tenga agua guardada y una manguera a mano.',
    durante: 'Salga en dirección contraria al humo y al viento. Cúbrase la nariz y la boca con un trapo húmedo. Llame al 123. No regrese por sus cosas.',
  },
};
const SENCILLO = { critico: 'muy alto', alto: 'alto', medio: 'medio', bajo: 'bajo' };

export function fichaFamilia(datos, x) {
  const guia = GUIA[x.tipo_amenaza] || GUIA.inundacion;
  const razones = x.contribuciones.slice(0, 3).map((c) => `${c.etiqueta}: ${c.valor ?? 'sin dato'}`);
  const hayVulnerables = [x.menores_5 && 'niños menores de 5 años', x.adultos_mayores && 'adultos mayores', x.personas_discapacidad && 'personas con discapacidad'].filter(Boolean);
  const zona = datos.plan.find((z) => z.id_zona === x.id_zona);
  const e = entornoPunto(x.lon, x.lat);
  const arroyo = e?.arroyos?.[0];
  const plan = e?.plan_comunitario;
  const encuentro = plan?.puntos_de_encuentro ? plan.puntos_de_encuentro.split(';')[0].trim() : null;
  const ruta = plan?.rutas_de_evacuacion ? plan.rutas_de_evacuacion.split(';')[0].trim() : null;
  const ctx = [
    `Riesgo de la vivienda: ${SENCILLO[x.nivel]} (${x.puntaje} de 100). Peligro principal: ${amenazaTexto(x.tipo_amenaza)}.`,
    `Razones principales: ${razones.join('; ')}.`,
    hayVulnerables.length ? `En la vivienda hay ${hayVulnerables.join(', ')}: necesitan ayuda primero.` : '',
    `Lo que hará la Alcaldía: ${MEDIDA[x.medida] || x.medida}.`,
    zona?.umbral_lluvia_mm_h ? `En su zona se activa la alerta cuando llueve más de ${zona.umbral_lluvia_mm_h} milímetros en una hora.` : '',
    arroyo ? `Arroyo cercano (datos de la Alcaldía): ${arroyo.nombre}, ${arroyo.distancia_m === 0 ? 'pasa junto a la vivienda' : `a unos ${Math.round(arroyo.distancia_m / 10) * 10} metros`}.` : '',
    encuentro ? `Punto de encuentro del plan comunitario del barrio: ${encuentro}.` : '',
    ruta ? `Ruta de evacuación del plan comunitario: ${ruta}.` : '',
    `Qué hacer ANTES: ${guia.antes}`,
    `Qué hacer DURANTE la emergencia: ${guia.durante}`,
    `Teléfono de emergencias: 123.`,
  ].filter(Boolean).join('\n');
  return {
    tipo: 'ficha-familia', id: x.id_inmueble,
    fuentes: [{ n: 1, fuente: 'Modelo de riesgo (nivel y factores de la vivienda)' }, { n: 2, fuente: `Guía de preparación por ${amenazaTexto(x.tipo_amenaza)}` }, ...(arroyo || encuentro ? [{ n: 3, fuente: FUENTE_ABIERTOS }] : [])],
    sistema: `Escribes una ficha para una familia, en español muy sencillo, con frases cortas y trato de "usted". Sin palabras técnicas, sin códigos, sin nombres de personas, sin teléfonos personales ni la dirección de la vivienda.
Usa SOLO el CONTEXTO. No inventes datos ni números.${arroyo || encuentro ? '\nSi el CONTEXTO trae el arroyo cercano, el punto de encuentro o la ruta de evacuación del barrio, úsalos tal cual en las viñetas de antes o durante: son lugares públicos.' : ''}
Estructura exacta:
**Su vivienda** (2 líneas: nivel de riesgo y por qué, en palabras simples)
**Antes de la emergencia** (3 viñetas cortas)
**Durante la emergencia** (3 viñetas cortas)
**Recuerde** (1 línea con el 123 y lo que hará la Alcaldía)`,
    usuario: `CONTEXTO:\n${ctx}\n\nEscribe la ficha para esta familia.`,
    predict: 350,
    plantilla: () => `**Su vivienda**\nSu riesgo es ${SENCILLO[x.nivel]} por ${amenazaTexto(x.tipo_amenaza)}. ${razones.length ? `Pesa sobre todo: ${razones.join('; ').toLowerCase()}.` : ''}${hayVulnerables.length ? ` En su casa hay ${hayVulnerables.join(', ')}: ayúdelos primero.` : ''}\n\n` +
      `**Antes de la emergencia**\n${guia.antes.split('. ').slice(0, 3).map((s) => `- ${s.replace(/\.$/, '')}.`).join('\n')}${encuentro ? `\n- Su punto de encuentro: ${encuentro}.` : ''}\n\n` +
      `**Durante la emergencia**\n${guia.durante.split('. ').slice(0, 3).map((s) => `- ${s.replace(/\.$/, '')}.`).join('\n')}${arroyo ? `\n- No cruce el ${arroyo.nombre} cuando llueva.` : ''}${ruta ? `\n- Salga por la ruta del barrio: ${ruta}.` : ''}\n\n` +
      `**Recuerde**\nLlame al 123. La Alcaldía va a ${MEDIDA[x.medida] || x.medida}.`,
  };
}

// ---------- Preguntas libres (RAG) ----------
const palabras = (s) => normalizarTexto(s).split(/[^a-z0-9ñ-]+/).filter((w) => w.length > 3);

/**
 * Respaldo léxico mientras el índice de embeddings no está listo (o con IA=off).
 * Cada palabra pesa más cuanto más rara es en el corpus (IDF) y el doble si está en el nombre de la fuente,
 * para que «Decreto 1807» encuentre el decreto y no cada plan de zona que lo menciona.
 */
function buscarPorPalabras(pregunta, k, filtro) {
  const q = [...new Set(palabras(pregunta))];
  const docs = qvac.docsDe(filtro).map((d) => ({ d, t: normalizarTexto(d.texto), f: normalizarTexto(d.fuente) }));
  const idf = Object.fromEntries(q.map((w) => [w, Math.log(1 + docs.length / (1 + docs.filter((x) => x.t.includes(w)).length))]));
  return docs.map(({ d, t, f }) => ({ d, s: q.reduce((a, w) => a + (t.includes(w) ? idf[w] * (f.includes(w) ? 2 : 1) : 0), 0) }))
    .filter((x) => x.s > 0).sort((a, b) => b.s - a.s).slice(0, k).map((x) => x.d);
}

// El agente cambia según quién pregunta: Prevención decide (estratégico), Campo ejecuta en la calle (práctico),
// la ciudadanía necesita saber qué hacer (simple y solo agregados).
/**
 * Para quién trabaja el agente (Dylan, 10-dic-2026): la Alcaldía Distrital de Barranquilla, con presupuesto limitado.
 * Por eso el plan es de prevención: medidas costo-efectivas primero y cada peso justificado.
 */
export const CONTEXTO_ALCALDIA = 'Trabajas para la Alcaldía Distrital de Barranquilla (Oficina de Gestión del Riesgo), que tiene presupuesto limitado. ' +
  'Por eso el enfoque es prevención costo-efectiva: primero lo que protege a más personas por cada peso (vigilar, comunicar y mitigar en el sitio), ' +
  'y reubicar solo cuando el riesgo no se puede reducir en el lugar. Cuando hables de costos, di a cuántas personas protege y si conviene priorizar por etapas.';

export const ENFOQUE_ROL = {
  funcionario: CONTEXTO_ALCALDIA + ' Hablas con el equipo de Prevención, que decide: enfoque estratégico. Cuando aplique, di prioridad, medida, meta de reducción, costo y personas vulnerables; para presupuestos sugiere «/presupuesto» y para escenarios «/proyeccion».',
  campo: 'Hablas con un funcionario de Campo que está en la calle: enfoque práctico, frases cortas y en orden de acción (a quién visitar primero, qué revisar, cuidados de seguridad). Para organizar su jornada sugiere «/ruta» con su capacidad de visitas por día.',
  publico: 'Hablas con ciudadanía: lenguaje sencillo, qué hacer antes y durante. Da solo cifras agregadas por zona o barrio; nunca datos de una vivienda o un hogar concreto.',
};

export async function preguntar(datos, pregunta, rol) {
  const filtro = (d) => puedeVerDoc(rol, d); // Ciudadanía: solo documentos públicos (permisos.js)
  const indiceListo = qvac.estado.embeddings === 'listo';
  // Con reranker (si ya está descargado): GTE trae k candidatos y el cross-encoder deja los 4 mejores.
  const conRerank = indiceListo && rerankActivo();
  let contexto = indiceListo ? await qvac.buscar(pregunta, conRerank ? rerankConfig().k : 4, filtro) : buscarPorPalabras(pregunta, 4, filtro);
  let busqueda = indiceListo ? 'embeddings' : 'palabras';
  if (conRerank) {
    const r = await reordenar(pregunta, contexto, 4);
    if (r) { contexto = r; busqueda = 'embeddings+rerank'; } else contexto = contexto.slice(0, 4);
  }

  // Si la pregunta nombra una zona, un barrio o (para funcionarios) un inmueble, se asegura su ficha.
  const q = normalizarTexto(pregunta);
  const fijos = [];
  for (const z of datos.plan) if (q.includes(normalizarTexto(z.id_zona)) || q.includes(normalizarTexto(z.nombre_zona))) fijos.push(`zona:${z.id_zona}`, `abiertos:zona:${z.id_zona}`);
  // Un barrio con plan comunitario (datos abiertos) nombrado en la pregunta trae su plan.
  for (const d of qvac.docsDe((d) => d.tipo === 'datos_abiertos' && d.id.startsWith('abiertos:plan:'))) {
    const nombre = normalizarTexto(d.id.slice('abiertos:plan:'.length).split('#')[0].replace(/-/g, ' '));
    if (nombre.length > 3 && q.includes(nombre)) fijos.push(d.id.split('#')[0]);
  }
  for (const b of new Set(datos.inmuebles.map((x) => x.barrio))) if (b && b.length > 3 && q.includes(normalizarTexto(b))) fijos.push(`barrio:${b}`);
  if (rol === 'funcionario') for (const m of pregunta.toUpperCase().matchAll(/INM-\d+/g)) fijos.push(`inmueble:${m[0]}`);
  const extra = qvac.docsDe((d) => filtro(d) && fijos.includes(d.id.split('#')[0]) && !contexto.some((c) => c.id === d.id));
  contexto = [...extra, ...contexto].slice(0, 5);

  const ctx = contexto.map((d, i) => `[${i + 1}] (${d.fuente}) ${rol === 'publico' ? redactarPublico(d.texto) : d.texto}`).join('\n\n');
  return {
    tipo: 'preguntar', id: `${rol}:${normalizarTexto(pregunta)}`,
    busqueda,
    fuentes: contexto.map((d, i) => ({ n: i + 1, fuente: d.fuente, id: d.id, tipo: d.tipo, extracto: rol === 'publico' ? redactarPublico(d.texto).slice(0, 200) : d.texto.slice(0, 200), ...(d.kb_id ? { kb_id: d.kb_id, url: d.url, entidad: d.entidad } : {}), ...(d.score !== undefined ? { score: d.score } : {}), ...(d.score_rerank !== undefined ? { score_rerank: d.score_rerank } : {}) })),
    sistema: `Eres "AlertMe", asistente de gestión del riesgo de desastres. Respondes en español, claro y breve (máximo 6 líneas).
Usa SOLO la información del CONTEXTO. Cada frase que use un dato termina con el número de su documento entre corchetes, por ejemplo: "En la zona hay 66 personas en riesgo crítico [1]." Si el dato no está en el CONTEXTO, responde: "Ese dato no está en la información disponible".
Si la pregunta es sobre normas, guías o protocolos, responde con lo que dice el documento del CONTEXTO y cítalo con su número; no agregues artículos que no estén en el CONTEXTO.
No inventes cifras, barrios, fechas ni artículos.
${ENFOQUE_ROL[rol] ?? ''}`,
    usuario: `CONTEXTO:\n${ctx || '(sin documentos relevantes)'}\n\nPREGUNTA: ${pregunta}`,
    predict: 300,
    plantilla: () => contexto.length
      ? `La IA local todavía está cargando. Estos son los documentos más relacionados con su pregunta:\n${contexto.map((d, i) => `[${i + 1}] ${d.texto.slice(0, 220)}…`).join('\n')}`
      : 'La IA local todavía está cargando y no encontré documentos relacionados. Intente de nuevo en unos segundos.',
  };
}
