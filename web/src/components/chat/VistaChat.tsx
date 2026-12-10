import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useChat } from '@ai-sdk/react';
import { motion } from 'motion/react';
import {
  ArrowUp, ClipboardCheck, Loader2, Paperclip, CloudRain, Database, ExternalLink, FileText, HardHat, Map as MapaIcono, MapPin, RotateCcw, Search,
  Sparkles, Square, Target, TrendingDown, Waves, type LucideIcon,
  Maximize2 as MaximizarIcono, Minimize2 as RestaurarIcono, X as CerrarIcono,
} from 'lucide-react';
import type { Datos } from '@/App';
import type { Agregado, InmuebleRiesgo, Nivel, Rol } from '@/lib/types';
import { crearTransporte, listaFuentes, normalizarTarjeta, type Accion, type BBox, type ChatMetadata, type MensajeChat } from '@/lib/chat';
import { NIVEL } from '@/lib/dominio';
import { cn } from '@/lib/utils';
import { puedeVer, useAccionesEntrada, usePaneles, type ParamsPanel } from '@/lib/paneles';
import { Conversation, ConversationContent, ConversationScrollButton } from '../ai-elements/conversation';
import { DivisorPanel, useAnchoPanel } from '../ui/divisor-panel';
import { Message, MessageContent, MessageResponse } from '../ai-elements/message';
import { Shimmer } from '../ai-elements/shimmer';
import { Suggestion, Suggestions } from '../ai-elements/suggestion';
import { Alert, AlertDescription } from '../ui/alert';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Card } from '../ui/card';
import { Command, CommandGroup, CommandItem, CommandList } from '../ui/command';
import { Skeleton } from '../ui/skeleton';
import { Textarea } from '../ui/textarea';
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip';
import { Mapa, type PuntoAlerta } from '../Mapa';
import { ChipIA } from '../BarraSuperior';
import { FichaFamilia } from '../FichaFamilia';
import { TarjetaChat, type ContextoTarjeta } from './Tarjetas';
import { BotonEscuchar, BotonMicrofono } from './BotonesVoz';
import { comprimirFoto, subirFoto } from '@/lib/fotos';
import { clima as apiClima, type ClimaZonaMapa } from '@/lib/clima';
import { descargarDocumento } from '@/lib/documentos';
import { CAPAS_INICIALES, SelectorCapas, type Capas, type IdCapa } from '../espacio/SelectorCapas';

/* ---------- sugerencias y comandos por rol ---------- */
type Sugerencia = { texto: string; Icono: LucideIcon; ayuda: string };
const SUGERENCIAS: Record<Rol, Sugerencia[]> = {
  funcionario: [
    { texto: 'Muéstrame las zonas de inundación', Icono: Waves, ayuda: 'Filtra el mapa y lista las zonas' },
    { texto: '¿Por qué INM-00352 es crítico?', Icono: Target, ayuda: 'Explica el puntaje de un inmueble' },
    { texto: 'Plan para San Isidro', Icono: MapaIcono, ayuda: 'Medidas, costo y orden de la zona' },
    { texto: '¿Cómo vamos con la meta?', Icono: TrendingDown, ayuda: 'Críticos antes y después del plan' },
    { texto: '¿Qué pasa si llueve 47 mm?', Icono: CloudRain, ayuda: 'Zonas en alerta, aviso y alerta CAP' },
    { texto: '¿Hasta dónde llega si se desborda San Isidro?', Icono: Waves, ayuda: 'Propagación en cascada' },
  ],
  campo: [
    { texto: '¿Qué visito hoy en ZD-01?', Icono: HardHat, ayuda: 'Pendientes de visita, por puntaje' },
    { texto: 'Visitas pendientes en San Isidro', Icono: MapPin, ayuda: 'Sin visita técnica o construidas en 2026' },
    { texto: '¿Qué reviso en INM-00532?', Icono: ClipboardCheck, ayuda: 'Lista de verificación de la visita' },
    { texto: '¿Hay alerta de lluvia hoy?', Icono: CloudRain, ayuda: 'Zonas en alerta antes de salir' },
  ],
  publico: [
    { texto: '¿Mi barrio está en riesgo?', Icono: MapPin, ayuda: 'Nivel de riesgo y qué hacer' },
    { texto: '¿Qué hago si llueve fuerte?', Icono: CloudRain, ayuda: 'Consejos para antes y durante' },
    { texto: '¿Hay alerta hoy?', Icono: Waves, ayuda: 'Zonas con alerta por lluvia' },
  ],
};

