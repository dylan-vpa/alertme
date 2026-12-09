import { useEffect, useState } from 'react';
import { BarChart3, Bot, Database, CloudRain, HardHat, ListOrdered, Map as MapaIcono, PanelLeft, ShieldCheck, Users, ClipboardList, type LucideIcon } from 'lucide-react';
import { api, useFuente } from '@/lib/api';
import type { Estado, Rol } from '@/lib/types';
import { cn } from '@/lib/utils';
import {
  Sidebar, SidebarContent, SidebarFooter, SidebarGroup, SidebarGroupContent, SidebarGroupLabel, SidebarHeader,
  SidebarMenu, SidebarMenuButton, SidebarMenuItem, SidebarRail, useSidebar,
} from './ui/sidebar';
import { Button } from './ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from './ui/tooltip';

export type Vista = 'chat' | 'mapa' | 'prioridad' | 'plan' | 'indicadores' | 'lluvia' | 'calidad';
export const VISTAS: { id: Vista; nombre: string; Icono: LucideIcon; soloFuncionario?: boolean }[] = [
  { id: 'chat', nombre: 'Asistente', Icono: Bot },
  { id: 'mapa', nombre: 'Mapa', Icono: MapaIcono },
  { id: 'plan', nombre: 'Plan por zona', Icono: ClipboardList },
  { id: 'indicadores', nombre: 'Indicadores', Icono: BarChart3 },
  { id: 'lluvia', nombre: 'Alerta por lluvia', Icono: CloudRain },
  { id: 'prioridad', nombre: 'Lista priorizada', Icono: ListOrdered, soloFuncionario: true },
  { id: 'calidad', nombre: 'Calidad de datos', Icono: Database },
];

// Los 3 actores del reto: equipo de prevención, funcionario de campo y familia (ciudadanía).
export const ROLES: { id: Rol; nombre: string; detalle: string; Icono: LucideIcon }[] = [
  { id: 'funcionario', nombre: 'Prevención', detalle: 'Planea zonas, medidas y orden', Icono: ShieldCheck },
  { id: 'campo', nombre: 'Campo', detalle: 'Programa y registra visitas', Icono: HardHat },
  { id: 'publico', nombre: 'Ciudadanía', detalle: 'Riesgo de su barrio y qué hacer', Icono: Users },
];

function Logo() {
  return (
    <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground" aria-hidden>
      <svg viewBox="0 0 32 32" className="size-5">
        <path d="M5.5 22c4.2-7.4 8.3-10.6 10.5-10.6S22.3 14.6 26.5 22" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />
        <circle cx="16" cy="11.4" r="2.8" fill="var(--acento)" />
      </svg>
    </span>
  );
}

function useEstadoIA(rol: Rol) {
  const [estado, setEstado] = useState<Estado | null>(null);
  const fuente = useFuente();
  useEffect(() => {
    let vivo = true;
    const leer = () => api.estado(rol).then((e) => vivo && setEstado(e));
    leer();
    const t = setInterval(leer, 15000);
    return () => { vivo = false; clearInterval(t); };
  }, [rol]);
  const ok = (v: unknown) => v === true || v === 'listo' || v === 'ok' || (typeof v === 'object' && v != null && (v as { listo?: boolean }).listo === true);
  const llm = estado && ok(estado.ia.llm);
  const tono = fuente === 'respaldo' ? 'apagado' : llm ? 'listo' : estado ? 'cargando' : 'apagado';
  const detalle = fuente === 'respaldo' ? 'API sin conexión: datos de respaldo' : llm ? 'Modelo cargado en este equipo' : 'Cargando el modelo local';
  return { estado, tono, detalle };
}

/** Indicador discreto de la IA local (va debajo del cuadro de texto del chat). */
export function ChipIA({ rol, className }: { rol: Rol; className?: string }) {
  const { estado, tono, detalle } = useEstadoIA(rol);
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button type="button" className={cn('inline-flex items-center gap-1.5 rounded-full px-1.5 text-[0.6875rem] text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring', className)}
          aria-label={`IA local con QVAC, sin internet. ${detalle}`}>
          <span className={cn('size-1.5 shrink-0 rounded-full', tono === 'listo' ? 'bg-acento' : tono === 'cargando' ? 'animate-pulso bg-amber-600' : 'bg-muted-foreground/60')} />
          IA local · QVAC · sin internet
        </button>
      </TooltipTrigger>
      <TooltipContent side="top" className="max-w-64 text-left">
        <p className="font-medium">{detalle}</p>
        <p className="mt-1 opacity-80">Responde Qwen3 1.7B en este computador, sin enviar datos a la nube.</p>
        {estado?.datos && <p className="mt-1 tabular-nums opacity-80">{estado.datos.inmuebles} inmuebles · {estado.datos.zonas} zonas</p>}
      </TooltipContent>
    </Tooltip>
  );
}

