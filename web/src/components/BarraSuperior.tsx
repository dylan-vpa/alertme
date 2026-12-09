import { useEffect, useState } from 'react';
import { BarChart3, BookOpen, Bot, Database, CloudRain, HardHat, ListOrdered, Map as MapaIcono, ChevronsUpDown, PanelLeft, ShieldCheck, Users, ClipboardList, Settings, UserCog, LogIn, LogOut, KeyRound, type LucideIcon } from 'lucide-react';
import { api, useFuente } from '@/lib/api';
import type { Estado, Rol } from '@/lib/types';
import { cn } from '@/lib/utils';
import {
  Sidebar, SidebarContent, SidebarFooter, SidebarGroup, SidebarGroupContent, SidebarGroupLabel, SidebarHeader,
  SidebarMenu, SidebarMenuButton, SidebarMenuItem, SidebarRail, useSidebar,
} from './ui/sidebar';
import { Button } from './ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from './ui/tooltip';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger } from './ui/dropdown-menu';
import { auth, ROL_USUARIO, RUTA_LOGIN, type Sesion } from '@/lib/sesion';

export type Vista = 'chat' | 'mapa' | 'prioridad' | 'plan' | 'indicadores' | 'lluvia' | 'calidad' | 'kb' | 'config' | 'usuarios';
export const VISTAS: { id: Vista; nombre: string; Icono: LucideIcon; soloFuncionario?: boolean; soloAdmin?: boolean }[] = [
  { id: 'chat', nombre: 'Asistente', Icono: Bot },
  { id: 'mapa', nombre: 'Mapa', Icono: MapaIcono },
  { id: 'plan', nombre: 'Plan por zona', Icono: ClipboardList },
  { id: 'indicadores', nombre: 'Indicadores', Icono: BarChart3 },
  { id: 'lluvia', nombre: 'Alerta por lluvia', Icono: CloudRain },
  { id: 'prioridad', nombre: 'Lista priorizada', Icono: ListOrdered, soloFuncionario: true },
  { id: 'calidad', nombre: 'Calidad de datos', Icono: Database },
  { id: 'kb', nombre: 'Base de conocimiento', Icono: BookOpen, soloFuncionario: true },
  { id: 'config', nombre: 'Configuración', Icono: Settings, soloFuncionario: true },
  { id: 'usuarios', nombre: 'Usuarios', Icono: UserCog, soloAdmin: true },
];

// Los 3 actores del reto: equipo de prevención, funcionario de campo y familia (ciudadanía).
export const ROLES: { id: Rol; nombre: string; detalle: string; Icono: LucideIcon }[] = [
  { id: 'funcionario', nombre: 'Prevención', detalle: 'Planea zonas, medidas y orden', Icono: ShieldCheck },
  { id: 'campo', nombre: 'Campo', detalle: 'Programa y registra visitas', Icono: HardHat },
  { id: 'publico', nombre: 'Ciudadanía', detalle: 'Riesgo de su barrio y qué hacer', Icono: Users },
];

