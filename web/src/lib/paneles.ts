// Registro de paneles del Asistente. Cada vista (plan, indicadores, lluvia…) se abre como panel sobre el mapa,
// desde el chat, los comandos «/» o la paleta (Ctrl/Cmd+K). Otros módulos suman paneles con registrarPanel:
//
//   registrarPanel({ id: 'clima', titulo: 'Clima por zona', icono: CloudSun, componente: PanelClima });
//
// y acciones en el campo del chat (por ejemplo, adjuntar una foto) con registrarAccionEntrada.
import { useSyncExternalStore, type ComponentType } from 'react';
import type { LucideIcon } from 'lucide-react';
import type { Datos } from '@/App';
import type { Rol } from './types';

export type ParamsPanel = Record<string, string | number | boolean>;
export interface PanelAbierto { id: string; params: ParamsPanel }

/** Lo que recibe el componente de un panel. */
export interface PropsPanel {
  rol: Rol;
  d: Datos;
  params: ParamsPanel;
  /** Inmueble seleccionado (detalle) y cómo abrirlo; solo Prevención. */
  sel: string | null;
  alInmueble?: (id: string) => void;
  /** Lleva el mapa principal a una zona (la sincroniza con el panel). */
  alZona: (id: string) => void;
  /** Abre otro panel. */
  abrirPanel: (id: string, params?: ParamsPanel) => void;
  /** Hace una pregunta en el chat de la conversación actual. */
  preguntar: (texto: string) => void;
}

export interface DefPanel {
  id: string;
  titulo: string;
  icono: LucideIcon;
  /** Una línea para la paleta de comandos. */
  descripcion?: string;
  componente: ComponentType<PropsPanel>;
  /** Roles que lo ven (por defecto, todos). */
  roles?: Rol[];
  /** «lateral»: flota a la derecha del mapa. «amplio»: ventana grande (vistas que traen su propio mapa). */
  tamano?: 'lateral' | 'amplio';
  /** Palabras extra para la búsqueda de la paleta. */
  palabras?: string[];
  /** Orden en menús (menor primero). */
  orden?: number;
  /** Solo una acción (como «Mapa»): sale en menús y en la paleta, pero nunca se abre como panel. */
  accion?: true;
  /** Herramienta de apoyo: no va en la barra de íconos ni en los atajos del chat; se abre con Ctrl+K, desde el chat o desde otra ventana. */
  secundario?: true;
}

export interface DefAccionEntrada {
  id: string;
  /** Botón que va junto al micrófono en el campo del chat. Recibe el rol y cómo insertar texto. */
  componente: ComponentType<{ rol: Rol; deshabilitado: boolean; alTexto: (t: string) => void }>;
  roles?: Rol[];
}

const paneles = new Map<string, DefPanel>();
const acciones = new Map<string, DefAccionEntrada>();
const oyentes = new Set<() => void>();
let version = 0;
const avisar = () => { version++; oyentes.forEach((o) => o()); };
const suscribir = (cb: () => void) => { oyentes.add(cb); return () => { oyentes.delete(cb); }; };

/** Registra (o reemplaza) un panel. Devuelve la función para quitarlo. */
export function registrarPanel(def: DefPanel) {
  paneles.set(def.id, def);
  avisar();
  return () => { if (paneles.get(def.id) === def) { paneles.delete(def.id); avisar(); } };
}

/** Registra una acción en el campo del chat (por ejemplo, adjuntar foto). Devuelve la función para quitarla. */
export function registrarAccionEntrada(def: DefAccionEntrada) {
  acciones.set(def.id, def);
  avisar();
  return () => { if (acciones.get(def.id) === def) { acciones.delete(def.id); avisar(); } };
}

export const panelPorId = (id: string) => paneles.get(id);
const visible = (rol: Rol) => (x: { roles?: Rol[] }) => !x.roles || x.roles.includes(rol);

/** Paneles que puede abrir este rol, en orden. */
export function usePaneles(rol: Rol): DefPanel[] {
  useSyncExternalStore(suscribir, () => version);
  return [...paneles.values()].filter(visible(rol)).sort((a, b) => (a.orden ?? 99) - (b.orden ?? 99));
}

export function useAccionesEntrada(rol: Rol): DefAccionEntrada[] {
  useSyncExternalStore(suscribir, () => version);
  return [...acciones.values()].filter(visible(rol));
}

export const puedeVer = (rol: Rol, id: string) => { const p = paneles.get(id); return !!p && visible(rol)(p); };