// Mismos comandos que COMANDOS en server/api/chat.js. `plantilla`: lo que se inserta al elegirlo; sin plantilla se ejecuta.
// `panel`: además abre ese panel sobre el mapa. `local`: solo abre el panel, no va al asistente.
type Comando = { cmd: string; descripcion: string; plantilla?: string; roles: Rol[]; panel?: string; local?: boolean; capa?: IdCapa };
const TODOS: Rol[] = ['funcionario', 'campo', 'publico'];
const COMANDOS: Comando[] = [
  { cmd: 'clima', descripcion: 'Pronóstico de lluvia por zona; enciende la capa de clima', plantilla: '', roles: TODOS, capa: 'clima' },
  { cmd: 'zona', descripcion: 'Plan, medidas y costo de una zona', plantilla: 'ZI-01', roles: TODOS },
  { cmd: 'inmueble', descripcion: 'Explicación del puntaje de un inmueble', plantilla: 'INM-', roles: ['funcionario', 'campo'] },
  { cmd: 'plan', descripcion: 'Plan por zona: todas en orden o una sola', plantilla: '', roles: ['funcionario', 'publico'], panel: 'plan' },
  { cmd: 'plan', descripcion: 'Su plan de visitas según cuántas alcanza a hacer por día', plantilla: '', roles: ['campo'] },
  { cmd: 'ruta', descripcion: 'Jornadas de visitas en rutas cortas: zona y visitas por día', plantilla: 'ZD-01 8', roles: ['campo', 'funcionario'] },
  { cmd: 'proyeccion', descripcion: 'Qué pasa si se aplica el plan: antes y después, vulnerables y afectados por año', plantilla: '', roles: ['funcionario', 'campo'] },
  { cmd: 'presupuesto', descripcion: 'Qué alcanza a financiar un monto y cuánto baja el riesgo', plantilla: '5.000 millones', roles: ['funcionario'] },
  { cmd: 'indicadores', descripcion: 'Críticos hoy, después del plan y meta', roles: TODOS, panel: 'indicadores' },
  { cmd: 'lluvia', descripcion: 'Zonas en alerta con la lluvia indicada (mm)', plantilla: '47', roles: TODOS, panel: 'lluvia' },
  { cmd: 'propagacion', descripcion: 'Hasta dónde llega la amenaza en una zona', plantilla: 'ZI-01', roles: TODOS },
  { cmd: 'ficha', descripcion: 'Ficha imprimible para la familia', plantilla: 'INM-', roles: ['funcionario'] },
  { cmd: 'alerta-cap', descripcion: 'Descarga la alerta por lluvia en CAP 1.2 (XML)', roles: TODOS },
  { cmd: 'visitas', descripcion: 'Inmuebles pendientes de visita técnica', plantilla: 'ZD-01', roles: ['funcionario', 'campo'] },
  { cmd: 'reviso', descripcion: 'Lista de verificación de la visita', plantilla: 'INM-', roles: ['funcionario', 'campo'] },
  { cmd: 'calidad', descripcion: 'Qué errores tenía la data y qué se corrigió', roles: TODOS, panel: 'calidad' },
  { cmd: 'barrio', descripcion: 'Datos de un barrio: riesgo, arroyos, POT y qué hacer', plantilla: '', roles: TODOS },
  { cmd: 'direccion', descripcion: 'Riesgo de una dirección: zona, arroyos cerca y plan del barrio', plantilla: 'Calle 72 # 46-30', roles: TODOS },
  { cmd: 'pdf', descripcion: 'Descarga el PDF del plan de gestión del riesgo (todas las zonas o una)', plantilla: '', roles: ['funcionario', 'campo'] },
  { cmd: 'prevencion', descripcion: 'Plan de prevención y acción territorial: prioridades y calendario', roles: ['funcionario', 'campo'], panel: 'plan-territorial' },
  { cmd: 'ayuda', descripcion: 'Qué puede hacer el asistente y sus comandos', roles: TODOS },
  { cmd: 'mapa', descripcion: 'Muestra todo el territorio en el mapa (minimiza las vistas abiertas)', roles: TODOS, panel: 'mapa', local: true },
  { cmd: 'lista', descripcion: 'Abre la lista priorizada de inmuebles', roles: ['funcionario'], panel: 'prioridad', local: true },
];
// Preguntas que encienden la capa de clima además de responder: «¿dónde va a llover fuerte?», «¿va a llover hoy?».
const RE_CAPA_CLIMA = /donde (va a )?llover|llover(a)? fuerte|lluvia fuerte|va a llover|pronostico/;
const RE_ZONA = /\b(Z[A-Z]-\d{2})\b/i;
const descCampo: Record<string, string> = { inmueble: 'Qué revisar en un inmueble' };

const PLACEHOLDER: Record<Rol, string> = {
  funcionario: 'Pregunte por una zona, un inmueble o la lluvia. Escriba / para ver comandos',
  campo: 'Pregunte qué visitar o qué revisar. Escriba / para ver comandos',
  publico: 'Escriba su barrio o su pregunta',
};

// Vista pública: color de la zona según la proporción de sus inmuebles en nivel crítico.
const nivelZona = (a: Agregado): Nivel => {
  const p = a.por_nivel.critico / (a.inmuebles || 1);
  return p >= 0.2 ? 'critico' : p >= 0.1 ? 'alto' : p >= 0.05 ? 'medio' : 'bajo';
};

function bboxDe(fc: GeoJSON.FeatureCollection | null, ids?: string[]): BBox | undefined {
  if (!fc) return;
  let b: BBox | undefined;
  for (const f of fc.features) {
    if (f.properties?.elemento !== 'zona' || (ids && !ids.includes(f.properties?.id_zona))) continue;
    const g = f.geometry;
    const pts = g.type === 'Polygon' ? g.coordinates.flat() : g.type === 'MultiPolygon' ? g.coordinates.flat(2) : [];
    for (const [x, y] of pts as [number, number][]) b = b ? [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)] : [x, y, x, y];
  }
  return b;
}

// Texto visible de un mensaje (para leerlo en voz alta).
const textoDe = (m: MensajeChat) => m.parts.map((p) => (p.type === 'text' ? p.text : '')).join('\n').trim();

function descargar(url: string, nombre?: string) {
  const a = document.createElement('a');
  a.href = url; a.download = nombre ?? ''; a.rel = 'noopener';
  document.body.appendChild(a); a.click(); a.remove();
}

/** Lo que el espacio del Asistente puede pedirle al chat y al mapa desde fuera (paneles, paleta). */
export interface ControlChat { aplicar: (a: Accion) => void; enviar: (texto: string) => void; capa: (id: IdCapa, v: boolean) => void }

/** El mapa del Asistente: abierto junto al chat, cerrado (solo el chat) o maximizado (solo el mapa). */
export type EstadoMapa = 'abierto' | 'cerrado' | 'max';

