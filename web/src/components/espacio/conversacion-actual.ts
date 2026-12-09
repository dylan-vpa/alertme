// Conversación abierta en el Asistente: elegir, empezar una nueva y guardar mensajes y paneles.
// Una conversación nueva no se guarda hasta su primer mensaje (como en ChatGPT).
import { useCallback, useEffect, useRef, useState } from 'react';
import type { MensajeChat } from '@/lib/chat';
import { tituloDe, type Historial } from '@/lib/conversaciones';
import type { Rol } from '@/lib/types';
import type { EstadoPaneles } from './PanelesFlotantes';

export interface ConversacionActual { clave: string; id: string | null; titulo: string; mensajes: MensajeChat[]; cargando: boolean }

let contador = 0;
const vacia = (): ConversacionActual => ({ clave: `nueva-${++contador}`, id: null, titulo: 'Nueva conversación', mensajes: [], cargando: false });

export function useConversacionActual(historial: Historial, paneles: EstadoPaneles, rol: Rol) {
  const [conv, setConv] = useState<ConversacionActual>(vacia);
  const id = useRef<string | null>(null);
  const creando = useRef<Promise<string | null> | null>(null);
  const ultimo = useRef('[]');
  const ultimosPaneles = useRef('[]');
  const pedido = useRef(0);
  const { crear, actualizar, obtener } = historial;

  const reiniciar = useCallback((c: ConversacionActual, mensajes: MensajeChat[], panelesJson: string) => {
    id.current = c.id; creando.current = null;
    ultimo.current = JSON.stringify(mensajes); ultimosPaneles.current = panelesJson;
    setConv(c);
  }, []);

  const nueva = useCallback(() => {
    pedido.current++;
    reiniciar(vacia(), [], '[]');
    paneles.restaurar([]);
  }, [reiniciar, paneles.restaurar]); // eslint-disable-line react-hooks/exhaustive-deps

  // Otro rol (o el historial pasó a otro almacén): empieza de cero.
  useEffect(() => { nueva(); }, [rol, historial.modo]); // eslint-disable-line react-hooks/exhaustive-deps

  const elegir = useCallback(async (cid: string) => {
    if (cid === id.current) return;
    const n = ++pedido.current;
    setConv((c) => ({ ...c, cargando: true }));
    try {
      const c = await obtener(cid);
      if (n !== pedido.current) return;
      reiniciar({ clave: c.id, id: c.id, titulo: c.titulo, mensajes: c.mensajes, cargando: false }, c.mensajes, JSON.stringify(c.paneles));
      paneles.restaurar(c.paneles);
    } catch {
      if (n === pedido.current) setConv((c) => ({ ...c, cargando: false }));
    }
  }, [obtener, reiniciar, paneles.restaurar]); // eslint-disable-line react-hooks/exhaustive-deps

  /** La crea en el primer guardado; las siguientes veces solo la actualiza. */
  const asegurar = useCallback((ms: MensajeChat[]): Promise<string | null> => {
    if (id.current) return Promise.resolve(id.current);
    if (!creando.current) {
      const n = pedido.current;
      const titulo = tituloDe(ms);
      creando.current = crear({ titulo, mensajes: ms, paneles: paneles.abiertos })
        .then((c) => {
          if (n !== pedido.current) return null;
          id.current = c.id;
          ultimosPaneles.current = JSON.stringify(c.paneles);
          setConv((x) => ({ ...x, id: c.id, titulo: c.titulo }));
          return c.id;
        })
        .catch(() => { creando.current = null; return null; });
      return creando.current.then(() => null); // la creación ya llevó estos mensajes
    }
    return creando.current;
  }, [crear, paneles.abiertos]);

  const guardar = useCallback((ms: MensajeChat[]) => {
    if (!ms.length || !historial.listo) return;
    const json = JSON.stringify(ms);
    if (json === ultimo.current) return;
    ultimo.current = json;
    setConv((c) => ({ ...c, mensajes: ms }));
    const n = pedido.current;
    asegurar(ms).then((cid) => { if (cid && n === pedido.current) actualizar(cid, { mensajes: ms }).catch(() => {}); });
  }, [asegurar, actualizar, historial.listo]);

  // Los paneles abiertos quedan guardados con la conversación (solo si ya existe).
  useEffect(() => {
    const json = JSON.stringify(paneles.abiertos);
    if (json === ultimosPaneles.current || !id.current) return;
    const cid = id.current;
    const t = setTimeout(() => { ultimosPaneles.current = json; actualizar(cid, { paneles: paneles.abiertos }).catch(() => {}); }, 400);
    return () => clearTimeout(t);
  }, [paneles.abiertos, actualizar]);

  // Renombrada desde la barra lateral: el título del encabezado la sigue.
  const meta = historial.lista.find((x) => x.id === conv.id);
  const titulo = meta?.titulo ?? conv.titulo;

  /** Se borró desde la barra: si era la abierta, empieza una nueva. */
  const alBorrada = useCallback((cid: string) => { if (cid === id.current) nueva(); }, [nueva]);

  return { conv: { ...conv, titulo }, nueva, elegir, guardar, alBorrada };
}
