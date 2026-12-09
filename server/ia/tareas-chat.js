// Tareas de IA propias del chat (/api/chat): resúmenes breves de un filtro de zonas y de los indicadores.
// Mismo formato que tareas.js: { tipo, id, fuentes, sistema, usuario, predict, plantilla }.
// Solo usan cifras agregadas, así que sirven para ambos roles.
import { amenazaTexto, nivelTexto, fmt } from './corpus.js';

const NOMBRE_FILTRO = { inundacion: 'inundación', deslizamiento: 'deslizamiento (laderas)', incendio_forestal: 'incendio de cobertura vegetal', todas: 'todas las amenazas' };

/** Resumen de las zonas que quedaron en el mapa tras filtrar por amenaza. */
export function resumenZonas(datos, amenaza, zonas) {
  const tot = zonas.reduce((a, z) => ({ inmuebles: a.inmuebles + z.inmuebles, personas: a.personas + z.personas, criticos: a.criticos + z.criticos }), { inmuebles: 0, personas: 0, criticos: 0 });
  const primera = zonas[0];
  // El modelo de 1.7B a veces cuenta mal: la frase con los totales va dictada.
  const apertura = `En el mapa quedan ${zonas.length} zonas de ${NOMBRE_FILTRO[amenaza] || amenaza}, con ${fmt(tot.inmuebles)} inmuebles, ${fmt(tot.personas)} personas y ${fmt(tot.criticos)} inmuebles críticos.`;
  const ctx = [
    `Filtro: zonas de ${NOMBRE_FILTRO[amenaza] || amenaza}. Son ${zonas.length} zonas de ${datos.plan.length}.`,
    `Total: ${fmt(tot.inmuebles)} inmuebles, ${fmt(tot.personas)} personas y ${fmt(tot.criticos)} inmuebles en riesgo crítico.`,
    'Zonas en orden de prioridad:',
    ...zonas.map((z) => `${z.orden}. ${z.nombre_zona} (${z.id_zona}, ${amenazaTexto(z.tipo_amenaza)}): ${fmt(z.criticos)} críticos, ${fmt(z.inmuebles)} inmuebles, ${fmt(z.personas)} personas; medida principal ${z.medida_principal}.`),
  ].join('\n');
  return {
    tipo: 'chat-zonas', id: amenaza,
    fuentes: [{ n: 1, fuente: 'Plan por zona (modelo de riesgo)' }],
    sistema: `Eres el asistente de "Territorio Previene" (gestión del riesgo de desastres). En español y en 2 o 3 frases, resumes las zonas que se acaban de mostrar en el mapa.
Usa SOLO las cifras del CONTEXTO, tal como aparecen. Empieza con la frase exacta: "${apertura}" Luego di cuál es la zona más prioritaria, su medida principal y cuántos críticos tiene. Sin títulos ni viñetas.`,
    usuario: `CONTEXTO:\n${ctx}\n\nResume estas zonas.`,
    predict: 170,
    plantilla: () => zonas.length
      ? `En el mapa quedan ${zonas.length} zonas de ${NOMBRE_FILTRO[amenaza] || amenaza}, con ${fmt(tot.inmuebles)} inmuebles, ${fmt(tot.personas)} personas y ${fmt(tot.criticos)} inmuebles críticos. ` +
        `La más prioritaria es ${primera.nombre_zona} (${primera.id_zona}, puesto ${primera.orden}), con medida principal ${primera.medida_principal}.`
      : `No hay zonas de ${NOMBRE_FILTRO[amenaza] || amenaza} en el plan.`,
  };
}

/** Resumen de los indicadores generales y la meta del plan. */
export function resumenIndicadores(datos) {
  const ind = datos.indicadores;
  const pn = (o) => ['critico', 'alto', 'medio', 'bajo'].map((n) => `${nivelTexto(n)} ${fmt(o[n]?.inmuebles)} inmuebles (${fmt(o[n]?.personas)} personas)`).join('; ');
  const m = ind.meta || {};
  const ctx = [
    `Hoy: ${pn(ind.por_nivel)}.`,
    `Después del plan: ${pn(ind.por_nivel_post)}.`,
    `Población vulnerable en inmuebles críticos: ${fmt(ind.criticos_vulnerables.menores_5)} menores de 5 años, ${fmt(ind.criticos_vulnerables.adultos_mayores)} adultos mayores y ${fmt(ind.criticos_vulnerables.discapacidad)} personas con discapacidad.`,
    `Meta: pasar de ${fmt(m.criticos_antes)} a ${fmt(m.criticos_despues)} inmuebles críticos${m.reduccion_criticos_pct !== undefined ? ` (reducción del ${fmt(m.reduccion_criticos_pct)} %)` : ''}; ${fmt(m.personas_que_bajan)} personas bajan de nivel.`,
  ].join('\n');
  return {
    tipo: 'chat-indicadores', id: 'general',
    fuentes: [{ n: 1, fuente: 'Indicadores del modelo de riesgo' }],
    sistema: `Eres el asistente de "Territorio Previene" (gestión del riesgo de desastres). En español y en 3 o 4 frases, resumes cómo va el municipio.
Usa SOLO las cifras del CONTEXTO, tal como aparecen. Menciona los inmuebles y personas en riesgo crítico hoy, la población vulnerable y la meta del plan. Sin títulos ni viñetas.`,
    usuario: `CONTEXTO:\n${ctx}\n\nResume los indicadores.`,
    predict: 200,
    plantilla: () => `Hoy hay ${fmt(ind.por_nivel.critico?.inmuebles)} inmuebles en riesgo crítico, donde viven ${fmt(ind.por_nivel.critico?.personas)} personas: ` +
      `${fmt(ind.criticos_vulnerables.menores_5)} menores de 5 años, ${fmt(ind.criticos_vulnerables.adultos_mayores)} adultos mayores y ${fmt(ind.criticos_vulnerables.discapacidad)} personas con discapacidad. ` +
      `La meta del plan es bajar de ${fmt(m.criticos_antes)} a ${fmt(m.criticos_despues)} inmuebles críticos; ${fmt(m.personas_que_bajan)} personas bajarían de nivel.`,
  };
}

