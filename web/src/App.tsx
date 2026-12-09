import { useEffect, useState } from 'react';
import { BarraLateral, BarraSuperior, type Vista } from './components/BarraSuperior';
import { SidebarInset, SidebarProvider } from './components/ui/sidebar';
import { VistaMapa } from './components/VistaMapa';
import { VistaChat } from './components/chat/VistaChat';
import { VistaPrioridad } from './components/VistaPrioridad';
import { VistaPlan } from './components/VistaPlan';
import { VistaIndicadores } from './components/VistaIndicadores';
import { VistaLluvia } from './components/VistaLluvia';
import { DetalleInmueble } from './components/DetalleInmueble';
import { VistaCalidad } from './components/VistaCalidad';
import { VistaConfig } from './components/VistaConfig';
import { VistaUsuarios } from './components/VistaUsuarios';
import { EVENTO_SESION_VENCIDA, RUTA_LOGIN, useSesion } from './lib/sesion';
import { VistaKB } from './components/VistaKB';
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
  // El rol sale de la sesión. Sin sesión es Ciudadanía, salvo en modo demo, donde se elige en el sidebar.
  const { sesion } = useSesion();
  const [rolDemo, setRol] = useState<Rol>(() => {
    const r = localStorage.getItem('rol');
    return r === 'funcionario' || r === 'campo' || r === 'publico' ? r : 'funcionario';
  });
  const rol: Rol = sesion?.autenticado ? sesion.rol : sesion?.demo ? rolDemo : 'publico';
  useEffect(() => {
    if (sesion?.debe_cambiar) window.location.assign(RUTA_LOGIN); // clave temporal: primero la cambia
    const vencida = () => window.location.assign(`${RUTA_LOGIN}?vencida=1`);
    window.addEventListener(EVENTO_SESION_VENCIDA, vencida);
    return () => window.removeEventListener(EVENTO_SESION_VENCIDA, vencida);
  }, [sesion]);
  const [vista, setVista] = useState<Vista>('chat');
  const [sel, setSel] = useState<string | null>(null);
  const [modelo, setModelo] = useState<Modelo | null>(null);
  useEffect(() => { api.modelo('funcionario').then(setModelo); }, []);
  const [d, setD] = useState<Datos>({ zonas: null, plan: [], indicadores: null, inmuebles: [], agregadosZona: [], agregadosBarrio: [] });

  useEffect(() => { localStorage.setItem('rol', rolDemo); }, [rolDemo]);

  useEffect(() => {
    if (!sesion) return; // espera a saber el rol: nunca pide datos con un rol que no es el suyo
    let vivo = true;
    setSel(null);
    // Al cambiar de rol se descartan de inmediato los inmuebles en memoria: cada rol recibe solo lo que puede ver
    // (campo: datos físicos y conteos; ciudadanía: nada por inmueble).
    setD((p) => ({ ...p, inmuebles: [] }));
    if ((rol !== 'funcionario' && (vista === 'prioridad' || vista === 'config' || vista === 'kb')) || (vista === 'usuarios' && !sesion.admin)) setVista('chat');
    Promise.all([
      api.zonas(rol), api.plan(rol), api.indicadores(rol), api.agregados(rol, 'zona'), api.agregados(rol, 'barrio'),
      rol !== 'publico' ? api.inmuebles(rol) : Promise.resolve([] as InmuebleRiesgo[]),
    ]).then(([zonas, plan, indicadores, agregadosZona, agregadosBarrio, inmuebles]) => {
      if (vivo) setD({ zonas, plan: [...plan].sort((a, b) => a.orden - b.orden), indicadores, agregadosZona, agregadosBarrio, inmuebles });
    });
    return () => { vivo = false; };
  }, [rol, sesion]); // eslint-disable-line react-hooks/exhaustive-deps

  const abrir = rol === 'funcionario' ? setSel : undefined;

  return (
    <SidebarProvider defaultOpen={typeof window === 'undefined' || window.innerWidth >= 1024} className="h-full min-h-0">
      <BarraLateral rol={rol} setRol={setRol} vista={vista} setVista={setVista} sesion={sesion} />
      <SidebarInset className="min-h-0 min-w-0 overflow-hidden">
      <BarraSuperior rol={rol} vista={vista} />
      <main className="relative min-h-0 flex-1">
        {vista === 'chat' && <VistaChat rol={rol} d={d} alInmueble={abrir} />}
        {vista === 'mapa' && <VistaMapa rol={rol} d={d} sel={sel} alInmueble={abrir} />}
        {vista === 'prioridad' && rol === 'funcionario' && <VistaPrioridad d={d} sel={sel} alInmueble={setSel} />}
        {vista === 'plan' && <VistaPlan rol={rol} d={d} />}
        {vista === 'indicadores' && <VistaIndicadores rol={rol} d={d} />}
        {vista === 'lluvia' && <VistaLluvia rol={rol} d={d} />}
        {vista === 'calidad' && <VistaCalidad rol={rol} />}
        {vista === 'kb' && rol === 'funcionario' && <VistaKB rol={rol} />}
        {vista === 'config' && rol === 'funcionario' && <VistaConfig rol={rol} />}
        {vista === 'usuarios' && sesion?.admin && sesion.usuario && <VistaUsuarios yo={sesion.usuario} />}
      </main>
      {rol === 'funcionario' && <DetalleInmueble rol={rol} id={sel} modelo={modelo} alCerrar={() => setSel(null)} />}
      </SidebarInset>
    </SidebarProvider>
  );
}
