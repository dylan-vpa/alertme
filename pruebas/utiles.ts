import type { APIRequestContext } from '@playwright/test';

export type Rol = 'funcionario' | 'campo' | 'publico';
export const H = (rol: Rol) => ({ 'X-Rol': rol });

/** Preguntas sugeridas del chat, tal como aparecen en la interfaz (web/src/components/chat/VistaChat.tsx). */
export const PREGUNTAS = {
  inundacion: 'Muéstrame las zonas de inundación',
  inmueble: '¿Por qué INM-00352 es crítico?',
  sanIsidro: 'Plan para San Isidro',
  meta: '¿Cómo vamos con la meta?',
  lluvia47: '¿Qué pasa si llueve 47 mm?',
  desborde: '¿Hasta dónde llega si se desborda San Isidro?',
} as const;

/** Lee un cuerpo NDJSON (rutas /api/ia/*). */
export function ndjson(texto: string) {
  return texto.split('\n').filter(Boolean).map((l) => JSON.parse(l));
}

/** Partes del stream UI del AI SDK (SSE: líneas `data: {...}`) de POST /api/chat. */
export function partesSSE(texto: string) {
  return texto.split('\n').filter((l) => l.startsWith('data: ') && l !== 'data: [DONE]').map((l) => JSON.parse(l.slice(6)));
}

export async function chat(request: APIRequestContext, rol: Rol, texto: string) {
  const r = await request.post('/api/chat', {
    headers: H(rol),
    data: { messages: [{ id: 'u1', role: 'user', parts: [{ type: 'text', text: texto }] }] },
    timeout: 240_000,
  });
  const cuerpo = await r.text();
  const partes = r.ok() ? partesSSE(cuerpo) : [];
  const de = (tipo: string) => partes.filter((p) => p.type === tipo);
  return {
    status: r.status(), cuerpo, partes,
    accion: de('data-accion')[0]?.data,
    tarjeta: de('data-tarjeta')[0]?.data,
    fuentes: de('data-fuentes')[0]?.data,
    texto: de('text-delta').map((p) => p.delta).join(''),
    inicio: de('start')[0]?.messageMetadata,
    fin: de('finish')[0]?.messageMetadata,
  };
}

/** Busca identificadores de inmueble, de hogar o teléfonos en cualquier texto. */
export const RE_PRIVADO = /INM-\d{3,5}|HOG-\d+|id_hogar|telefono/i;