export function VistaChat({ rol, d, alInmueble, clave, inicial, alGuardar, alAbrirPanel, sobreMapa, refMapa, rellenoDerecho = 0, control, estadoMapa = 'abierto', alEstadoMapa }: {
  rol: Rol; d: Datos; alInmueble?: (id: string) => void;
  /** Conversación: clave estable (cambia al elegir otra o empezar una nueva), mensajes iniciales y cómo guardarlos. */
  clave: string; inicial: MensajeChat[]; alGuardar: (ms: MensajeChat[]) => void;
  alAbrirPanel: (id: string, params?: ParamsPanel, op?: { enfocar?: boolean }) => void;
  /** Paneles flotantes: van dentro del recuadro del mapa. */
  sobreMapa?: React.ReactNode; refMapa?: React.Ref<HTMLDivElement>; rellenoDerecho?: number;
  control?: React.MutableRefObject<ControlChat | null>;
  estadoMapa?: EstadoMapa; alEstadoMapa?: (e: EstadoMapa) => void;
}) {
  /* ---------- estado del mapa controlado por el chat ---------- */
  const [encuadre, setEncuadre] = useState<{ bbox?: BBox; centro?: [number, number]; zoom?: number; n: number } | null>(null);
  const [amenaza, setAmenaza] = useState<string | null>(null);
  const [resaltadas, setResaltadas] = useState<string[]>([]);
  const [enAlerta, setEnAlerta] = useState<string[]>([]);
  const [foco, setFoco] = useState<string | null>(null);
  const [prop, setProp] = useState<{ geojson: GeoJSON.FeatureCollection; n: number } | null>(null);
  // Punto que el asistente marcó: una dirección consultada o el centro de un barrio.
  const [marca, setMarca] = useState<{ lon: number; lat: number; etiqueta: string } | null>(null);
  const contador = useRef(0);
  const rolRef = useRef(rol); rolRef.current = rol;
  const zonasRef = useRef(d.zonas); zonasRef.current = d.zonas;
  const enviarRef = useRef<(t: string) => void>(() => {});

  /* ---------- capas del mapa: Riesgo, Clima (Open-Meteo real) y Puntos de alerta ---------- */
  const [capas, setCapas] = useState<Capas>(CAPAS_INICIALES);
  const [climaZonas, setClimaZonas] = useState<ClimaZonaMapa[] | null>(null);
  const [estadoClima, setEstadoClima] = useState<{ cargando: boolean; error: string | null }>({ cargando: false, error: null });
  const cambiarCapa = useCallback((id: IdCapa, v: boolean) => setCapas((c) => (c[id] === v ? c : { ...c, [id]: v })), []);
  const climaActiva = capas.clima && rol !== 'publico';
  useEffect(() => {
    if (rol === 'publico' || !capas.clima) return;
    const ctl = new AbortController();
    const pedir = () => {
      setEstadoClima((e) => ({ ...e, cargando: true }));
      apiClima.zonas(rol, ctl.signal)
        .then((r) => { setClimaZonas(r.zonas); setEstadoClima({ cargando: false, error: null }); })
        .catch((e) => { if (!ctl.signal.aborted) setEstadoClima({ cargando: false, error: e instanceof Error ? e.message : 'No pudimos consultar el clima.' }); });
    };
    pedir();
    const t = setInterval(pedir, 15 * 60_000); // el servidor guarda el pronóstico 15 minutos
    return () => { ctl.abort(); clearInterval(t); };
  }, [capas.clima, rol]);

  const aplicar = useCallback((a: Accion) => {
    const enc = (e: Omit<NonNullable<typeof encuadre>, 'n'>) => setEncuadre({ ...e, n: ++contador.current });
    if (a?.tipo === 'descargar' || a?.tipo === 'documento') return;
    if (a?.tipo !== 'propagacion' && a?.tipo !== 'abrir_panel') setProp(null);
    if (a?.tipo !== 'punto' && a?.tipo !== 'abrir_panel') setMarca(null);
    switch (a?.tipo) {
      case 'filtrar':
        setAmenaza(a.amenaza && a.amenaza !== 'todas' ? a.amenaza : null); setResaltadas(a.zonas ?? []); setEnAlerta([]); setFoco(null);
        enc({ bbox: a.bbox ?? bboxDe(zonasRef.current, a.zonas?.length ? a.zonas : undefined) });
        break;
      case 'inmueble':
        setFoco(a.id); setEnAlerta([]);
        enc({ centro: [a.lon, a.lat], zoom: 16 });
        break;
      case 'zona':
        setResaltadas([a.id_zona]); setFoco(null);
        enc({ bbox: a.bbox ?? bboxDe(zonasRef.current, [a.id_zona]) });
        break;
      case 'lluvia':
        setCapas((c) => (c.alertas ? c : { ...c, alertas: true }));
        setEnAlerta(a.zonas_en_alerta ?? []); setResaltadas([]); setFoco(null); setAmenaza(null);
        enc({ bbox: bboxDe(zonasRef.current, a.zonas_en_alerta?.length ? a.zonas_en_alerta : undefined) });
        break;
      case 'propagacion': {
        // Fuera del equipo de prevención no se pintan viviendas individuales aunque vinieran en el geojson.
        const fc = a.geojson ?? { type: 'FeatureCollection', features: [] };
        const geojson = rolRef.current === 'funcionario' ? fc : { ...fc, features: fc.features.filter((f) => f.geometry?.type !== 'Point' || /origen/i.test(String(f.properties?.tipo ?? '')) && !f.properties?.id_inmueble && !f.properties?.id) };
        setProp({ geojson, n: ++contador.current });
        setResaltadas([a.id_zona]); setEnAlerta([]); setFoco(null); setAmenaza(null);
        enc({ bbox: a.bbox ?? bboxDe(zonasRef.current, [a.id_zona]) });
        break;
      }
      case 'abrir_panel':
        abrirPanelRef.current(a.panel, { ...(a.params ?? {}), ...(a.id_zona ? { zona: a.id_zona } : {}), ...(a.direccion ? { direccion: a.direccion } : {}) });
        return;
      case 'punto':
        setMarca({ lon: a.lon, lat: a.lat, etiqueta: a.etiqueta ?? 'Punto consultado' }); setFoco(null); setEnAlerta([]);
        enc(a.bbox ? { bbox: a.bbox } : { centro: [a.lon, a.lat], zoom: a.zoom ?? 16 });
        break;
      case 'general':
        setAmenaza(null); setResaltadas([]); setEnAlerta([]); setFoco(null);
        enc({ bbox: bboxDe(zonasRef.current) });
        break;
    }
  }, []);

  // Al cambiar de rol o de conversación el mapa vuelve a la vista general.
  useEffect(() => { aplicar({ tipo: 'general' }); }, [rol, clave, aplicar]);
  if (control) control.current = { aplicar, enviar: (t) => enviarRef.current(t), capa: cambiarCapa };

  /* ---------- puntos de alerta: zonas con lluvia real sobre el umbral y reportes ciudadanos por barrio ---------- */
  const [alertasReales, setAlertasReales] = useState<{ id_zona: string; nombre_zona?: string; en_alerta: boolean; pct_umbral?: number | null }[]>([]);
  const [reportes, setReportes] = useState<{ barrio: string; tipo_texto?: string }[]>([]);
  useEffect(() => {
    if (!capas.alertas) return;
    const ctl = new AbortController();
    const pedir = async <T,>(ruta: string): Promise<T | null> => {
      const r = await fetch(ruta, { signal: ctl.signal, headers: { 'X-Rol': rol } }).catch(() => null);
      return r?.ok ? r.json() as Promise<T> : null;
    };
    const cargar = () => {
      pedir<typeof alertasReales>('/api/alertas/lluvia').then((a) => { if (a) setAlertasReales(a); });
      if (rol !== 'publico') pedir<typeof reportes>('/api/reportes').then((x) => { if (x) setReportes(x); });
    };
    cargar();
    const t = setInterval(cargar, 15 * 60_000);
    return () => { ctl.abort(); clearInterval(t); };
  }, [capas.alertas, rol]);
  const abrirPanelRef = useRef(alAbrirPanel); abrirPanelRef.current = alAbrirPanel;
  const puntos = useMemo<PuntoAlerta[]>(() => {
    const centro = (ids: string[]) => { const b = bboxDe(d.zonas, ids); return b ? [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2] as const : null; };
    const zonaDeBarrio = new Map<string, { id_zona: string; lon: number; lat: number; n: number }>();
    for (const x of d.inmuebles) {
      const z = zonaDeBarrio.get(x.barrio) ?? { id_zona: x.id_zona, lon: 0, lat: 0, n: 0 };
      z.lon += x.lon; z.lat += x.lat; z.n++; zonaDeBarrio.set(x.barrio, z);
    }
    const enAlertaReal = alertasReales.filter((a) => a.en_alerta).flatMap((a): PuntoAlerta[] => {
      const c = centro([a.id_zona]);
      return c ? [{ id: `zona:${a.id_zona}`, tipo: 'zona', lon: c[0], lat: c[1], cifra: a.pct_umbral ?? undefined,
        etiqueta: `Lluvia sobre el umbral en ${a.nombre_zona ?? a.id_zona}${a.pct_umbral != null ? ` (${a.pct_umbral} % del umbral)` : ''}. Abrir la alerta por lluvia`,
        alTocar: () => abrirPanelRef.current('lluvia', { zona: a.id_zona }) }] : [];
    });
    const porBarrio = new Map<string, number>();
    for (const r of reportes) porBarrio.set(r.barrio, (porBarrio.get(r.barrio) ?? 0) + 1);
    const deReportes = [...porBarrio].flatMap(([barrio, n]): PuntoAlerta[] => {
      const z = zonaDeBarrio.get(barrio);
      return z ? [{ id: `reporte:${barrio}`, tipo: 'reporte', lon: z.lon / z.n, lat: z.lat / z.n, cifra: n,
        etiqueta: `${n} ${n === 1 ? 'reporte ciudadano' : 'reportes ciudadanos'} en ${barrio}. Abrir el plan de la zona`,
        alTocar: () => abrirPanelRef.current('plan', { zona: z.id_zona }) }] : [];
    });
    return [...enAlertaReal, ...deReportes];
  }, [alertasReales, reportes, d.zonas, d.inmuebles]);

  /* ---------- datos del mapa ---------- */
  const publico = rol === 'publico';
  const inmuebles = useMemo(() => (publico ? undefined : d.inmuebles.filter((x) => !amenaza || x.tipo_amenaza === amenaza)), [publico, d.inmuebles, amenaza]);
  const coloresZona = useMemo(() => (publico ? Object.fromEntries(d.agregadosZona.map((a) => [a.clave, NIVEL[nivelZona(a)].color])) : undefined), [publico, d.agregadosZona]);
  // Campo: tocar un inmueble pregunta qué revisar allí. Prevención: abre el detalle.
  const alPunto = rol === 'campo' ? (id: string) => enviarRef.current(`¿Qué reviso en ${id}?`) : publico ? undefined : alInmueble;

  // Un solo lienzo que se desplaza: el chat a la izquierda y el mapa fijo (sticky) a la derecha.
  // Así la barra de desplazamiento queda en el borde derecho de la pantalla, como en ChatGPT, sin división entre chat y mapa.
  const mapa = (
      <Mapa
        zonas={d.zonas}
        inmuebles={inmuebles}
        coloresZona={coloresZona}
        zonasAlerta={enAlerta}
        colorAlerta="#dc2626"
        zonasResaltadas={resaltadas}
        seleccionado={foco}
        seguirSeleccion={false}
        encuadre={encuadre}
        pulsoCriticos={rol === 'funcionario'}
        propagacion={prop}
        rellenoIzquierdo={40}
        rellenoDerecho={rellenoDerecho}
        alInmueble={alPunto}
        capas={{ riesgo: capas.riesgo, alertas: capas.alertas }}
        clima={climaActiva ? climaZonas : null}
        puntos={puntos}
        marcador={marca}
      />
  );
  const mapaConCapas = (
    <div data-mapa-fondo className="contents">
      {mapa}
      <SelectorCapas capas={capas} alCambiar={cambiarCapa} sinClima={publico} estadoClima={estadoClima}
        antes={alEstadoMapa && (
          // Van a la izquierda: las ventanas flotantes se abren a la derecha y taparían estos botones.
          <div className="flex shrink-0 gap-0.5 rounded-lg border bg-background/95 p-1 shadow-sm supports-backdrop-filter:backdrop-blur">
            <Button variant="ghost" size="icon-sm" onClick={() => alEstadoMapa(estadoMapa === 'max' ? 'abierto' : 'max')}
              aria-label={estadoMapa === 'max' ? 'Restaurar el mapa junto al chat' : 'Maximizar el mapa'} title={estadoMapa === 'max' ? 'Restaurar' : 'Maximizar'}>
              {estadoMapa === 'max' ? <RestaurarIcono /> : <MaximizarIcono />}
            </Button>
            <Button variant="ghost" size="icon-sm" onClick={() => alEstadoMapa('cerrado')} aria-label="Cerrar el mapa" title="Cerrar el mapa"><CerrarIcono /></Button>
          </div>
        )} />
    </div>
  );
  return (
    <PanelChat key={`${rol}:${clave}`} rol={rol} d={d} aplicar={aplicar} alInmueble={rol === 'funcionario' ? alInmueble : undefined} enviarRef={enviarRef} mapa={mapaConCapas} alCapa={cambiarCapa}
      inicial={inicial} alGuardar={alGuardar} alAbrirPanel={alAbrirPanel} sobreMapa={sobreMapa} refMapa={refMapa} estadoMapa={estadoMapa} />
  );
}

