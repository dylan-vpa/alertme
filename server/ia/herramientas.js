// Herramientas del agente de AlertMe: un solo registro que sirve a los dos motores de QVAC.
//
//  - QVAC Fabric (OpenAI-compatible): `tools` nativas. paraFabric(rol) da las definiciones y tool_choice;
//    acumularToolCalls() junta los trozos de `delta.tool_calls` del SSE; interpretarFabric() valida el resultado.
//  - Modelo local (Qwen3 1.7B en CPU): no hay tools nativas en el SDK, así que se le muestra el catálogo en el
//    sistema (promptLocal) y se le pide UNA línea JSON {"herramienta": …, "argumentos": {…}}; interpretarLocal()
//    la extrae y la valida con el mismo esquema. decidirLocal() hace las dos cosas con un generador inyectado.
//
// Reglas que no dependen del modelo (las aplica validar/ejecutar, nunca el prompt):
//  - Rol: cada herramienta dice qué roles de datos la pueden usar (funcionario, campo, publico).
//  - Privacidad: explicar_vivienda trabaja con datos de un inmueble y es `soloLocal`: nunca se ofrece a Fabric ni
//    su resultado sale del equipo (la misma regla que aptaFabric en fabric.js).
//  - preparar_aviso solo crea un BORRADOR con requiere_aprobacion: true. Ninguna herramienta envía mensajes.
//  - consultar_clima_zona usa la API de clima que se le pase en el contexto; sin ella responde «no disponible»
//    en vez de inventar datos.
import { randomUUID } from 'node:crypto';

const RE_ZONA = '^Z[A-Z]-\\d{2}$';
const RE_INMUEBLE = '^INM-\\d{3,5}$';

/** Paneles de la app (web/src/components/BarraSuperior.tsx → VISTAS) que el agente puede abrir, con quién los ve. */
export const PANELES = {
  chat: ['funcionario', 'campo', 'publico'],
  mapa: ['funcionario', 'campo', 'publico'],
  plan: ['funcionario', 'campo', 'publico'],
  indicadores: ['funcionario', 'campo', 'publico'],
  lluvia: ['funcionario', 'campo', 'publico'],
  calidad: ['funcionario', 'campo', 'publico'],
  prioridad: ['funcionario'],
  config: ['funcionario'],
};

export const CANALES_AVISO = ['whatsapp', 'sms', 'voz'];
const MAX_MENSAJE = 320;

const zonaDe = (datos, id) => datos.plan.find((z) => z.id_zona === id);
const amenaza = (t) => ({ inundacion: 'inundación', deslizamiento: 'deslizamiento', incendio_forestal: 'incendio forestal' }[t] || t);

