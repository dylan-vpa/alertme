// Textos del chat para los escenarios del plan (server/datos/escenarios.js): presupuesto, proyección y plan de visitas.
// Se arman con reglas (cifras exactas, sin modelo); el análisis con IA, cuando lo hay, va aparte (tareas.js).
const fmt = (v) => (v == null ? '—' : Number(v).toLocaleString('es-CO', { maximumFractionDigits: 1 }));
export const millones = (v) => {
  const m = Number(v) / 1e6;
  return m >= 1000 ? `$${fmt(Math.round(m / 100) / 10)} mil millones` : `$${fmt(Math.round(m))} millones`;
};
const AMENAZA = { inundacion: 'inundación', deslizamiento: 'deslizamiento', incendio_forestal: 'incendio forestal' };
const CRIT = { orden: 'el orden del plan', eficiencia: 'eficiencia (más críticos por peso)', vulnerables: 'personas vulnerables primero' };

export function textoPresupuesto(r) {
  if (!r.calculado) return `${r.motivo}`;
  const completas = r.zonas.filter((z) => z.completa);
  const parciales = r.zonas.filter((z) => !z.completa && z.asignado_cop > 0);
  const lineas = [
    ...(r.meta_pedida_pct ? [`Para lograr el **${r.meta_pedida_pct} % de la meta** de reducción de críticos hacen falta unos **${millones(r.monto_cop)}**.`] : []),
    `Con **${millones(r.monto_cop)}** (criterio: ${CRIT[r.criterio]}) se financia el ${r.cubre_pct} % del plan, que cuesta ${millones(r.costo_plan_completo_cop)}.`,
    `**Efecto:** los inmuebles en riesgo crítico pasan de ${r.antes.criticos} a ${r.con_presupuesto.criticos} (con el plan completo serían ${r.plan_completo.criticos}): ${r.logro_de_la_meta_pct} % de la meta. Salen de riesgo crítico ${fmt(r.personas_que_salen_de_critico)} personas, ${fmt(r.vulnerables_que_salen_de_critico)} de ellas menores de 5, adultos mayores o con discapacidad.`,
    completas.length ? `**Zonas completas:** ${completas.map((z) => `${z.nombre_zona} (${z.id_zona})`).join(', ')}.` : '',
    parciales.length ? `**Zonas a medias:** ${parciales.map((z) => `${z.id_zona} ${z.cobertura_pct >= 1 ? `al ${z.cobertura_pct} %` : `apenas ${z.viviendas_financiadas} ${z.viviendas_financiadas === 1 ? 'visita o medida menor' : 'visitas o medidas menores'}`}${z.obra_financiada === false ? ' (sin la obra colectiva: solo reubicaciones)' : ''}`).join(', ')}.` : '',
    r.costo_por_critico_evitado_cop ? `Cada inmueble crítico que baja cuesta en promedio ${millones(r.costo_por_critico_evitado_cop)}.` : '',
    r.sobrante_cop > 0 ? `Quedan ${millones(r.sobrante_cop)} sin asignar: no alcanzan para la siguiente obra o vivienda.` : '',
  ];
  if (r.comparacion?.length) {
    const mejor = [...r.comparacion].sort((a, b) => b.criticos_que_bajan - a.criticos_que_bajan)[0];
    const mejorV = [...r.comparacion].sort((a, b) => b.vulnerables_que_salen_de_critico - a.vulnerables_que_salen_de_critico)[0];
    lineas.push(`**Comparación de criterios con el mismo monto:** ${r.comparacion.map((c) => `${CRIT[c.criterio]}: ${c.criticos_que_bajan} críticos y ${c.vulnerables_que_salen_de_critico} vulnerables`).join('; ')}. `
      + (mejor.criterio === mejorV.criterio ? `El que más rinde es ${CRIT[mejor.criterio]}.` : `Más críticos: ${CRIT[mejor.criterio]}; más vulnerables: ${CRIT[mejorV.criterio]}.`));
  }
  lineas.push(`_Supuesto: una vivienda baja de nivel solo si se financia su medida y, en zonas con obra colectiva, también la obra. Costos de referencia del reto._`);
  return lineas.filter(Boolean).join('\n\n');
}

