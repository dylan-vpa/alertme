// Paleta de comandos (Ctrl/Cmd+K): abre paneles, el plan de una zona, conversaciones y acciones.
import { MessageSquare, Settings, SquarePen, UserCog } from 'lucide-react';
import { usePaneles, type ParamsPanel } from '@/lib/paneles';
import type { ConversacionMeta } from '@/lib/conversaciones';
import type { Rol, ZonaPlan } from '@/lib/types';
import { Command, CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandShortcut } from '../ui/command';

export function Paleta({ abierta, setAbierta, rol, plan, conversaciones, alPanel, alConversacion, alNueva, alConfig, alUsuarios }: {
  abierta: boolean; setAbierta: (v: boolean) => void; rol: Rol; plan: ZonaPlan[]; conversaciones: ConversacionMeta[];
  alPanel: (id: string, params?: ParamsPanel) => void; alConversacion: (id: string) => void; alNueva: () => void;
  alConfig?: () => void; alUsuarios?: () => void;
}) {
  const paneles = usePaneles(rol);
  const hacer = (f: () => void) => () => { setAbierta(false); f(); };
  return (
    <CommandDialog open={abierta} onOpenChange={setAbierta} title="Buscar o abrir" description="Abra una vista, el plan de una zona o una conversación" className="top-1/2 -translate-y-1/2 sm:max-w-xl">
      <Command loop>
      <CommandInput placeholder="Buscar una vista, una zona o una conversación…" />
      <CommandList className="h-[min(60dvh,26rem)] max-h-none">
        <CommandEmpty>Sin resultados.</CommandEmpty>
        <CommandGroup heading="Vistas">
          {paneles.map((p) => (
            <CommandItem key={p.id} value={`vista ${p.titulo}`} keywords={[p.descripcion ?? '', ...(p.palabras ?? [])]} onSelect={hacer(() => alPanel(p.id))} className="gap-3 py-2">
              <p.icono aria-hidden />
              <span className="flex min-w-0 flex-col">
                <span>{p.titulo}</span>
                {p.descripcion && <span className="truncate text-xs text-muted-foreground">{p.descripcion}</span>}
              </span>
            </CommandItem>
          ))}
        </CommandGroup>
        <CommandGroup heading="Acciones">
          <CommandItem value="nueva conversacion" onSelect={hacer(alNueva)}><SquarePen aria-hidden /> Nueva conversación</CommandItem>
          {alConfig && <CommandItem value="configuracion ajustes" onSelect={hacer(alConfig)}><Settings aria-hidden /> Configuración</CommandItem>}
          {alUsuarios && <CommandItem value="usuarios administracion" onSelect={hacer(alUsuarios)}><UserCog aria-hidden /> Usuarios</CommandItem>}
        </CommandGroup>
        {plan.length > 0 && (
          <CommandGroup heading="Plan de una zona">
            {plan.map((z) => (
              <CommandItem key={z.id_zona} value={`plan ${z.id_zona} ${z.nombre_zona}`} onSelect={hacer(() => alPanel('plan', { zona: z.id_zona }))}>
                <span className="w-12 shrink-0 font-mono text-xs text-muted-foreground">{z.id_zona}</span>
                <span className="truncate">{z.nombre_zona}</span>
                <CommandShortcut>#{z.orden}</CommandShortcut>
              </CommandItem>
            ))}
          </CommandGroup>
        )}
        {conversaciones.length > 0 && (
          <CommandGroup heading="Conversaciones">
            {conversaciones.slice(0, 30).map((c) => (
              <CommandItem key={c.id} value={`conversacion ${c.titulo} ${c.id}`} onSelect={hacer(() => alConversacion(c.id))}>
                <MessageSquare aria-hidden /> <span className="truncate">{c.titulo}</span>
              </CommandItem>
            ))}
          </CommandGroup>
        )}
      </CommandList>
      </Command>
    </CommandDialog>
  );
}
