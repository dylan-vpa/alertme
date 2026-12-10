import { CloudRain, Layers, Loader2, TriangleAlert } from 'lucide-react';
import { cn } from '@/lib/utils';

export type IdCapa = 'riesgo' | 'clima' | 'alertas';
export type Capas = Record<IdCapa, boolean>;
export const CAPAS_INICIALES: Capas = { riesgo: true, clima: false, alertas: true };

const DEF: { id: IdCapa; nombre: string; corto?: string; ayuda: string; Icono: typeof Layers }[] = [
  { id: 'riesgo', nombre: 'Riesgo', ayuda: 'Zonas de amenaza e inmuebles por nivel', Icono: Layers },
  { id: 'clima', nombre: 'Clima', ayuda: 'Lluvia por zona: en tiempo real o de la muestra, según Configuración', Icono: CloudRain },
  { id: 'alertas', nombre: 'Puntos de alerta', corto: 'Alertas', ayuda: 'Zonas en alerta por lluvia e inmuebles críticos', Icono: TriangleAlert },
];

/** Botones de capas sobre el mapa del Asistente. Cada uno es un interruptor (aria-pressed) que se usa con Tab y Enter. */
export function SelectorCapas({ capas, alCambiar, sinClima, estadoClima, antes }: {
  capas: Capas; alCambiar: (id: IdCapa, v: boolean) => void;
  /** Ciudadanía: el pronóstico por zona es interno (en público se consulta por barrio). */
  sinClima?: boolean;
  estadoClima?: { cargando: boolean; error: string | null };
  /** Controles que van a la izquierda de las capas (maximizar o cerrar el mapa). */
  antes?: React.ReactNode;
}) {
  const visibles = DEF.filter((c) => !(sinClima && c.id === 'clima'));
  return (
    <div className="absolute top-3 left-3 z-10 flex max-w-[calc(100%-6rem)] flex-col items-start gap-1.5">
      <div className="flex items-start gap-1.5">
      {antes}
      <div role="group" aria-label="Capas del mapa" className="flex flex-wrap gap-1 rounded-lg border bg-background/95 p-1 shadow-sm supports-backdrop-filter:backdrop-blur">
        {visibles.map(({ id, nombre, corto, ayuda, Icono }) => {
          const activa = capas[id];
          const cargando = id === 'clima' && activa && estadoClima?.cargando;
          return (
            <button key={id} type="button" aria-pressed={activa} title={ayuda} onClick={() => alCambiar(id, !activa)}
              className={cn('flex h-8 items-center gap-1.5 rounded-md px-2 text-xs font-medium outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 motion-reduce:transition-none',
                activa ? 'bg-foreground text-background' : 'text-muted-foreground hover:bg-muted hover:text-foreground')}>
              {cargando ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : <Icono className="size-3.5" aria-hidden />}
              {corto ? <><span className="sm:hidden">{corto}</span><span className="hidden sm:inline">{nombre}</span></> : nombre}
            </button>
          );
        })}
      </div>
      </div>
      {capas.clima && estadoClima?.error && (
        <p role="status" className="rounded-md border bg-background/95 px-2 py-1 text-xs text-destructive shadow-sm">{estadoClima.error}</p>
      )}
    </div>
  );
}
