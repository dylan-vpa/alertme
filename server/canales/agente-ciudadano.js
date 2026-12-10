// Agente ciudadano por SMS, WhatsApp y llamada: dice qué hacer ante una inundación, un deslizamiento o un incendio,
// cuál es el riesgo del barrio y si hay alerta por lluvia.
//
// 1) Reglas fijas (milisegundos, siempre iguales): emergencia → 123; menú; consejos antes/durante/después por amenaza;
//    riesgo y alerta del barrio (cifras agregadas de la consulta pública, lluvia real de Open-Meteo).
// 2) Lo que las reglas no entienden va a la IA con la tarea «preguntar» del rol público (solo documentos públicos y
//    agregados). La ruta la decide server/ia/respuestas.js: QVAC Fabric si está elegido y el texto no trae datos de
//    vivienda, hogar, teléfono ni dirección (aptaFabric); si no, el modelo local. Con tope de tiempo: si no llega,
//    responde con el menú. El número de quien escribe nunca entra al texto que ve la IA.
// Ley 1581: nunca responde con datos de una vivienda o un hogar; solo barrio y zona.
import { CANALES } from '../notificaciones/canales.js';
import { normalizarTexto } from '../api/privacidad.js';
import { listaBarrios, resumenBarrio, estadoLluvia } from '../api/publico.js';
import { consejosAmenaza } from '../api/campo-ciudadania.js';
import { cargarVias, ubicarDireccion } from '../api/direcciones.js';
import { tareas, transmitir } from '../ia/index.js';
import { contextoConversacion } from './conversaciones.js';

export const MS_IA = Number(process.env.AGENTE_CIUDADANO_MS) || 9000;
const sin = (s) => normalizarTexto(s); // minúsculas y sin tildes

const AMENAZAS = {
  inundacion: { nombre: 'inundación', re: /\b(inund\w*|arroyo\w*|creciente\w*|cauce\w*|agua\w*|lluvi\w*|llov\w*|aguacero\w*|cano\w*|canal\w*)\b/ },
  deslizamiento: { nombre: 'deslizamiento', re: /\b(desliz\w*|derrumb\w*|grieta\w*|loma\w*|ladera\w*|cerro\w*|tierra\w*|barranc\w*|talud\w*)\b/ },
  incendio_forestal: { nombre: 'incendio', re: /\b(incendi\w*|fuego\w*|humo\w*|quema\w*|candela\w*|llama\w*|monte\w*)\b/ },
};
const DESPUES = {
  inundacion: ['No vuelva a la casa hasta que las autoridades digan que es seguro.', 'No toque cables ni aparatos mojados.', 'No tome agua ni coma alimentos que tocó la creciente.'],
  deslizamiento: ['No regrese a la vivienda hasta que la revise un técnico.', 'Aléjese de la zona: puede haber más movimientos de tierra.', 'Reporte grietas nuevas o tuberías rotas a la Alcaldía.'],
  incendio_forestal: ['No vuelva hasta que los bomberos lo autoricen.', 'Moje las cenizas y no toque cables quemados.', 'Si respiró mucho humo, busque atención médica.'],
};
const RE_EMERGENCIA = /\b(atrapad\w*|herid\w*|socorro|auxilio|ahog\w*|se (nos )?(cayo|cae|derrumbo|esta (inundando|cayendo|quemando))|nos (estamos|vamos a) (inundar|ahogar)|ayudenme|ayudennos|urgente|emergencia)\b/;
const RE_MENU = /^(hola|buenas|buenos dias|buenas tardes|buenas noches|ayuda|menu|info|inicio|opciones|que puedo hacer|\?+)\b/;
const RE_BAJA = /^(baja|stop|parar|cancelar|salir|no mas|no quiero (mas )?mensajes)\b/;
const RE_ALERTA = /\b(alerta\w*|aviso\w*|va a llover|pronostic\w*|clima)\b/;
// «riesgo» suelto es demasiado general («¿qué dice la Ley 1523 sobre la gestión del riesgo?»): solo frases sobre el propio riesgo.
const RE_RIESGO = /^riesgo\b|\b(estoy en (riesgo|peligro)|estamos en (riesgo|peligro)|mi barrio|mi casa|mi zona|mi riesgo|nivel de riesgo|que riesgo|hay riesgo|riesgo (de|en|hay) (mi|el|la|este|nuestro)|que tan (peligros\w*|riesgos\w*))\b/;
const RE_REPORTE = /\b(report\w*|denunci\w*)\b/;
const RE_DURANTE = /\b(ahora|ya|esta (entrando|subiendo|creciendo|lloviendo|pasando)|se esta|me esta|estan|mismo|en este momento)\b/;
const RE_PREGUNTA = /^(por que|porque|cuando|cuanto|cuantos|cuantas|quien|quienes|donde|que es|que son|que dice|cual|cuales|como funciona|explique|expliqueme)\b/;
const RE_DESPUES = /\b(despues|ya paso|paso la|termino|volver|regresar|bajo el agua|limpiar)\b/;

