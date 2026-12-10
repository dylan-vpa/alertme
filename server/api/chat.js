// POST /api/chat: chat que maneja el mapa. Lo consume `useChat` (@ai-sdk/react) con DefaultChatTransport.
// Responde con el protocolo de stream de mensajes UI del AI SDK (SSE). Formato de las partes: docs/chat.md.
//
// La intención se decide con palabras clave y regex (sin el LLM), sobre el último mensaje del usuario.
// Orden de cada respuesta: start → data-accion → data-tarjeta → data-fuentes → texto (streaming) → finish.
// Privacidad (Ley 1581): el rol `publico` nunca recibe InmuebleRiesgo, hogares ni coordenadas de inmuebles;
// el rol `campo` solo recibe datos físicos y conteos de personas (inmuebleCampo), nunca hogares.
import { registrarRespuesta } from './metricas.js';
import { createUIMessageStream, pipeUIMessageStreamToResponse } from 'ai';
import { leerBody, ErrorHttp } from './http.js';
import { normalizarTexto, agregar, inmuebleCampo } from './privacidad.js';
import { visitasPendientes, leerVisitas, motivosPendiente } from './visitas.js';
import { checklistVisita, consejosAmenaza, nivelBarrio, NIVEL_SIMPLE } from './campo-ciudadania.js';
import { tareas, transmitir } from '../ia/index.js';
import { resumenZonas, resumenIndicadores, tareaPropagacion } from '../ia/tareas-chat.js';
import { explicarCalidad } from '../datos/validacion.js';
import { propagacionPublica } from '../datos/propagacion.js';
import { fotoAutorizada } from './fotos.js';
import { esperarFoto } from '../fotos/almacen.js';
import { HALLAZGOS_FOTO } from '../ia/vision.js';
import { alertasLluviaReal, climaZonas, umbralesAgente } from '../clima/openmeteo.js';
import { ajustesAgente, instruccionesAjustes } from '../agente/flujos.js';
import { resumenDatosAbiertos, explicarDatosAbiertos } from '../datos_abiertos/index.js';

export { explicarDatosAbiertos };
import { textoHerramienta, usarHerramienta, decidirPorReglas } from '../ia/agente-chat.js';
import { ejecutar as ejecutarHerramienta, datosBarrio, documentoPlan, herramienta, PANELES } from '../ia/herramientas.js';
import { leerMonto, montoParaMeta, proyectarPlan } from '../datos/escenarios.js';

const ESCENARIOS = new Set(['simular_presupuesto', 'proyectar_plan', 'plan_visitas']);
const ZONA_OPCIONAL = new Set(['proyectar_plan', 'plan_visitas', 'descargar_plan_pdf']);
import { planTerritorial } from '../datos/territorial.js';

const MAX_BODY = 4 * 1024 * 1024; // useChat reenvía todo el historial, con las tarjetas incluidas
const MAX_PREGUNTA = 500;
const LIMITE_IA_MS = Number(process.env.CHAT_LIMITE_IA_MS || 45000); // espera máxima por el primer token de QVAC

// ---------------- Lectura del mensaje ----------------

/** Texto del último mensaje del usuario (UIMessage con `parts`; acepta también `content`). */
export function ultimoTextoUsuario(messages) {
  if (!Array.isArray(messages)) return '';
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m?.role !== 'user') continue;
    if (Array.isArray(m.parts)) return m.parts.filter((p) => p?.type === 'text').map((p) => p.text).join(' ').trim();
    if (typeof m.content === 'string') return m.content.trim();
    return '';
  }
  return '';
}

// ---------------- Geometría ----------------

function bboxDeGeometria(g, b) {
  const recorrer = (c) => {
    if (typeof c[0] === 'number') {
      b[0] = Math.min(b[0], c[0]); b[1] = Math.min(b[1], c[1]);
      b[2] = Math.max(b[2], c[0]); b[3] = Math.max(b[3], c[1]);
    } else c.forEach(recorrer);
  };
  if (g?.type === 'GeometryCollection') g.geometries.forEach((x) => bboxDeGeometria(x, b));
  else if (g?.coordinates) recorrer(g.coordinates);
  return b;
}
const VACIO = () => [Infinity, Infinity, -Infinity, -Infinity];
const redondear = (b) => (Number.isFinite(b[0]) ? b.map((v) => +v.toFixed(5)) : null);

// ---------------- Índices que se arman una sola vez ----------------

const AMENAZAS = [
  { amenaza: 'inundacion', re: /\b(inundac\w*|inunda\w*|cauces?|arroyos?|desbordamient\w*|rio|riberen\w*)\b/ },
  { amenaza: 'deslizamiento', re: /\b(laderas?|deslizamient\w*|derrumbe\w*|remocion|lomas?)\b/ },
  { amenaza: 'incendio_forestal', re: /\b(incendios?|forestal\w*|cobertura vegetal|quemas?|fuego)\b/ },
];
const RE_TODAS = /\btodas\b.*\bzonas\b|\btodas las amenazas\b|\btodo el mapa\b|\bver todo\b/;
const RE_VERBO_FILTRO = /\b(zonas?|muestr\w*|mostr\w*|ver|ensen\w*|filtr\w*|mapa|donde|cuales|resalt\w*|marc\w*)\b/;
const RE_INMUEBLE = /\binm-?\s?(\d{1,5})\b|\b(?:inmueble|predio)s?\s*(?:n(?:o|um(?:ero)?)?\.?\s*)?#?\s*(\d{1,5})\b/;
const RE_ZONA_ID = /\bz\s?([idf])\s?-?\s?(\d{1,2})\b/;
const RE_LLUVIA = /\b(llueve|llover\w*|lluvi\w*|llovi\w*|aguacer\w*|alertas?|precipitac\w*|tormenta\w*)\b|\d\s*(mm|milimetros?)\b/;
const RE_MM = /(\d+(?:[.,]\d+)?)\s*(?:mm|milimetros?)\b|\b(?:llueve|llueven|lluvia de|caen)\s+(\d+(?:[.,]\d+)?)\b/;
const RE_CLIMA = /\b(clima|pronostic\w*|temperatura|viento|llover\w*|probabilidad de lluvia|esta lloviendo|se espera lluvia|lluvia (hoy|manana|esta tarde|esta noche))\b/;
const RE_PROPAGACION = /\b(hasta donde (llega|llegaria|va)|si se (desborda|desbordara|incendia|incendiara|derrumba|viene abajo)|efecto (cascada|domino)|en cascada|propagac\w*|se propaga\w*|que (viviendas|casas|inmuebles) (caen|caerian|se afectan|afecta)|alcance del (desborde|incendio|deslizamiento))\b/;
// Verbos que delatan la amenaza aunque no se nombre («si se desborda», «si se incendia»).
const AMENAZA_VERBO = [
  { amenaza: 'inundacion', re: /\b(desborda\w*|crece el|creciente)\b/ },
  { amenaza: 'incendio_forestal', re: /\b(incendia\w*|quema\w*)\b/ },
  { amenaza: 'deslizamiento', re: /\b(derrumba\w*|viene abajo|se cae la loma)\b/ },
];
const RE_VISITAS = /\b(visit\w*|que (inspecciono|reviso hoy))\b/;
const RE_REVISO = /\b(que|q) (reviso|revisar|reviso alli|miro|mirar|verifico|verificar|inspecciono|inspeccionar|chequeo|chequear)\b|\b(checklist|lista de (chequeo|verificacion))\b/;
const RE_MI_BARRIO = /\bmi (barrio|sector|casa|vivienda|cuadra)\b/;
const RE_QUE_HAGO = /\bque (hago|hacer|debo hacer|hacemos)\b|\bcomo me (preparo|protejo)\b/;
// Acciones para las herramientas del agente (texto ya normalizado, sin tildes).
const RE_ABRIR = /\b(abr[aei]\w*|llev[ae]\w*)\b/;
const RE_PRIORIDADES = /\b(que|cuales?) (zonas?|barrios?|sectores?) .*(primero|priorit\w*|prioridad\w*|urgen\w*|antes)|\borden de (atencion|prioridad|intervencion)|\b(por donde|donde) (empiezo|empezamos|invierto|intervengo|intervenimos|arranco)|\b(cuales son )?(las )?prioridades\b|\bzonas? (mas )?(prioritari\w*|urgentes?)|\b(que|cual) (zona|barrio) (es |va )?(primero|mas (prioritari\w*|urgente|critic\w*))/;
const RE_RENTABILIDAD = /\b(rentab\w*|costo.?efectiv\w*|costo.?benefici\w*|vale la pena|retorno de (la )?inversion|replica\w*|escalab\w*)\b|\b(otros?|cualquier) (municipios?|distritos?|ciudad\w*)\b|\bcuanto (cuesta|vale|sale) (implementar|el sistema|alertme|la plataforma|usar)|\bpor que (invertir|prevenir)\b/;
const RE_DESTINO_PANEL = /\b(panel|tablero|vista|plan|mapa|lista|indicadores|lluvia|calidad|configuracion|escenarios?|simulador|casos|finanzas|financier[oa])\b/;
const RE_PREPARAR_AVISO = /\b(prepar\w*|redact\w*)\b.*\b(aviso|borrador)\b/;
// Contexto municipal con datos abiertos: «datos abiertos», «sisbén», «emergencias de la UNGRD», «IDEAM».
const RE_DATOS_ABIERTOS = /\b(datos abiertos|datos\.gov\.co|contexto (del |de la )?(municipio|ciudad|distrito)|sisben|emergencias (de la |registradas por la )?ungrd|ungrd|ideam|cuantas viviendas (hay|tiene)|poblacion (escolar|del municipio))\b/;
// Calidad de datos: «¿qué errores tenía la data?», «qué tan confiables son los datos», «qué se corrigió».
const RE_CALIDAD = /\b(errores|error en (la|los) (data|datos)|errad[oa]s?|calidad (de (los )?datos?|del dato|de la data)|la data|datos (sucios|malos|corregidos|validados|excluidos)|limpieza de (los )?datos|validac\w*|correccion(es)?|que se corrigio|duplicad\w*|confiab\w*|inconsistenc\w*)\b/;
const RE_INDICADORES =/\b(indicador\w*|como vamos|metas?|resumen|panorama|en general|balance|estadistic\w*|cifras generales)\b/;

const escaparRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const contienePalabra = (q, frase) => new RegExp(`(^|[^a-z0-9ñ])${escaparRe(frase)}([^a-z0-9ñ]|$)`).test(q);

export function crearIndices(datos) {
  const porId = new Map(datos.plan.map((z) => [z.id_zona, z]));
  const bboxZona = new Map();
  for (const f of datos.zonas.features || []) {
    const id = f.properties?.id_zona;
    if (!id) continue;
    if (!bboxZona.has(id)) bboxZona.set(id, VACIO());
    bboxDeGeometria(f.geometry, bboxZona.get(id));
  }
  // Alias por zona: nombre completo, nombre sin el tipo de amenaza y cada barrio (del plan y del GeoJSON).
  const alias = [];
  const agregarAlias = (texto, z) => {
    const a = normalizarTexto(texto).replace(/\s+/g, ' ');
    if (a.length >= 4 && !alias.some((x) => x.alias === a && x.id_zona === z.id_zona)) alias.push({ alias: a, id_zona: z.id_zona, tipo: z.tipo_amenaza, orden: z.orden });
  };
  const barriosGeo = new Map();
  for (const f of datos.zonas.features || []) {
    const p = f.properties || {};
    if (p.id_zona && p.barrios) barriosGeo.set(p.id_zona, String(p.barrios).split(',').map((s) => s.trim()));
  }
  for (const z of datos.plan) {
    agregarAlias(z.nombre_zona, z);
    agregarAlias(z.nombre_zona.replace(/^(inundaci[oó]n( ribere[nñ]a)?|ladera|cobertura vegetal)\s+/i, ''), z);
    for (const b of [...(z.barrios || []), ...(barriosGeo.get(z.id_zona) || [])]) agregarAlias(b, z);
  }
  alias.sort((a, b) => b.alias.length - a.alias.length || a.orden - b.orden);
  // Zona más prioritaria por amenaza (el plan viene ordenado por `orden`); '*' = la primera del plan.
  const primeraDe = new Map([['*', datos.plan[0]?.id_zona]]);
  for (const z of datos.plan) if (!primeraDe.has(z.tipo_amenaza)) primeraDe.set(z.tipo_amenaza, z.id_zona);
  // Barrios (mismos nombres que GET /api/agregados?por=barrio), del más largo al más corto.
  const barrios = [...new Set(datos.inmuebles.map((x) => x.barrio).filter(Boolean))]
    .map((b) => ({ barrio: b, alias: normalizarTexto(b).replace(/\s+/g, ' ') }))
    .sort((a, b) => b.alias.length - a.alias.length);
  return { porId, bboxZona, alias, primeraDe, barrios };
}

// ---------------- Enrutador de intenciones (determinista) ----------------

// Comandos con «/» (se evalúan antes que las palabras clave). `roles`: quién puede usarlos.
export const COMANDOS = [
  { cmd: 'clima', arg: 'barrio o zona', descripcion: 'Clima y pronóstico de lluvia por zona', roles: ['funcionario', 'campo', 'publico'] },
  { cmd: 'zona', arg: 'ZI-01 o nombre', descripcion: 'Plan, medidas y costo de una zona', roles: ['funcionario', 'campo', 'publico'] },
  { cmd: 'inmueble', arg: 'INM-00352', descripcion: 'Explicación del puntaje de un inmueble (en campo: qué revisar)', roles: ['funcionario', 'campo'] },
  { cmd: 'plan', arg: 'zona (opcional)', descripcion: 'Plan por zona: todas en orden o una sola', roles: ['funcionario', 'campo', 'publico'] },
  { cmd: 'indicadores', arg: null, descripcion: 'Críticos hoy, después del plan y meta', roles: ['funcionario', 'campo', 'publico'] },
  { cmd: 'lluvia', arg: 'mm (opcional)', descripcion: 'Zonas en alerta con la lluvia indicada o la de las estaciones', roles: ['funcionario', 'campo', 'publico'] },
  { cmd: 'propagacion', arg: 'zona (opcional)', descripcion: 'Hasta dónde llega la amenaza (efecto cascada)', roles: ['funcionario', 'campo', 'publico'] },
  { cmd: 'ficha', arg: 'INM-00352', descripcion: 'Ficha imprimible para la familia', roles: ['funcionario'] },
  { cmd: 'alerta-cap', arg: null, descripcion: 'Descarga la alerta por lluvia en CAP 1.2 (XML)', roles: ['funcionario', 'campo', 'publico'] },
  { cmd: 'visitas', arg: 'zona (opcional)', descripcion: 'Inmuebles pendientes de visita técnica', roles: ['funcionario', 'campo'] },
  { cmd: 'reviso', arg: 'INM-00352', descripcion: 'Checklist de la visita a un inmueble', roles: ['funcionario', 'campo'] },
  { cmd: 'calidad', arg: null, descripcion: 'Qué errores tenía la data y qué se corrigió', roles: ['funcionario', 'campo', 'publico'] },
  { cmd: 'barrio', arg: 'nombre', descripcion: 'Datos de un barrio: riesgo, arroyos, plan comunitario y qué hacer', roles: ['funcionario', 'campo', 'publico'] },
  { cmd: 'direccion', arg: 'Calle 72 # 46-30', descripcion: 'Exposición de una dirección o un lugar, con su barrio, arroyo y punto de encuentro', roles: ['funcionario', 'campo', 'publico'] },
  { cmd: 'pdf', arg: 'zona (opcional)', descripcion: 'Descarga el PDF del plan de gestión del riesgo (una zona o el plan completo)', roles: ['funcionario', 'campo'] },
  { cmd: 'prevencion', arg: null, descripcion: 'Plan de prevención y acción territorial: qué puede pasar y qué hacer', roles: ['funcionario', 'campo'] },
  { cmd: 'proyeccion', arg: 'zona o monto (opcional)', descripcion: 'Qué pasa si se aplica el plan: antes y después, vulnerables y afectados por año', roles: ['funcionario', 'campo'] },
  { cmd: 'presupuesto', arg: '5.000 millones [eficiencia|vulnerables]', descripcion: 'Qué alcanza a financiar un presupuesto y cuánto baja el riesgo', roles: ['funcionario'] },
  { cmd: 'ruta', arg: 'zona y visitas por día (opcional)', descripcion: 'Plan de visitas por jornadas según su capacidad, en rutas cortas', roles: ['campo', 'funcionario'] },
  { cmd: 'ayuda', arg: null, descripcion: 'Lista de comandos y de lo que puede pedirle al asistente', roles: ['funcionario', 'campo', 'publico'] },
];
/** Herramienta que corre sin pasar por el modelo (comandos y peticiones explícitas). */
const herramientaFija = (herramienta, argumentos = {}) => ({ intencion: 'herramienta', llamada: { herramienta, argumentos } });

/** Zona a partir de un texto (id, nombre de zona o barrio). */
function zonaDeTexto(q, idx) {
  const mz = q.match(RE_ZONA_ID);
  if (mz) return `Z${mz[1].toUpperCase()}-${mz[2].padStart(2, '0')}`;
  return idx.alias.find((a) => contienePalabra(q, a.alias))?.id_zona ?? null;
}

