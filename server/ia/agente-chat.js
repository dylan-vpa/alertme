// Herramientas en el chat (server/ia/herramientas.js) con los dos motores de QVAC:
//  - QVAC Fabric del evento (si es el proveedor elegido y está listo): tools nativas con tool_choice auto.
//    La pregunta solo sale si no trae datos de un inmueble u hogar (la misma regla que aptaFabric).
//  - Modelo local (Qwen3 en CPU): decidirLocal con una línea JSON validada con el mismo esquema.
// Sin ninguno de los dos (o si tardan más de AGENTE_CHAT_MS) no se usa herramienta y el chat sigue como siempre.
// Nunca se inventa una llamada: todo pasa por validar() y ejecutar() con el rol de la petición.
import * as qvac from './qvac.js';
import { aptaFabric, decidirFabric, estadoFabric } from './fabric.js';
import { decidirLocal, ejecutar, interpretarFabric, paraFabric } from './herramientas.js';
import { buscarBarrioPot } from '../datos_abiertos/barranquilla.js';
import { leerMonto } from '../datos/escenarios.js';
import { textoPlanVisitas, textoPresupuesto, textoProyeccion } from './textos-escenarios.js';

const LIMITE_MS = () => Number(process.env.AGENTE_CHAT_MS) || 15_000;

// Solo se consulta al modelo cuando la pregunta suena a una acción o a un dato puntual: así una pregunta
// general (normas, guías) no paga la latencia de la decisión.
const RE_ACCION = /\b(abr[aei]\w*|muestr\w*|ens[eé][nñ]\w*|ll[eé]v\w*|prepar\w*|redact\w*|avis\w*|borrador|panel|tablero|ventana|plan de|clima|pron[oó]stico|llover\w*|pdf|descarg\w*|imprim\w*|direcci[oó]n|calle|carrera|barrio|ubic\w*|enfoc\w*|centr[ae]\w*|mapa|ficha|detalle|campa[nñ]\w*|ciudadan\w*|predio|presupuest\w*|millones|plata|recursos|proyecc\w*|escenario\w*|ruta\w*|jornada\w*|Z[A-Z]-\d{2}|INM-\d{3,5})\b/i;
export const pideHerramienta = (texto) => RE_ACCION.test(String(texto || ''));

const NOMBRE_PANEL = { chat: 'Asistente', mapa: 'Mapa', plan: 'Plan por zona', indicadores: 'Indicadores', finanzas: 'Finanzas', lluvia: 'Alerta por lluvia', calidad: 'Calidad de datos', prioridad: 'Lista priorizada', config: 'Configuración',
  'plan-territorial': 'Plan territorial de prevención', ciclo: 'Ciclo de alertas', campanas: 'Campañas y alertas', ciudadania: 'Ciudadanía', 'agente-ciudadano': 'Agente ciudadano', predio: 'Predio por dirección', escenarios: 'Escenarios del plan', casos: 'Casos por muestra' };

const SISTEMA_FABRIC = 'Eres el agente de AlertMe para la Alcaldía Distrital de Barranquilla (gestión del riesgo, presupuesto limitado: prevención costo-efectiva). Si la pregunta necesita una herramienta, llama UNA. Usa solo códigos de zona que aparezcan en la pregunta. ' +
  'Si piden abrir, mostrar o llevar a un panel, ventana o tablero, usa abrir_panel. Si piden el PDF o descargar un plan, usa descargar_plan_pdf. Si nombran un lugar, usa consultar_direccion; si nombran un barrio, consultar_barrio. ' +
  'Si piden ver una zona o un tipo de amenaza en el mapa, usa mostrar_en_mapa. Si hablan de presupuesto, plata o cuánto alcanza, usa simular_presupuesto; si preguntan qué pasa si se aplica el plan, usa proyectar_plan. ' +
  'Si ninguna sirve, responde sin herramienta.';

/**
 * Decide qué herramienta usar. Devuelve { motor, llamada | null, ms, error? }.
 * `generarLocal` y `fabric` se pueden inyectar en pruebas.
 */