/* ---------- panel del chat (se monta de nuevo por rol y por conversación) ---------- */
function PanelChat({ rol, d, aplicar, alInmueble, enviarRef, mapa, alCapa, inicial, alGuardar, alAbrirPanel, sobreMapa, refMapa, estadoMapa }: {
  rol: Rol; d: Datos; aplicar: (a: Accion) => void; alInmueble?: (id: string) => void; enviarRef: React.MutableRefObject<(t: string) => void>; mapa: React.ReactNode; alCapa: (id: IdCapa, v: boolean) => void;
  inicial: MensajeChat[]; alGuardar: (ms: MensajeChat[]) => void;
  alAbrirPanel: (id: string, params?: ParamsPanel, op?: { enfocar?: boolean }) => void;
  sobreMapa?: React.ReactNode; refMapa?: React.Ref<HTMLDivElement>;
  estadoMapa: EstadoMapa;
}) {
  const [ficha, setFicha] = useState<InmuebleRiesgo | null>(null);
  const transporte = useMemo(() => crearTransporte(() => rol), [rol]);
  // Un id por montaje: cada conversación arranca su propio estado del chat.
  const idChat = useMemo(() => `chat-${rol}-${Math.random().toString(36).slice(2)}`, [rol]);
  const { messages, sendMessage, status, stop, error, regenerate, clearError } = useChat<MensajeChat>({
    id: idChat,
    messages: inicial,
    transport: transporte,
    onData: (p) => {
      if (p.type === 'data-accion') {
        const a = p.data as Accion;
        if (a?.tipo === 'descargar') descargar(a.url, a.nombre);
        // El PDF se arma en el servidor; si falla, la tarjeta del documento ofrece otra vez la descarga.
        else if (a?.tipo === 'documento') void descargarDocumento(a.ruta, rol, a.nombre).catch(() => {});
        else {
          aplicar(a);
          if (a?.tipo === 'inmueble' && a.abrir && alInmueble) alInmueble(a.id);
        }
      }
      if (p.type === 'data-tarjeta') {
        const t = normalizarTarjeta(p.data);
        if (t?.tipo === 'ficha' && rol === 'funcionario') setFicha(t.datos);
      }
    },
  });
  const [entrada, setEntrada] = useState('');
  const campo = useRef<HTMLTextAreaElement>(null);
  const selectorFoto = useRef<HTMLInputElement>(null);
  const [subiendoFoto, setSubiendoFoto] = useState(false);
  const [errorFoto, setErrorFoto] = useState('');
  const conFotos = rol === 'campo' || rol === 'funcionario';
  const ocupado = status === 'submitted' || status === 'streaming';

  // Guarda la conversación cuando no hay una respuesta en curso.
  const guardar = useRef(alGuardar); guardar.current = alGuardar;
  useEffect(() => { if (!ocupado) guardar.current(messages); }, [messages, ocupado]);

  const enviar = useCallback((texto: string) => {
    const t = texto.trim();
    if (!t) return;
    // Comandos de panel: «/plan ZI-06» abre el plan en esa zona (y el mapa vuela a ella); «/mapa» minimiza las vistas y deja a la vista el mapa.
    const m = /^\/([\w-]+)\s*(.*)$/.exec(t);
    const cc = m && COMANDOS.find((x) => x.cmd === m[1].toLowerCase() && x.roles.includes(rol) && x.capa);
    if (cc?.capa) alCapa(cc.capa, true);
    else if (RE_CAPA_CLIMA.test(t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase())) alCapa('clima', true); // «/clima» enciende la capa de clima y además pregunta al asistente
    const c = m && COMANDOS.find((x) => x.cmd === m[1].toLowerCase() && x.roles.includes(rol) && x.panel);
    if (c?.panel && puedeVer(rol, c.panel)) {
      const zona = RE_ZONA.exec(m![2])?.[1]?.toUpperCase();
      alAbrirPanel(c.panel, zona ? { zona } : {}, { enfocar: false }); // con zona, el mapa vuela a ella
      if (c.local) { setEntrada(''); return; }
    }
    if (ocupado) stop();
    if (error) clearError();
    sendMessage({ text: t });
    setEntrada('');
    requestAnimationFrame(() => campo.current?.focus());
  }, [ocupado, error, stop, clearError, sendMessage, rol, alAbrirPanel, alCapa]);
  enviarRef.current = enviar;

  // La foto se limpia en el navegador, se guarda en el servidor y el asistente la analiza con el modelo local.
  const adjuntarFoto = async (archivo?: File) => {
    if (!archivo || !conFotos) return;
    setErrorFoto(''); setSubiendoFoto(true);
    try {
      const guardada = await subirFoto(await comprimirFoto(archivo), rol);
      if (ocupado) stop();
      if (error) clearError();
      sendMessage({ text: entrada.trim() || 'Analiza esta foto.' }, { body: { fotoId: guardada.id } });
      setEntrada('');
    } catch (e) {
      setErrorFoto(e instanceof Error ? e.message : 'No se pudo adjuntar la foto.');
    } finally {
      setSubiendoFoto(false);
      requestAnimationFrame(() => campo.current?.focus());
    }
  };
  const reintentar = () => { if (error) clearError(); regenerate(); };

  /* ---------- menú de comandos «/» ---------- */
  const comandos = useMemo(() => COMANDOS.filter((c) => c.roles.includes(rol)), [rol]);
  const enComando = /^\/[\w-]*$/.test(entrada);
  const filtro = enComando ? entrada.slice(1).toLowerCase() : '';
  const filtrados = useMemo(() => comandos.filter((c) => c.cmd.includes(filtro)), [comandos, filtro]);
  const [selCmd, setSelCmd] = useState('');
  const [menuCerrado, setMenuCerrado] = useState(false);
  const menu = enComando && !menuCerrado && filtrados.length > 0;
  useEffect(() => { setSelCmd(filtrados[0]?.cmd ?? ''); }, [filtro, filtrados]);
  useEffect(() => { if (!enComando) setMenuCerrado(false); }, [enComando]);

  const elegir = (c: Comando) => {
    if (c.plantilla === undefined) { enviar(`/${c.cmd}`); return; }
    setEntrada(`/${c.cmd} ${c.plantilla}`);
    requestAnimationFrame(() => { const el = campo.current; if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); } });
  };

  const alTeclear = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (menu) {
      const i = filtrados.findIndex((c) => c.cmd === selCmd);
      if (e.key === 'ArrowDown') { e.preventDefault(); setSelCmd(filtrados[(i + 1) % filtrados.length].cmd); return; }
      if (e.key === 'ArrowUp') { e.preventDefault(); setSelCmd(filtrados[(i - 1 + filtrados.length) % filtrados.length].cmd); return; }
      if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); const c = filtrados[i] ?? filtrados[0]; if (c) elegir(c); return; }
      if (e.key === 'Escape') { e.preventDefault(); setMenuCerrado(true); return; }
    }
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); enviar(entrada); }
  };

  const ctx: ContextoTarjeta = {
    rol, alAccion: aplicar, alInmueble, alPreguntar: enviar, alFicha: rol === 'funcionario' ? setFicha : undefined,
    alAbrirPanel: (id, params) => { if (puedeVer(rol, id)) alAbrirPanel(id, params); },
  };
  const acciones = useAccionesEntrada(rol);
  const ultimo = messages[messages.length - 1];
  const esperandoTexto = ocupado && (ultimo?.role === 'user' || !ultimo?.parts.some((p) => p.type === 'text' && p.text));
  const sugerencias = SUGERENCIAS[rol];
  const anchoPanel = useAnchoPanel('asistente');

  return (
    <Conversation className="scroll-fino absolute inset-0 overflow-y-hidden">
      <ConversationContent style={estadoMapa === 'abierto' ? anchoPanel.estilo : undefined}
        className={cn('grid min-h-full gap-0 p-0', estadoMapa !== 'abierto' ? 'grid-cols-1' : anchoPanel.columnas ?? 'md:grid-cols-[minmax(0,45%)_minmax(0,1fr)] lg:grid-cols-[420px_minmax(0,1fr)] xl:grid-cols-[480px_minmax(0,1fr)]')}>
      {/* Mapa: arriba en móvil y a la derecha en tablet y escritorio; queda fijo mientras el chat se desplaza.
          Cerrado no se desmonta (conserva capas y encuadre); maximizado ocupa todo el espacio del chat. */}
      <div hidden={estadoMapa === 'cerrado'}
        className={cn('sticky top-0 z-20 bg-background md:order-last md:self-start md:p-3 md:pt-0', estadoMapa === 'max' ? 'h-[calc(100dvh-3.5rem)] p-2 pt-0' : 'h-[34dvh] md:h-[calc(100dvh-3.5rem)] md:pl-1')}>
        {estadoMapa === 'abierto' && <DivisorPanel panel={anchoPanel} etiqueta="Ancho del chat" />}
        <div ref={refMapa} className={cn('relative size-full overflow-hidden md:rounded-xl md:border md:shadow-xs', estadoMapa === 'max' && 'rounded-xl border')}>
          {mapa}{sobreMapa}
        </div>
      </div>
    <section hidden={estadoMapa === 'max'} aria-label="Asistente"
      className={cn('flex min-h-[calc(100dvh-3.5rem-34dvh)] min-w-0 flex-col bg-background md:min-h-[calc(100dvh-3.5rem)]', estadoMapa === 'cerrado' && 'mx-auto w-full max-w-3xl min-h-[calc(100dvh-3.5rem)]')}>
        <div className="flex flex-1 flex-col gap-6 px-4 py-5 sm:px-5" aria-live="polite" aria-relevant="additions text" aria-busy={ocupado}>
          {messages.length === 0 ? (
            <Bienvenida rol={rol} d={d} alElegir={enviar} alPanel={(id) => alAbrirPanel(id)} />
          ) : (
            messages.map((m, i) => {
              const esUltimo = i === messages.length - 1;
              return (
                <motion.div key={m.id} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.22 }}>
                  <Message from={m.role}>
                    <MessageContent>
                      {m.parts.map((p, k) => {
                        if (p.type === 'text') return p.text ? <MessageResponse key={k}>{p.text}</MessageResponse> : null;
                        if (p.type === 'data-tarjeta') { const t = normalizarTarjeta(p.data); return t ? <TarjetaChat key={k} t={t} ctx={ctx} /> : null; }
                        if (p.type === 'data-fuentes') {
                          const fs = listaFuentes(p.data);
                          return fs.length ? (
                            <div key={k} className="flex flex-wrap gap-1.5">
                              {fs.map((f) => (
                                <Tooltip key={f.n}>
                                  <TooltipTrigger asChild>
                                    {f.url ? (
                                      <Badge asChild variant="secondary" className="max-w-full font-normal hover:bg-secondary/70">
                                        <a href={f.url} target="_blank" rel="noreferrer" aria-label={`[${f.n}] ${f.fuente}. Abrir la fuente original`}><FileText /> <span className="truncate">[{f.n}] {f.fuente}</span><ExternalLink /></a>
                                      </Badge>
                                    ) : <Badge variant="secondary" tabIndex={0} className="max-w-full font-normal"><FileText /> <span className="truncate">[{f.n}] {f.fuente}</span></Badge>}
                                  </TooltipTrigger>
                                  {f.extracto && <TooltipContent className="max-w-72">{f.extracto}</TooltipContent>}
                                </Tooltip>
                              ))}
                            </div>
                          ) : null;
                        }
                        return null;
                      })}
                      {m.role === 'assistant' && !esUltimo && <div><BotonEscuchar rol={rol} texto={textoDe(m)} /></div>}
                      {m.role === 'assistant' && esUltimo && esperandoTexto && <Esperando alDetener={stop} alReintentar={reintentar} />}
                      {m.role === 'assistant' && esUltimo && (
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          {m.metadata?.origen && !ocupado && <ChipOrigen meta={m.metadata} />}
                          {!ocupado && <BotonEscuchar rol={rol} texto={textoDe(m)} />}
                          {ocupado ? (
                            <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => stop()}><Square className="size-3 fill-current" /> Detener</Button>
                          ) : (
                            <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={reintentar}><RotateCcw /> Reintentar</Button>
                          )}
                        </div>
                      )}
                    </MessageContent>
                  </Message>
                </motion.div>
              );
            })
          )}
          {esperandoTexto && ultimo?.role === 'user' && (
            <Message from="assistant"><MessageContent><Esperando alDetener={stop} alReintentar={reintentar} /></MessageContent></Message>
          )}
          {error && !ocupado && (
            <Alert>
              <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
                No pude completar la respuesta. Puede intentarlo de nuevo o escribir otra pregunta.
                <Button size="sm" variant="outline" onClick={reintentar}><RotateCcw /> Reintentar</Button>
              </AlertDescription>
            </Alert>
          )}
        </div>

      <div className="sticky bottom-0 z-10 bg-background p-3 sm:p-4">
        {messages.length > 0 && !ocupado && (
          <Suggestions className="mb-2.5">
            {sugerencias.map((s) => (
              <Suggestion key={s.texto} suggestion={s.texto} onClick={enviar} className="h-8 px-3 text-xs" />
            ))}
          </Suggestions>
        )}
        <form onSubmit={(e) => { e.preventDefault(); enviar(entrada); }} className="relative">
          {menu && (
            <div className="absolute inset-x-0 bottom-full z-20 mb-2 overflow-hidden rounded-xl border bg-popover shadow-md">
              <Command shouldFilter={false} value={selCmd} onValueChange={setSelCmd} label="Comandos">
                <CommandList id="menu-comandos" className="max-h-64">
                  <CommandGroup heading="Comandos">
                    {filtrados.map((c) => (
                      <CommandItem key={c.cmd} value={c.cmd} onSelect={() => elegir(c)} className="items-start gap-3 py-2">
                        <span className="font-mono text-sm font-medium">/{c.cmd}</span>
                        <span className="text-xs text-muted-foreground">{(rol === 'campo' && descCampo[c.cmd]) || c.descripcion}</span>
                      </CommandItem>
                    ))}
                  </CommandGroup>
                </CommandList>
              </Command>
            </div>
          )}
          <div className="flex items-end gap-2 rounded-xl border bg-background p-1.5 shadow-xs focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/30">
            <Textarea
              ref={campo}
              value={entrada}
              onChange={(e) => setEntrada(e.target.value)}
              onKeyDown={alTeclear}
              placeholder={PLACEHOLDER[rol]}
              aria-label="Mensaje para el asistente"
              aria-autocomplete="list"
              aria-expanded={menu}
              aria-controls={menu ? 'menu-comandos' : undefined}
              rows={1}
              className="max-h-36 min-h-10 resize-none border-0 bg-transparent px-2 py-2 text-base shadow-none focus-visible:ring-0 md:text-sm dark:bg-transparent"
            />
            {conFotos && (
              <>
                <input ref={selectorFoto} type="file" accept="image/jpeg,image/png,image/webp" className="hidden"
                  onChange={(e) => { const a = e.currentTarget.files?.[0]; e.currentTarget.value = ''; void adjuntarFoto(a); }} />
                <Button type="button" size="icon" variant="ghost" disabled={subiendoFoto} onClick={() => selectorFoto.current?.click()}
                  aria-label={subiendoFoto ? 'Subiendo la foto' : 'Adjuntar una foto para analizarla'}>
                  {subiendoFoto ? <Loader2 className="size-4 animate-spin" /> : <Paperclip className="size-4" />}
                </Button>
              </>
            )}
            {/* Acciones registradas por otros módulos (por ejemplo, adjuntar una foto): registrarAccionEntrada en lib/paneles. */}
            {acciones.map(({ id, componente: A }) => (
              <A key={id} rol={rol} deshabilitado={ocupado} alTexto={(t) => { setEntrada((e) => (e.trim() ? `${e.trimEnd()} ${t}` : t)); requestAnimationFrame(() => campo.current?.focus()); }} />
            ))}
            <BotonMicrofono rol={rol} deshabilitado={ocupado} alTexto={(t) => { setEntrada((e) => (e.trim() ? `${e.trimEnd()} ${t}` : t)); requestAnimationFrame(() => campo.current?.focus()); }} />
            {ocupado && !entrada.trim() ? (
              <Button type="button" size="icon" variant="secondary" onClick={() => stop()} aria-label="Detener la respuesta"><Square className="size-3.5 fill-current" /></Button>
            ) : (
              <Button type="submit" size="icon" disabled={!entrada.trim()} aria-label="Enviar mensaje"><ArrowUp /></Button>
            )}
          </div>
        </form>
        {errorFoto && <p role="alert" className="mt-1.5 text-center text-xs text-destructive">{errorFoto}</p>}
        <div className="mt-1.5 flex justify-center"><ChipIA rol={rol} /></div>
      </div>
    </section>
      </ConversationContent>
      {estadoMapa === 'abierto' && <ConversationScrollButton aria-label="Ir al final" style={anchoPanel.ancho != null ? { left: anchoPanel.ancho / 2 } : undefined} className="bottom-36 md:left-[22.5%] lg:left-[210px] xl:left-[240px]" />}
      {estadoMapa === 'cerrado' && <ConversationScrollButton aria-label="Ir al final" className="bottom-36" />}
      {ficha && <FichaFamilia x={ficha} alCerrar={() => setFicha(null)} />}
    </Conversation>
  );
}