const MENU = {
  sms: 'AlertMe (Gestion del Riesgo). Escriba: RIESGO y su barrio o direccion, ALERTA, REPORTAR, QUIERO ALERTAS, INUNDACION, DESLIZAMIENTO, INCENDIO o su pregunta. BAJA para no recibir mas. Si hay peligro, llame al 123.',
  whatsapp: '*AlertMe · Gestión del Riesgo*\nEscríbame:\n• *RIESGO* y su barrio (o su dirección)\n• *ALERTA* para saber si hay alerta por lluvia\n• *REPORTAR* para reportar un arroyo tapado, una grieta u otro caso\n• *QUIERO ALERTAS* para que le avisemos por aquí\n• *INUNDACION*, *DESLIZAMIENTO* o *INCENDIO* para saber qué hacer\n• O su pregunta con sus palabras.\n*BAJA* para no recibir más mensajes. Si hay peligro, llame al 123.',
};

/** Texto final en el formato del canal. */
export function formatoCanal(canal, texto) {
  const limpio = String(texto ?? '').replace(/\s*\[\d+(?:,\s*\d+)*\]/g, '').replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n').trim();
  if (canal === 'sms') return CANALES.sms.formatear(limpio.replace(/\*/g, ''));
  // Chat por Sendblue (iMessage o SMS largo): con tildes y sin el formato *negrita* de WhatsApp.
  if (canal === 'chat' || canal === 'telegram') { const c = limpio.replace(/\*/g, ''); return c.length <= 1200 ? c : `${c.slice(0, 1199)}…`; }
  if (canal === 'llamada') return limpio.replace(/[*_•]/g, '').replace(/\n+/g, '. ').replace(/\.\s*\./g, '.').slice(0, 600);
  return limpio.length <= 1024 ? limpio : `${limpio.slice(0, 1023)}…`;
}

const lista = (canal, xs) => (canal === 'whatsapp' ? xs.map((x) => `• ${x}`).join('\n') : xs.join(' '));
const titulo = (canal, t) => (canal === 'whatsapp' ? `*${t}*` : `${t}.`);

/**
 * Barrio nombrado en el texto, o deducido de una dirección (Calle 60 # 28-12) por el tramo de vía (k-anonimato,
 * server/api/direcciones.js). { barrio } si hay uno, { candidatos } si la vía pasa por varios, o null.
 */
export async function barrioDelTexto(datos, texto) {
  const t = sin(texto);
  const barrios = listaBarrios(datos).map((b) => b.nombre).sort((a, b) => b.length - a.length);
  const nombrado = barrios.find((b) => b.length > 3 && t.includes(sin(b)));
  if (nombrado) return { barrio: nombrado };
  if (!/\b(calle|cl|cll|carrera|cra|kr|diagonal|dg|transversal|tv|avenida|av)\b\.?\s*\d/.test(t)) return null;
  try {
    const u = ubicarDireccion(datos, await cargarVias(datos), texto);
    if (u.estado === 'barrio') return { barrio: u.candidatos[0].nombre };
    if (u.estado === 'elegir') return { candidatos: u.candidatos.map((c) => c.nombre), direccion: u.direccion };
    return { sin_coincidencia: true, direccion: u.direccion };
  } catch { return null; }
}

