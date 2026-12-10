// Corpus de documentos para la búsqueda semántica (RAG) con embeddings QVAC.
// Cada documento: { id, texto, fuente, tipo, publico } (los de la base de conocimiento traen además url y kb_id). `publico: false` nunca entra al contexto del rol público.
import { agregar, eventosPorZona } from '../api/privacidad.js';
import { horaPico } from '../api/alertas.js';
import { fragmentosKb } from '../kb/index.js';
import { documentosAbiertos } from '../datos_abiertos/barranquilla.js';
import { resumenGuardado, explicarDatosAbiertos } from '../datos_abiertos/index.js';

const MAX = 700; // tamaño máximo de un documento (límite de entrada de GTE-Large)

export const fmt = (n) => (n === null || n === undefined || Number.isNaN(Number(n)) ? 's.d.' : Math.round(Number(n)).toLocaleString('es-CO'));
export const cop = (n) => (!Number(n) ? 'sin estimar' : `$${fmt(n)} COP`);
const NOMBRE_NIVEL = { critico: 'crítico', alto: 'alto', medio: 'medio', bajo: 'bajo' };
const AMENAZA = { inundacion: 'inundación', deslizamiento: 'deslizamiento', incendio_forestal: 'incendio de cobertura vegetal' };
export const amenazaTexto = (t) => AMENAZA[t] || t;
export const nivelTexto = (n) => NOMBRE_NIVEL[n] || n;
const porNivel = (o) => ['critico', 'alto', 'medio', 'bajo'].map((n) => `${nivelTexto(n)} ${fmt(o?.[n]?.inmuebles ?? o?.[n])}`).join(', ');

