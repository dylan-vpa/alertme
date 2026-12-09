import { useEffect, useState } from 'react';
import { Building2, Menu, Users } from 'lucide-react';
import { api, useFuente } from '@/lib/api';
import type { Estado, Rol } from '@/lib/types';
import { cn } from '@/lib/utils';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { Separator } from './ui/separator';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from './ui/sheet';
import { Tabs, TabsList, TabsTrigger } from './ui/tabs';
import { ToggleGroup, ToggleGroupItem } from './ui/toggle-group';
import { Tooltip, TooltipContent, TooltipTrigger } from './ui/tooltip';

export type Vista = 'mapa' | 'prioridad' | 'plan' | 'indicadores' | 'lluvia';
export const VISTAS: { id: Vista; nombre: string; soloFuncionario?: boolean }[] = [
  { id: 'mapa', nombre: 'Mapa' },
  { id: 'prioridad', nombre: 'Prioridades', soloFuncionario: true },
  { id: 'plan', nombre: 'Plan por zona' },
  { id: 'indicadores', nombre: 'Indicadores' },
  { id: 'lluvia', nombre: 'Alerta por lluvia' },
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

function ChipIA({ rol, className }: { rol: Rol; className?: string }) {
  const { estado, tono, detalle } = useEstadoIA(rol);
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Badge variant="outline" tabIndex={0} className={cn('h-7 gap-2 rounded-full px-3 text-[13px] font-normal whitespace-nowrap', className)}>
          <span className="relative flex size-2">
            {tono === 'listo' && <span className="absolute inset-0 animate-ping rounded-full bg-acento/60 [animation-duration:2.4s]" />}
            <span className={cn('relative size-2 rounded-full', tono === 'listo' ? 'bg-acento' : tono === 'cargando' ? 'animate-pulso bg-amber-500' : 'bg-muted-foreground/50')} />
          </span>
          IA local · QVAC · sin internet
        </Badge>
      </TooltipTrigger>
      <TooltipContent side="bottom" align="end" className="max-w-64 text-left">
        <p className="font-medium">{detalle}</p>
        <p className="mt-1 opacity-80">Las explicaciones se generan con Qwen3 1.7B en este computador, sin enviar datos a la nube.</p>
        {estado?.datos && <p className="mt-1 tabular-nums opacity-80">{estado.datos.inmuebles} inmuebles · {estado.datos.zonas} zonas</p>}
      </TooltipContent>
    </Tooltip>
  );
}

function SelectorRol({ rol, setRol, className }: { rol: Rol; setRol: (r: Rol) => void; className?: string }) {
  return (
    <ToggleGroup type="single" variant="outline" spacing={0} value={rol} onValueChange={(v) => v && setRol(v as Rol)} aria-label="Rol" className={className}>
      <ToggleGroupItem value="funcionario" aria-label="Funcionario" className="gap-1.5 px-3 data-[state=on]:bg-primary data-[state=on]:text-primary-foreground">
        <Building2 /> <span className="max-sm:sr-only">Funcionario</span>
      </ToggleGroupItem>
      <ToggleGroupItem value="publico" aria-label="Consulta pública" className="gap-1.5 px-3 data-[state=on]:bg-primary data-[state=on]:text-primary-foreground">
        <Users /> <span className="max-sm:sr-only">Consulta pública</span>
      </ToggleGroupItem>
    </ToggleGroup>
  );
}

export function BarraSuperior({ rol, setRol, vista, setVista }: { rol: Rol; setRol: (r: Rol) => void; vista: Vista; setVista: (v: Vista) => void }) {
  const vistas = VISTAS.filter((v) => rol === 'funcionario' || !v.soloFuncionario);
  const [menu, setMenu] = useState(false);
  return (
    <header className="relative z-30 shrink-0 border-b bg-background/95 backdrop-blur supports-backdrop-filter:bg-background/80">
      <div className="flex h-14 items-center gap-3 px-3 sm:px-4 lg:px-6">
        <Sheet open={menu} onOpenChange={setMenu}>
          <SheetTrigger asChild>
            <Button variant="ghost" size="icon" className="md:hidden" aria-label="Abrir menú"><Menu /></Button>
          </SheetTrigger>
          <SheetContent side="left" className="w-72 gap-0 p-0">
            <SheetHeader className="border-b p-4">
              <SheetTitle>Territorio Previene</SheetTitle>
              <SheetDescription>Prevención del riesgo, Barranquilla</SheetDescription>
            </SheetHeader>
            <nav className="flex flex-col gap-1 p-3" aria-label="Secciones">
              {vistas.map((v) => (
                <Button key={v.id} variant={vista === v.id ? 'secondary' : 'ghost'} className="h-10 justify-start px-3"
                  aria-current={vista === v.id ? 'page' : undefined} onClick={() => { setVista(v.id); setMenu(false); }}>
                  {v.nombre}
                </Button>
              ))}
            </nav>
            <Separator />
            <div className="space-y-3 p-4">
              <p className="text-xs font-medium text-muted-foreground">Rol</p>
              <SelectorRol rol={rol} setRol={setRol} className="w-full [&>*]:flex-1" />
              <ChipIA rol={rol} />
            </div>
          </SheetContent>
        </Sheet>

        <div className="flex min-w-0 items-center gap-2.5">
          <Logo />
          <div className="min-w-0 leading-tight">
            <div className="truncate text-[15px] font-semibold tracking-tight">Territorio Previene</div>
            <div className="hidden text-xs text-muted-foreground xl:block">Prevención del riesgo, Barranquilla</div>
          </div>
        </div>

        <Tabs value={vista} onValueChange={(v) => setVista(v as Vista)} className="ml-2 hidden min-w-0 lg:flex">
          <TabsList aria-label="Secciones">
            {vistas.map((v) => <TabsTrigger key={v.id} value={v.id} className="px-3">{v.nombre}</TabsTrigger>)}
          </TabsList>
        </Tabs>

        <div className="ml-auto flex items-center gap-2">
          <ChipIA rol={rol} className="hidden md:inline-flex" />
          <SelectorRol rol={rol} setRol={setRol} className="hidden md:flex" />
          <SelectorRol rol={rol} setRol={setRol} className="md:hidden" />
        </div>
      </div>

      {/* Tablet: las secciones pasan a una segunda fila desplazable */}
      <div className="hidden overflow-x-auto px-4 pb-2 [scrollbar-width:none] md:block lg:hidden">
        <Tabs value={vista} onValueChange={(v) => setVista(v as Vista)}>
          <TabsList aria-label="Secciones">
            {vistas.map((v) => <TabsTrigger key={v.id} value={v.id} className="px-3">{v.nombre}</TabsTrigger>)}
          </TabsList>
        </Tabs>
      </div>
    </header>
  );
}