export const HERRAMIENTAS = [
  {
    nombre: 'consultar_plan_zona',
    descripcion: 'Devuelve el plan de intervención de una zona de amenaza: orden, medida principal, personas cubiertas, inmuebles críticos antes y después, costo y umbral de lluvia.',
    parametros: {
      type: 'object',
      properties: { id_zona: { type: 'string', pattern: RE_ZONA, description: 'Código de la zona, p. ej. ZI-06' } },
      required: ['id_zona'], additionalProperties: false,
    },
    roles: ['funcionario'],
    efecto: 'lectura',
    ejecutar({ id_zona }, { datos }) {
      const z = zonaDe(datos, id_zona);
      if (!z) return { encontrado: false, motivo: `No existe la zona ${id_zona}` };
      return {
        encontrado: true, id_zona: z.id_zona, nombre: z.nombre_zona, amenaza: amenaza(z.tipo_amenaza), localidad: z.localidad,
        barrios: z.barrios, orden: z.orden, de: datos.plan.length, medida_principal: z.medida_principal,
        inmuebles: z.inmuebles, personas: z.personas, criticos: z.criticos, criticos_post: z.criticos_post,
        personas_vulnerables_criticas: z.personas_vulnerables_criticas, costo_total_cop: z.costo_total_cop,
        umbral_lluvia_mm_h: z.umbral_lluvia_mm_h ?? null, regla: z.regla,
        fuente: `Plan por zona ${z.id_zona} (modelo ${datos.modelo?.version ?? 'sin versión'})`,
      };
    },
  },
  {
    nombre: 'explicar_vivienda',
    descripcion: 'Explica el puntaje de riesgo de un inmueble: nivel, factores que más aportan, medida recomendada y puntaje después de la medida. Solo con el modelo local.',
    parametros: {
      type: 'object',
      properties: { id_inmueble: { type: 'string', pattern: RE_INMUEBLE, description: 'Código del inmueble, p. ej. INM-00291' } },
      required: ['id_inmueble'], additionalProperties: false,
    },
    roles: ['funcionario'],
    soloLocal: true,
    efecto: 'lectura',
    ejecutar({ id_inmueble }, { datos }) {
      const x = datos.inmuebles.find((i) => i.id_inmueble === id_inmueble);
      if (!x) return { encontrado: false, motivo: `No existe el inmueble ${id_inmueble}` };
      // Sin hogares, teléfonos ni documentos: solo lo que ya muestra la explicación del puntaje.
      return {
        encontrado: true, id_inmueble: x.id_inmueble, barrio: x.barrio, id_zona: x.id_zona, amenaza: amenaza(x.tipo_amenaza),
        puntaje: x.puntaje, nivel: x.nivel, posicion: x.posicion, de: datos.inmuebles.length,
        factores: x.contribuciones.slice(0, 3).map((c) => ({ factor: c.etiqueta, valor: c.valor ?? null, puntos: c.aporte })),
        medida: x.medida, puntaje_post: x.puntaje_post, nivel_post: x.nivel_post,
        fuente: `Modelo de riesgo, inmueble ${x.id_inmueble}`,
      };
    },
  },
  {
    nombre: 'abrir_panel',
    descripcion: 'Abre un panel de la app al lado del chat (mapa, plan por zona, indicadores, alerta por lluvia, lista priorizada, calidad de datos o configuración), opcionalmente centrado en una zona.',
    parametros: {
      type: 'object',
      properties: {
        panel: { type: 'string', enum: Object.keys(PANELES), description: 'Panel que se abre' },
        id_zona: { type: 'string', pattern: RE_ZONA, description: 'Zona en la que se centra el panel (opcional)' },
      },
      required: ['panel'], additionalProperties: false,
    },
    roles: ['funcionario', 'campo', 'publico'],
    efecto: 'interfaz',
    ejecutar({ panel, id_zona }, { rol, datos }) {
      if (!PANELES[panel].includes(rol)) return { abierto: false, motivo: `El panel ${panel} no está disponible para este rol` };
      if (id_zona && !zonaDe(datos, id_zona)) return { abierto: false, motivo: `No existe la zona ${id_zona}` };
      // La interfaz ejecuta la acción; el servidor solo la valida.
      return { abierto: true, accion: { tipo: 'abrir_panel', panel, ...(id_zona ? { id_zona } : {}) } };
    },
  },
  {
    nombre: 'consultar_clima_zona',
    descripcion: 'Consulta la lluvia actual y el pronóstico de una zona frente a su umbral de alerta.',
    parametros: {
      type: 'object',
      properties: { id_zona: { type: 'string', pattern: RE_ZONA, description: 'Código de la zona, p. ej. ZI-06' } },
      required: ['id_zona'], additionalProperties: false,
    },
    roles: ['funcionario', 'campo'],
    efecto: 'lectura',
    async ejecutar({ id_zona }, { datos, clima }) {
      const z = zonaDe(datos, id_zona);
      if (!z) return { disponible: false, motivo: `No existe la zona ${id_zona}` };
      if (typeof clima?.zona !== 'function') return { disponible: false, motivo: 'El servicio de clima todavía no está conectado.' };
      const c = await clima.zona(id_zona);
      return { disponible: true, id_zona, umbral_lluvia_mm_h: z.umbral_lluvia_mm_h ?? null, ...c };
    },
  },
  {
    nombre: 'preparar_aviso',
    descripcion: 'Prepara el BORRADOR de un aviso a la comunidad de una zona por WhatsApp, SMS o llamada de voz. No envía nada: el borrador queda pendiente de aprobación por una persona de Prevención.',
    parametros: {
      type: 'object',
      properties: {
        id_zona: { type: 'string', pattern: RE_ZONA, description: 'Zona a la que va el aviso' },
        canal: { type: 'string', enum: CANALES_AVISO, description: 'Canal del aviso' },
        mensaje: { type: 'string', maxLength: MAX_MENSAJE, description: 'Texto del aviso (opcional; si falta se usa la plantilla de la zona)' },
      },
      required: ['id_zona', 'canal'], additionalProperties: false,
    },
    roles: ['funcionario'],
    efecto: 'borrador',
    ejecutar({ id_zona, canal, mensaje }, { datos, ahora = Date.now }) {
      const z = zonaDe(datos, id_zona);
      if (!z) return { creado: false, motivo: `No existe la zona ${id_zona}` };
      const texto = (mensaje?.trim() || `AlertMe · Gestión del Riesgo: alerta por ${amenaza(z.tipo_amenaza)} en ${z.nombre_zona}. ` +
        'Siga las indicaciones de las autoridades y tenga lista su mochila de emergencia. Emergencias: 123.').slice(0, MAX_MENSAJE);
      return {
        creado: true,
        borrador: {
          id: randomUUID(), estado: 'borrador', requiere_aprobacion: true, enviado: false,
          id_zona, zona: z.nombre_zona, barrios: z.barrios, canal, mensaje: texto, creado_en: new Date(ahora()).toISOString(),
        },
      };
    },
  },
];