export async function construirCorpus(datos) {
  const docs = [];
  const add = (id, texto, fuente, tipo, publico = true) => {
    texto = texto.replace(/\s+/g, ' ').trim();
    // Si es más largo que el límite de embeddings, se parte en trozos con algo de solape.
    if (texto.length <= MAX) return docs.push({ id, texto, fuente, tipo, publico });
    const cab = texto.slice(0, texto.indexOf('.') + 1).slice(0, 120);
    for (let i = 0, n = 0; i < texto.length; i += MAX - 150, n++)
      docs.push({ id: `${id}#${n}`, texto: (i ? cab + ' … ' : '') + texto.slice(i, i + MAX - (i ? cab.length + 3 : 0)), fuente, tipo, publico });
  };

  const { indicadores: ind, modelo, plan } = datos;
  const eventos = new Map(eventosPorZona(datos.eventos).map((e) => [e.id_zona, e]));
  const aggZona = new Map(agregar(datos, 'zona').map((a) => [a.clave, a]));

  // 1. Indicadores generales
  add('indicadores',
    `Indicadores generales de riesgo. Inmuebles por nivel de riesgo actual: ${porNivel(ind.por_nivel)}. ` +
    `Personas en riesgo crítico: ${fmt(ind.por_nivel.critico?.personas)}; en riesgo alto: ${fmt(ind.por_nivel.alto?.personas)}. ` +
    `Población vulnerable en inmuebles críticos: ${fmt(ind.criticos_vulnerables.menores_5)} menores de 5 años, ${fmt(ind.criticos_vulnerables.adultos_mayores)} adultos mayores y ${fmt(ind.criticos_vulnerables.discapacidad)} personas con discapacidad. ` +
    `Meta del plan: pasar de ${fmt(ind.meta.criticos_antes)} a ${fmt(ind.meta.criticos_despues)} inmuebles críticos; ${fmt(ind.meta.personas_que_bajan)} personas bajan de nivel. ` +
    `Después de aplicar las medidas: ${porNivel(ind.por_nivel_post)}.`,
    'Indicadores del modelo de riesgo', 'indicadores');
  if (ind.calidad_datos?.length)
    add('calidad', `Calidad de los datos: reglas de limpieza aplicadas al sample. ${ind.calidad_datos.map((c) => `${c.regla}: ${fmt(c.filas)} filas`).join('; ')}.`, 'Limpieza de datos', 'indicadores');

  // 2. Modelo
  add('modelo',
    `Modelo de riesgo explicable, versión ${modelo.version}. Riesgo = Amenaza × (w1·Vulnerabilidad física + w2·Vulnerabilidad social) × Exposición, en puntaje de 0 a 100. ` +
    `Pesos: ${Object.entries(modelo.pesos || {}).map(([k, v]) => `${k} ${v}`).join(', ') || 'ver descripción'}. ` +
    `Rangos de nivel: ${Object.entries(modelo.rangos || {}).map(([k, [a, b]]) => `${nivelTexto(k)} de ${a} a ${b}`).join('; ')}. ${modelo.descripcion || ''}`,
    'Modelo de riesgo (docs/modelo.md)', 'modelo');

  // 3. Fichas de zona (plan + agregados + eventos)
  for (const z of plan) {
    const a = aggZona.get(z.id_zona);
    const e = eventos.get(z.id_zona);
    add(`zona:${z.id_zona}`,
      `Zona ${z.id_zona} "${z.nombre_zona}", amenaza por ${amenazaTexto(z.tipo_amenaza)}, ${z.localidad}. Barrios: ${z.barrios.join(', ')}. ` +
      `Prioridad ${z.orden} de ${plan.length} en el plan. Medida principal: ${z.medida_principal}. ` +
      `${fmt(z.inmuebles)} inmuebles y ${fmt(z.personas)} personas; ${fmt(z.criticos)} inmuebles críticos hoy y ${fmt(z.criticos_post)} después del plan. ` +
      (a ? `Por nivel: ${porNivel(a.por_nivel)}. ` : '') +
      `Personas vulnerables en inmuebles críticos: ${fmt(z.personas_vulnerables_criticas.menores_5)} menores de 5, ${fmt(z.personas_vulnerables_criticas.adultos_mayores)} adultos mayores, ${fmt(z.personas_vulnerables_criticas.discapacidad)} con discapacidad. ` +
      `Medidas: ${z.medidas.map((m) => `${m.medida} ${fmt(m.inmuebles)} inmuebles (${cop(m.costo_cop)})`).join('; ') || 'sin desglose'}. Costo total ${cop(z.costo_total_cop)}. ` +
      `Umbral de lluvia para alerta: ${z.umbral_lluvia_mm_h ?? 'no aplica'}${z.umbral_lluvia_mm_h ? ' mm/h' : ''}. ` +
      (e ? `Historial 2015-2026: ${e.eventos} emergencias (${Object.entries(e.tipos).map(([t, n]) => `${t} ${n}`).join(', ')}), ${fmt(e.personas_afectadas)} personas afectadas, ${fmt(e.viviendas_destruidas)} viviendas destruidas. ` : '') +
      `Regla: ${z.regla}`,
      `Plan por zona ${z.id_zona}`, 'zona');
  }

  // 4. Barrios (agregados)
  for (const b of agregar(datos, 'barrio')) {
    add(`barrio:${b.clave}`,
      `Barrio ${b.clave} (${b.localidad}): ${fmt(b.inmuebles)} inmuebles y ${fmt(b.personas)} personas en zona de amenaza. Por nivel de riesgo: ${porNivel(b.por_nivel)}. ` +
      `Puntaje promedio ${b.puntaje_promedio}/100. Personas en inmuebles críticos: ${b.personas_por_nivel.critico === null ? 'dato reservado (menos de 5 viviendas)' : fmt(b.personas_por_nivel.critico)}.`,
      `Agregado por barrio ${b.clave}`, 'barrio');
  }

  // 5. Eventos históricos agregados por tipo y año
  const porTipo = {};
  for (const e of datos.eventos) {
    const k = e.tipo_evento;
    porTipo[k] ||= { n: 0, personas: 0, destruidas: 0, anios: {} };
    porTipo[k].n++; porTipo[k].personas += Number(e.personas_afectadas) || 0; porTipo[k].destruidas += Number(e.viviendas_destruidas) || 0;
    const anio = String(e.fecha).slice(0, 4); porTipo[k].anios[anio] = (porTipo[k].anios[anio] || 0) + 1;
  }
  for (const [t, v] of Object.entries(porTipo))
    add(`eventos:${t}`, `Emergencias históricas de tipo "${t}" 2015-2026: ${v.n} eventos, ${fmt(v.personas)} personas afectadas, ${fmt(v.destruidas)} viviendas destruidas. Por año: ${Object.entries(v.anios).sort().map(([a, n]) => `${a}: ${n}`).join(', ')}.`, 'Eventos históricos (agregado)', 'eventos');

  // 6. Lluvia y costos
  const pico = horaPico(datos);
  const maxEst = {};
  for (const r of datos.lluvia) { const v = Number(r.lluvia_mm); if (!maxEst[r.id_estacion] || v > maxEst[r.id_estacion].v) maxEst[r.id_estacion] = { v, h: r.fecha_hora }; }
  add('lluvia', `Lluvia horaria de septiembre de 2026. Máximo por estación: ${datos.estaciones.map((e) => `${e.nombre} (${e.id_estacion}, cubre ${e.zonas_cubiertas}) ${maxEst[e.id_estacion]?.v ?? 's.d.'} mm/h el ${maxEst[e.id_estacion]?.h ?? 's.d.'}`).join('; ')}. Hora más lluviosa del mes: ${pico?.fecha_hora} con ${pico?.v} mm/h. La alerta se activa cuando la lluvia supera el umbral de la zona.`, 'Estaciones de lluvia (sep. 2026)', 'lluvia');
  add('costos', `Costos de referencia de intervenciones: ${datos.costos.map((c) => `${c.intervencion} ${cop(c.costo_referencia_cop)} por ${c.unidad}`).join('; ')}.`, 'Costos de referencia', 'costos');

  // 7. Base de conocimiento editable (data/kb): normas, guías, planes y protocolos ya troceados.
  //    Incluye la Ley 1523 de 2012 por artículo. Solo entran los documentos activos; los internos van con publico: false.
  try { docs.push(...await fragmentosKb(datos)); } catch (e) { console.warn('[corpus] sin base de conocimiento:', e.message); }

  // 7b. Datos abiertos reales de Barranquilla (públicos): planes comunitarios, entorno de cada zona y arroyos.
  try { for (const d of documentosAbiertos(datos)) add(d.id, d.texto, d.fuente, d.tipo); } catch (e) { console.warn('[corpus] sin datos abiertos de Barranquilla:', e.message); }
  // 7c. Agregados del municipio en datos.gov.co, de la copia guardada (sin red). Son de Prevención, como su panel.
  try {
    const r = await resumenGuardado(datos);
    if (r) add('abiertos:municipio', explicarDatosAbiertos(r), 'datos.gov.co: agregados del municipio (Sisbén, DANE, MEN, UNGRD, IDEAM)', 'datos_abiertos', false);
  } catch (e) { console.warn('[corpus] sin agregados de datos.gov.co:', e.message); }

  // 8. Solo funcionarios: inmuebles críticos (sin hogares ni teléfonos)
  for (const x of datos.inmuebles.filter((i) => i.nivel === 'critico').slice(0, 150)) {
    add(`inmueble:${x.id_inmueble}`,
      `Inmueble ${x.id_inmueble}, barrio ${x.barrio}, zona ${x.id_zona}, amenaza ${amenazaTexto(x.tipo_amenaza)} ${x.nivel_amenaza}. Puntaje ${x.puntaje}/100, nivel ${nivelTexto(x.nivel)}, posición ${x.posicion}. ` +
      `${x.num_personas} personas (${x.menores_5} menores de 5, ${x.adultos_mayores} adultos mayores, ${x.personas_discapacidad} con discapacidad). Material ${x.material_predominante ?? 'sin dato'}, estado ${x.estado_estructural ?? 'sin dato'}. ` +
      `Medida: ${x.medida}; puntaje después ${x.puntaje_post}. Factores: ${x.contribuciones.slice(0, 3).map((c) => `${c.etiqueta} (+${c.aporte})`).join(', ')}.`,
      `Inmueble ${x.id_inmueble} (uso interno)`, 'inmueble', false);
  }
  return docs;
}