export function textoProyeccion(r) {
  if (!r.calculado) return `${r.motivo}`;
  const a = r.antes, d = r.despues;
  const donde = r.alcance.territorio ? `las ${r.alcance.zonas} zonas` : `${r.alcance.nombre_zona} (${r.alcance.id_zona})`;
  const v = (x) => `${x.vulnerables_criticos.menores_5} menores de 5, ${x.vulnerables_criticos.adultos_mayores} adultos mayores y ${x.vulnerables_criticos.discapacidad} con discapacidad`;
  const lineas = [
    `**Si se aplica ${r.con_presupuesto ? `lo que alcanza con ${millones(r.con_presupuesto.monto_cop)}` : 'el plan'} en ${donde}:**`,
    `- Inmuebles en riesgo crítico: **${a.criticos} → ${d.criticos}**; en riesgo alto: ${a.altos} → ${d.altos}.`,
    `- Personas en riesgo crítico: **${fmt(a.personas_criticas)} → ${fmt(d.personas_criticas)}**; en riesgo alto o crítico: ${fmt(a.personas_alto_o_critico)} → ${fmt(d.personas_alto_o_critico)}.`,
    `- Vulnerables en riesgo crítico: ${v(a)} hoy; ${v(d)} después.`,
    r.puntaje_medio.despues != null ? `- Puntaje medio de riesgo: ${fmt(r.puntaje_medio.antes)} → ${fmt(r.puntaje_medio.despues)} (de 100). ${fmt(r.inmuebles_que_bajan)} inmuebles y ${fmt(r.personas_que_bajan)} personas bajan al menos un nivel.` : '',
    `- Por año: ${fmt(r.por_anio.emergencias_esperadas)} emergencias esperadas${r.por_anio.probabilidad_pct != null ? ` (${r.por_anio.probabilidad_pct} % de probabilidad de al menos una)` : ''}; personas afectadas: ${fmt(r.por_anio.personas_afectadas_hoy)} hoy → unas ${fmt(r.por_anio.personas_afectadas_con_plan)} con el plan.`,
    `**Cómo baja el riesgo (R = A × V × E):** ${r.como_baja_el_riesgo.filter((m) => m.inmuebles).map((m) => `${m.medida} ${m.inmuebles} inmuebles → ${m.componente}`).join('; ')}.`,
    `Costo: ${millones(r.costo_cop)}. _${r.por_anio.nota}_`,
  ];
  return lineas.filter(Boolean).join('\n');
}

export function textoPlanVisitas(r) {
  if (!r.calculado) return `${r.motivo}`;
  if (!r.jornadas.length) return `No hay visitas pendientes${r.zona ? ` en ${r.zona}` : ''}.`;
  const lineas = [
    `**Plan de visitas${r.zona ? ` en ${r.zona}` : ''}: ${r.programadas} visitas en ${r.jornadas.length} ${r.jornadas.length === 1 ? 'jornada' : 'jornadas'} de ${r.por_dia}.** Van primero las ${r.criticas_programadas} de riesgo crítico y las que no tienen visita técnica; cubren a ${r.vulnerables_cubiertos} personas vulnerables.`,
    ...r.jornadas.map((j) => `- **Día ${j.dia}** (${j.barrios.slice(0, 3).join(', ')}${j.barrios.length > 3 ? '…' : ''}): ${j.visitas.length} visitas, ${fmt(j.km)} km a pie, unas ${fmt(j.horas)} h${j.cabe_en_jornada ? '' : ' (**pasa de la jornada**: baje la capacidad o parta en dos)'}. Empiece en ${j.visitas[0].id_inmueble} (${j.visitas[0].barrio}).`),
    `Con ${r.por_dia} visitas al día, las ${r.pendientes_total} pendientes${r.zona ? ' de la zona' : ''} toman ${r.dias_para_todas} días hábiles (unas ${fmt(r.semanas_para_todas)} semanas).`,
    `_Supuestos: ${r.supuestos.minutos_por_visita} min por visita, a pie a ${r.supuestos.km_por_hora} km/h y calles ${Math.round((r.supuestos.factor_calles - 1) * 100)} % más largas que la línea recta. Cambie la capacidad así: «/ruta ${r.zona ?? 'ZD-01'} 10» (10 por día)._`,
  ];
  return lineas.join('\n');
}

export { AMENAZA };
