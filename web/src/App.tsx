import { useCallback, useEffect, useRef, useState } from 'react';
import { MotionConfig } from 'motion/react';
import { BarraLateral, BarraSuperior, type Vista } from './components/BarraSuperior';
import { SidebarInset, SidebarProvider } from './components/ui/sidebar';
import { VistaChat, type ControlChat, type EstadoMapa } from './components/chat/VistaChat';
import { DetalleInmueble } from './components/DetalleInmueble';
import { VistaConfig } from './components/VistaConfig';
import { VistaUsuarios } from './components/VistaUsuarios';
import { PanelesFlotantes, usePanelesAbiertos } from './components/espacio/PanelesFlotantes';
import { Paleta } from './components/espacio/Paleta';
import { useConversacionActual } from './components/espacio/conversacion-actual';
import './components/espacio/paneles-base';
import './components/campanas/paneles-campanas';
import './components/ciudadania/paneles-ciudadania';
import { PanelCiudadania } from './components/ciudadania/PanelCiudadania';
import { EVENTO_SESION_VENCIDA, RUTA_LOGIN, useSesion } from './lib/sesion';
import { useConversaciones } from './lib/conversaciones';
import { puedeVer, type ParamsPanel } from './lib/paneles';
import { api } from './lib/api';
import { useTemaOscuro } from './lib/tema';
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
  // La app es solo para el equipo (Prevención y Campo). El rol sale de la sesión; en modo demo se elige en el sidebar.
  // Sin sesión y sin modo demo se va al ingreso: la ciudadanía usa la página pública (/), SMS, WhatsApp y llamada.
  const { sesion } = useSesion();
  useTemaOscuro();
  const [rolDemo, setRol] = useState<Rol>(() => {
    const r = localStorage.getItem('rol');
    return r === 'funcionario' || r === 'campo' ? r : 'funcionario';
  });
  const sinAcceso = !!sesion && !sesion.autenticado && !sesion.demo;
  const rol: Rol = sesion?.autenticado ? sesion.rol : rolDemo;
  useEffect(() => {
    if (sinAcceso) window.location.replace(RUTA_LOGIN);
    if (sesion?.debe_cambiar) window.location.assign(RUTA_LOGIN); // clave temporal: primero la cambia
    const vencida = () => window.location.assign(`${RUTA_LOGIN}?vencida=1`);
    window.addEventListener(EVENTO_SESION_VENCIDA, vencida);
    return () => window.removeEventListener(EVENTO_SESION_VENCIDA, vencida);
  }, [sesion]);
  const [vista, setVista] = useState<Vista>('asistente');
  const [sel, setSel] = useState<string | null>(null);
  const [modelo, setModelo] = useState<Modelo | null>(null);
  useEffect(() => { api.modelo('funcionario').then(setModelo); }, []);
  const [d, setD] = useState<Datos>({ zonas: null, plan: [], indicadores: null, inmuebles: [], agregadosZona: [], agregadosBarrio: [] });

  useEffect(() => { localStorage.setItem('rol', rolDemo); }, [rolDemo]);

  useEffect(() => {
    if (!sesion || sinAcceso) return; // espera a saber el rol: nunca pide datos con un rol que no es el suyo
    let vivo = true;
    setSel(null);
    // Al cambiar de rol se descartan de inmediato los inmuebles en memoria: cada rol recibe solo lo que puede ver
    // (campo: datos físicos y conteos; ciudadanía: nada por inmueble).
    setD((p) => ({ ...p, inmuebles: [] }));
    if ((rol !== 'funcionario' && (vista === 'config' || vista === 'ciudadania')) || (vista === 'usuarios' && !sesion.admin)) setVista('asistente');
    Promise.all([
      api.zonas(rol), api.plan(rol), api.indicadores(rol), api.agregados(rol, 'zona'), api.agregados(rol, 'barrio'),
      rol !== 'publico' ? api.inmuebles(rol) : Promise.resolve([] as InmuebleRiesgo[]),
    ]).then(([zonas, plan, indicadores, agregadosZona, agregadosBarrio, inmuebles]) => {
      if (vivo) setD({ zonas, plan: [...plan].sort((a, b) => a.orden - b.orden), indicadores, agregadosZona, agregadosBarrio, inmuebles });
    });
    return () => { vivo = false; };
  }, [rol, sesion]); // eslint-disable-line react-hooks/exhaustive-deps

  const abrir = rol === 'funcionario' ? setSel : undefined;

  /* ---------- espacio del Asistente: conversación, paneles sobre el mapa y paleta ---------- */
  const historial = useConversaciones(rol, sesion);
  const paneles = usePanelesAbiertos();
  const { conv, nueva, elegir, guardar, alBorrada } = useConversacionActual(historial, paneles, rol);
  const control = useRef<ControlChat | null>(null);
  // El mapa se abre, se cierra o se maximiza (y se recuerda en este navegador).
  const [estadoMapa, setEstadoMapaEstado] = useState<EstadoMapa>(() => {
    try { const v = localStorage.getItem('tp:mapa'); return v === 'cerrado' || v === 'max' ? v : 'abierto'; } catch { return 'abierto'; }
  });
  const setEstadoMapa = useCallback((e: EstadoMapa) => {
    setEstadoMapaEstado(e);
    try { localStorage.setItem('tp:mapa', e); } catch { /* sin almacenamiento */ }
  }, []);
  const enfocarMapa = () => requestAnimationFrame(() => requestAnimationFrame(() => document.querySelector<HTMLElement>('[data-mapa-fondo] .maplibregl-canvas')?.focus()));
  const [paleta, setPaleta] = useState(false);

  // Abrir un panel: con zona, el mapa vuela a ella. Desde Configuración vuelve al Asistente.
  const abrirPanel = useCallback((id: string, params: ParamsPanel = {}, op?: { enfocar?: boolean }) => {
    if (id === 'config') { if (rol === 'funcionario') setVista('config'); return; } // la herramienta abrir_panel también lleva a Configuración
    if (id === 'chat') { setVista('asistente'); return; }
    // «Mapa» no abre un segundo mapa: muestra el mapa del Asistente (si estaba cerrado) con todo el territorio.
    if (id === 'mapa') {
      setVista('asistente');
      setEstadoMapaEstado((e) => { if (e === 'cerrado') { try { localStorage.setItem('tp:mapa', 'abierto'); } catch { /* */ } return 'abierto'; } return e; });
      control.current?.aplicar({ tipo: 'general' });
      if (op?.enfocar !== false) enfocarMapa();
      return;
    }
    if (!puedeVer(rol, id)) return;
    setVista('asistente');
    paneles.abrir(id, params, op);
    if (typeof params.zona === 'string') control.current?.aplicar({ tipo: 'zona', id_zona: params.zona });
  }, [rol, paneles.abrir]); // eslint-disable-line react-hooks/exhaustive-deps
  // El ícono del mapa en el encabezado lo abre y lo cierra.
  const alPanelBarra = useCallback((id: string, params?: ParamsPanel) => {
    if (id !== 'mapa' || vista !== 'asistente') { abrirPanel(id, params); return; }
    if (estadoMapa === 'cerrado') { setEstadoMapa('abierto'); enfocarMapa(); } else setEstadoMapa('cerrado');
  }, [abrirPanel, vista, estadoMapa, setEstadoMapa]); // eslint-disable-line react-hooks/exhaustive-deps
  const irANueva = useCallback(() => { nueva(); setVista('asistente'); requestAnimationFrame(() => document.querySelector<HTMLElement>('textarea[aria-label="Mensaje para el asistente"]')?.focus()); }, [nueva]);
  const irA = useCallback((id: string) => { setVista('asistente'); elegir(id); }, [elegir]);

  // Ctrl/Cmd+K abre la paleta desde cualquier lugar.
  useEffect(() => {
    const f = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'k') { e.preventDefault(); setPaleta((v) => !v); } };
    window.addEventListener('keydown', f);
    return () => window.removeEventListener('keydown', f);
  }, []);

  const ventanas = (
    <PanelesFlotantes p={paneles} rol={rol}
      base={{ rol, d, sel, alInmueble: abrir, alZona: (z) => control.current?.aplicar({ tipo: 'zona', id_zona: z }), abrirPanel, preguntar: (t) => control.current?.enviar(t) }} />
  );
  const titulo = vista === 'ciudadania' ? 'Ciudadanía' : vista === 'config' ? 'Configuración' : vista === 'usuarios' ? 'Usuarios' : conv.titulo;

  if (!sesion || sinAcceso) return null;

  return (
    <MotionConfig reducedMotion="user">
    <SidebarProvider defaultOpen={typeof window === 'undefined' || window.innerWidth >= 1024} className="h-full min-h-0">
      <BarraLateral rol={rol} setRol={setRol} vista={vista} setVista={setVista} sesion={sesion}
        historial={historial} actual={conv.id} alNueva={irANueva} alElegir={irA} alBorrada={alBorrada} />
      <SidebarInset className="min-h-0 min-w-0 overflow-hidden">
      <BarraSuperior rol={rol} titulo={titulo} abiertos={vista === 'asistente' ? [...paneles.abiertos.map((x) => x.id), ...(estadoMapa !== 'cerrado' ? ['mapa'] : [])] : []} alPanel={alPanelBarra} alPaleta={() => setPaleta(true)} alNueva={irANueva} />
      <main className="relative min-h-0 flex-1">
        {/* El Asistente queda montado (oculto) mientras se ve Configuración: no se pierde la conversación en curso. */}
        <div className="absolute inset-0" hidden={vista !== 'asistente'}>
          {conv.cargando ? null : (
            <VistaChat rol={rol} d={d} alInmueble={abrir} clave={conv.clave} inicial={conv.mensajes} alGuardar={guardar}
              alAbrirPanel={abrirPanel} control={control} estadoMapa={estadoMapa} alEstadoMapa={setEstadoMapa} />
          )}
          {/* Ventanas flotantes: sobre el chat y el mapa, sin bloquearlos. */}
          {ventanas}
        </div>
        {/* Ciudadanía a pantalla completa (Prevención y admin): lo mismo que el panel, sin tener que buscarlo. */}
        {vista === 'ciudadania' && rol === 'funcionario' && (
          <div className="absolute inset-0 overflow-y-auto"><div className="mx-auto max-w-7xl">
            <PanelCiudadania rol={rol} d={d} params={{}} sel={sel} alZona={(z) => abrirPanel('plan', { zona: z })} abrirPanel={abrirPanel} preguntar={(t) => control.current?.enviar(t)} />
          </div></div>
        )}
        {vista === 'config' && rol === 'funcionario' && <VistaConfig rol={rol} />}
        {vista === 'usuarios' && sesion?.admin && sesion.usuario && <VistaUsuarios yo={sesion.usuario} />}
      </main>
      {rol === 'funcionario' && <DetalleInmueble rol={rol} id={sel} modelo={modelo} alCerrar={() => setSel(null)} />}
      </SidebarInset>
      <Paleta abierta={paleta} setAbierta={setPaleta} rol={rol} plan={d.plan} conversaciones={historial.lista}
        alPanel={abrirPanel} alConversacion={irA} alNueva={irANueva}
        alConfig={rol === 'funcionario' ? () => setVista('config') : undefined}
        alUsuarios={sesion?.admin ? () => setVista('usuarios') : undefined} />
    </SidebarProvider>
    </MotionConfig>
  );
}