function amenazaDe(t) {
  for (const [k, a] of Object.entries(AMENAZAS)) if (a.re.test(t)) return k;
  return null;
}

async function respuestaBarrio(datos, canal, barrio) {
  const r = await resumenBarrio(datos, barrio);
  if (!r) return null;
  const tipo = r.zonas[0]?.tipo_amenaza ?? 'inundacion';
  const alerta = r.zonas.find((z) => z.lluvia?.en_alerta);
  const partes = [
    titulo(canal, `Barrio ${r.barrio}`),
    `Riesgo ${String(r.nivel ?? 'sin dato').replace('_', ' ')} de ${AMENAZAS[tipo]?.nombre ?? 'inundación'}.`,
    alerta ? `HAY ALERTA POR LLUVIA en ${alerta.nombre_zona}. ${alerta.lluvia.accion}`
      : r.lluvia_codigo ? 'No tenemos el dato de lluvia en este momento.' : 'Ahora no hay alerta por lluvia.',
    alerta ? '' : `Para estar preparado: ${consejosAmenaza(tipo).antes[0]}`,
  ];
  return { texto: partes.filter(Boolean).join(canal === 'whatsapp' ? '\n' : ' '), intencion: 'riesgo', barrio: r.barrio };
}

async function respuestaAlerta(datos, canal, barrio) {
  if (barrio) return respuestaBarrio(datos, canal, barrio);
  const e = await estadoLluvia(datos);
  if (e.codigo === 'CLIMA_SIN_DATOS') return { texto: 'No tenemos el dato de lluvia en este momento. Si hay peligro, llame al 123.', intencion: 'alerta' };
  const zonas = e.zonas_en_alerta.map((id) => datos.plan.find((z) => z.id_zona === id)?.nombre_zona).filter(Boolean);
  return {
    intencion: 'alerta',
    texto: zonas.length
      ? `Hay alerta por lluvia en: ${zonas.join(', ')}. Aléjese de arroyos, cauces y laderas. Escriba RIESGO y su barrio para saber si le toca. Emergencias: 123.`
      : 'Ahora no hay alerta por lluvia en ninguna zona. Escriba RIESGO y su barrio para conocer su nivel de riesgo.',
  };
}

function respuestaConsejos(canal, tipo, t) {
  const c = consejosAmenaza(tipo);
  const momento = RE_DESPUES.test(t) ? 'despues' : RE_DURANTE.test(t) ? 'durante' : 'antes';
  const xs = momento === 'despues' ? DESPUES[tipo] : c[momento];
  const cab = { antes: 'Para prepararse', durante: 'Qué hacer ahora', despues: 'Después' }[momento];
  const n = canal === 'sms' ? 3 : xs.length;
  return {
    intencion: `consejos_${tipo}_${momento}`,
    texto: `${titulo(canal, `${cab} (${AMENAZAS[tipo].nombre})`)}${canal === 'whatsapp' ? '\n' : ' '}${lista(canal, xs.slice(0, n))}${/123/.test(xs.slice(0, n).join(' ')) ? '' : ' Si hay peligro, llame al 123.'}`,
  };
}

