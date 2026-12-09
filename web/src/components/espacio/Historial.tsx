// Historial de conversaciones en la barra lateral, como en ChatGPT o Claude: agrupado por fecha, con búsqueda,
// renombrar, fijar y borrar (con confirmación).
import { useEffect, useMemo, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { MoreHorizontal, Pencil, Pin, PinOff, Search, Trash2, X } from 'lucide-react';
import { agruparPorFecha, type ConversacionMeta, type Historial as H } from '@/lib/conversaciones';
import { cn } from '@/lib/utils';
import {
  SidebarGroup, SidebarGroupContent, SidebarGroupLabel, SidebarMenu, SidebarMenuAction, SidebarMenuButton, SidebarMenuItem, SidebarMenuSkeleton,
} from '../ui/sidebar';
import { Button } from '../ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '../ui/dropdown-menu';

const sinTildes = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export function Historial({ historial, actual, alElegir, alBorrada, buscando, setBuscando }: {
  historial: H; actual: string | null;
  alElegir: (id: string) => void;
  /** Se borró una conversación (si era la abierta, el espacio empieza una nueva). */
  alBorrada: (id: string) => void;
  buscando: boolean; setBuscando: (v: boolean) => void;
}) {
  const [q, setQ] = useState('');
  const [editando, setEditando] = useState<string | null>(null);
  const [aBorrar, setABorrar] = useState<ConversacionMeta | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reducido = useReducedMotion();
  const buscador = useRef<HTMLInputElement>(null);
  useEffect(() => { if (buscando) buscador.current?.focus(); else setQ(''); }, [buscando]);

  const filtradas = useMemo(() => {
    const t = sinTildes(q.trim());
    return t ? historial.lista.filter((c) => sinTildes(c.titulo).includes(t)) : historial.lista;
  }, [historial.lista, q]);
  const grupos = useMemo(() => agruparPorFecha(filtradas), [filtradas]);

  const fallo = (e: unknown) => setError(e instanceof Error ? e.message : 'No se pudo guardar el cambio.');
  const borrar = async () => {
    if (!aBorrar) return;
    const c = aBorrar;
    setABorrar(null);
    try { await historial.borrar(c.id); alBorrada(c.id); } catch (e) { fallo(e); }
  };

  return (
    <>
      {buscando && (
        <div className="px-3 pb-1 group-data-[collapsible=icon]:hidden">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <label htmlFor="buscar-conversacion" className="sr-only">Buscar conversaciones</label>
            <input id="buscar-conversacion" ref={buscador} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar conversaciones" autoComplete="off"
              onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); setBuscando(false); } }}
              className="h-9 w-full rounded-lg border bg-background pr-8 pl-8 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/40" />
            <button type="button" onClick={() => setBuscando(false)} aria-label="Cerrar la búsqueda"
              className="absolute top-1/2 right-1 flex size-7 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
              <X className="size-3.5" />
            </button>
          </div>
        </div>
      )}
      {error && (
        <p role="alert" className="mx-3 mb-1 flex items-start gap-2 rounded-lg bg-destructive/10 px-2.5 py-2 text-xs text-destructive group-data-[collapsible=icon]:hidden">
          <span className="flex-1">{error}</span>
          <button type="button" onClick={() => setError(null)} aria-label="Cerrar aviso" className="shrink-0"><X className="size-3.5" /></button>
        </p>
      )}
      <nav aria-label="Conversaciones" className="contents">
        {!historial.listo ? (
          <SidebarGroup className="group-data-[collapsible=icon]:hidden">
            <SidebarMenu>{[0, 1, 2].map((i) => <SidebarMenuItem key={i}><SidebarMenuSkeleton /></SidebarMenuItem>)}</SidebarMenu>
          </SidebarGroup>
        ) : grupos.length === 0 ? (
          <p className="px-5 py-3 text-xs leading-relaxed text-muted-foreground group-data-[collapsible=icon]:hidden">
            {q.trim() ? 'Ninguna conversación coincide.' : 'Sus conversaciones aparecerán aquí. Cada una guarda sus mensajes y los paneles que abrió.'}
          </p>
        ) : grupos.map((g) => (
          <SidebarGroup key={g.titulo} className="py-1 group-data-[collapsible=icon]:hidden">
            <SidebarGroupLabel className="h-7 text-xs font-normal text-muted-foreground/90">{g.titulo}</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu className="gap-0.5">
                {g.items.map((c) => (
                  <motion.li key={c.id} layout={!reducido} initial={reducido ? false : { opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.18 }}
                    data-slot="sidebar-menu-item" data-sidebar="menu-item" className="group/menu-item relative">
                    {editando === c.id ? (
                      <Renombrar c={c} alTerminar={(t) => {
                        setEditando(null);
                        if (t && t !== c.titulo) historial.actualizar(c.id, { titulo: t }).catch(fallo);
                        requestAnimationFrame(() => document.getElementById(`conv-${c.id}`)?.focus());
                      }} />
                    ) : (
                      <>
                        <SidebarMenuButton id={`conv-${c.id}`} isActive={actual === c.id} aria-current={actual === c.id ? 'page' : undefined}
                          onClick={() => alElegir(c.id)} title={c.titulo}
                          className="h-9 rounded-lg pr-8 text-[0.875rem] data-active:bg-black/[0.06] data-active:font-normal dark:data-active:bg-white/[0.08]">
                          {c.fijada && <Pin className="size-3.5! text-muted-foreground" aria-label="Fijada" />}
                          <span className="truncate">{c.titulo}</span>
                        </SidebarMenuButton>
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <SidebarMenuAction showOnHover aria-label={`Opciones de «${c.titulo}»`} className="top-2! size-6 w-6 rounded-md data-[state=open]:bg-sidebar-accent">
                              <MoreHorizontal />
                            </SidebarMenuAction>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent side="right" align="start" className="w-44">
                            <DropdownMenuItem onSelect={() => setTimeout(() => setEditando(c.id), 0)}><Pencil /> Renombrar</DropdownMenuItem>
                            <DropdownMenuItem onSelect={() => historial.actualizar(c.id, { fijada: !c.fijada }).catch(fallo)}>
                              {c.fijada ? <><PinOff /> Desfijar</> : <><Pin /> Fijar</>}
                            </DropdownMenuItem>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem className="text-destructive focus:text-destructive [&_svg]:text-destructive" onSelect={() => setABorrar(c)}><Trash2 /> Borrar</DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </>
                    )}
                  </motion.li>
                ))}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        ))}
      </nav>

      <Dialog open={!!aBorrar} onOpenChange={(o) => { if (!o) setABorrar(null); }}>
        <DialogContent showCloseButton={false} className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>¿Borrar esta conversación?</DialogTitle>
            <DialogDescription>
              Se borra «{aBorrar?.titulo}» con sus mensajes y los paneles que tenía abiertos. No se puede deshacer.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setABorrar(null)} autoFocus>Cancelar</Button>
            <Button variant="destructive" onClick={borrar}><Trash2 /> Borrar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

function Renombrar({ c, alTerminar }: { c: ConversacionMeta; alTerminar: (t: string | null) => void }) {
  const [t, setT] = useState(c.titulo);
  const ref = useRef<HTMLInputElement>(null);
  const hecho = useRef(false);
  useEffect(() => { ref.current?.focus(); ref.current?.select(); }, []);
  const fin = (v: string | null) => { if (hecho.current) return; hecho.current = true; alTerminar(v?.trim() ? v.trim().slice(0, 120) : null); };
  return (
    <input ref={ref} value={t} onChange={(e) => setT(e.target.value)} aria-label="Nuevo nombre de la conversación" maxLength={120}
      onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); fin(t); } if (e.key === 'Escape') { e.preventDefault(); fin(null); } }}
      onBlur={() => fin(t)}
      className={cn('h-9 w-full rounded-lg border border-ring bg-background px-2 text-sm outline-none ring-3 ring-ring/30')} />
  );
}
