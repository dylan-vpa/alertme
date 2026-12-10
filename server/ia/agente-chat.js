// Herramientas en el chat (server/ia/herramientas.js) con los dos motores de QVAC:
//  - QVAC Fabric del evento (si es el proveedor elegido y está listo): tools nativas con tool_choice auto.
//    La pregunta solo sale si no trae datos de un inmueble u hogar (la misma regla que aptaFabric).
//  - Modelo local (Qwen3 en CPU): decidirLocal con una línea JSON validada con el mismo esquema.
// Sin ninguno de los dos (o si tardan más de AGENTE_CHAT_MS) no se usa herramienta y el chat sigue como siempre.
// Nunca se inventa una llamada: todo pasa por validar() y ejecutar() con el rol de la petición.
import * as qvac from './qvac.js';
import { aptaFabric, decidirFabric, estadoFabric } from './fabric.js';
import { decidirLocal, ejecutar, interpretarFabric, paraFabric } from './herramientas.js';

const LIMITE_MS = () => Number(process.env.AGENTE_CHAT_MS) || 15_000;

// Solo se consulta al modelo cuando la pregunta suena a una acción o a un dato puntual: así una pregunta
// general (normas, guías) no paga la latencia de la decisión.
const RE_ACCION = /\b(abr[aei]\w*|muestr\w*|ens[eé][nñ]\w*|ll[eé]v\w*|prepar\w*|redact\w*|avis\w*|borrador|panel|tablero|plan de|clima|pron[oó]stico|llover\w*|Z[A-Z]-\d{2}|INM-\d{3,5})\b/i;
export const pideHerramienta = (texto) => RE_ACCION.test(String(texto || ''));

const NOMBRE_PANEL = { chat: 'Asistente', mapa: 'Mapa', plan: 'Plan por zona', indicadores: 'Indicadores', lluvia: 'Alerta por lluvia', calidad: 'Calidad de datos', prioridad: 'Lista priorizada', config: 'Configuración' };

const SISTEMA_FABRIC = 'Eres el agente de AlertMe (gestión del riesgo en Barranquilla). Si la pregunta necesita una herramienta, llama UNA. Usa solo códigos de zona que aparezcan en la pregunta. Si piden abrir, mostrar o llevar a un panel o tablero, usa abrir_panel. Si ninguna sirve, responde sin herramienta.';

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

const PANEL_DE = [[/configuracion/, 'config'], [/lista|priorizad/, 'prioridad'], [/indicadores|meta/, 'indicadores'], [/lluvia/, 'lluvia'],
  [/calidad/, 'calidad'], [/plan/, 'plan'], [/mapa/, 'mapa']];
const sinTildes = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/**
 * Respaldo sin modelo (IA apagada o sin respuesta) para una acción explícita: abre el panel nombrado o prepara
 * el borrador con la zona escrita. No adivina: sin panel o sin zona y canal claros, no hay herramienta.
 */
export function decidirPorReglas(texto) {
  const q = sinTildes(texto);
  const zona = String(texto).toUpperCase().match(/\bZ[A-Z]-\d{2}\b/)?.[0];
  if (/\b(prepar\w*|redact\w*)\b/.test(q) && /\b(aviso|borrador)\b/.test(q)) {
    const canal = /whats/.test(q) ? 'whatsapp' : /\bsms\b|mensaje de texto/.test(q) ? 'sms' : /llamada|\bvoz\b/.test(q) ? 'voz' : null;
    return zona && canal ? { herramienta: 'preparar_aviso', argumentos: { id_zona: zona, canal } } : null;
  }
  const panel = PANEL_DE.find(([re]) => re.test(q))?.[1];
  return panel ? { herramienta: 'abrir_panel', argumentos: { panel, ...(zona ? { id_zona: zona } : {}) } } : null;
}

/** Decide y ejecuta. Devuelve null si no hay herramienta; si la hay, { decision, ejecucion }. `reglas`: acción explícita. */
export async function usarHerramienta(texto, ctx, op = {}) {
  if (!op.reglas && !pideHerramienta(texto)) return null;
  let decision = await decidir(texto, ctx.rol, op);
  // Acción explícita sin llamada válida (sin modelo, o el modelo no dio un JSON válido): reglas fijas.
  if (!decision.llamada && op.reglas) {
    const llamada = decidirPorReglas(texto);
    if (llamada) decision = { motor: 'reglas', llamada, ms: decision.ms, ...(decision.motor ? { intento: decision.motor } : {}) };
  }
  if (decision.error) console.warn(`[agente-chat] sin herramienta (${decision.motor ?? 'sin motor'}): ${decision.error}`);
  if (!decision.llamada) return null;
  const ejecucion = await ejecutar(decision.llamada, ctx, { motor: decision.motor === 'fabric' ? 'fabric' : 'local' }); // reglas = local: nada sale del equipo
  console.log(`[agente-chat] ${ctx.rol} ${decision.motor} → ${decision.llamada.herramienta} ${JSON.stringify(decision.llamada.argumentos)} en ${decision.ms} ms`);
  return { decision, ejecucion };
}

/** Texto para el usuario con el resultado de una herramienta (sin pasar otra vez por el modelo). */
export function textoHerramienta(e) {
  if (!e.ok) return null;
  const r = e.resultado;
  switch (e.herramienta) {
    case 'abrir_panel':
      return r.abierto ? `Listo: abrí el panel «${NOMBRE_PANEL[r.accion.panel] ?? r.accion.panel}»${r.accion.id_zona ? ` en la zona ${r.accion.id_zona}` : ''}.` : `No pude abrir ese panel: ${r.motivo}.`;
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
