import { useEffect, useState } from 'react';
import { BarraSuperior, type Vista } from './components/BarraSuperior';
import { VistaMapa } from './components/VistaMapa';
import { VistaChat } from './components/chat/VistaChat';
import { VistaPrioridad } from './components/VistaPrioridad';
import { VistaPlan } from './components/VistaPlan';
import { VistaIndicadores } from './components/VistaIndicadores';
import { VistaLluvia } from './components/VistaLluvia';
import { DetalleInmueble } from './components/DetalleInmueble';
import { api } from './lib/api';
import type { Agregado, Indicadores, InmuebleRiesgo, Modelo, Rol, ZonaPlan } from './lib/types';

export interface Datos {
  zonas: GeoJSON.FeatureCollection | null;
  plan: ZonaPlan[];
  indicadores: Indicadores | null;
  inmuebles: InmuebleRiesgo[];
  agregadosZona: Agregado[];
  agregadosBarrio: Agregado[];
}

export default function App() {
  const [rol, setRol] = useState<Rol>(() => (localStorage.getItem('rol') as Rol) || 'funcionario');
  const [vista, setVista] = useState<Vista>('chat');
  const [sel, setSel] = useState<string | null>(null);
  const [modelo, setModelo] = useState<Modelo | null>(null);
  useEffect(() => { api.modelo('funcionario').then(setModelo); }, []);
  const [d, setD] = useState<Datos>({ zonas: null, plan: [], indicadores: null, inmuebles: [], agregadosZona: [], agregadosBarrio: [] });

  useEffect(() => { localStorage.setItem('rol', rol); }, [rol]);

  useEffect(() => {
    let vivo = true;
    setSel(null);
    // Al pasar a consulta pública se descartan de inmediato los inmuebles que hubiera en memoria.
    if (rol !== 'funcionario') setD((p) => ({ ...p, inmuebles: [] }));
    if (rol === 'publico' && vista === 'prioridad') setVista('chat');
    Promise.all([
      api.zonas(rol), api.plan(rol), api.indicadores(rol), api.agregados(rol, 'zona'), api.agregados(rol, 'barrio'),
      rol === 'funcionario' ? api.inmuebles(rol) : Promise.resolve([] as InmuebleRiesgo[]),
    ]).then(([zonas, plan, indicadores, agregadosZona, agregadosBarrio, inmuebles]) => {
      if (vivo) setD({ zonas, plan: [...plan].sort((a, b) => a.orden - b.orden), indicadores, agregadosZona, agregadosBarrio, inmuebles });
    });
    return () => { vivo = false; };
  }, [rol]);

  const abrir = rol === 'funcionario' ? setSel : undefined;

  return (
    <div className="flex h-full flex-col">
      <BarraSuperior rol={rol} setRol={setRol} vista={vista} setVista={setVista} />
      <main className="relative min-h-0 flex-1">
        {vista === 'chat' && <VistaChat rol={rol} d={d} alInmueble={abrir} />}
        {vista === 'mapa' && <VistaMapa rol={rol} d={d} sel={sel} alInmueble={abrir} />}
        {vista === 'prioridad' && rol === 'funcionario' && <VistaPrioridad d={d} sel={sel} alInmueble={setSel} />}
        {vista === 'plan' && <VistaPlan rol={rol} d={d} />}
        {vista === 'indicadores' && <VistaIndicadores rol={rol} d={d} />}
        {vista === 'lluvia' && <VistaLluvia rol={rol} d={d} />}
      </main>
      {rol === 'funcionario' && <DetalleInmueble rol={rol} id={sel} modelo={modelo} alCerrar={() => setSel(null)} />}
    </div>
  );
}