/** «/comando argumento» → intención. Devuelve null si el texto no empieza con «/». */
export function detectarComando(texto, idx, rol) {
  const m = String(texto).trim().match(/^\/([a-z\-]+)\s*(.*)$/i);
  if (!m) return null;
  const cmd = normalizarTexto(m[1]);
  const arg = m[2].trim();
  const q = normalizarTexto(arg).replace(/\s+/g, ' ');
  const def = COMANDOS.find((c) => c.cmd === cmd);
  if (!def) return { intencion: 'comando', error: `No conozco el comando /${m[1]}.` };
  if (!def.roles.includes(rol)) return { intencion: 'comando', error: `El comando /${cmd} no está disponible en este rol.` };
  const idInm = () => { const n = q.match(/(\d{1,5})/); return n ? `INM-${n[1].padStart(5, '0')}` : null; };
  switch (cmd) {
    case 'zona': case 'plan': {
      // Campo: su plan es el de visitas, a la medida de su capacidad («/plan» o «/plan ZD-01»).
      if (cmd === 'plan' && rol === 'campo') { const z = q ? zonaDeTexto(q, idx) : null; return herramientaFija('plan_visitas', z ? { id_zona: z } : {}); }
      if (!q) return cmd === 'plan' ? { intencion: 'filtrar', amenaza: 'todas' } : { intencion: 'comando', error: 'Escriba la zona: por ejemplo, «/zona ZI-01» o «/zona San Isidro».' };
      return { intencion: 'zona', id_zona: zonaDeTexto(q, idx) ?? arg.toUpperCase() };
    }
    case 'inmueble': case 'reviso': case 'ficha': {
      const id = idInm();
      if (!id) return { intencion: 'comando', error: `Escriba el código del inmueble: por ejemplo, «/${cmd} INM-00352».` };
      if (cmd === 'ficha') return { intencion: 'ficha', id };
      return { intencion: cmd === 'reviso' || rol === 'campo' ? 'que_reviso' : 'inmueble', id };
    }
    case 'indicadores': return { intencion: 'indicadores' };
    case 'clima': {
      if (!q) return { intencion: 'clima' };
      const id = q.match(RE_ZONA_ID);
      const barrio = idx.barrios?.find((b) => contienePalabra(q, b.alias))?.barrio;
      const id_zona = zonaDeTexto(q, idx);
      return { intencion: 'clima', id_zona: id || !barrio ? id_zona : null, barrio: !id ? barrio : null, buscar: q };
    }
    case 'calidad': return { intencion: 'calidad', id_zona: q ? zonaDeTexto(q, idx) : null };
    case 'lluvia': {
      const v = q ? Number((q.match(/(\d+(?:[.,]\d+)?)/)?.[1] ?? '').replace(',', '.')) : NaN;
      return { intencion: 'lluvia', mm: Number.isFinite(v) && q ? v : null, que_hacer: rol === 'publico' };
    }
    case 'propagacion': return { intencion: 'propagacion', id_zona: (q && zonaDeTexto(q, idx)) || idx.primeraDe.get('*') };
    case 'alerta-cap': return { intencion: 'alerta_cap', id_zona: q ? zonaDeTexto(q, idx) : null };
    case 'visitas': return { intencion: 'visitas', id_zona: q ? zonaDeTexto(q, idx) : null, barrio: null };
    case 'barrio': {
      const enMuestra = idx.barrios?.find((b) => contienePalabra(q, b.alias))?.barrio ?? null;
      if (!q || (rol === 'publico' && enMuestra)) return { intencion: 'mi_barrio', barrio: enMuestra };
      return herramientaFija('consultar_barrio', { nombre: arg.slice(0, 80) });
    }
    case 'direccion': {
      if (!q) return { intencion: 'comando', error: 'Escriba la dirección o el lugar: por ejemplo, «/direccion Calle 72 # 46-30».' };
      return herramientaFija('consultar_direccion', { texto: arg.slice(0, 160) });
    }
    case 'pdf': {
      if (!q) return herramientaFija('descargar_plan_pdf');
      const z = zonaDeTexto(q, idx);
      return z ? herramientaFija('descargar_plan_pdf', { id_zona: z }) : { intencion: 'comando', error: `No encontré la zona «${arg}». Escriba el código (/pdf ZI-01), el nombre de la zona o nada para el plan completo.` };
    }
    case 'prevencion': return { intencion: 'plan_territorial' };
    case 'proyeccion': {
      const z = q ? zonaDeTexto(q, idx) : null;
      const monto = q && /\d/.test(q) && !RE_ZONA_ID.test(q) ? leerMonto(arg) : null;
      return herramientaFija('proyectar_plan', { ...(z ? { id_zona: z } : {}), ...(monto ? { monto: String(monto) } : {}) });
    }
    case 'presupuesto': {
      const monto = leerMonto(arg);
      if (!monto) return { intencion: 'comando', error: 'Escriba el monto: por ejemplo, «/presupuesto 5.000 millones» o «/presupuesto 10 mil millones vulnerables».' };
      const criterio = /eficien/.test(q) ? 'eficiencia' : /vulnerab/.test(q) ? 'vulnerables' : 'orden';
      return herramientaFija('simular_presupuesto', { monto: String(monto), criterio });
    }
    case 'ruta': {
      const z = q ? zonaDeTexto(q, idx) : null;
      const nums = q.replace(RE_ZONA_ID, ' ').match(/\d{1,2}/g) ?? [];
      return herramientaFija('plan_visitas', { ...(z ? { id_zona: z } : {}), ...(nums[0] ? { visitas_dia: nums[0] } : {}), ...(nums[1] ? { dias: nums[1] } : {}) });
    }
    case 'ayuda': return { intencion: 'ayuda' };
  }
  return null;
}

export function detectarIntencion(texto, idx, rol = 'funcionario') {
  const cmd = detectarComando(texto, idx, rol);
  if (cmd) return cmd;
  const q = normalizarTexto(texto).replace(/\s+/g, ' ');
  const amenaza = AMENAZAS.find((a) => a.re.test(q))?.amenaza || null;

  // 0. Acciones del agente: «abre el panel…», «llévame al plan de ZI-06», «prepara un aviso por SMS para ZD-01».
  // Van a las herramientas (server/ia/agente-chat.js) antes que a las respuestas por intención.
  // 0a. PDF del plan, dirección con nomenclatura o «abre la ficha de INM-…»: herramienta directa (sin esperar al modelo).
  const fija = decidirPorReglas(texto, rol);
  // La zona también por su nombre o un barrio suyo («el antes y después del plan en San Isidro»).
  if (fija && ZONA_OPCIONAL.has(fija.herramienta) && !fija.argumentos.id_zona) { const z = zonaDeTexto(q, idx); if (z) fija.argumentos.id_zona = z; }
  if (fija && (fija.herramienta === 'descargar_plan_pdf' || fija.herramienta === 'consultar_direccion' || (fija.herramienta === 'abrir_inmueble' && RE_ABRIR.test(q))))
    return { intencion: 'herramienta', llamada: fija };
  // Escenarios del plan (presupuesto, qué pasa si se aplica, plan de visitas de Campo), si el rol los puede usar.
  if (fija && ESCENARIOS.has(fija.herramienta) && herramienta(fija.herramienta)?.roles.includes(rol)) return { intencion: 'herramienta', llamada: fija };
  // «¿Qué zonas atiendo primero?»: las zonas en el orden del plan, con cifras, sin esperar a la IA.
  if (rol !== 'publico' && RE_PRIORIDADES.test(q) && !RE_ZONA_ID.test(q)) return { intencion: 'prioridades' };
  // «¿Es rentable?», «¿sirve para otro municipio?», «¿cuánto cuesta implementar AlertMe?».
  if (rol !== 'publico' && RE_RENTABILIDAD.test(q)) return { intencion: 'rentabilidad' };
  // «Quiero subir una muestra nueva», «compara los casos»: el panel de casos o de escenarios, sin decir «abre».
  if (fija?.herramienta === 'abrir_panel' && ['casos', 'escenarios'].includes(fija.argumentos.panel) && PANELES[fija.argumentos.panel].includes(rol)) return { intencion: 'herramienta', llamada: fija };
  if ((RE_ABRIR.test(q) && RE_DESTINO_PANEL.test(q)) || RE_PREPARAR_AVISO.test(q)) return { intencion: 'agente' };
  if (/\b(plan (de )?prevencion|plan territorial|plan de accion territorial)\b/.test(q) && !RE_ZONA_ID.test(q)) return { intencion: 'plan_territorial' };

  // 1. Inmueble concreto. «¿Qué reviso en INM-…?» (o cualquier inmueble en el rol campo) → checklist de visita.
  const mi = q.match(RE_INMUEBLE);
  if (mi) {
    const id = `INM-${(mi[1] || mi[2]).padStart(5, '0')}`;
    if (RE_REVISO.test(q) || rol === 'campo') return { intencion: 'que_reviso', id };
    return { intencion: 'inmueble', id };
  }

  // Zona nombrada: por id (ZI-01, zi 1, ZD-03…) o por nombre de zona o barrio
  const mz = q.match(RE_ZONA_ID);
  const hits = mz ? [] : idx.alias.filter((a) => contienePalabra(q, a.alias));
  const zonaNombrada = mz ? `Z${mz[1].toUpperCase()}-${mz[2].padStart(2, '0')}`
    : hits.length ? ((amenaza && hits.find((h) => h.tipo === amenaza)) || hits[0]).id_zona : null;
  const barrio = idx.barrios?.find((b) => contienePalabra(q, b.alias))?.barrio ?? null;

  // 1b. Contexto del municipio con datos abiertos (solo Prevención: es un tablero interno).
  if (rol === 'funcionario' && RE_DATOS_ABIERTOS.test(q)) return { intencion: 'datos_abiertos' };

  // 2. Calidad de los datos (validación en cada carga); acepta una zona nombrada
  if (RE_CALIDAD.test(q) || /^\W*calidad\b/.test(q)) return { intencion: 'calidad', id_zona: zonaNombrada };

  // 3. Propagación (efecto cascada): zona nombrada, o la más prioritaria de la amenaza, o la primera del plan
  if (RE_PROPAGACION.test(q)) {
    const tipo = amenaza || AMENAZA_VERBO.find((a) => a.re.test(q))?.amenaza || null;
    const id = zonaNombrada || (tipo && idx.primeraDe.get(tipo)) || idx.primeraDe.get('*');
    return { intencion: 'propagacion', id_zona: id };
  }

  // 2b. Visitas técnicas pendientes («¿qué visito hoy en ZD-01?», «visitas pendientes»)
  if (RE_VISITAS.test(q)) return { intencion: 'visitas', id_zona: mz ? zonaNombrada : null, barrio };

  if ((RE_CLIMA.test(q) || ((zonaNombrada || barrio) && /\b(lluvia|llueve|lloviendo)\b/.test(q))) && !RE_MM.test(q))
    return { intencion: 'clima', id_zona: mz || !barrio ? zonaNombrada : null, barrio: !mz ? barrio : null, pedirZona: !zonaNombrada && !barrio };

  // 2c. Mi barrio: en el rol público, cualquier barrio nombrado; en los demás, solo con «mi barrio».
  if (RE_MI_BARRIO.test(q) || (rol === 'publico' && barrio && !mz)) return { intencion: 'mi_barrio', barrio };

  // 2d. «Datos del barrio Rebolo», «¿cómo está el barrio La Luz?»: los 189 barrios del POT y, si está, la muestra.
  if (fija?.herramienta === 'consultar_barrio' && (/\bbarrio\b/.test(q) || !zonaNombrada)) return { intencion: 'herramienta', llamada: fija };

  // 3. Lluvia / alerta temprana
  if (/^\W*(ayuda|que puedes hacer|que sabes hacer|comandos)\W*$/.test(q)) return { intencion: 'ayuda' };
  if (RE_LLUVIA.test(q)) {
    const mm = q.match(RE_MM);
    const v = mm ? Number((mm[1] || mm[2]).replace(',', '.')) : null;
    return { intencion: 'lluvia', mm: Number.isFinite(v) ? v : null, que_hacer: RE_QUE_HAGO.test(q) };
  }

  // 4. Plan de una zona
  if (zonaNombrada) return { intencion: 'zona', id_zona: zonaNombrada };

  // 5. Filtrar por amenaza
  if (RE_TODAS.test(q)) return { intencion: 'filtrar', amenaza: 'todas' };
  if (amenaza && (RE_VERBO_FILTRO.test(q) || q.split(' ').length <= 4)) return { intencion: 'filtrar', amenaza };

  // 6. Indicadores
  if (RE_INDICADORES.test(q)) return { intencion: 'indicadores' };

  // 6b. «¿Qué hago…?» en el rol público: consejos de antes y durante
  if (rol === 'publico' && RE_QUE_HAGO.test(q)) return { intencion: 'lluvia', mm: null, que_hacer: true };

  // 7. Pregunta libre (RAG)
  return { intencion: 'preguntar' };
}