function Bienvenida({ rol, d, alElegir, alPanel }: { rol: Rol; d: Datos; alElegir: (t: string) => void; alPanel: (id: string) => void }) {
  const lista = SUGERENCIAS[rol];
  const paneles = usePaneles(rol).filter((p) => !p.secundario);
  const atajos = (
    <div>
      <p className="mb-2 text-xs text-muted-foreground">O abra una vista sobre el mapa <kbd className="ml-1 rounded border bg-muted px-1 font-sans text-[0.6875rem]">Ctrl K</kbd></p>
      <ul className="flex flex-wrap gap-1.5" aria-label="Abrir vistas">
        {paneles.map((p) => (
          <li key={p.id}>
            <Button variant="outline" size="sm" className="h-9 rounded-full px-3 font-normal md:h-8" onClick={() => alPanel(p.id)}>
              <p.icono aria-hidden /> {p.titulo}
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
  if (rol === 'publico') return <BienvenidaPublica d={d} lista={lista} alElegir={alElegir} atajos={atajos} />;
  return (
    <div className="flex flex-col gap-5 pt-2">
      <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3 }}>
        <div className="mb-3 flex size-9 items-center justify-center rounded-lg bg-acento/10 text-acento">{rol === 'campo' ? <HardHat className="size-5" /> : <Sparkles className="size-5" />}</div>
        <h2 className="text-xl font-semibold tracking-tight">{rol === 'campo' ? '¿Qué visita hoy?' : '¿Qué quiere revisar hoy?'}</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          {rol === 'funcionario'
            ? 'Pregunte en lenguaje natural o escriba / para ver comandos. El asistente consulta el modelo de riesgo, mueve el mapa y le muestra las cifras.'
            : 'Le muestro los inmuebles pendientes de visita, qué revisar en cada uno y le dejo registrar la visita. Solo ve datos físicos y conteos de personas, no datos de los hogares.'}
        </p>
      </motion.div>
      <div className="grid gap-2 sm:grid-cols-2 md:grid-cols-1 xl:grid-cols-2">
        {lista.map((s, i) => (
          <motion.div key={s.texto} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.08 + i * 0.05, duration: 0.28, ease: [0.2, 0.8, 0.2, 1] }}>
            <Card size="sm" className="h-full cursor-pointer gap-1 transition-colors hover:bg-muted/60 has-focus-visible:ring-2 has-focus-visible:ring-ring">
              <button className="flex h-full min-h-11 flex-col items-start gap-1.5 px-3 text-left outline-none" onClick={() => alElegir(s.texto)}>
                <s.Icono className="size-4 text-acento" aria-hidden />
                <span className="text-sm font-medium">{s.texto}</span>
                <span className="text-xs text-muted-foreground">{s.ayuda}</span>
              </button>
            </Card>
          </motion.div>
        ))}
      </div>
      {atajos}
      {rol === 'funcionario' && (
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><Database className="size-3.5" aria-hidden /> Pruebe también «/calidad» o «/alerta-cap».</p>
      )}
    </div>
  );
}