/** Pregunta libre a la IA (rol público) con tope de tiempo. Devuelve null si no hay respuesta útil a tiempo. */
async function preguntarIA(datos, texto, canal, ms, turnos = [], apoyo = null) {
  const control = new AbortController();
  const reloj = setTimeout(() => control.abort(), ms);
  try {
    const tarea = await tareas.preguntar(datos, texto.slice(0, 300), 'publico');
    const previo = contextoConversacion(turnos);
    if (previo) tarea.usuario += `\n\n${previo}\nSi el mensaje es corto o ambiguo («sí», «¿y?», «qué hago»), respóndelo según la última alerta o lo último que se habló.`;
    if (apoyo) tarea.usuario += `\n\nInformación verificada de AlertMe para este mensaje (úsala como base y no inventes otra; no la copies tal cual, explícala con tus palabras):\n${apoyo}`;
    tarea.usuario += `\n\nEres AlertMe, el asistente de Gestión del Riesgo de Barranquilla. Habla cálido y claro, de usted, como en un chat. Responde en ${canal === 'sms' ? 'máximo 2 frases cortas' : 'máximo 4 frases'}, sin citas ni listas largas, para un mensaje de ${canal === 'llamada' ? 'voz' : 'texto'} a una persona del barrio. Si hay peligro, recuerda la línea 123. Por este chat la persona también puede: preguntar el riesgo de su barrio o dirección, escribir REPORTAR para reportar un caso (arroyo tapado, grieta, agua represada…, es anónimo y le damos radicado) y escribir QUIERO ALERTAS para suscribirse; si viene al caso, menciónalo.`;
    const r = await transmitir(tarea, () => {}, { signal: control.signal });
    if (r.cancelado || r.origen === 'plantilla' || !r.texto.trim()) return null;
    return { texto: r.texto, origen: r.proveedor === 'fabric' ? 'fabric' : 'qvac_local', modelo: r.modelo };
  } catch { return null; } finally { clearTimeout(reloj); }
}

/**
 * Responde un mensaje de la ciudadanía. `barrioInscrito`: barrio con el que la persona se inscribió (si se conoce).
 * Devuelve { texto, intencion, origen: 'reglas' | 'fabric' | 'qvac_local', barrio? }.
 */
export async function responderCiudadano(datos, { texto, canal = 'sms', barrioInscrito = null, turnos = [] }, { ia = true, ms = MS_IA, preguntar = preguntarIA, conversar = false } = {}) {
  const crudo = String(texto ?? '').slice(0, 500).trim();
  const t = sin(crudo);
  const fin = (r, origen = 'reglas') => ({ ...r, origen: r.origen ?? origen, texto: formatoCanal(canal, r.texto) });

  // Chat (Sendblue): conversa como agente de IA. Las reglas siguen decidiendo el dato (riesgo del barrio, alerta,
  // qué hacer) y la IA lo explica en tono de conversación, con la alerta y lo hablado antes. Emergencia y BAJA no
  // pasan por la IA: son inmediatas y siempre iguales. Si la IA no llega a tiempo, sale la respuesta de las reglas.
  if ((canal === 'chat' || conversar) && ia) {
    const base = await responderCiudadano(datos, { texto, canal, barrioInscrito, turnos }, { ia: false });
    if (['emergencia', 'baja'].includes(base.intencion)) return base;
    const apoyo = ['menu', 'no_entendido'].includes(base.intencion) ? null : base.texto;
    const r = await preguntar(datos, crudo || 'hola', canal, ms, turnos, apoyo);
    return r ? fin({ texto: r.texto, intencion: ['menu', 'no_entendido'].includes(base.intencion) ? 'conversacion' : base.intencion, origen: r.origen, modelo: r.modelo }) : base;
  }
  if (!t || RE_MENU.test(t) && t.split(' ').length <= 3) return fin({ texto: MENU[canal] ?? (['chat', 'telegram'].includes(canal) ? MENU.whatsapp : MENU.sms), intencion: 'menu' });
  if (RE_BAJA.test(t)) return fin({ texto: 'Listo: no le enviaremos más alertas a este número. Para volver a inscribirse, entre a la página de AlertMe.', intencion: 'baja' });
  const tipo = amenazaDe(t);
  if (RE_EMERGENCIA.test(t)) {
    const extra = tipo ? ` ${consejosAmenaza(tipo).durante[0]}` : '';
    return fin({ texto: `Si hay peligro para su vida o la de alguien, llame YA al 123 (emergencias).${extra} Diga su dirección y cuántas personas están en peligro.`, intencion: 'emergencia' });
  }
  const ubicado = await barrioDelTexto(datos, crudo);
  const barrioTexto = ubicado?.barrio ?? null;
  const barrio = barrioTexto ?? barrioInscrito;
  if (ubicado?.candidatos) {
    return fin({ texto: `Por la ${ubicado.direccion?.split(' #')[0] ?? 'vía'} pasan varios barrios: ${ubicado.candidatos.join(', ')}. Escríbame RIESGO y el nombre de su barrio.`, intencion: 'elegir_barrio' });
  }
  if (ubicado?.sin_coincidencia && !barrioInscrito) {
    return fin({ texto: 'No encontramos esa dirección en los datos del territorio. Escríbame RIESGO y el nombre de su barrio.', intencion: 'pedir_barrio' });
  }
  if (RE_REPORTE.test(t)) return fin({ texto: 'Escriba REPORTAR y lo hacemos aquí mismo (es anónimo y le damos un radicado), o use la opción «Reportar» de la página de AlertMe. Si hay peligro, llame al 123.', intencion: 'reportar' });
  if (RE_ALERTA.test(t) && !tipo) return fin(await respuestaAlerta(datos, canal, barrio));
  // Una pregunta abierta sobre la amenaza («¿por qué se inundan…?») va primero a la IA; si no responde, consejos.
  if (tipo && !RE_RIESGO.test(t) && ia && RE_PREGUNTA.test(t.replace(/^[¿¡\s]+/, ''))) {
    const r = await preguntar(datos, crudo, canal, ms, turnos);
    // Si la IA no encuentra el dato, sirve más decir qué hacer que «no hay información».
    if (r && !/no est[aá] en la informaci[oó]n/i.test(r.texto)) return fin({ texto: r.texto, intencion: 'pregunta', origen: r.origen, modelo: r.modelo });
  }
  // «¿qué hago si el arroyo se crece frente a mi casa?» pide qué hacer, aunque diga «mi casa».
  if (tipo && (!RE_RIESGO.test(t) || /\b(que (hago|hacemos|hacer|debo)|como me protejo)\b/.test(t))) return fin(respuestaConsejos(canal, tipo, t));
  if (barrioTexto || (RE_RIESGO.test(t) && barrio)) {
    const r = await respuestaBarrio(datos, canal, barrio);
    if (r) return fin(r);
  }
  if (RE_RIESGO.test(t)) return fin({ texto: 'Escríbame el nombre de su barrio o su dirección (por ejemplo: Calle 60 # 28-12) y le digo su nivel de riesgo.', intencion: 'pedir_barrio' });
  if (ia) {
    const r = await preguntar(datos, crudo, canal, ms, turnos);
    if (r) return fin({ texto: r.texto, intencion: 'pregunta', origen: r.origen, modelo: r.modelo });
  }
  return fin({ texto: `No le entendí. ${MENU.sms.replace(/^AlertMe \(Gestion del Riesgo\)\. /, '')}`, intencion: 'no_entendido' });
}

