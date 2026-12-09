// Tareas de IA: arman el contexto (corto, solo con datos del modelo) y el prompt para Qwen3.
// Cada tarea devuelve { clave, fuentes, sistema, usuario, predict, plantilla } y no toca la red.
// `plantilla` es un texto determinista con los mismos datos, para cuando el LLM aún está cargando.
import { amenazaTexto, nivelTexto, fmt, cop } from './corpus.js';
import * as qvac from './qvac.js';
import { normalizarTexto, redactarPublico } from '../api/privacidad.js';
import { puedeVerDoc } from '../api/permisos.js';
import { activo as rerankActivo, config as rerankConfig, reordenar } from './rerank.js';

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
  const [cMax, vMax] = componenteMayor(x.componentes) || [];
  return {
    tipo: 'explicar', id: x.id_inmueble,
    fuentes: [{ n: 1, fuente: `Modelo de riesgo, inmueble ${x.id_inmueble}` }, { n: 2, fuente: `Modelo ${datos.modelo.version}` }],
    sistema: `Eres analista de gestión del riesgo de desastres. Explicas en español, en 4 a 6 líneas de texto corrido (sin títulos ni viñetas), por qué un inmueble tiene su puntaje de riesgo.
Usa SOLO las cifras del CONTEXTO, tal como aparecen. No inventes cifras, nombres ni causas.
Menciona: el puntaje y el nivel, los 2 o 3 factores que más aportan con sus puntos, el componente más alto, la medida recomendada y su efecto con la frase "con esa medida el puntaje pasa de X a Y" usando los dos valores del CONTEXTO. No digas "reduce en". No menciones pesos ni exponentes.${r1m ? `\nAl explicar la reubicación di que es «${R1M_TEXTO}», con esas palabras.` : ''}`,
    usuario: `CONTEXTO:\n${ctx}\n\nExplica el puntaje de este inmueble.`,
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
  const meta = z.criticos ? Math.round((100 * (z.criticos - z.criticos_post)) / z.criticos) : 0;
  return {
    tipo: 'plan-zona', id: z.id_zona,
    fuentes: [{ n: 1, fuente: `Plan por zona ${z.id_zona}` }, { n: 2, fuente: 'Costos de referencia' }],
    sistema: `Eres asesor técnico de la Oficina de Gestión del Riesgo. Redactas en español una justificación del plan de una zona en 5 a 7 líneas de texto corrido, para presentarla a un comité.
Usa SOLO las cifras del CONTEXTO. No inventes cifras ni obras.
Explica: por qué la zona va en ese orden, por qué esa medida principal, a cuántas personas protege (destaca la población vulnerable), cuánto cuesta y cuál es la meta de reducción de inmuebles críticos.`,
    usuario: `CONTEXTO:\n${ctx}\n\nRedacta la justificación del plan de esta zona.`,
    predict: 340,
    plantilla: () => `La zona ${z.nombre_zona} (${z.id_zona}) va en el puesto ${z.orden} de ${datos.plan.length}. ` +
      `Su medida principal es ${z.medida_principal}: cubre ${fmt(z.inmuebles)} inmuebles y ${fmt(z.personas)} personas. ` +
      `Hoy tiene ${fmt(z.criticos)} inmuebles críticos y, con el plan, quedarían ${fmt(z.criticos_post)}${z.criticos ? ` (reducción del ${meta}%)` : ''}. ` +
      `En los inmuebles críticos viven ${fmt(z.personas_vulnerables_criticas.menores_5)} menores de 5 años, ${fmt(z.personas_vulnerables_criticas.adultos_mayores)} adultos mayores y ${fmt(z.personas_vulnerables_criticas.discapacidad)} personas con discapacidad. ` +
      `Costo estimado: ${cop(z.costo_total_cop)}. Regla: ${z.regla}`,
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
  const ctx = [
    `Riesgo de la vivienda: ${SENCILLO[x.nivel]} (${x.puntaje} de 100). Peligro principal: ${amenazaTexto(x.tipo_amenaza)}.`,
    `Razones principales: ${razones.join('; ')}.`,
    hayVulnerables.length ? `En la vivienda hay ${hayVulnerables.join(', ')}: necesitan ayuda primero.` : '',
    `Lo que hará la Alcaldía: ${MEDIDA[x.medida] || x.medida}.`,
    zona?.umbral_lluvia_mm_h ? `En su zona se activa la alerta cuando llueve más de ${zona.umbral_lluvia_mm_h} milímetros en una hora.` : '',
    `Qué hacer ANTES: ${guia.antes}`,
    `Qué hacer DURANTE la emergencia: ${guia.durante}`,
    `Teléfono de emergencias: 123.`,
  ].filter(Boolean).join('\n');
  return {
    tipo: 'ficha-familia', id: x.id_inmueble,
    fuentes: [{ n: 1, fuente: 'Modelo de riesgo (nivel y factores de la vivienda)' }, { n: 2, fuente: `Guía de preparación por ${amenazaTexto(x.tipo_amenaza)}` }],
    sistema: `Escribes una ficha para una familia, en español muy sencillo, con frases cortas y trato de "usted". Sin palabras técnicas, sin códigos, sin nombres, sin teléfonos personales ni direcciones.
Usa SOLO el CONTEXTO. No inventes datos ni números.
Estructura exacta:
**Su vivienda** (2 líneas: nivel de riesgo y por qué, en palabras simples)
**Antes de la emergencia** (3 viñetas cortas)
**Durante la emergencia** (3 viñetas cortas)
**Recuerde** (1 línea con el 123 y lo que hará la Alcaldía)`,
    usuario: `CONTEXTO:\n${ctx}\n\nEscribe la ficha para esta familia.`,
    predict: 350,
    plantilla: () => `**Su vivienda**\nSu riesgo es ${SENCILLO[x.nivel]} por ${amenazaTexto(x.tipo_amenaza)}. ${razones.length ? `Pesa sobre todo: ${razones.join('; ').toLowerCase()}.` : ''}${hayVulnerables.length ? ` En su casa hay ${hayVulnerables.join(', ')}: ayúdelos primero.` : ''}\n\n` +
      `**Antes de la emergencia**\n${guia.antes.split('. ').slice(0, 3).map((s) => `- ${s.replace(/\.$/, '')}.`).join('\n')}\n\n` +
      `**Durante la emergencia**\n${guia.durante.split('. ').slice(0, 3).map((s) => `- ${s.replace(/\.$/, '')}.`).join('\n')}\n\n` +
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
  for (const z of datos.plan) if (q.includes(normalizarTexto(z.id_zona)) || q.includes(normalizarTexto(z.nombre_zona))) fijos.push(`zona:${z.id_zona}`);
  for (const b of new Set(datos.inmuebles.map((x) => x.barrio))) if (b && b.length > 3 && q.includes(normalizarTexto(b))) fijos.push(`barrio:${b}`);
  if (rol === 'funcionario') for (const m of pregunta.toUpperCase().matchAll(/INM-\d+/g)) fijos.push(`inmueble:${m[0]}`);
  const extra = qvac.docsDe((d) => filtro(d) && fijos.includes(d.id.split('#')[0]) && !contexto.some((c) => c.id === d.id));
  contexto = [...extra, ...contexto].slice(0, 5);

  const ctx = contexto.map((d, i) => `[${i + 1}] (${d.fuente}) ${rol === 'publico' ? redactarPublico(d.texto) : d.texto}`).join('\n\n');
  return {
    tipo: 'preguntar', id: `${rol}:${normalizarTexto(pregunta)}`,
    busqueda,
    fuentes: contexto.map((d, i) => ({ n: i + 1, fuente: d.fuente, id: d.id, tipo: d.tipo, extracto: rol === 'publico' ? redactarPublico(d.texto).slice(0, 200) : d.texto.slice(0, 200), ...(d.kb_id ? { kb_id: d.kb_id, url: d.url, entidad: d.entidad } : {}), ...(d.score !== undefined ? { score: d.score } : {}), ...(d.score_rerank !== undefined ? { score_rerank: d.score_rerank } : {}) })),
    sistema: `Eres "Territorio Previene", asistente de gestión del riesgo de desastres. Respondes en español, claro y breve (máximo 6 líneas).
Usa SOLO la información del CONTEXTO. Cada frase que use un dato termina con el número de su documento entre corchetes, por ejemplo: "En la zona hay 66 personas en riesgo crítico [1]." Si el dato no está en el CONTEXTO, responde: "Ese dato no está en la información disponible".
Si la pregunta es sobre normas, guías o protocolos, responde con lo que dice el documento del CONTEXTO y cítalo con su número; no agregues artículos que no estén en el CONTEXTO.
No inventes cifras, barrios, fechas ni artículos.${rol === 'publico' ? '\nHablas con ciudadanía: da solo cifras agregadas por zona o barrio; nunca datos de una vivienda o un hogar concreto.' : ''}`,
    usuario: `CONTEXTO:\n${ctx || '(sin documentos relevantes)'}\n\nPREGUNTA: ${pregunta}`,
    predict: 300,
    plantilla: () => contexto.length
      ? `La IA local todavía está cargando. Estos son los documentos más relacionados con su pregunta:\n${contexto.map((d, i) => `[${i + 1}] ${d.texto.slice(0, 220)}…`).join('\n')}`
      : 'La IA local todavía está cargando y no encontré documentos relacionados. Intente de nuevo en unos segundos.',
  };
}