const POR_NOMBRE = new Map(HERRAMIENTAS.map((h) => [h.nombre, h]));
export const herramienta = (nombre) => POR_NOMBRE.get(nombre);
export const disponibles = (rol, { motor = 'local' } = {}) =>
  HERRAMIENTAS.filter((h) => h.roles.includes(rol) && !(motor === 'fabric' && h.soloLocal));

// ---------- Validación (subconjunto de JSON Schema que usan las definiciones de arriba) ----------
export function validar(nombre, argumentos, rol, { motor = 'local' } = {}) {
  const h = herramienta(nombre);
  if (!h) return { ok: false, error: `No existe la herramienta ${nombre}` };
  if (!h.roles.includes(rol)) return { ok: false, error: `El rol ${rol} no puede usar ${nombre}` };
  if (motor === 'fabric' && h.soloLocal) return { ok: false, error: `${nombre} solo corre con el modelo local` };
  if (!argumentos || typeof argumentos !== 'object' || Array.isArray(argumentos)) return { ok: false, error: 'Los argumentos deben ser un objeto' };
  const { properties, required = [] } = h.parametros;
  for (const k of required) if (argumentos[k] == null || argumentos[k] === '') return { ok: false, error: `Falta ${k}` };
  const limpios = {};
  for (const [k, v] of Object.entries(argumentos)) {
    const p = properties[k];
    if (!p) return { ok: false, error: `Argumento no permitido: ${k}` };
    if (v == null) continue;
    if (p.type === 'string' && typeof v !== 'string') return { ok: false, error: `${k} debe ser texto` };
    const s = String(v).trim();
    if (p.enum && !p.enum.includes(s)) return { ok: false, error: `${k} debe ser uno de: ${p.enum.join(', ')}` };
    if (p.pattern && !new RegExp(p.pattern).test(s)) return { ok: false, error: `${k} no tiene el formato esperado` };
    if (p.maxLength && s.length > p.maxLength) return { ok: false, error: `${k} pasa de ${p.maxLength} caracteres` };
    limpios[k] = s;
  }
  return { ok: true, llamada: { herramienta: nombre, argumentos: limpios } };
}

/** Ejecuta una llamada ya validada. ctx: { datos, rol, clima?, ahora? }. */
export async function ejecutar(llamada, ctx, { motor = 'local' } = {}) {
  const v = validar(llamada.herramienta, llamada.argumentos, ctx.rol, { motor });
  if (!v.ok) return { herramienta: llamada.herramienta, ok: false, error: v.error };
  const h = herramienta(v.llamada.herramienta);
  const resultado = await h.ejecutar(v.llamada.argumentos, ctx);
  return { herramienta: h.nombre, ok: true, efecto: h.efecto, soloLocal: !!h.soloLocal, argumentos: v.llamada.argumentos, resultado };
}

// ---------- QVAC Fabric: tools nativas ----------
/** Campos para el cuerpo de /v1/chat/completions: { tools, tool_choice }. Sin herramientas para el rol, {}. */
export function paraFabric(rol) {
  const hs = disponibles(rol, { motor: 'fabric' });
  if (!hs.length) return {};
  return {
    tools: hs.map((h) => ({ type: 'function', function: { name: h.nombre, description: h.descripcion, parameters: h.parametros } })),
    tool_choice: 'auto',
  };
}