// ---------------- Lluvia ----------------

/**
 * Filas de la tarjeta de lluvia. Solo zonas con umbral (las de incendio no tienen). El umbral es el vigente del
 * flujo «Alerta por lluvia» del agente. Con `mm`: qué pasaría con esa lluvia. Sin `mm`: lluvia real de Open-Meteo
 * (hora actual y próximas 24 h; si no hay red, la última descarga guardada). Sin ningún dato real: `sin_datos`.
 */
async function filasLluvia(datos, mm) {
  const accionDe = (id) => datos.plan.find((z) => z.id_zona === id)?.alerta_temprana?.accion ?? null;
  if (mm !== null) {
    const vigentes = await umbralesAgente(datos);
    const filas = datos.plan.map((z) => {
      const u = vigentes.has(z.id_zona) ? vigentes.get(z.id_zona) : z.umbral_lluvia_mm_h;
      return u === null || u === undefined || u === '' ? null : { z, umbral: Number(u) };
    }).filter(Boolean).map(({ z, umbral }) => ({ id_zona: z.id_zona, nombre_zona: z.nombre_zona, tipo_amenaza: z.tipo_amenaza, umbral, mm, pct_umbral: Math.round((100 * mm) / umbral), en_alerta: umbral <= mm, accion: accionDe(z.id_zona) }))
      .sort((a, b) => b.pct_umbral - a.pct_umbral);
    return { filas, fuente: 'usuario' };
  }
  let reales;
  try { reales = await alertasLluviaReal(datos); } catch (e) {
    if (e?.detalles?.codigo !== 'CLIMA_SIN_DATOS') throw e;
    return { filas: [], fuente: null, sin_datos: true };
  }
  const filas = reales.filter((f) => f.umbral !== null).map((f) => {
    const max = Math.max(f.lluvia_mm_h ?? 0, f.pronostico?.max_24h_mm_h ?? 0);
    return {
      id_zona: f.id_zona, nombre_zona: f.nombre_zona, tipo_amenaza: f.tipo_amenaza, umbral: f.umbral, mm: max,
      lluvia_actual_mm_h: f.lluvia_mm_h, pct_umbral: f.umbral ? Math.round((100 * max) / f.umbral) : null, en_alerta: f.en_alerta,
      accion: accionDe(f.id_zona), estacion: f.etiqueta_fuente ?? 'Open-Meteo', fecha_hora: f.fecha_hora,
    };
  }).sort((a, b) => Number(b.en_alerta) - Number(a.en_alerta) || (b.pct_umbral ?? -1) - (a.pct_umbral ?? -1));
  return { filas, fuente: reales[0]?.fuente ?? 'open-meteo', actualizado_en: reales[0]?.actualizado_en ?? null, desactualizado: !!reales[0]?.desactualizado };
}

// ---------------- Propagación (efecto cascada) ----------------

/**
 * Resultado de server/datos/propagacion.js para una zona. Acepta `datos.propagacion` como función (id → resultado,
 * también async), Map, arreglo de resultados u objeto indexado por id_zona. Si no existe, devuelve null.
 */
async function propagacionDe(datos, idZona) {
  const p = datos.propagacion;
  if (!p) return null;
  if (typeof p === 'function') return (await p(idZona)) ?? null;
  if (p instanceof Map) return p.get(idZona) ?? null;
  if (Array.isArray(p)) return p.find((x) => x?.id_zona === idZona) ?? null;
  if (typeof p === 'object') return p[idZona] ?? null;
  return null;
}

const CLAVES_PRIVADAS = new Set(['id_inmueble', 'id_hogar', 'lat', 'lon', 'latitud', 'longitud', 'telefono', 'telefono_enmascarado', 'expuestas']);
/** Copia sin identificadores ni coordenadas de viviendas (rol publico). */
function sinPrivados(v) {
  if (Array.isArray(v)) return v.map(sinPrivados);
  if (!v || typeof v !== 'object') return v;
  return Object.fromEntries(Object.entries(v).filter(([k]) => !CLAVES_PRIVADAS.has(k)).map(([k, x]) => [k, sinPrivados(x)]));
}
/** GeoJSON para el rol publico: sin puntos ni elementos de una vivienda; propiedades sin datos privados. */
function geojsonPublico(g) {
  if (!g || !Array.isArray(g.features)) return null;
  const esVivienda = (f) => /Point$/.test(f.geometry?.type || '') || f.properties?.id_inmueble !== undefined;
  return { ...g, features: g.features.filter((f) => !esVivienda(f)).map((f) => ({ ...f, properties: sinPrivados(f.properties || {}) })) };
}
/** Agregados de `expuestas` que sí puede ver el público: viviendas por salto y por nivel. */
function agregadosExpuestas(expuestas = []) {
  const porSalto = new Map(), porNivel = {};
  for (const e of expuestas) {
    porSalto.set(e.salto, (porSalto.get(e.salto) || 0) + 1);
    if (e.nivel) porNivel[e.nivel] = (porNivel[e.nivel] || 0) + 1;
  }
  return {
    expuestas_por_salto: [...porSalto].sort((a, b) => a[0] - b[0]).map(([salto, viviendas]) => ({ salto, viviendas })),
    expuestas_por_nivel: porNivel,
    distancia_max_m: expuestas.length ? Math.max(...expuestas.map((e) => Number(e.distancia_m) || 0)) : 0,
  };
}

// ---------------- Ruta ----------------

const R1M = 'riesgo alto no mitigable (SGC 2016 §6.3, Decreto 1807 art. 18)';
const AVISO_PRIVACIDAD = 'Por la Ley 1581 de 2012 (protección de datos personales), en el rol público solo se muestran cifras agregadas por zona o barrio. Los datos de una vivienda o de un hogar concreto solo los ve el rol funcionario.';

