// Memoria corta de la conversación por número (solo en RAM, 2 horas, máx. 8 turnos): las alertas que se le enviaron y
// lo que se habló. Sirve para que el agente entienda respuestas cortas como «¿sí?» o «¿y qué hago?» después de una
// alerta. Nunca se guarda en disco y la IA nunca ve el número, solo los textos.
const VIDA_MS = 2 * 60 * 60_000;
const MAX_TURNOS = 8;
const conversaciones = new Map(); // telefono → [{ rol: 'alerta' | 'ciudadano' | 'agente', texto, t }]

export function anotar(telefono, rol, texto, ahora = Date.now()) {
  if (!telefono || !texto) return;
  const turnos = (conversaciones.get(telefono) ?? []).filter((x) => ahora - x.t < VIDA_MS);
  turnos.push({ rol, texto: String(texto).replace(/^PRUEBA\.\s*/, '').slice(0, 600), t: ahora });
  conversaciones.delete(telefono);
  conversaciones.set(telefono, turnos.slice(-MAX_TURNOS));
  if (conversaciones.size > 5000) conversaciones.delete(conversaciones.keys().next().value);
}

export function historial(telefono, ahora = Date.now()) {
  return (conversaciones.get(telefono) ?? []).filter((x) => ahora - x.t < VIDA_MS);
}

/** Texto para la IA con lo hablado antes (sin el número). */
export function contextoConversacion(turnos) {
  if (!turnos?.length) return '';
  const quien = { alerta: 'Alerta que le enviamos', ciudadano: 'Ciudadano', agente: 'AlertMe' };
  return 'Conversación previa con esta persona (úsala para entender su mensaje; no la repitas):\n'
    + turnos.map((x) => `${quien[x.rol] ?? x.rol}: ${x.texto}`).join('\n');
}

export function olvidarTodo() { conversaciones.clear(); }