/** Barra lateral: vistas y rol. Fija en escritorio (colapsa a iconos); en móvil se abre como hoja. */
export function BarraLateral({ rol, setRol, vista, setVista }: { rol: Rol; setRol: (r: Rol) => void; vista: Vista; setVista: (v: Vista) => void }) {
  const { isMobile, setOpenMobile } = useSidebar();
  const vistas = VISTAS.filter((v) => rol === 'funcionario' || !v.soloFuncionario);
  const cerrarMovil = () => { if (isMobile) setOpenMobile(false); };
  return (
    <Sidebar collapsible="icon">
      <SidebarHeader>
        <div className="flex items-center gap-2.5 p-1 group-data-[collapsible=icon]:p-0">
          <Logo />
          <div className="min-w-0 leading-tight group-data-[collapsible=icon]:hidden">
            <div className="truncate text-[0.9375rem] font-semibold tracking-tight">Territorio Previene</div>
            <div className="truncate text-xs text-muted-foreground">Prevención del riesgo, Barranquilla</div>
          </div>
        </div>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel>Vistas</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {vistas.map((v) => (
                <SidebarMenuItem key={v.id}>
                  <SidebarMenuButton isActive={vista === v.id} tooltip={v.nombre} aria-current={vista === v.id ? 'page' : undefined}
                    onClick={() => { setVista(v.id); cerrarMovil(); }}>
                    <v.Icono /> <span>{v.nombre}</span>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
        <SidebarGroup>
          <SidebarGroupLabel id="etiqueta-rol">Rol</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu role="radiogroup" aria-labelledby="etiqueta-rol">
              {ROLES.map((r) => (
                <SidebarMenuItem key={r.id}>
                  <SidebarMenuButton role="radio" aria-checked={rol === r.id} aria-label={r.nombre} isActive={rol === r.id} tooltip={`${r.nombre}: ${r.detalle}`}
                    size="lg" onClick={() => { setRol(r.id); cerrarMovil(); }}
                    className="data-[active=true]:bg-primary data-[active=true]:text-primary-foreground data-[active=true]:hover:bg-primary/90 data-[active=true]:hover:text-primary-foreground">
                    <r.Icono />
                    <span className="flex min-w-0 flex-col leading-tight group-data-[collapsible=icon]:hidden">
                      <span className="font-medium">{r.nombre}</span>
                      <span className="truncate text-xs opacity-80">{r.detalle}</span>
                    </span>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter className="group-data-[collapsible=icon]:hidden">
        <p className="px-2 text-xs leading-snug text-muted-foreground">Demo sin login: el rol viaja en la cabecera X-Rol. Datos sintéticos del reto.</p>
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  );
}

/** Encabezado: botón de la barra lateral (solo icono), título de la vista y rol activo. */
export function BarraSuperior({ rol, vista }: { rol: Rol; vista: Vista }) {
  const { toggleSidebar, open, openMobile, isMobile } = useSidebar();
  const r = ROLES.find((x) => x.id === rol)!;
  const abierta = isMobile ? openMobile : open;
  return (
    <header className="relative z-30 flex h-14 shrink-0 items-center gap-2 border-b bg-background px-2 sm:px-3">
      <Button variant="ghost" size="icon" onClick={toggleSidebar} aria-label={abierta ? 'Cerrar barra lateral' : 'Abrir barra lateral'} aria-expanded={abierta}>
        <PanelLeft />
      </Button>
      <span className="md:hidden"><Logo /></span>
      <h1 className="min-w-0 truncate text-[0.9375rem] font-semibold tracking-tight">
        <span className="max-sm:hidden">Territorio Previene · </span>{VISTAS.find((v) => v.id === vista)?.nombre}
      </h1>
      <span className="ml-auto inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium">
        <span className="sr-only">Rol activo:</span><r.Icono className="size-3.5" aria-hidden /> {r.nombre}
      </span>
    </header>
  );
}