export async function decidir(texto, rol, { signal, generarLocal, fabric = decidirFabric, estado = estadoFabric, local = () => qvac.estado.llm === 'listo' && qvac.estado.llm_id !== 'fabric' } = {}) {
  const t0 = Date.now();
  const tope = AbortSignal.timeout(LIMITE_MS());
  const sig = signal ? AbortSignal.any([signal, tope]) : tope;
  const conTope = (p) => Promise.race([p, new Promise((_, mal) => sig.addEventListener('abort', () => mal(new Error(`la decisión tardó más de ${LIMITE_MS() / 1000} s`)), { once: true }))]);
  try {
    if (estado().listo && aptaFabric({ tipo: 'preguntar', sistema: '', usuario: texto })) {
      const h = paraFabric(rol);
      if (!h.tools) return { motor: 'fabric', llamada: null, ms: Date.now() - t0 };
      try {
        const r = await conTope(fabric({ history: [{ role: 'system', content: SISTEMA_FABRIC }, { role: 'user', content: texto }], herramientas: h, signal: sig }));
        const [primera] = interpretarFabric(r.tool_calls, rol);
        if (primera && !primera.ok) return { motor: 'fabric', llamada: null, ms: Date.now() - t0, error: primera.error };
        return { motor: 'fabric', llamada: primera?.llamada ?? null, ms: Date.now() - t0, modelo: r.modelo };
      } catch (e) {
        // Fabric falló: decide el modelo local si está cargado (y si queda tiempo); si no, sin herramienta.
        if (sig.aborted || (!local() && !generarLocal)) throw e;
        console.warn(`[ia] Fabric no decidió (${e.message}); decide el modelo local`);
      }
    }
    if (!local() && !generarLocal) return { motor: null, llamada: null, ms: 0 };
    const generar = generarLocal ?? (({ sistema, usuario, predict }) => qvac.generar({ sistema, usuario, predict, remoto: false, signal: sig }));
    const r = await conTope(decidirLocal(texto, rol, generar));
    return { motor: 'local', llamada: r.ok ? r.llamada : null, ms: Date.now() - t0, ...(r.ok ? {} : { error: r.error }) };
  } catch (e) {
    return { motor: null, llamada: null, ms: Date.now() - t0, error: e.message };
  }
}

const PANEL_DE = [[/configuracion/, 'config'], [/lista|priorizad/, 'prioridad'], [/financ|finanzas/, 'finanzas'], [/indicadores|meta/, 'indicadores'], [/ciclo/, 'ciclo'], [/lluvia|alertas/, 'lluvia'],
  [/calidad/, 'calidad'], [/campan/, 'campanas'], [/agente ciudadano/, 'agente-ciudadano'], [/ciudadan/, 'ciudadania'], [/predio/, 'predio'],
  [/\bcasos?\b.*\bmuestras?\b|\bmuestras? nuevas?\b|subir (una )?muestra|comparar (los )?casos/, 'casos'], [/escenario|simulador/, 'escenarios'], [/territorial|prevencion/, 'plan-territorial'], [/plan/, 'plan'], [/mapa/, 'mapa']];