// Texto legible de un campo que puede venir como string, número u objeto (forma aún en construcción en datos).
const legible = (v) => {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v !== 'object') return String(v);
  if (Array.isArray(v)) return v.map(legible).filter(Boolean).join('; ');
  if (v.tipo === 'punto_desborde') return 'el punto donde el cauce se desborda, al entrar en la franja de amenaza alta';
  if (v.tipo === 'viviendas') { const n = v.n ?? v.ids?.length; return n ? `${n} ${n === 1 ? 'vivienda' : 'viviendas'} de origen` : 'las viviendas de origen'; }
  return v.descripcion || v.nombre || v.texto || Object.entries(v).filter(([k, x]) => !['lat', 'lon', 'latitud', 'longitud', 'id_inmueble', 'geometry'].includes(k) && typeof x !== 'object').map(([k, x]) => `${k}: ${x}`).join(', ') || null;
};
const vulnerablesTexto = (v) => (v && typeof v === 'object'
  ? [v.menores_5 && `${fmt(v.menores_5)} menores de 5 años`, v.adultos_mayores && `${fmt(v.adultos_mayores)} adultos mayores`, (v.discapacidad ?? v.personas_discapacidad) && `${fmt(v.discapacidad ?? v.personas_discapacidad)} personas con discapacidad`].filter(Boolean).join(', ') || 'ninguna'
  : fmt(v));

/**
 * Propagación (efecto cascada) de una zona: dónde empieza, hasta dónde llega y qué medida corta la cadena.
 * Solo usa agregados (nunca ids ni coordenadas de viviendas), así que el mismo texto sirve para ambos roles.
 */
export function tareaPropagacion(datos, z, p, agg) {
  const corta = p.corta_la_cadena || {};
  const saltos = agg.expuestas_por_salto.length;
  const ctx = [
    `Zona ${z.id_zona} "${z.nombre_zona}", amenaza por ${amenazaTexto(p.tipo_amenaza || z.tipo_amenaza)}.`,
    legible(p.origen) ? `Dónde empieza: ${legible(p.origen)}.` : '',
    `Viviendas expuestas: ${fmt(p.viviendas_expuestas)}; personas expuestas: ${fmt(p.personas_expuestas)}; población vulnerable expuesta: ${vulnerablesTexto(p.vulnerables_expuestos)}.`,
    saltos ? `Avance por saltos: ${agg.expuestas_por_salto.map((s) => `salto ${s.salto}: ${fmt(s.viviendas)} viviendas`).join('; ')}. Distancia máxima alcanzada: ${fmt(agg.distancia_max_m)} m.` : '',
    p.fuera_de_la_zona !== undefined && p.fuera_de_la_zona !== null ? `Fuera de la zona delimitada: ${legible(p.fuera_de_la_zona)}${typeof p.fuera_de_la_zona === 'number' ? ' viviendas' : ''}.` : '',
    legible(p.historico) ? `Antecedentes: ${legible(p.historico)}.` : '',
    corta.medida || corta.descripcion ? `Medida que corta la cadena: ${[corta.medida, corta.descripcion].filter(Boolean).join(': ')}${corta.fuente ? ` (fuente: ${corta.fuente})` : ''}.` : '',
  ].filter(Boolean).join('\n');
  return {
    tipo: 'chat-propagacion', id: z.id_zona,
    fuentes: [{ n: 1, fuente: `Propagación de la amenaza, zona ${z.id_zona}` }, ...(corta.fuente ? [{ n: 2, fuente: String(corta.fuente) }] : [])],
    sistema: `Eres el asistente de "Territorio Previene" (gestión del riesgo de desastres). En español y en 3 o 4 frases, explicas el efecto cascada de una amenaza en una zona.
Usa SOLO las cifras del CONTEXTO, tal como aparecen. Di dónde empieza, hasta dónde llega (viviendas, personas y distancia) y qué medida corta la cadena antes de que ocurra. No nombres viviendas ni direcciones. Sin títulos ni viñetas.`,
    usuario: `CONTEXTO:\n${ctx}\n\nExplica la propagación en esta zona.`,
    predict: 220,
    plantilla: () => `En ${z.nombre_zona} (${z.id_zona}) ${legible(p.origen) ? `la cadena empieza en ${legible(p.origen)} y ` : ''}llega a ${fmt(p.viviendas_expuestas)} viviendas y ${fmt(p.personas_expuestas)} personas` +
      `${saltos ? ` en ${saltos} ${saltos === 1 ? 'salto' : 'saltos'}, hasta ${fmt(agg.distancia_max_m)} m` : ''}. ` +
      (corta.medida || corta.descripcion ? `La medida que corta la cadena antes de que ocurra es ${[corta.medida, corta.descripcion].filter(Boolean).join(': ')}${corta.fuente ? ` (${corta.fuente})` : ''}.` : ''),
  };
}
