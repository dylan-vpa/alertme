// Lienzo del flujo: los mismos bloques del riel (cuándo → condiciones → pasos → envío) como nodos que se arrastran,
// con las ramas reales del motor: «no se cumplen» termina sin aviso y la aprobación puede rechazar o vencer.
// Las posiciones se recuerdan por flujo en este navegador; el flujo en sí solo cambia con «Guardar cambios».
import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import {
  Background, BackgroundVariant, Controls, Handle, MarkerType, Panel, Position, ReactFlow,
  applyNodeChanges, type Edge, type Node, type NodeChange, type NodeProps,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { CircleCheck, CircleSlash, Lock, Maximize2, Minimize2, Plus, Trash2, Wand2, type LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '../ui/button';
import { Switch } from '../ui/switch';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from '../ui/dropdown-menu';
import type { TipoPaso } from './tipos';

export type BloqueLienzo = {
  id: string; etiqueta: string; titulo: string; resumen: string; Icono: LucideIcon;
  paso?: TipoPaso; apagado?: boolean; destacado?: boolean; candado?: string;
  alAbrir: () => void;
};

type DatosTarjeta = BloqueLienzo & {
  alActivar?: (v: boolean) => void; alQuitar?: () => void;
  entradas: ('left' | 'top' | 'bottom')[]; salidas: ('right' | 'bottom' | 'top')[];
};
type DatosFin = { texto: string; tono: 'ok' | 'fin' };

const ANCHO = 248, FILA = 190, LADO = 330;
const LLAVE = (id: string) => `tp:lienzo-flujo:${id}`;

const Tarjeta = memo(function Tarjeta({ data, selected }: NodeProps<Node<DatosTarjeta>>) {
  const { Icono } = data;
  return (
    <div style={{ width: ANCHO }} tabIndex={-1}
      className={cn('group rounded-2xl border bg-card p-3 text-left shadow-sm transition-colors',
        selected ? 'border-acento ring-2 ring-acento/30' : 'hover:border-acento/50',
        data.destacado && 'border-amber-600/50 bg-amber-50 dark:bg-amber-950/40', data.apagado && 'border-dashed bg-muted/40')}>
      {data.entradas.map((p) => <Handle key={`e-${p}`} id={`e-${p}`} type="target" position={p === 'left' ? Position.Left : p === 'top' ? Position.Top : Position.Bottom} isConnectable={false} className="!size-2 !border-0 !bg-muted-foreground/50" />)}
      {data.salidas.map((p) => <Handle key={`s-${p}`} id={`s-${p}`} type="source" position={p === 'right' ? Position.Right : p === 'top' ? Position.Top : Position.Bottom} isConnectable={false} className="!size-2 !border-0 !bg-muted-foreground/50" />)}
      <div className="flex items-start gap-2.5">
        <span aria-hidden className={cn('flex size-8 shrink-0 items-center justify-center rounded-lg border',
          data.destacado ? 'border-amber-600/50 text-amber-700 dark:text-amber-400' : data.apagado ? 'border-dashed text-muted-foreground' : 'border-acento/40 bg-acento/10 text-acento')}>
          <Icono className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[0.6875rem] font-medium tracking-wide text-muted-foreground uppercase">{data.etiqueta}</p>
          <p className={cn('truncate text-sm font-semibold', data.apagado && 'text-muted-foreground line-through decoration-1')}>{data.titulo}</p>
        </div>
        {data.candado && <span title={data.candado} className="inline-flex items-center gap-1 rounded-full border border-amber-600/40 px-1.5 py-0.5 text-[0.625rem] font-medium text-amber-800 dark:text-amber-300"><Lock className="size-3" aria-hidden />{data.candado}</span>}
      </div>
      <p className="mt-2 line-clamp-3 text-xs text-muted-foreground">{data.resumen}</p>
      {data.paso && (
        <div className="nodrag mt-2.5 flex items-center justify-between gap-2 border-t pt-2" onClick={(e) => e.stopPropagation()}>
          <label className="flex items-center gap-2 text-xs">
            <Switch checked={!data.apagado} disabled={!data.alActivar} onCheckedChange={(v) => data.alActivar?.(v)}
              aria-label={`${data.apagado ? 'Activar' : 'Saltar'} el paso «${data.titulo}»`} />
            {data.apagado ? 'Se salta' : 'Activo'}
          </label>
          {data.alQuitar && (
            <Button variant="ghost" size="icon-sm" onClick={data.alQuitar} aria-label={`Quitar el paso «${data.titulo}» del flujo`} title="Quitar del flujo">
              <Trash2 />
            </Button>
          )}
        </div>
      )}
    </div>
  );
});

const Fin = memo(function Fin({ data }: NodeProps<Node<DatosFin>>) {
  const I = data.tono === 'ok' ? CircleCheck : CircleSlash;
  return (
    <div className={cn('flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium shadow-sm',
      data.tono === 'ok' ? 'border-acento/50 bg-acento/10 text-foreground' : 'bg-card text-muted-foreground')}>
      <Handle type="target" position={Position.Left} id="e-left" isConnectable={false} className="!size-2 !border-0 !bg-muted-foreground/50" />
      <Handle type="target" position={Position.Top} id="e-top" isConnectable={false} className="!size-2 !border-0 !bg-muted-foreground/50" />
      <I className="size-3.5" aria-hidden /> {data.texto}
    </div>
  );
});

const TIPOS = { tarjeta: Tarjeta, fin: Fin };

const leerPos = (id: string): Record<string, { x: number; y: number }> => {
  try { return JSON.parse(localStorage.getItem(LLAVE(id)) ?? '{}'); } catch { return {}; }
};

export function LienzoFlujo({ idFlujo, bloques, hogares, faltantes, nombresPasos, alActivarPaso, alQuitarPaso, alAgregarPaso, bloqueado }: {
  idFlujo: string;
  /** En orden: inicio, condiciones, los pasos y luego destinatarios y mensajes. */
  bloques: BloqueLienzo[];
  hogares: boolean;
  faltantes: TipoPaso[];
  nombresPasos: Record<TipoPaso, string>;
  alActivarPaso: (t: TipoPaso, v: boolean) => void;
  alQuitarPaso: (t: TipoPaso) => void;
  alAgregarPaso: (t: TipoPaso) => void;
  /** Pasos que no se pueden apagar ni quitar (la aprobación en avisos a hogares). */
  bloqueado: (t: TipoPaso) => boolean;
}) {
  const oscuro = useOscuro();
  const [guardadas, setGuardadas] = useState(() => leerPos(idFlujo));
  useEffect(() => setGuardadas(leerPos(idFlujo)), [idFlujo]);

  // Nodos y aristas derivados del flujo; la posición guardada gana sobre la calculada.
  const { base, aristas } = useMemo(() => {
    const inicio = bloques[0], cond = bloques[1];
    const pasos = bloques.filter((b) => b.paso);
    const dest = bloques.find((b) => b.id === 'destinatarios');
    const msj = bloques.find((b) => b.id === 'mensajes');
    const cadena = [inicio, cond, ...pasos];
    const nodos: Node[] = [];
    const ar: Edge[] = [];
    const ultimoPaso = pasos.length ? pasos.length - 1 : -1;
    const conPasos = pasos.length > 0;
    // De arriba abajo, como se lee: la cadena principal al centro, las ramas que terminan a la derecha y
    // lo que usa el envío (a quién y qué dice) a la izquierda.
    cadena.forEach((b, i) => {
      const esPaso = !!b.paso;
      const t = b.paso;
      nodos.push({
        id: b.id, type: 'tarjeta', position: { x: 0, y: i * FILA },
        data: {
          ...b,
          entradas: i === 0 ? [] : t === 'enviar' ? ['top', 'left'] : ['top'],
          salidas: ['bottom', ...(b.id === 'condiciones' || t === 'aprobacion' ? ['right' as const] : [])],
          alActivar: esPaso && !bloqueado(t!) ? (v: boolean) => alActivarPaso(t!, v) : undefined,
          alQuitar: esPaso && !bloqueado(t!) && pasos.length > 1 ? () => alQuitarPaso(t!) : undefined,
        } satisfies DatosTarjeta,
      });
      if (i > 0) {
        const previo = cadena[i - 1];
        const etiqueta = previo.id === 'condiciones' ? 'se cumplen' : previo.paso === 'aprobacion' && !previo.apagado ? 'aprobado' : b.apagado ? 'se salta' : undefined;
        ar.push(arista(previo.id, b.id, 's-bottom', 'e-top', etiqueta, { punteada: !!b.apagado }));
      }
    });
    // Ramas que terminan sin aviso.
    nodos.push({ id: 'fin-no', type: 'fin', position: { x: LADO, y: FILA + 50 }, data: { texto: 'Fin: no se avisa', tono: 'fin' } satisfies DatosFin });
    ar.push(arista('condiciones', 'fin-no', 's-right', 'e-left', 'no se cumplen'));
    const ap = pasos.find((p) => p.paso === 'aprobacion' && !p.apagado);
    if (ap) {
      const col = cadena.indexOf(ap);
      nodos.push({ id: 'fin-rechazo', type: 'fin', position: { x: LADO, y: col * FILA + 50 }, data: { texto: hogares ? 'Fin: nadie recibe nada' : 'Fin: no se publica', tono: 'fin' } satisfies DatosFin });
      ar.push(arista(ap.id, 'fin-rechazo', 's-right', 'e-left', 'rechazado o vence (30 min)'));
    }
    // Envío: a quién y qué dice entran por arriba y por abajo; después, el fin con aviso.
    const env = pasos.find((p) => p.paso === 'enviar');
    const colEnv = env ? cadena.indexOf(env) : cadena.length;
    if (dest) nodos.push({ id: dest.id, type: 'tarjeta', position: { x: -LADO, y: colEnv * FILA - 110 }, data: { ...dest, entradas: [], salidas: ['right'] } satisfies DatosTarjeta });
    if (msj) nodos.push({ id: msj.id, type: 'tarjeta', position: { x: -LADO, y: colEnv * FILA + 90 }, data: { ...msj, entradas: [], salidas: ['right'] } satisfies DatosTarjeta });
    if (env) {
      if (dest) ar.push(arista(dest.id, env.id, 's-right', 'e-left', 'a quién', { secundaria: true }));
      if (msj) ar.push(arista(msj.id, env.id, 's-right', 'e-left', 'qué dice', { secundaria: true }));
    }
    const ultimo = conPasos ? pasos[ultimoPaso] : cond;
    nodos.push({ id: 'fin-ok', type: 'fin', position: { x: 50, y: (cadena.indexOf(ultimo) + 1) * FILA },
      data: { texto: env ? (hogares ? 'Fin: avisos enviados' : 'Fin: aviso entregado') : 'Fin', tono: 'ok' } satisfies DatosFin });
    ar.push(arista(ultimo.id, 'fin-ok', 's-bottom', 'e-top', env && !env.apagado ? 'enviado' : undefined));
    return { base: nodos, aristas: ar };
  }, [bloques, hogares, bloqueado, alActivarPaso, alQuitarPaso]);

  const [nodos, setNodos] = useState<Node[]>([]);
  useEffect(() => {
    setNodos((prev) => base.map((n) => ({
      ...n,
      position: guardadas[n.id] ?? n.position,
      selected: prev.find((p) => p.id === n.id)?.selected ?? false,
    })));
  }, [base, guardadas]);

  const alCambiar = useCallback((cambios: NodeChange[]) => setNodos((ns) => applyNodeChanges(cambios, ns)), []);
  const alSoltar = useCallback((_: unknown, n: Node) => {
    setGuardadas((g) => {
      const nuevas = { ...g, [n.id]: { x: Math.round(n.position.x), y: Math.round(n.position.y) } };
      try { localStorage.setItem(LLAVE(idFlujo), JSON.stringify(nuevas)); } catch { /* sin almacenamiento */ }
      return nuevas;
    });
  }, [idFlujo]);
  const ordenar = () => {
    try { localStorage.removeItem(LLAVE(idFlujo)); } catch { /* sin almacenamiento */ }
    setGuardadas({});
  };
  const abrir = (id: string) => {
    // Arrastrar evita que el clic enfoque el bloque: se enfoca a mano para que el foco vuelva a él al cerrar el editor.
    document.querySelector<HTMLElement>(`[data-lienzo-flujo] .react-flow__node[data-id="${CSS.escape(id)}"]`)?.focus({ preventScroll: true });
    bloques.find((b) => b.id === id)?.alAbrir();
  };
  const [grande, setGrande] = useState(false);
  useEffect(() => {
    if (!grande) return;
    const f = (e: KeyboardEvent) => { if (e.key === 'Escape' && !document.querySelector('[role="dialog"]')) setGrande(false); };
    window.addEventListener('keydown', f);
    return () => window.removeEventListener('keydown', f);
  }, [grande]);
  // Al abrir se encuadra el comienzo (legible); «Ajustar» en los controles muestra todo el flujo.
  const inicioVista = useMemo(() => ({ padding: 0.2, maxZoom: 1, nodes: [{ id: 'inicio' }, { id: 'condiciones' }, { id: 'fin-no' }] }), []);

  return (
    <div data-lienzo-flujo className={cn('overflow-hidden border bg-muted/20', grande ? 'fixed inset-3 z-40 rounded-2xl bg-background shadow-2xl' : 'h-[min(78dvh,680px)] rounded-2xl')}
      role={grande ? 'region' : undefined} aria-label={grande ? 'Lienzo del flujo en pantalla completa' : undefined}>
      <ReactFlow nodes={nodos} edges={aristas} nodeTypes={TIPOS} onNodesChange={alCambiar} onNodeDragStop={alSoltar}
        onNodeClick={(_, n) => abrir(n.id)}
        onNodeDoubleClick={(_, n) => abrir(n.id)}
        nodesConnectable={false} edgesFocusable={false} elementsSelectable deleteKeyCode={null}
        key={grande ? 'grande' : 'normal'} fitView fitViewOptions={grande ? { padding: 0.1, maxZoom: 1 } : inicioVista} minZoom={0.25} maxZoom={1.5} proOptions={{ hideAttribution: true }}
        colorMode={oscuro ? 'dark' : 'light'}
        ariaLabelConfig={{ 'node.a11yDescription.default': 'Enter abre el editor del bloque. Flechas mueven el bloque.' }}
        onKeyDown={(e) => {
          const el = (e.target as HTMLElement).closest<HTMLElement>('.react-flow__node');
          if (e.key === 'Enter' && el?.dataset.id) { e.preventDefault(); abrir(el.dataset.id); }
        }}>
        <Background variant={BackgroundVariant.Dots} gap={18} size={1.4} />
        <Controls showInteractive={false} position="bottom-right" />
        <Panel position="top-left" className="flex flex-wrap gap-2">
          {faltantes.length > 0 && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild><Button size="sm" variant="outline" className="bg-background"><Plus /> Agregar paso</Button></DropdownMenuTrigger>
              <DropdownMenuContent align="start">
                <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">Se ubica en su lugar del orden</DropdownMenuLabel>
                {faltantes.map((t) => <DropdownMenuItem key={t} onSelect={() => alAgregarPaso(t)}>{nombresPasos[t]}</DropdownMenuItem>)}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          <Button size="sm" variant="outline" className="bg-background" onClick={ordenar} title="Vuelve a acomodar los bloques"><Wand2 /> Ordenar</Button>
          <Button size="sm" variant="outline" className="bg-background" onClick={() => setGrande((g) => !g)} aria-pressed={grande}>
            {grande ? <><Minimize2 /> Salir de pantalla completa</> : <><Maximize2 /> Pantalla completa</>}
          </Button>
        </Panel>
        <Panel position="bottom-left" className="max-w-sm rounded-lg bg-background/90 px-2.5 py-1.5 text-[0.6875rem] text-muted-foreground shadow-sm">
          Toque un bloque para editarlo. Los pasos siguen un orden fijo (calcular → filtrar → priorizar → redactar → aprobar → enviar): por eso se agregan en su lugar.
        </Panel>
      </ReactFlow>
    </div>
  );
}

function arista(origen: string, destino: string, sh: string, th: string, etiqueta?: string, op: { punteada?: boolean; secundaria?: boolean } = {}): Edge {
  return {
    id: `${origen}->${destino}`, source: origen, target: destino, sourceHandle: sh, targetHandle: th, type: 'smoothstep',
    label: etiqueta, labelBgPadding: [6, 3], labelBgBorderRadius: 6,
    labelStyle: { fontSize: 11, fontWeight: 500, fill: 'var(--foreground)' },
    labelBgStyle: { fill: 'var(--background)', stroke: 'var(--border)' },
    markerEnd: op.secundaria ? undefined : { type: MarkerType.ArrowClosed, width: 16, height: 16 },
    style: { strokeWidth: 1.5, strokeDasharray: op.punteada || op.secundaria ? '5 4' : undefined, stroke: op.secundaria ? 'var(--muted-foreground)' : undefined },
  };
}

function useOscuro() {
  const [o, setO] = useState(() => document.documentElement.classList.contains('dark'));
  useEffect(() => {
    const mo = new MutationObserver(() => setO(document.documentElement.classList.contains('dark')));
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => mo.disconnect();
  }, []);
  return o;
}