// Ciudadanía: una sola línea y un buscador de barrio.
function BienvenidaPublica({ d, lista, alElegir, atajos }: { d: Datos; lista: Sugerencia[]; alElegir: (t: string) => void; atajos: React.ReactNode }) {
  const [q, setQ] = useState('');
  const sinTildes = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const barrios = useMemo(() => [...new Set(d.agregadosBarrio.map((a) => a.clave))].sort((a, b) => a.localeCompare(b, 'es')), [d.agregadosBarrio]);
  const coincidencias = q.trim() ? barrios.filter((b) => sinTildes(b).includes(sinTildes(q.trim()))).slice(0, 6) : [];
  const buscar = (b: string) => { if (b.trim()) alElegir(`Mi barrio ${b.trim()}`); };
  return (
    <div className="flex flex-col gap-4 pt-2">
      <h2 className="text-xl font-semibold leading-snug tracking-tight">Escribe tu barrio y te decimos su nivel de riesgo y qué hacer</h2>
      <form role="search" onSubmit={(e) => { e.preventDefault(); buscar(coincidencias[0] ?? q); }} className="flex gap-2">
        <label htmlFor="buscar-barrio" className="sr-only">Nombre de su barrio</label>
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <input id="buscar-barrio" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Por ejemplo: San Isidro" autoComplete="off"
            className="h-11 w-full rounded-lg border bg-background pr-3 pl-9 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/40" />
        </div>
        <Button type="submit" className="h-11 px-4" disabled={!q.trim()}>Buscar</Button>
      </form>
      {coincidencias.length > 0 && (
        <ul className="flex flex-wrap gap-2" aria-label="Barrios que coinciden">
          {coincidencias.map((b) => (
            <li key={b}><Button variant="outline" className="h-11 rounded-full" onClick={() => buscar(b)}><MapPin aria-hidden /> {b}</Button></li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap gap-2">
        {lista.map((s) => (
          <Suggestion key={s.texto} suggestion={s.texto} onClick={alElegir} className="h-11 gap-1.5"><s.Icono className="size-4" aria-hidden /> {s.texto}</Suggestion>
        ))}
      </div>
      {atajos}
      <p className="text-xs text-muted-foreground">Solo usamos cifras por barrio o zona: ningún hogar se puede identificar (Ley 1581 de 2012).</p>
    </div>
  );
}

// Mientras llega el primer texto: shimmer + líneas esqueleto + segundos. Desde los 45 s, aviso con Detener y Reintentar.
function Esperando({ alDetener, alReintentar }: { alDetener: () => void; alReintentar: () => void }) {
  const [s, setS] = useState(0);
  useEffect(() => { const t0 = Date.now(); const i = setInterval(() => setS(Math.floor((Date.now() - t0) / 1000)), 500); return () => clearInterval(i); }, []);
  const fase = s < 3 ? 'Consultando el modelo de riesgo…' : s < 8 ? 'La IA local está redactando…' : 'Casi listo, la IA corre en este equipo…';
  return (
    <div className="w-full space-y-2.5" aria-busy="true">
      <div className="flex items-center gap-2 text-sm">
        <Shimmer duration={1.6}>{fase}</Shimmer>
        <span className="ml-auto text-xs tabular-nums text-muted-foreground">{s} s</span>
      </div>
      <Skeleton className="h-3.5 w-[92%]" />
      <Skeleton className="h-3.5 w-[78%]" />
      {s >= 45 && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-muted/40 p-2.5 text-sm" role="status">
          La IA local está tardando más de lo normal.
          <Button size="sm" variant="outline" onClick={alDetener}><Square className="size-3 fill-current" /> Detener</Button>
          <Button size="sm" variant="outline" onClick={() => { alDetener(); alReintentar(); }}><RotateCcw /> Reintentar</Button>
        </div>
      )}
    </div>
  );
}

const ORIGEN: Record<string, string> = { qvac: 'IA local QVAC', cache: 'Caché', plantilla: 'Plantilla', reglas: 'Reglas', privacidad: 'Privacidad', sin_datos: 'Sin datos', respaldo: 'Respaldo local' };

function ChipOrigen({ meta }: { meta: ChatMetadata }) {
  const s = meta.ms != null ? (meta.ms / 1000).toLocaleString('es-CO', { maximumFractionDigits: 1 }) : null;
  return (
    <p className={cn('flex flex-wrap items-center gap-x-1.5 text-[0.6875rem] text-muted-foreground')}>
      <span className="inline-flex items-center gap-1"><span className="size-1.5 rounded-full bg-acento" />{ORIGEN[meta.origen ?? ''] ?? meta.origen}</span>
      {meta.modelo && <span>· {meta.modelo}</span>}
      {s && <span className="tabular-nums">· {s} s</span>}
    </p>
  );
}