// ------------------------------------------------------------------ llamada: menú por teclado
export const OPCIONES_VOZ = {
  1: 'riesgo de su barrio y alerta por lluvia',
  2: 'qué hacer en una inundación',
  3: 'qué hacer en un deslizamiento',
  4: 'qué hacer en un incendio',
};
export const MENU_VOZ = 'Hola, le habla AlertMe, de la Oficina de Gestión del Riesgo. '
  + Object.entries(OPCIONES_VOZ).map(([k, v]) => `Para ${v}, marque ${k}.`).join(' ')
  + ' Para repetir, marque 9. Si hay peligro para su vida, cuelgue y llame al uno, dos, tres.';

/** Texto que lee la voz para una opción del menú. */
export async function respuestaVoz(datos, digito, { barrioInscrito = null } = {}) {
  const d = String(digito ?? '').trim();
  let r;
  if (d === '1') r = await respuestaAlerta(datos, 'llamada', barrioInscrito);
  else if (d === '2') r = respuestaConsejos('llamada', 'inundacion', 'ahora');
  else if (d === '3') r = respuestaConsejos('llamada', 'deslizamiento', 'ahora');
  else if (d === '4') r = respuestaConsejos('llamada', 'incendio_forestal', 'ahora');
  else return { texto: MENU_VOZ, intencion: 'menu', origen: 'reglas' };
  const texto = formatoCanal('llamada', r.texto).replace(/\b123\b/g, 'uno, dos, tres');
  return { ...r, origen: 'reglas', texto: `${texto} Para volver al menú, marque 9.` };
}