export function crearChat(datos) {
  const idx = crearIndices(datos);
  const inmueble = (id) => datos.inmuebles.find((x) => x.id_inmueble.toUpperCase() === id.toUpperCase());
  const tarjetaZona = (z) => ({ id_zona: z.id_zona, nombre_zona: z.nombre_zona, tipo_amenaza: z.tipo_amenaza, criticos: z.criticos, inmuebles: z.inmuebles, personas: z.personas, medida_principal: z.medida_principal, orden: z.orden });
  const bboxDe = (ids) => {
    const b = VACIO();
    for (const id of ids) {
      const z = idx.bboxZona.get(id);
      if (z) { b[0] = Math.min(b[0], z[0]); b[1] = Math.min(b[1], z[1]); b[2] = Math.max(b[2], z[2]); b[3] = Math.max(b[3], z[3]); }
    }
    return redondear(b);
  };

  return async function chat(ctx) {
    const t0 = Date.now();
    const body = await leerBody(ctx.req, MAX_BODY);
    const foto = body.fotoId === undefined ? null : await fotoAutorizada(ctx, body.fotoId);
    const texto = ultimoTextoUsuario(body.messages).slice(0, MAX_PREGUNTA);
    if (!texto && !foto) throw new ErrorHttp(400, 'Falta el mensaje del usuario: se espera { messages: UIMessage[] } con un mensaje role "user" y partes de texto.');
    const rol = ctx.rol;
    const publico = rol === 'publico';
    const int = foto ? { intencion: 'foto' } : detectarIntencion(texto, idx, rol);
    const ajustes = await ajustesAgente(); // tono, citas y máximo de viviendas (Configuración → Agente)
    const meta = { intencion: int.intencion, rol };
    let origen = null, msPrimerData = null, msPrimerTexto = null;
    // «Detener» en la web (stop() de useChat) cierra la conexión: se cancela la generación en QVAC.
    const ctl = new AbortController();
    ctx.res.on('close', () => { if (!ctx.res.writableFinished) ctl.abort(); });

    const stream = createUIMessageStream({
      onError: (e) => { console.error('[chat]', e); return 'No pude responder. Intente de nuevo.'; },
      async execute({ writer }) {
        const data = (nombre, valor) => {
          writer.write({ type: `data-${nombre}`, id: nombre, data: valor });
          if (msPrimerData === null) msPrimerData = Date.now() - t0;
        };
        let nTexto = 0;
        const textoId = () => `texto-${nTexto}`;
        const abrir = () => writer.write({ type: 'text-start', id: textoId() });
        const delta = (t) => {
          if (!t) return;
          writer.write({ type: 'text-delta', id: textoId(), delta: t });
          if (msPrimerTexto === null) msPrimerTexto = Date.now() - t0;
        };
        const cerrar = () => { writer.write({ type: 'text-end', id: textoId() }); nTexto++; };
        const textoFijo = (t) => { abrir(); delta(t); cerrar(); };
        // `extra(texto)` puede devolver una frase obligatoria que se agrega si el modelo no la dijo.
        // Si QVAC no da el primer token en LIMITE_IA_MS (cola ocupada, modelo caído…), se responde con la
        // plantilla armada con los mismos datos; lo que QVAC genere después se ignora aquí (queda en caché).
        const ia = async (tareaBase, extra) => {
          const tarea = { ...tareaBase, sistema: `${tareaBase.sistema}\n${instruccionesAjustes(ajustes)}` };
          abrir();
          let cortado = false, recibio = false;
          const r = await Promise.race([
            transmitir(tarea, (t) => { if (cortado) return; recibio = true; delta(t); }, { signal: ctl.signal }),
            new Promise((ok) => {
              const espera = () => { if (recibio) return; cortado = true; ok({ origen: 'plantilla', modelo: null, texto: null, tarde: true }); };
              setTimeout(espera, LIMITE_IA_MS).unref?.();
            }),
          ]);
          if (r.tarde) {
            if (!recibio) delta(`La IA local está tardando más de ${LIMITE_IA_MS / 1000} s. Resumen con los datos del modelo:

${tarea.plantilla()}`);
            else { cortado = false; }
          }
          const falta = r.texto != null && !r.cancelado ? extra?.(r.texto) : null;
          if (falta) delta(falta);
          cerrar();
          origen = r.origen;
          meta.modelo = r.modelo;
          meta.proveedor = r.proveedor ?? null; // local o fabric: quién generó esta respuesta
        };

        // Resultado de una herramienta: acción en la interfaz (mapa, panel, ficha, descarga) y su tarjeta.
        const emitirHerramienta = (decision, ejecucion) => {
          meta.herramienta = { nombre: ejecucion.herramienta, motor: decision.motor, ms: decision.ms };
          meta.proveedor = decision.motor;
          const { tarjeta, ...resultado } = ejecucion.resultado ?? {};
          if (ejecucion.ok && resultado.accion) data('accion', resultado.accion);
          if (ejecucion.ok && tarjeta) data('tarjeta', tarjeta);
          // Escenarios: además abre el panel con el mismo monto y criterio, para mover el presupuesto a mano.
          if (ejecucion.ok && resultado.panel && PANELES[resultado.panel.panel]?.includes(rol)) {
            const { panel, ...params } = resultado.panel;
            data('accion', { tipo: 'abrir_panel', panel, params });
          }
          data('herramienta', { nombre: ejecucion.herramienta, motor: decision.motor, ok: ejecucion.ok, efecto: ejecucion.efecto ?? null, argumentos: ejecucion.argumentos ?? null, resultado: ejecucion.ok ? resultado : null, error: ejecucion.error ?? null });
        };

        writer.write({ type: 'start', messageMetadata: { ...meta } });

        switch (int.intencion) {
          case 'foto': {
            const actual = foto.revision ? foto : await esperarFoto(foto, ctl.signal);
            if (!actual || ctl.signal.aborted) return;
            const a = actual.revision?.resultado ?? actual.analisis;
            if ('estado' in a) {
              textoFijo('La foto quedó pendiente de revisión humana. El análisis automático local no está disponible.');
              origen = 'reglas';
              break;
            }
            const hallazgos = a.hallazgos.map((h) => {
              const confianza = actual.revision ? '' : ` (${Math.round(h.confianza * 100)} %)`;
              return `• ${HALLAZGOS_FOTO[h.tipo]}${confianza}`;
            });
            textoFijo([
              actual.revision ? 'Revisión humana de la foto.' : 'Análisis automático local; requiere verificación humana.',
              a.descripcion, hallazgos.join('\n'), a.recomendacion, a.requiere_visita ? 'Se recomienda una visita.' : '',
            ].filter(Boolean).join('\n\n'));
            origen = actual.revision ? 'reglas' : 'qvac';
            if (!actual.revision) meta.proveedor = 'local';
            break;
          }

          case 'clima': {
            if (int.pedirZona) {
              textoFijo('Escriba el barrio o la zona para consultar el pronóstico. Por ejemplo, «/clima Las Garzas».');
              origen = 'reglas';
              break;
            }
            let clima;
            try { clima = await climaZonas(datos); } catch (e) {
              if (e.detalles?.codigo !== 'CLIMA_SIN_DATOS') throw e;
              textoFijo('Sin conexión al servicio de clima. Todavía no hay un pronóstico real guardado; intente de nuevo en unos minutos.');
              origen = 'sin_datos';
              break;
            }
            const { zonas, desactualizado, actualizado_en } = clima;
            const filas = zonas.filter((z) => int.id_zona ? z.id_zona === int.id_zona
              : int.barrio || int.buscar ? z.barrios.some((b) => normalizarTexto(b) === normalizarTexto(int.barrio ?? int.buscar)) : true);
            const fuenteTexto = desactualizado
              ? `Sin conexión al servicio de clima. Último pronóstico de Open-Meteo guardado el ${new Date(actualizado_en).toLocaleString('es-CO', { timeZone: 'America/Bogota' })} (hora de Colombia); puede estar desactualizado.`
              : 'Pronóstico de Open-Meteo.';
            const estados = { alerta: 'Alerta por lluvia', vigilancia: 'Vigilancia por lluvia', normal: 'Normal' };
            const numero = new Intl.NumberFormat('es-CO');
            textoFijo(filas.length ? `${fuenteTexto}\n\n${filas.map((z) => {
              const actual = z.actual;
              const condiciones = [
                actual?.lluvia_mm_h != null ? `${numero.format(actual.lluvia_mm_h)} mm/h de lluvia` : null,
                actual?.temperatura_c != null ? `${numero.format(actual.temperatura_c)} °C` : null,
                actual?.viento_km_h != null ? `viento de ${numero.format(actual.viento_km_h)} km/h` : null,
              ].filter(Boolean);
              const lectura = condiciones.length ? ` ${desactualizado ? 'Hora del último dato' : 'Última hora'}: ${condiciones.join(', ')}.` : '';
              return `**${z.nombre_zona} · ${z.max_24h_mm_h === null ? 'Sin datos de lluvia' : estados[z.estado]}**. ${z.texto}${lectura}`;
            }).join('\n\n')}` : 'No hay zonas de amenaza con clima para esa consulta. Escriba el nombre del barrio o el código de la zona.');
            origen = filas.length ? 'reglas' : 'sin_datos';
            break;
          }
          case 'filtrar': {
            const zonas = datos.plan.filter((z) => int.amenaza === 'todas' || z.tipo_amenaza === int.amenaza);
            const ids = zonas.map((z) => z.id_zona);
            data('accion', { tipo: 'filtrar', amenaza: int.amenaza, zonas: ids, bbox: bboxDe(ids) });
            data('tarjeta', { tipo: 'zonas', datos: zonas.map(tarjetaZona) });
            const t = resumenZonas(datos, int.amenaza, zonas);
            data('fuentes', t.fuentes);
            await ia(t);
            break;
          }

          case 'inmueble': {
            if (rol !== 'funcionario') {
              data('tarjeta', { tipo: 'aviso_privacidad', datos: { mensaje: AVISO_PRIVACIDAD } });
              textoFijo(`${AVISO_PRIVACIDAD} Puedo mostrarle, en cambio, el plan y las cifras de una zona o de un barrio: por ejemplo, «plan para San Isidro» o «zonas de inundación».`);
              origen = 'privacidad';
              break;
            }
            const x = inmueble(int.id);
            if (!x) { textoFijo(`No encontré el inmueble ${int.id}. Los códigos tienen la forma INM-00001.`); origen = 'sin_datos'; break; }
            const { hogares, ...sinHogares } = x; // eslint-disable-line no-unused-vars
            data('accion', { tipo: 'inmueble', id: x.id_inmueble, lat: x.lat, lon: x.lon, id_zona: x.id_zona });
            data('tarjeta', { tipo: 'inmueble', datos: sinHogares });
            const t = tareas.explicar(datos, x);
            data('fuentes', t.fuentes);
            // R1M (modelo 1.2.0): la reubicación se justifica con la norma, aunque el LLM lo omita.
            await ia(t, (dicho) => (x.regla_medida === 'R1M' && !/1807/.test(dicho) ? ` Se reubica porque es ${R1M}.` : null));
            break;
          }

          case 'zona': {
            const z = idx.porId.get(int.id_zona);
            if (!z) { textoFijo(`No encontré la zona ${int.id_zona}. Las zonas del plan son: ${datos.plan.map((p) => p.id_zona).join(', ')}.`); origen = 'sin_datos'; break; }
            data('accion', { tipo: 'zona', id_zona: z.id_zona, bbox: bboxDe([z.id_zona]) });
            data('tarjeta', { tipo: 'plan', datos: z });
            if (publico) {
              // Ciudadanía: lenguaje simple, sin puntaje ni reglas.
              const que = { reubicar: 'trasladar a las familias en mayor peligro a viviendas seguras', mitigar: 'hacer obras para que las viviendas estén más seguras', vigilar: 'hacer visitas y seguimiento a las viviendas', comunicar: 'informar a las familias y avisarles cuando haya alerta' }[z.medida_principal] ?? z.medida_principal;
              textoFijo(`${z.nombre_zona}: aquí viven ${z.personas} personas en ${z.inmuebles} viviendas. ${z.criticos} viviendas tienen riesgo muy alto; con el plan quedarían ${z.criticos_post}. ` +
                `Lo principal que planea la alcaldía es ${que}. Es la zona número ${z.orden} en el orden de atención. Barrios: ${z.barrios.join(', ')}.`);
              origen = 'reglas';
              break;
            }
            const t = tareas.planZona(datos, z);
            data('fuentes', t.fuentes);
            await ia(t);
            break;
          }

          case 'rentabilidad': {
            // Por qué el modelo es rentable para la Alcaldía y replicable en otros distritos y municipios: cifras del plan
            // (costos de referencia del reto) y del sistema (docs/integracion.md §6), sin pasar por la IA.
            const mill = (x) => `${Math.round(x / 1e6).toLocaleString('es-CO')} millones`;
            const mt = datos.indicadores.meta;
            const porMedida = (m) => { const xs = datos.inmuebles.filter((x) => x.medida === m); const per = xs.reduce((a, x) => a + x.num_personas, 0); return per ? xs.reduce((a, x) => a + x.costo_medida_cop, 0) / per : null; };
            const mit = porMedida('mitigar'), reu = porMedida('reubicar');
            const mitad = montoParaMeta(datos, 50, { criterio: 'eficiencia' });
            const p = proyectarPlan(datos, {});
            textoFijo(`**Por qué AlertMe es rentable para la Alcaldía de Barranquilla**\n\n` +
              `- **Prevenir por etapas:** el plan completo cuesta ${mill(mt.costo_total_cop)} y baja los inmuebles críticos de ${mt.criticos_antes} a ${mt.criticos_despues}. No hay que tener toda la plata: con unos ${mill(mitad.monto_cop)}, priorizando por eficiencia, se logra la mitad de esa meta.\n` +
              `- **Costo por persona:** con el plan completo, ${mt.personas_que_bajan.toLocaleString('es-CO')} personas bajan de nivel de riesgo, a unos ${mill(mt.costo_total_cop / mt.personas_que_bajan)} por persona.` +
              (mit && reu ? ` Mitigar en el sitio cuesta unos ${mill(mit)} por persona y reubicar unos ${mill(reu)}: por eso el modelo reubica solo cuando el riesgo no se puede reducir en el lugar.` : '') + `\n` +
              `- **Menos emergencias que atender:** se esperan ${p.por_anio.emergencias_esperadas.toLocaleString('es-CO', { maximumFractionDigits: 1 })} emergencias al año; con el plan, las personas afectadas por año pasan de unas ${Math.round(p.por_anio.personas_afectadas_hoy)} a unas ${Math.round(p.por_anio.personas_afectadas_con_plan)}. Como referencia internacional, el estudio «Natural Hazard Mitigation Saves» (NIBS, EE. UU., 2019) estima que cada dólar de los fondos federales de mitigación ahorra unos 6 dólares.\n` +
              `- **El sistema casi no cuesta:** 0 pesos en licencias y en consultas de IA (software libre y modelos que corren en el equipo de la Alcaldía). Basta un PC de 16 GB sin GPU, de unos 2 millones de pesos. Los avisos se pagan por envío: un SMS cuesta unos 207 pesos.\n` +
              `- **Replicable en otros distritos y municipios:** cada territorio es un archivo de configuración (territorios/<municipio>.json) y una muestra con el formato del reto. Al subir una muestra nueva se arman sus propias zonas y su propio plan; si no trae mapa de amenazas, AlertMe propone las zonas. No hay que cambiar código.\n\n` +
              `_Cifras con los costos de referencia del reto (muestra sintética); con los costos reales de la Alcaldía se recalculan solas._`);
            origen = 'reglas';
            break;
          }
          case 'prioridades': {
            const top = datos.plan.slice(0, 5);
            data('accion', { tipo: 'filtrar', amenaza: 'todas', zonas: top.map((z) => z.id_zona) });
            const mill = (x) => `${Math.round(x / 1e6).toLocaleString('es-CO')} millones`;
            const lineas = top.map((z) => `${z.orden}. **${z.nombre_zona} (${z.id_zona})**: ${z.criticos} inmuebles críticos y ${(v => typeof v === 'object' && v ? Object.values(v).reduce((x, y) => x + (Number(y) || 0), 0) : v)(z.personas_vulnerables_criticas)} personas vulnerables en ellos; medida principal: ${z.medida_principal}. Con el plan bajan a ${z.criticos_post} críticos. Costo: ${mill(z.costo_total_cop)}.`);
            const resto = datos.plan.length - top.length;
            const costo5 = top.reduce((a, z) => a + z.costo_total_cop, 0);
            textoFijo(`Estas son las zonas que se atienden primero, en el orden del plan (inmuebles críticos, personas vulnerables y emergencias registradas):\n\n${lineas.join('\n')}\n\n` +
              `Las 5 suman ${mill(costo5)}${resto > 0 ? `; el plan tiene ${resto} zonas más` : ''}. ` +
              (rol === 'campo' ? 'Para armar sus visitas, escriba «/ruta» con la zona y cuántas alcanza por día.' : 'Para ver qué alcanza con un presupuesto, pregunte «¿qué alcanzo con 5.000 millones?».'));
            origen = 'reglas';
            break;
          }
          case 'indicadores': {
            data('accion', { tipo: 'general' });
            data('tarjeta', { tipo: 'indicadores', datos: datos.indicadores });
            if (publico) {
              const ind = datos.indicadores, mt = ind.meta || {};
              textoFijo(`Hoy ${ind.por_nivel.critico?.inmuebles} viviendas tienen riesgo muy alto y allí viven ${ind.por_nivel.critico?.personas} personas. ` +
                `Si se cumple el plan de la alcaldía, quedarían ${mt.criticos_despues} viviendas con riesgo muy alto y ${mt.personas_que_bajan} personas pasarían a un nivel de riesgo menor.`);
              origen = 'reglas';
              break;
            }
            const t = resumenIndicadores(datos);
            data('fuentes', t.fuentes);
            await ia(t);
            break;
          }

          case 'datos_abiertos': {
            const r = await resumenDatosAbiertos(datos);
            data('fuentes', r.fuentes.filter((f) => f.estado === 'en_uso').map((f, i) => ({ n: i + 1, fuente: `${f.entidad}: ${f.nombre} (datos.gov.co ${f.dataset}, ${f.licencia})`, url: f.url })));
            textoFijo(explicarDatosAbiertos(r));
            origen = 'reglas';
            break;
          }

          case 'calidad': {
            const c = datos.calidad;
            if (!c) { textoFijo('La validación de datos no está disponible en este servidor.'); origen = 'sin_datos'; break; }
            const z = int.id_zona && idx.porId.get(int.id_zona);
            const { registro, ...resumen } = c;
            const tarjeta = { ...resumen, por_regla: resumen.por_regla.map(({ ejemplo, ...x }) => x), id_zona: z ? z.id_zona : null }; // eslint-disable-line no-unused-vars
            let delZona = null;
            if (z) {
              const ids = new Set(datos.inmuebles.filter((x) => x.id_zona === z.id_zona).map((x) => x.id_inmueble));
              delZona = registro.filter((r) => r.tabla === 'inmuebles' && ids.has(r.id_registro));
              data('accion', { tipo: 'zona', id_zona: z.id_zona, bbox: bboxDe([z.id_zona]) });
            } else data('accion', { tipo: 'general' });
            // Funcionario: además los casos concretos (con id del registro). Público: solo agregados (Ley 1581).
            if (rol === 'funcionario') tarjeta.registro = (delZona ?? registro).filter((r) => r.regla !== 'construccion_2026').slice(0, 50);
            data('tarjeta', { tipo: 'calidad', datos: tarjeta });
            data('fuentes', [{ n: 1, fuente: 'Validación de datos en cada carga (GET /api/calidad)' }]);
            textoFijo(explicarCalidad(c, z ? z.id_zona : null, delZona));
            origen = 'reglas';
            break;
          }

          case 'lluvia': {
            const r = await filasLluvia(datos, int.mm);
            const filas = r.filas;
            if (r.sin_datos) {
              data('tarjeta', { tipo: 'lluvia', datos: [] });
              textoFijo('Sin conexión al servicio de clima (Open-Meteo) y sin una descarga anterior guardada (CLIMA_SIN_DATOS): no puedo decir cuánto llueve ahora. Si quiere saber qué pasaría con una lluvia, escriba por ejemplo «/lluvia 30».' + (publico ? ' Si hay peligro, llame al **123**.' : ''));
              origen = 'sin_datos';
              break;
            }
            const enAlerta = filas.filter((f) => f.en_alerta);
            const mmAccion = int.mm !== null ? int.mm : Math.max(0, ...filas.map((f) => f.mm ?? 0));
            const hora = r.actualizado_en ? new Date(r.actualizado_en).toLocaleString('es-CO', { timeZone: 'America/Bogota', dateStyle: 'medium', timeStyle: 'short' }) : 's.d.';
            const fuenteTxt = `Open-Meteo, actualizado ${hora}${r.desactualizado ? ' (desactualizado: sin conexión, es la última descarga guardada)' : ''}`;
            data('accion', { tipo: 'lluvia', zonas_en_alerta: enAlerta.map((f) => f.id_zona), mm: mmAccion, origen: int.mm !== null ? 'usuario' : 'open-meteo', fecha_hora: int.mm !== null ? null : filas[0]?.fecha_hora ?? null });
            data('tarjeta', { tipo: 'lluvia', datos: filas });
            const lista = enAlerta.slice(0, 5).map((f) => `${f.nombre_zona} (umbral ${f.umbral} mm/h)`).join(', ');
            const cab = int.mm !== null ? `Con ${mmAccion} mm/h` : `Entre la hora actual y las próximas 24 horas (${fuenteTxt}), con hasta ${String(mmAccion).replace('.', ',')} mm/h`;
            if (publico) {
              // Lenguaje simple: sin «umbral» ni porcentajes.
              const nombres = enAlerta.slice(0, 5).map((f) => f.nombre_zona).join(', ');
              textoFijo((int.mm !== null
                ? (enAlerta.length ? `Con una lluvia de ${mmAccion} mm en una hora, ${enAlerta.length} zonas entrarían en alerta: ${nombres}${enAlerta.length > 5 ? ' y otras' : ''}.` : `Con una lluvia de ${mmAccion} mm en una hora, ninguna zona entraría en alerta.`)
                : (enAlerta.length ? `Según el pronóstico (${fuenteTxt}), hay alerta en ${enAlerta.length} zonas: ${nombres}${enAlerta.length > 5 ? ' y otras' : ''}.` : `Según el pronóstico (${fuenteTxt}), ninguna zona está en alerta.`)) +
                `\n\n**Si llueve fuerte:**\n${consejosAmenaza('inundacion').durante.concat(consejosAmenaza('deslizamiento').durante.slice(0, 1)).map((c) => `• ${c}`).join('\n')}\n\nLínea de emergencias: **123**.`);
            } else {
              textoFijo(enAlerta.length
                ? `${cab}, ${enAlerta.length} de ${filas.length} zonas igualan o superan su umbral de alerta: ${lista}${enAlerta.length > 5 ? ' y otras' : ''}. ` +
                  (rol === 'funcionario' ? 'Puede preparar el aviso a los hogares de cada zona y descargar la alerta en CAP 1.2 desde la tarjeta; el aviso solo se envía a quienes aceptaron notificaciones y después de su aprobación.' : 'Si alguna de sus visitas queda en una zona en alerta, reprográmela y no cruce cauces crecidos.')
                : `${cab}, ninguna de las ${filas.length} zonas llega a su umbral de alerta. La más cercana es ${filas[0]?.nombre_zona ?? 's.d.'} (${filas[0]?.pct_umbral ?? 's.d.'} % de su umbral).`);
            }
            origen = 'reglas';
            break;
          }

          case 'comando': {
            const lista = COMANDOS.filter((c) => c.roles.includes(rol)).map((c) => `/${c.cmd}`).join(', ');
            textoFijo(`${int.error} Comandos disponibles: ${lista}.`);
            origen = 'sin_datos';
            break;
          }

          case 'alerta_cap': {
            const qs = int.id_zona ? `?zona=${encodeURIComponent(int.id_zona)}` : '';
            data('accion', { tipo: 'descargar', url: `/api/alertas/lluvia/cap${qs}`, nombre: `alerta-cap${int.id_zona ? '-' + int.id_zona : ''}.xml` });
            textoFijo(`Descargando la alerta por lluvia en formato CAP 1.2 (OASIS)${int.id_zona ? ` para ${int.id_zona}` : ''}: un bloque por zona en alerta, sin datos personales. Si la descarga no empieza, ábrala en /api/alertas/lluvia/cap${qs}.`);
            origen = 'reglas';
            break;
          }

          case 'ficha': {
            if (rol !== 'funcionario') {
              data('tarjeta', { tipo: 'aviso_privacidad', datos: { mensaje: AVISO_PRIVACIDAD } });
              textoFijo('La ficha para la familia solo la genera el equipo de prevención.');
              origen = 'privacidad';
              break;
            }
            const x = inmueble(int.id);
            if (!x) { textoFijo(`No encontré el inmueble ${int.id}. Los códigos tienen la forma INM-00001.`); origen = 'sin_datos'; break; }
            const { hogares, ...sinHogares } = x; // eslint-disable-line no-unused-vars
            data('accion', { tipo: 'inmueble', id: x.id_inmueble, lat: x.lat, lon: x.lon, id_zona: x.id_zona });
            data('tarjeta', { tipo: 'ficha', datos: sinHogares });
            const t = tareas.fichaFamilia(datos, x);
            data('fuentes', t.fuentes);
            await ia(t);
            break;
          }

          case 'que_reviso': {
            if (publico) {
              data('tarjeta', { tipo: 'aviso_privacidad', datos: { mensaje: AVISO_PRIVACIDAD } });
              textoFijo(`${AVISO_PRIVACIDAD} Si quiere saber cómo está su barrio, escriba su nombre: por ejemplo, «San Isidro».`);
              origen = 'privacidad';
              break;
            }
            const x = inmueble(int.id);
            if (!x) { textoFijo(`No encontré el inmueble ${int.id}. Los códigos tienen la forma INM-00001.`); origen = 'sin_datos'; break; }
            const registradas = await leerVisitas();
            const c = checklistVisita(x);
            data('accion', { tipo: 'inmueble', id: x.id_inmueble, lat: x.lat, lon: x.lon, id_zona: x.id_zona });
            data('tarjeta', { tipo: 'checklist', datos: { inmueble: { ...inmuebleCampo(x), motivos: motivosPendiente(x) }, ...c, visita_registrada: registradas.filter((v) => v.id_inmueble === x.id_inmueble).at(-1) ?? null } });
            textoFijo(`En ${x.id_inmueble} (${x.barrio}, amenaza por ${c.amenaza}) revise ${c.items.length} puntos: ${c.items.map((i) => i.tema.toLowerCase()).join(', ')}. ` +
              `Lo que más importa aquí: ${c.items[0].pregunta.charAt(0).toLowerCase()}${c.items[0].pregunta.slice(1)} ${c.nota}`);
            origen = 'reglas';
            break;
          }

          case 'visitas': {
            if (publico) {
              textoFijo('Las visitas técnicas las programa la alcaldía con el equipo de campo. Si nota grietas nuevas, agua que se filtra o el terreno que se mueve, llame a la línea 123. Para saber cómo está su barrio, escriba su nombre.');
              origen = 'privacidad';
              break;
            }
            // La zona sale del id (ZD-01) o del barrio nombrado (la zona del barrio con más pendientes).
            let zona = int.id_zona;
            if (!zona && int.barrio) {
              const cuenta = new Map();
              for (const x of datos.inmuebles) if (x.barrio === int.barrio && motivosPendiente(x).length) cuenta.set(x.id_zona, (cuenta.get(x.id_zona) || 0) + 1);
              zona = [...cuenta].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
            }
            if (zona && !idx.porId.get(zona)) { textoFijo(`No encontré la zona ${zona}. Las zonas del plan son: ${datos.plan.map((p) => p.id_zona).join(', ')}.`); origen = 'sin_datos'; break; }
            const todas = visitasPendientes(datos, { zona, registradas: await leerVisitas() });
            const lista = todas.slice(0, ajustes.max_viviendas);
            const z = zona ? idx.porId.get(zona) : null;
            const ids = z ? [z.id_zona] : datos.plan.map((p) => p.id_zona).filter((id) => lista.some((x) => x.id_zona === id));
            data('accion', { tipo: 'filtrar', amenaza: z ? z.tipo_amenaza : 'todas', zonas: ids, bbox: bboxDe(ids) });
            data('tarjeta', { tipo: 'visitas', datos: lista, total: todas.length, id_zona: z?.id_zona ?? null, nombre_zona: z?.nombre_zona ?? null });
            const p1 = lista[0];
            textoFijo(!p1
              ? `No hay inmuebles pendientes de visita${z ? ` en ${z.nombre_zona} (${z.id_zona})` : ''}.`
              : `${z ? `En ${z.nombre_zona} (${z.id_zona})` : 'En todo el territorio'} hay ${todas.length} ${todas.length === 1 ? 'inmueble pendiente' : 'inmuebles pendientes'} de visita técnica (sin visita o construidos en 2026). ` +
                `Empiece por **${p1.id_inmueble}** en ${p1.barrio}: nivel ${NIVEL_SIMPLE[p1.nivel]}, ${p1.material_predominante ?? 'material sin dato'}, estado ${p1.estado_estructural ?? 'sin dato'}, ${p1.num_personas} personas. ` +
                'Al terminar cada visita, toque «Registrar visita». Lo registrado queda pendiente de revisión por el equipo de prevención; no cambia el puntaje.');
            origen = 'reglas';
            break;
          }

          case 'mi_barrio': {
            const ag = int.barrio ? agregar(datos, 'barrio').find((a) => a.clave === int.barrio) : null;
            if (!ag) {
              const ejemplos = agregar(datos, 'barrio').slice(0, 4).map((a) => a.clave).join(', ');
              textoFijo(`Escriba el nombre de su barrio y le digo su nivel de riesgo y qué hacer. Por ejemplo: ${ejemplos}.`);
              origen = 'sin_datos';
              break;
            }
            const xs = datos.inmuebles.filter((x) => x.barrio === int.barrio);
            const cuenta = new Map();
            for (const x of xs) cuenta.set(x.id_zona, (cuenta.get(x.id_zona) || 0) + 1);
            const zonas = datos.plan.filter((z) => cuenta.has(z.id_zona)).sort((a, b) => cuenta.get(b.id_zona) - cuenta.get(a.id_zona));
            const lluvia = (await filasLluvia(datos, null)).filas;
            const altas = (ag.por_nivel.critico || 0) + (ag.por_nivel.alto || 0);
            const nivel = nivelBarrio(ag);
            const ids = zonas.map((z) => z.id_zona);
            data('accion', ids.length === 1 ? { tipo: 'zona', id_zona: ids[0], bbox: bboxDe(ids) } : { tipo: 'filtrar', amenaza: 'todas', zonas: ids, bbox: bboxDe(ids) });
            const zonasT = zonas.map((z) => {
              const f = lluvia.find((l) => l.id_zona === z.id_zona);
              return { id_zona: z.id_zona, nombre_zona: z.nombre_zona, tipo_amenaza: z.tipo_amenaza, viviendas: cuenta.get(z.id_zona), alerta_lluvia: f ? f.en_alerta : null, accion_alerta: f?.en_alerta ? f.accion : null };
            });
            const tipos = [...new Set(zonas.map((z) => z.tipo_amenaza))];
            data('tarjeta', {
              tipo: 'mi_barrio',
              datos: {
                barrio: ag.clave, localidad: ag.localidad, viviendas: ag.inmuebles, personas: ag.personas, viviendas_alto_o_muy_alto: altas,
                nivel, por_nivel: { muy_alto: ag.por_nivel.critico || 0, alto: ag.por_nivel.alto || 0, medio: ag.por_nivel.medio || 0, bajo: ag.por_nivel.bajo || 0 },
                zonas: zonasT, fecha_lluvia: lluvia[0]?.fecha_hora ?? null,
                que_hacer: tipos.map((t) => ({ tipo_amenaza: t, ...consejosAmenaza(t) })),
                linea_emergencias: '123',
              },
            });
            const enAlerta = zonasT.filter((z) => z.alerta_lluvia);
            const c = consejosAmenaza(tipos[0]);
            const real = datosBarrio(datos, ag.clave);
            const pc = real?.pot?.plan_comunitario;
            const encuentro = pc?.puntos_de_encuentro ? `\n\n**Punto de encuentro del plan comunitario del barrio${pc.fecha ? ` (${pc.fecha})` : ''}:** ${pc.puntos_de_encuentro.split(';')[0].trim()}.${pc.rutas_de_evacuacion ? ` Ruta de evacuación: ${pc.rutas_de_evacuacion.split(';')[0].trim()}.` : ''}` : '';
            const arroyo = real?.pot?.arroyos?.[0] ? ` Por el barrio pasa el ${real.pot.arroyos[0].nombre}: no lo cruce cuando llueva.` : '';
            textoFijo(`En **${ag.clave}**, ${altas} de ${ag.inmuebles} viviendas tienen riesgo alto o muy alto. El nivel de riesgo del barrio es **${nivel}**. ` +
              (enAlerta.length ? `Su zona tiene **alerta por lluvia** según la última lectura de las estaciones (${lluvia[0]?.fecha_hora ?? ''}). ` : tipos.some((t) => t !== 'incendio_forestal') ? 'Su zona no tiene alerta por lluvia en la última lectura de las estaciones. ' : '') +
              arroyo + `\n\n**Qué hacer antes:**\n${c.antes.slice(0, 3).map((t) => `• ${t}`).join('\n')}\n\n**Qué hacer durante:**\n${c.durante.slice(0, 3).map((t) => `• ${t}`).join('\n')}` + encuentro + '\n\nLínea de emergencias: **123**.');
            origen = 'reglas';
            break;
          }

          case 'propagacion': {
            const z = idx.porId.get(int.id_zona);
            let p = null;
            try { p = z ? await propagacionDe(datos, z.id_zona) : null; } catch (e) { console.error('[chat] propagación', e); }
            if (!z || !p) {
              if (z) data('accion', { tipo: 'zona', id_zona: z.id_zona, bbox: bboxDe([z.id_zona]) });
              textoFijo(z ? `Cálculo no disponible: la propagación (efecto cascada) de ${z.nombre_zona} (${z.id_zona}) todavía no está calculada en este servidor.`
                : `Cálculo no disponible: no encontré la zona ${int.id_zona}.`);
              origen = 'sin_datos';
              break;
            }
            const agg = agregadosExpuestas(p.expuestas);
            // Público (Ley 1581): la vista pública ya calculada, sin ids ni coordenadas de viviendas
            // (ni en el origen, ni en los saltos, ni en los radios). Es la misma que sirve /api/propagacion.
            if (rol === 'publico') p = propagacionPublica(p);
            const sinIds = rol !== 'funcionario';
            const geo = rol === 'publico' ? (p.geojson ?? null) : sinIds ? geojsonPublico(p.geojson) : (p.geojson ?? null);
            const bboxGeo = geo?.features?.length ? redondear(geo.features.reduce((b, f) => bboxDeGeometria(f.geometry, b), VACIO())) : null;
            data('accion', { tipo: 'propagacion', id_zona: z.id_zona, geojson: geo, bbox: bboxGeo || bboxDe([z.id_zona]) });
            data('tarjeta', { tipo: 'propagacion', datos: sinIds ? { ...sinPrivados(p), ...agg, geojson: geo } : { ...p, ...agg } });
            const t = tareaPropagacion(datos, z, p, agg);
            data('fuentes', t.fuentes);
            await ia(t);
            break;
          }

          case 'herramienta': {
            // Herramienta explícita (comando o petición clara): se ejecuta con las mismas reglas de rol, en este equipo.
            const registradas = int.llamada.herramienta === 'plan_visitas' ? await leerVisitas().catch(() => []) : [];
            const ejecucion = await ejecutarHerramienta(int.llamada, { datos, rol, clima: climaParaHerramientas(datos), registradas }, { motor: 'local' });
            emitirHerramienta({ motor: 'reglas', ms: 0 }, ejecucion);
            textoFijo(textoHerramienta(ejecucion) ?? ejecucion.error ?? 'No pude hacer eso.');
            origen = ejecucion.ok ? 'herramienta' : 'sin_datos';
            // Prevención: además, un análisis del barrio con la IA (QVAC Fabric o el modelo local) sobre esos mismos datos.
            if (ejecucion.ok && ejecucion.herramienta === 'consultar_barrio' && ejecucion.resultado.encontrado && rol === 'funcionario') {
              const t = tareas.analisisBarrio(datos, ejecucion.resultado);
              data('fuentes', t.fuentes);
              await ia(t);
            }
            // Presupuesto y proyección: la recomendación la escribe la IA sobre las cifras agregadas (apta para Fabric).
            if (ejecucion.ok && ejecucion.resultado.calculado && rol === 'funcionario' && (ejecucion.herramienta === 'simular_presupuesto' || ejecucion.herramienta === 'proyectar_plan')) {
              const t = tareas.analisisEscenario(datos, ejecucion.herramienta, ejecucion.resultado);
              data('fuentes', t.fuentes);
              await ia(t);
            }
            break;
          }

          case 'plan_territorial': {
            if (publico) { textoFijo('El plan de prevención y acción territorial es una herramienta de los equipos de Prevención y Campo. Puedo contarle cómo está su barrio: escriba su nombre.'); origen = 'privacidad'; break; }
            const p = planTerritorial(datos);
            data('accion', { tipo: 'abrir_panel', panel: 'plan-territorial' });
            const doc = documentoPlan(datos, null);
            data('tarjeta', { tipo: 'documento', datos: doc });
            const top = p.zonas.slice(0, 3);
            textoFijo(`${p.resumen}\n\n**Primero:** ${top.map((z) => `${z.nombre_zona} (${z.id_zona}, prioridad ${z.prioridad}, ${z.proyeccion.probabilidad_proximo_anio_pct} % de probabilidad de emergencia el próximo año): ${z.acciones[0]?.accion ?? ''}`).join('\n• ').replace(/^/, '• ')}\n\n` +
              `Abrí el plan territorial al lado del chat. Para el documento, use el botón de la tarjeta o escriba «/pdf» (o «/pdf ZI-01» para una zona). ${p.nota}`);
            data('fuentes', p.fuentes.slice(0, 5).map((f, i) => ({ n: i + 1, fuente: f.titulo, ...(f.url ? { url: f.url } : {}) })));
            origen = 'reglas';
            break;
          }

          case 'ayuda': {
            const lista = COMANDOS.filter((c) => c.roles.includes(rol));
            textoFijo(`Esto es lo que puedo hacer${publico ? '' : ' (también lo puede pedir con sus palabras: «descarga el PDF del plan de ZI-01», «abre la ficha de INM-00291», «¿cómo está la Calle 72 # 46-30?», «abre campañas»)'}:\n\n` +
              lista.map((c) => `• **/${c.cmd}**${c.arg ? ` ${c.arg}` : ''}: ${c.descripcion}`).join('\n'));
            origen = 'reglas';
            break;
          }

          case 'agente':
          default: {
            // Herramientas del agente (Fabric con tools nativas o el modelo local con JSON validado).
            const h = await usarHerramienta(texto, { datos, rol, clima: climaParaHerramientas(datos) }, { signal: ctl.signal, reglas: int.intencion === 'agente' });
            if (ctl.signal.aborted) return;
            if (h) {
              const { decision, ejecucion } = h;
              emitirHerramienta(decision, ejecucion);
              const t = textoHerramienta(ejecucion);
              if (t) { textoFijo(t); origen = 'herramienta'; break; }
            }
            const t = await tareas.preguntar(datos, texto, rol);
            data('fuentes', t.fuentes);
            meta.busqueda = t.busqueda;
            await ia(t);
          }
        }

        registrarRespuesta({ ms: Date.now() - t0, ms_primer_texto: msPrimerTexto, origen });
        writer.write({ type: 'finish', messageMetadata: { ...meta, origen, ms: Date.now() - t0, ms_primer_data: msPrimerData, ms_primer_texto: msPrimerTexto } });
        console.log(`[chat] ${rol} ${int.intencion}${int.amenaza ? ':' + int.amenaza : ''}${int.id || int.id_zona ? ':' + (int.id || int.id_zona) : ''} → ${origen}; data ${msPrimerData ?? '-'} ms, texto ${msPrimerTexto ?? '-'} ms, total ${Date.now() - t0} ms`);
      },
    });

    await pipeUIMessageStreamToResponse({ response: ctx.res, stream });
  };
}

/** Clima de una zona para la herramienta consultar_clima_zona (Open-Meteo real o «no disponible»). */
function climaParaHerramientas(datos) {
  return {
    async zona(id) {
      let c;
      try { c = await climaZonas(datos); } catch { return { disponible: false, motivo: 'Sin conexión al servicio de clima y sin un pronóstico real guardado.' }; }
      const z = c.zonas.find((x) => x.id_zona === id);
      if (!z) return { disponible: false, motivo: 'Sin pronóstico para esa zona.' };
      return { nombre_zona: z.nombre_zona, estado: z.estado, max_24h_mm_h: z.max_24h_mm_h, probabilidad_max_pct: z.probabilidad_max_pct, hora_pico: z.hora_pico, texto: z.texto, actualizado_en: c.actualizado_en, desactualizado: c.desactualizado };
    },
  };
}