/** Junta los trozos de `choices[0].delta.tool_calls` que llegan por SSE (vienen por índice y con argumentos partidos). */
export function acumularToolCalls(acum, trozos = []) {
  for (const t of trozos) {
    const i = t.index ?? acum.length;
    const a = (acum[i] ||= { id: null, nombre: '', argumentos: '' });
    if (t.id) a.id = t.id;
    if (t.function?.name) a.nombre += t.function.name;
    if (t.function?.arguments) a.argumentos += t.function.arguments;
  }
  return acum;
}

/** Valida las tool_calls de Fabric (acumuladas o del mensaje final { function: { name, arguments } }). */
export function interpretarFabric(calls, rol) {
  return (calls || []).map((c) => {
    const nombre = c.nombre ?? c.function?.name;
    const crudo = c.argumentos ?? c.function?.arguments ?? '{}';
    let args;
    try { args = typeof crudo === 'string' ? JSON.parse(crudo || '{}') : crudo; } catch { return { ok: false, id: c.id ?? null, error: `Argumentos inválidos para ${nombre}` }; }
    return { id: c.id ?? null, ...validar(nombre, args, rol, { motor: 'fabric' }) };
  });
}

// ---------- Modelo local: JSON estructurado ----------
const firma = (h) => Object.entries(h.parametros.properties)
  .map(([k, p]) => `${k}${h.parametros.required.includes(k) ? '' : '?'}: ${p.enum ? p.enum.join('|') : p.description || p.type}`).join(', ');

export function promptLocal(rol) {
  const hs = disponibles(rol, { motor: 'local' });
  return `Eres el agente de AlertMe. Decide si la pregunta del usuario necesita UNA de estas herramientas:
${hs.map((h) => `- ${h.nombre}(${firma(h)}): ${h.descripcion}`).join('\n')}
Responde SOLO con una línea JSON, sin texto antes ni después:
{"herramienta": "<nombre>", "argumentos": {…}}
Si ninguna sirve: {"herramienta": null}
Si piden abrir, mostrar o llevar a un panel o tablero, usa abrir_panel (con id_zona si nombran una zona).
Usa solo códigos que aparezcan en la pregunta (zonas como ZI-06, inmuebles como INM-00291). No inventes códigos.`;
}

/** Saca el primer objeto JSON de la respuesta del modelo local (tolera <think>, bloques ``` y texto alrededor). */
export function extraerJson(texto) {
  const t = String(texto || '').replace(/<think>[\s\S]*?(<\/think>|$)/g, '').replace(/```(?:json)?/g, '');
  const ini = t.indexOf('{');
  if (ini < 0) return null;
  let prof = 0, enTexto = false, escape = false;
  for (let i = ini; i < t.length; i++) {
    const c = t[i];
    if (enTexto) { if (escape) escape = false; else if (c === '\\') escape = true; else if (c === '"') enTexto = false; continue; }
    if (c === '"') enTexto = true;
    else if (c === '{') prof++;
    else if (c === '}' && --prof === 0) { try { return JSON.parse(t.slice(ini, i + 1)); } catch { return null; } }
  }
  return null;
}

/** { ok: true, llamada | null } si el JSON es válido (null = sin herramienta); { ok: false, error } si no. */
export function interpretarLocal(texto, rol) {
  const j = extraerJson(texto);
  if (!j || typeof j !== 'object') return { ok: false, error: 'La respuesta no trae un JSON válido' };
  if (j.herramienta == null) return { ok: true, llamada: null };
  return validar(String(j.herramienta), j.argumentos ?? {}, rol, { motor: 'local' });
}

/**
 * Decide con el modelo local. `generar({ sistema, usuario, predict })` devuelve el texto (p. ej. qvac.generar con
 * remoto:false). Un reintento si el JSON no valida, con el error; si vuelve a fallar, sin herramienta.
 */
export async function decidirLocal(pregunta, rol, generar, { intentos = 2 } = {}) {
  const sistema = promptLocal(rol);
  let usuario = pregunta, ultimo;
  for (let i = 0; i < intentos; i++) {
    ultimo = interpretarLocal(await generar({ sistema, usuario, predict: 120 }), rol);
    if (ultimo.ok) return ultimo;
    usuario = `${pregunta}\n\n(Tu respuesta anterior no sirvió: ${ultimo.error}. Responde solo la línea JSON.)`;
  }
  return { ok: false, llamada: null, error: ultimo.error };
}