const RE_DIRECCION = /\b(?:avenida calle|avenida carrera|calle|cll?|carrera|cra|kr|diagonal|dg|transversal|tv|avenida|av)\.?\s*\d{1,3}\s*[a-z]?(?:\s*bis)?\s*(?:#|n[o°º]\.?|-|\s)\s*\d{1,3}[a-z]?(?:\s*-\s*\d{1,3})?/i;
const AMENAZA_DE = [[/inundac/, 'inundacion'], [/desliz|ladera|remocion/, 'deslizamiento'], [/incendio|forestal|cobertura/, 'incendio_forestal']];
const sinTildes = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/**
 * Respaldo sin modelo (IA apagada o sin respuesta) para una acción explícita: abre el panel nombrado o prepara
 * el borrador con la zona escrita. No adivina: sin panel o sin zona y canal claros, no hay herramienta.
 */
export function decidirPorReglas(texto, rol = null) {
  const q = sinTildes(texto);
  const zona = String(texto).toUpperCase().match(/\bZ[A-Z]-\d{2}\b/)?.[0];
  const inm = String(texto).toUpperCase().match(/\bINM-\d{3,5}\b/)?.[0];
  // PDF del plan: «descarga el PDF del plan de ZI-01», «imprime el plan de gestión».
  if ((/\b(pdf|descarg\w*|imprim\w*)\b/.test(q) || /\b(genera\w*|arma\w*|dame|manda\w*)\b.*\bdocumento\b/.test(q)) && /\bplan\b|prevencion|gestion/.test(q)) return { herramienta: 'descargar_plan_pdf', argumentos: zona ? { id_zona: zona } : {} };
  // Ficha de un inmueble: «abre la ficha de INM-00291».
  if (inm && /\b(abr\w*|ficha|detalle|muestr\w*)\b/.test(q)) return { herramienta: 'abrir_inmueble', argumentos: { id_inmueble: inm } };
  // Dirección con nomenclatura: «¿cómo está la Calle 72 # 46-30?».
  const dir = String(texto).match(RE_DIRECCION)?.[0];
  if (dir && !/\bpredio\b/.test(q)) return { herramienta: 'consultar_direccion', argumentos: { texto: dir.trim() } };
  // Presupuesto: «¿qué alcanzo a hacer con 5.000 millones?», «presupuesto de 12 mil millones, prioriza vulnerables».
  // «alcanzamos 12 visitas diarias» habla de visitas, no de dinero.
  const deVisitas = /\bvisitas?\b|\bcasas\b/.test(q) && !/presupuest|millones|\bplata\b|\$/.test(q);
  const monto = !deVisitas && /presupuest|millones|\bplata\b|recursos|\balcanz|invier|\$\s?\d/.test(q) ? leerMonto(texto) : null;
  const pideProyeccion = /que pasa(ria)? (si|con)|si se (aplica|ejecuta|hace)|si (aplic|ejecut|hacemos|invier)|proyecc|escenario|antes y despues|que cambia|impacto del plan|baja(ria)? el riesgo|reduce el riesgo|dejan? de estar en riesgo|salen? del riesgo/.test(q);
  // Monto para una meta: «¿cuánta plata necesito para bajar los críticos a la mitad?», «presupuesto para lograr el 80 %».
  const pideMonto = /(cuant[oa]s?|que) (plata|dinero|presupuesto|recursos|plata)?\s*(necesito|necesitamos|se necesita|hace falta|requiere|requerimos)|presupuesto para (lograr|bajar|reducir|cumplir)/.test(q);
  if (pideMonto && !monto) {
    const meta = /mitad/.test(q) ? 50 : /tercera parte|un tercio/.test(q) ? 33 : /cuarta parte/.test(q) ? 25 : Number(q.match(/(\d{1,3})\s*(%|por ?ciento)/)?.[1]) || (/todo|completo|toda la meta/.test(q) ? 100 : 50);
    return { herramienta: 'simular_presupuesto', argumentos: { meta: String(Math.min(100, meta)) } };
  }
  // Costo del plan: «¿cuánto cuesta el plan completo?», «¿cuánto vale ejecutar todo el plan en ZI-01?».
  if (/cuanto (cuesta|vale|sale)|costo (total )?del plan|presupuesto (total )?del plan/.test(q) && /\bplan\b/.test(q)) {
    return { herramienta: 'proyectar_plan', argumentos: zona ? { id_zona: zona } : {} };
  }
  if (monto && !pideProyeccion) {
    const criterio = /eficien|rinde|costo.?benefic|por peso/.test(q) ? 'eficiencia' : /vulnerab|nin[oa]s|menores|adultos mayores|discapac/.test(q) ? 'vulnerables' : 'orden';
    return { herramienta: 'simular_presupuesto', argumentos: { monto: String(monto), criterio } };
  }
  // Proyección: «¿qué pasa si se aplica el plan en ZI-01?», «escenario con 10 mil millones».
  if (pideProyeccion && (/plan|prevenci|medid|presupuest|millones|zona|territorio/.test(q) || zona)) {
    return { herramienta: 'proyectar_plan', argumentos: { ...(zona ? { id_zona: zona } : {}), ...(monto ? { monto: String(monto) } : {}) } };
  }
  // Plan de visitas de Campo: «arma mi ruta de la semana con 10 visitas por día», «plan de visitas en ZD-01».
  const deCampo = rol === 'campo' && /\b(mi plan|recorrido|esta semana|manana|la semana|visitas diarias|por donde empiezo|que visito)\b/.test(q);
  if ((deCampo || /\bruta\b|\bjornada|\brecorrido|plan de visitas|visitas (al|por) dia|visitas diarias|capacidad|cuantas visitas|organiza(r)? (las|mis) visitas|mi semana/.test(q)) && !/evacuac/.test(q)) {
    const porDia = q.match(/(\d{1,2})\s*(visitas|casas|viviendas)?\s*(al|por|cada)\s*dia/)?.[1] ?? q.match(/(\d{1,2})\s*(visitas|casas|viviendas)\s*diarias/)?.[1];
    const dias = q.match(/(\d{1,2})\s*dias/)?.[1] ?? (/semana/.test(q) ? '5' : null);
    return { herramienta: 'plan_visitas', argumentos: { ...(zona ? { id_zona: zona } : {}), ...(porDia ? { visitas_dia: porDia } : {}), ...(dias ? { dias } : {}) } };
  }
  // Barrio del POT nombrado con la palabra «barrio».
  if (/\bbarrio\b/.test(q)) { const b = buscarBarrioPot(texto); if (b) return { herramienta: 'consultar_barrio', argumentos: { nombre: b } }; }
  // «Háblame de Rebolo», «información de La Luz»: un barrio del POT sin la palabra «barrio» (el chat decide si es zona).
  if (/\b(hablame|cuentame|informacion|info|datos) (de|del|sobre)\b/.test(q) && !zona && !inm) { const b = buscarBarrioPot(texto); if (b && b.length >= 4) return { herramienta: 'consultar_barrio', argumentos: { nombre: b } }; }
  // Mapa: «muéstrame en el mapa las zonas de deslizamiento», «centra el mapa en ZI-03».
  if (/\bmapa\b/.test(q) && /\b(muestr\w*|mostr\w*|centr\w*|enfoc\w*|llev\w*|ver)\b/.test(q) && (zona || AMENAZA_DE.some(([re]) => re.test(q)))) {
    return { herramienta: 'mostrar_en_mapa', argumentos: zona ? { id_zona: zona } : { amenaza: AMENAZA_DE.find(([re]) => re.test(q))[1] } };
  }
  if (/\b(prepar\w*|redact\w*)\b/.test(q) && /\b(aviso|borrador)\b/.test(q)) {
    const canal = /whats/.test(q) ? 'whatsapp' : /\bsms\b|mensaje de texto/.test(q) ? 'sms' : /llamada|\bvoz\b/.test(q) ? 'voz' : null;
    return zona && canal ? { herramienta: 'preparar_aviso', argumentos: { id_zona: zona, canal } } : null;
  }
  const panel = PANEL_DE.find(([re]) => re.test(q))?.[1];
  return panel ? { herramienta: 'abrir_panel', argumentos: { panel, ...(zona ? { id_zona: zona } : {}), ...(panel === 'predio' && dir ? { direccion: dir.trim() } : {}) } } : null;
}

/** Decide y ejecuta. Devuelve null si no hay herramienta; si la hay, { decision, ejecucion }. `reglas`: acción explícita. */
export async function usarHerramienta(texto, ctx, op = {}) {
  if (!op.reglas && !pideHerramienta(texto)) return null;
  let decision = await decidir(texto, ctx.rol, op);
  // Acción explícita sin llamada válida (sin modelo, o el modelo no dio un JSON válido): reglas fijas.
  if (!decision.llamada && op.reglas) {
    const llamada = decidirPorReglas(texto, ctx.rol);
    if (llamada) decision = { motor: 'reglas', llamada, ms: decision.ms, ...(decision.motor ? { intento: decision.motor } : {}) };
  }
  if (decision.error) console.warn(`[agente-chat] sin herramienta (${decision.motor ?? 'sin motor'}): ${decision.error}`);
  if (!decision.llamada) return null;
  const ejecucion = await ejecutar(decision.llamada, ctx, { motor: decision.motor === 'fabric' ? 'fabric' : 'local' }); // reglas = local: nada sale del equipo
  console.log(`[agente-chat] ${ctx.rol} ${decision.motor} → ${decision.llamada.herramienta} ${JSON.stringify(decision.llamada.argumentos)} en ${decision.ms} ms`);
  return { decision, ejecucion };
}

const AMENAZA_TXT = { inundacion: 'inundación', deslizamiento: 'deslizamiento', incendio_forestal: 'incendio forestal' };
const amenazaTexto = (t) => AMENAZA_TXT[t] ?? t;
const metros = (m) => (m >= 1000 ? `${String(Math.round(m / 100) / 10).replace('.', ',')} km` : `${Math.round(m / 10) * 10} m`);

/** Texto de una dirección consultada: exposición, zona, entorno real y qué hacer. Sin datos de viviendas. */
export function textoDireccion(r) {
  if (!r.ubicada) return `${r.mensaje}${r.opciones?.length ? ` Opciones: ${r.opciones.join(', ')}.` : ''}`;
  const e = r.entorno;
  const partes = [`**${r.titulo}** (${r.punto?.etiqueta ?? r.direccion ?? 'el punto'}). ${r.explicacion}`];
  if (e?.barrio) partes.push(`Queda en el barrio ${e.barrio.nombre}${e.barrio.localidad ? ` (localidad ${e.barrio.localidad})` : ''}${e.sector ? `, ${e.sector}` : ''}.`);
  if (e?.arroyos?.length) partes.push(`Arroyo más cercano: ${e.arroyos[0].nombre} (${e.arroyos[0].estado}), ${e.arroyos[0].distancia_m ? `a ${metros(e.arroyos[0].distancia_m)}` : 'pasa por el punto'}.`);
  if (e?.plan_comunitario?.punto_encuentro) partes.push(`El plan comunitario del barrio${e.plan_comunitario.fecha ? ` (${e.plan_comunitario.fecha})` : ''} fija como punto de encuentro ${e.plan_comunitario.punto_encuentro}${e.plan_comunitario.ruta ? `; ruta de evacuación: ${e.plan_comunitario.ruta}` : ''}.`);
  if (r.en_alerta) partes.push('**Hay alerta por lluvia en esa zona.**');
  partes.push('Ubicación aproximada (la cuadra). No guardamos la dirección. Emergencias: 123.');
  return partes.join(' ');
}

/** Texto de un barrio: POT real y, si está en la muestra, su riesgo agregado y sus zonas. */
export function textoBarrioChat(r) {
  if (!r.encontrado) return `${r.motivo}.`;
  const partes = [];
  if (r.muestra) {
    const n = r.muestra.por_nivel;
    partes.push(`En **${r.nombre}** hay ${r.muestra.viviendas} viviendas en zona de amenaza: ${n.critico ?? 0} en riesgo crítico, ${n.alto ?? 0} alto, ${n.medio ?? 0} medio y ${n.bajo ?? 0} bajo (puntaje promedio ${String(r.muestra.puntaje_promedio).replace('.', ',')}).`);
  } else partes.push(`**${r.nombre}** no tiene viviendas en las zonas de amenaza de la muestra.`);
  if (r.zonas.length) partes.push(`Zonas de amenaza que lo tocan: ${r.zonas.map((z) => `${z.nombre_zona} (${z.id_zona}, prioridad ${z.orden}, medida ${z.medida_principal})`).join('; ')}.`);
  if (r.texto_pot) partes.push(`\n\n**Datos abiertos del barrio:** ${r.texto_pot.replace(/\n/g, ' ')}`);
  return partes.join(' ');
}

/** Texto para el usuario con el resultado de una herramienta (sin pasar otra vez por el modelo). */
export function textoHerramienta(e) {
  if (!e.ok) return null;
  const r = e.resultado;
  switch (e.herramienta) {
    case 'abrir_panel':
      return r.abierto ? `Listo: abrí el panel «${NOMBRE_PANEL[r.accion.panel] ?? r.accion.panel}»${r.accion.id_zona ? ` en la zona ${r.accion.id_zona}` : ''}${r.accion.direccion ? ` con la búsqueda «${r.accion.direccion}»` : ''}.` : `No pude abrir ese panel: ${r.motivo}.`;
    case 'mostrar_en_mapa':
      if (!r.mostrado) return `${r.motivo}.`;
      return r.nombre ? `Listo: el mapa está en ${r.nombre}.` : `Listo: el mapa muestra ${r.zonas} ${r.zonas === 1 ? 'zona' : 'zonas'}${r.amenaza === 'todas' ? '' : ` de ${amenazaTexto(r.amenaza)}`}.`;
    case 'descargar_plan_pdf':
      return r.listo ? `Estoy armando el PDF: «${r.titulo}». Se descarga solo; si no empieza, use el botón de la tarjeta. Lleva las cifras del modelo, el plan de acción por procesos de la Ley 1523, la proyección y el entorno real de cada zona.` : `No pude armar el PDF: ${r.motivo}.`;
    case 'abrir_inmueble':
      return r.abierto ? `Listo: abrí la ficha de ${r.id_inmueble} (${r.barrio}) y el mapa está en el inmueble.` : `${r.motivo}.`;
    case 'consultar_direccion':
      return textoDireccion(r);
    case 'consultar_barrio':
      return textoBarrioChat(r);
    case 'simular_presupuesto':
      return textoPresupuesto(r);
    case 'proyectar_plan':
      return textoProyeccion(r);
    case 'plan_visitas':
      return textoPlanVisitas(r);
    case 'consultar_plan_zona':
      if (!r.encontrado) return `${r.motivo}.`;
      return `${r.nombre} (${r.id_zona}, ${r.amenaza}) es la zona ${r.orden} de ${r.de} en el plan. Medida principal: ${r.medida_principal}. ` +
        `Críticos: ${r.criticos} hoy y ${r.criticos_post} después del plan; ${r.personas} personas en ${r.inmuebles} inmuebles. ` +
        `Costo: ${Number(r.costo_total_cop).toLocaleString('es-CO')} COP.${r.umbral_lluvia_mm_h != null ? ` Umbral de lluvia: ${r.umbral_lluvia_mm_h} mm/h.` : ''} Fuente: ${r.fuente}.`;
    case 'explicar_vivienda':
      if (!r.encontrado) return `${r.motivo}.`;
      return `${r.id_inmueble} (${r.barrio}, ${r.id_zona}) tiene puntaje ${r.puntaje} (${r.nivel}), posición ${r.posicion} de ${r.de}. ` +
        `Factores que más pesan: ${r.factores.map((f) => `${f.factor} (+${f.puntos})`).join(', ')}. Medida: ${r.medida}; después queda en ${r.puntaje_post} (${r.nivel_post}). Fuente: ${r.fuente}.`;
    case 'consultar_clima_zona':
      if (!r.disponible) return `Clima no disponible: ${r.motivo}`;
      return `Pronóstico de Open-Meteo para ${r.nombre_zona ?? r.id_zona}: máximo ${r.max_24h_mm_h ?? 'sin dato'} mm/h en 24 horas, probabilidad máxima ${r.probabilidad_max_pct ?? 'sin dato'} %` +
        `${r.umbral_lluvia_mm_h != null ? `, umbral de la zona ${r.umbral_lluvia_mm_h} mm/h` : ''}. ${r.texto ?? ''}`.trim();
    case 'preparar_aviso':
      if (!r.creado) return `${r.motivo}.`;
      return `Borrador de aviso por ${{ sms: 'SMS', whatsapp: 'WhatsApp', voz: 'llamada de voz' }[r.borrador.canal]} para ${r.borrador.zona} (no se envió):\n«${r.borrador.mensaje}»\n` +
        'Para enviarlo, una persona de Prevención debe aprobarlo en la bandeja de avisos del agente.';
    default:
      return null;
  }
}