export function Logo() {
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

const salir = () => auth.logout().finally(() => window.location.assign('/app'));

/**
 * Selector tipo «cambio de proyecto». Con sesión muestra el usuario y su rol (cambiar de rol solo en modo demo);
 * sin sesión muestra Ciudadanía y el botón para ingresar.
 */
function SelectorRol({ rol, setRol, alElegir, sesion }: { rol: Rol; setRol: (r: Rol) => void; alElegir: () => void; sesion: Sesion | null }) {
  const usuario = sesion?.usuario ?? null;
  const demo = !!sesion?.demo;
  const base = ROLES.find((x) => x.id === rol)!;
  const r = usuario
    ? { ...base, nombre: usuario.nombre, detalle: ROL_USUARIO[usuario.rol].nombre, Icono: usuario.rol === 'admin' ? UserCog : base.Icono }
    : base;
  const { state, isMobile } = useSidebar();
  const collapsed = state === 'collapsed' && !isMobile;
  return (
    <SidebarMenu className="group-data-[collapsible=icon]:items-center">
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <SidebarMenuButton size="lg" tooltip={usuario ? `${r.nombre} · ${r.detalle}` : `Rol: ${r.nombre}`}
              aria-label={usuario ? `Sesión de ${r.nombre}, ${r.detalle}. Opciones de la cuenta` : demo ? `Rol activo: ${r.nombre}. Cambiar de rol` : `Rol: ${r.nombre}. Ingresar`}
              className="rounded-xl border bg-background shadow-xs hover:bg-sidebar-accent data-[state=open]:bg-sidebar-accent group-data-[collapsible=icon]:size-8! group-data-[collapsible=icon]:p-0! group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:rounded-lg group-data-[collapsible=icon]:border-0 group-data-[collapsible=icon]:shadow-none">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-acento/10 text-acento group-data-[collapsible=icon]:size-8">
                <r.Icono className="size-4" />
              </span>
              <span className="flex min-w-0 flex-1 flex-col leading-tight group-data-[collapsible=icon]:hidden">
                <span className="truncate text-sm font-medium">{r.nombre}</span>
                <span className="truncate text-xs text-muted-foreground">{r.detalle}</span>
              </span>
              <ChevronsUpDown className="ml-auto size-4 text-muted-foreground group-data-[collapsible=icon]:hidden" />
            </SidebarMenuButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" side={collapsed ? 'right' : 'bottom'} className="w-(--radix-dropdown-menu-trigger-width) min-w-60">
            {demo && !usuario && <>
            <DropdownMenuLabel>Cambiar de rol</DropdownMenuLabel>
            <DropdownMenuRadioGroup value={rol} onValueChange={(v) => { setRol(v as Rol); alElegir(); }}>
              {ROLES.map((x) => (
                <DropdownMenuRadioItem key={x.id} value={x.id}>
                  <span className="flex size-7 shrink-0 items-center justify-center rounded-md border bg-background"><x.Icono className="size-3.5" /></span>
                  <span className="flex min-w-0 flex-col leading-tight">
                    <span className="font-medium">{x.nombre}</span>
                    <span className="truncate text-xs text-muted-foreground">{x.detalle}</span>
                  </span>
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
            <DropdownMenuSeparator />
            <p className="px-2 pb-1 text-xs leading-snug text-muted-foreground">Modo demo: cambia de rol sin login. Cada rol ve solo lo que le corresponde.</p>
            <DropdownMenuSeparator />
            </>}
            {usuario ? <>
              <DropdownMenuLabel className="font-normal">
                <span className="block truncate font-medium">{usuario.nombre}</span>
                <span className="block truncate text-xs text-muted-foreground">{usuario.usuario} · {ROL_USUARIO[usuario.rol].nombre}</span>
              </DropdownMenuLabel>
              <DropdownMenuItem onSelect={() => window.location.assign(`${RUTA_LOGIN}?cambiar=1`)}><KeyRound /> Cambiar contraseña</DropdownMenuItem>
              <DropdownMenuItem onSelect={salir}><LogOut /> Cerrar sesión</DropdownMenuItem>
            </> : <>
              {!demo && <p className="px-2 pt-1.5 pb-1 text-xs leading-snug text-muted-foreground">Está como ciudadanía: ve el riesgo por barrio, sin datos de viviendas.</p>}
              <DropdownMenuItem onSelect={() => window.location.assign(RUTA_LOGIN)}><LogIn /> Ingresar (equipo)</DropdownMenuItem>
            </>}
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}

/** Barra lateral estilo ChatGPT: marca y botón de cerrar arriba, selector de rol, vistas y pie discreto. */
export function BarraLateral({ rol, setRol, vista, setVista, sesion }: { rol: Rol; setRol: (r: Rol) => void; vista: Vista; setVista: (v: Vista) => void; sesion: Sesion | null }) {
  const { isMobile, setOpenMobile, toggleSidebar } = useSidebar();
  const vistas = VISTAS.filter((v) => (rol === 'funcionario' || !v.soloFuncionario) && (!!sesion?.admin || !v.soloAdmin));
  const cerrarMovil = () => { if (isMobile) setOpenMobile(false); };
  return (
    <Sidebar collapsible="icon">
      <SidebarHeader className="gap-3 px-3 pt-3 group-data-[collapsible=icon]:items-center group-data-[collapsible=icon]:px-0">
        <div className="flex items-center gap-2 group-data-[collapsible=icon]:justify-center">
          <span className="group-data-[collapsible=icon]:hidden"><Logo /></span>
          <span className="min-w-0 flex-1 truncate text-[1.0625rem] font-semibold tracking-tight group-data-[collapsible=icon]:hidden">Territorio Previene</span>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button variant="ghost" size="icon" className="size-9 text-muted-foreground [&_svg]:size-[1.125rem] group-data-[collapsible=icon]:size-8" onClick={toggleSidebar} aria-label="Cerrar o abrir barra lateral">
                <PanelLeft />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="right">Barra lateral</TooltipContent>
          </Tooltip>
        </div>
        <SelectorRol rol={rol} setRol={setRol} alElegir={cerrarMovil} sesion={sesion} />
      </SidebarHeader>
      <SidebarContent className="px-1 group-data-[collapsible=icon]:px-0">
        <SidebarGroup className="group-data-[collapsible=icon]:px-0">
          <SidebarGroupLabel className="text-[0.8125rem] font-normal text-muted-foreground/80 group-data-[collapsible=icon]:hidden">Vistas</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu className="gap-0.5 group-data-[collapsible=icon]:items-center group-data-[collapsible=icon]:gap-1.5">
              {vistas.map((v) => (
                <SidebarMenuItem key={v.id}>
                  <SidebarMenuButton isActive={vista === v.id} tooltip={v.nombre} aria-current={vista === v.id ? 'page' : undefined}
                    onClick={() => { setVista(v.id); cerrarMovil(); }}
                    className="h-9 rounded-lg px-2.5 text-[0.9375rem] data-active:bg-black/[0.06] data-active:font-normal [&_svg]:size-[1.125rem] [&_svg]:stroke-[1.75] group-data-[collapsible=icon]:size-8! group-data-[collapsible=icon]:p-0! group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:[&>span]:hidden">
                    <v.Icono /> <span>{v.nombre}</span>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter className="px-3 pb-3 group-data-[collapsible=icon]:hidden">
        <div className="rounded-xl px-2 py-2 text-xs leading-snug text-muted-foreground">
          <p className="font-medium text-foreground/80">Barranquilla · DIVIPOLA 08001</p>
          <p>Datos sintéticos del reto. IA local, sin internet.</p>
        </div>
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
    <header className="relative z-30 flex h-14 shrink-0 items-center gap-2 bg-background px-3 sm:px-4">
      <Button variant="ghost" size="icon" onClick={toggleSidebar} aria-label={abierta ? 'Cerrar barra lateral' : 'Abrir barra lateral'} aria-expanded={abierta}
        className={cn(!isMobile && 'hidden')}>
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
