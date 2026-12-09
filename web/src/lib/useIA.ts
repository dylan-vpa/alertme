import { useCallback, useEffect, useRef, useState } from 'react';
import { streamIA, type RutaIA } from './api';
import type { Rol } from './types';

export interface EstadoIA {
  estado: 'inactivo' | 'pensando' | 'escribiendo' | 'listo' | 'error';
  texto: string;
  fuentes: { n: number; fuente: string }[];
  ms: number | null;
  origen: 'api' | 'respaldo' | null;
  error: string | null;
}
const inicial: EstadoIA = { estado: 'inactivo', texto: '', fuentes: [], ms: null, origen: null, error: null };

export function useIA(ruta: RutaIA, rol: Rol) {
  const [s, setS] = useState<EstadoIA>(inicial);
  const ctl = useRef<AbortController | null>(null);

  const detener = useCallback(() => { ctl.current?.abort(); ctl.current = null; }, []);
  useEffect(() => detener, [detener]);

  const iniciar = useCallback(async (cuerpo: Record<string, string>) => {
    detener();
    const c = new AbortController(); ctl.current = c;
    setS({ ...inicial, estado: 'pensando' });
    const origen = await streamIA(ruta, cuerpo, rol, (ev) => {
      if (c.signal.aborted) return;
      setS((p) => {
        switch (ev.tipo) {
          case 'fuentes': return { ...p, fuentes: ev.fuentes };
          case 'texto': return { ...p, estado: 'escribiendo', texto: p.texto + ev.t };
          case 'fin': return { ...p, estado: 'listo', ms: ev.ms };
          case 'error': return { ...p, estado: 'error', error: ev.mensaje };
        }
      });
    }, c.signal);
    if (!c.signal.aborted) setS((p) => ({ ...p, origen, estado: p.estado === 'escribiendo' || p.estado === 'pensando' ? 'listo' : p.estado }));
  }, [ruta, rol, detener]);

  const reiniciar = useCallback(() => { detener(); setS(inicial); }, [detener]);
  return { ...s, iniciar, reiniciar, detener };
}
