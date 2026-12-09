import { useMemo, useState } from 'react';
import { Lock, Waves, MountainSnow, Flame, PanelBottomOpen } from 'lucide-react';
import { Button } from './ui/button';
import { ScrollArea } from './ui/scroll-area';
import { Sheet, SheetContent, SheetDescription, SheetTitle, SheetTrigger } from './ui/sheet';
import type { Datos } from '@/App';
import type { Agregado, Nivel, Rol } from '@/lib/types';
import { AMENAZA, NIVEL, NIVELES, n, pt } from '@/lib/dominio';
import { cn } from '@/lib/utils';
import { Mapa } from './Mapa';
import { MarcaNivel, EtiquetaNivel } from './ui/nivel';
import { BarraNiveles } from './ui/barra-niveles';

const ICONO_AMENAZA = { inundacion: Waves, deslizamiento: MountainSnow, incendio_forestal: Flame } as const;

// Vista pública: color de la zona según la proporción de sus inmuebles en nivel crítico.
const CORTES: { min: number; nivel: Nivel; texto: string }[] = [
  { min: 0.2, nivel: 'critico', texto: '20 % o más' },
  { min: 0.1, nivel: 'alto', texto: '10 a 20 %' },
  { min: 0.05, nivel: 'medio', texto: '5 a 10 %' },
  { min: 0, nivel: 'bajo', texto: 'menos de 5 %' },
];
const proporcionAlta = (a: Agregado) => a.por_nivel.critico / (a.inmuebles || 1);
const nivelZona = (a: Agregado) => CORTES.find((c) => proporcionAlta(a) >= c.min)!.nivel;

export function VistaMapa({ rol, d, sel, alInmueble }: { rol: Rol; d: Datos; sel: string | null; alInmueble?: (id: string) => void }) {
  const [ocultos, setOcultos] = useState<Set<Nivel>>(new Set());
  const [tipo, setTipo] = useState('');
  const [zonaActiva, setZonaActiva] = useState<string | null>(null);
  const [panelMovil, setPanelMovil] = useState(false);
  const publico = rol === 'publico';

  const visibles = useMemo(() => d.inmuebles.filter((x) => !ocultos.has(x.nivel) && (!tipo || x.tipo_amenaza === tipo)), [d.inmuebles, ocultos, tipo]);
  const conteo = useMemo(() => {
    const c = { critico: 0, alto: 0, medio: 0, bajo: 0 } as Record<Nivel, number>;
    d.inmuebles.filter((x) => !tipo || x.tipo_amenaza === tipo).forEach((x) => c[x.nivel]++);
    return c;
  }, [d.inmuebles, tipo]);

  const nombreZona = useMemo(() => new Map(d.plan.map((z) => [z.id_zona, z])), [d.plan]);
  const aggZona = useMemo(() => new Map(d.agregadosZona.map((a) => [a.clave, a])), [d.agregadosZona]);
  const coloresZona = useMemo(() => publico
    ? Object.fromEntries(d.agregadosZona.map((a) => [a.clave, NIVEL[nivelZona(a)].color])) : undefined, [publico, d.agregadosZona]);

  const zonasOrdenadas = useMemo(() => [...d.agregadosZona].sort((a, b) => proporcionAlta(b) - proporcionAlta(a)), [d.agregadosZona]);
  const urgentes = useMemo(() => visibles.slice().sort((a, b) => a.posicion - b.posicion).slice(0, 6), [visibles]);

  const toggle = (k: Nivel) => setOcultos((s) => { const t = new Set(s); if (t.has(k)) t.delete(k); else t.add(k); return t; });

  const panel = (
    <>
        <div className="border-b border-foreground/6 px-5 pt-4 pb-4">
          <h1 className="titulo text-xl font-semibold">{publico ? 'Riesgo por zona' : 'Mapa de riesgo'}</h1>
          <p className="mt-1 text-[13px] leading-snug text-tinta-3">
            {publico ? 'Solo se muestran cifras agregadas. Ningún hogar se puede identificar.' : `${n(d.inmuebles.length)} inmuebles en 14 zonas de amenaza. Toque un punto para ver su detalle.`}
          </p>
          <div className="mt-3 flex gap-1 rounded-lg bg-muted p-1" role="radiogroup" aria-label="Tipo de amenaza">
            {[['', 'Todas'], ['inundacion', 'Inundación'], ['deslizamiento', 'Ladera'], ['incendio_forestal', 'Incendio']].map(([v, t]) => (
              <button key={v} role="radio" aria-checked={tipo === v} onClick={() => setTipo(v)}
                className={cn('h-7 flex-1 rounded-md text-xs transition-colors', tipo === v ? 'bg-background text-tinta shadow-sm' : 'text-tinta-3 hover:text-tinta-2')}>{t}</button>
            ))}
          </div>
        </div>

        <ScrollArea className="min-h-0 flex-1"><div className="px-5 py-4">
          {publico ? (
            <>
              <div className="mb-4 flex gap-2.5 rounded-xl bg-foreground/[.03] p-3 text-xs leading-relaxed text-tinta-2">
                <Lock className="mt-0.5 size-3.5 shrink-0 text-acento" />
                <span>Consulta pública según la Ley 1581 de 2012: no se muestran inmuebles individuales ni datos de los hogares.</span>
              </div>
              <h2 className="mb-2 text-[13px] font-medium text-tinta-2">Zonas según su proporción de inmuebles en nivel crítico</h2>
              <ul className="mb-5 space-y-1.5">
                {CORTES.map((c) => (
                  <li key={c.nivel} className="flex items-center gap-2 text-[13px] text-tinta-2">
                    <span className="h-3 w-5 rounded-sm" style={{ background: NIVEL[c.nivel].color, opacity: 0.75 }} /> {c.texto}
                  </li>
                ))}
              </ul>
              <h2 className="mb-2 text-[13px] font-medium text-tinta-2">Zonas</h2>
              <ul className="-mx-2 space-y-0.5">
                {zonasOrdenadas.filter((a) => !tipo || nombreZona.get(a.clave)?.tipo_amenaza === tipo).map((a) => {
                  const z = nombreZona.get(a.clave);
                  const Icono = ICONO_AMENAZA[(z?.tipo_amenaza ?? 'inundacion') as keyof typeof ICONO_AMENAZA] ?? Waves;
                  return (
                    <li key={a.clave}>
                      <button onClick={() => setZonaActiva((x) => (x === a.clave ? null : a.clave))}
                        className={cn('w-full rounded-lg px-2 py-2 text-left transition-colors hover:bg-foreground/[.04]', zonaActiva === a.clave && 'bg-acento/[.08] ring-1 ring-acento/40')}>
                        <div className="flex items-center gap-2 text-[13px]">
                          <Icono className="size-3.5 shrink-0 text-tinta-3" />
                          <span className="min-w-0 truncate">{z?.nombre_zona ?? a.clave}</span>
                          <span className="ml-auto shrink-0 whitespace-nowrap tabular-nums text-tinta-3">{Math.round(proporcionAlta(a) * 100)} %</span>
                        </div>
                        <BarraNiveles por_nivel={a.por_nivel} className="mt-1.5" />
                        <div className="mt-1 text-[11px] text-tinta-3 num">{n(a.inmuebles)} inmuebles, {n(a.personas)} personas</div>
                      </button>
                    </li>
                  );
                })}
              </ul>
              <BarriosPublico agregados={d.agregadosBarrio} />
            </>
          ) : (
            <>
              <h2 className="mb-2 text-[13px] font-medium text-tinta-2">Nivel de riesgo</h2>
              <ul className="space-y-1">
                {NIVELES.map((k) => (
                  <li key={k}>
                    <button onClick={() => toggle(k)} aria-pressed={!ocultos.has(k)}
                      className={cn('flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm transition-opacity hover:bg-foreground/[.04]', ocultos.has(k) && 'opacity-40')}>
                      <MarcaNivel nivel={k} />
                      <span>{NIVEL[k].nombre}</span>
                      <span className="ml-auto num text-tinta-2">{n(conteo[k])}</span>
                    </button>
                  </li>
                ))}
              </ul>
              <p className="mt-1 px-2 text-[11px] text-tinta-3">Toque un nivel para ocultarlo. El tamaño del punto indica cuántas personas viven allí.</p>

              <h2 className="mt-5 mb-2 text-[13px] font-medium text-tinta-2">Más urgentes</h2>
              <ol className="-mx-2 space-y-0.5">
                {urgentes.map((x) => (
                  <li key={x.id_inmueble}>
                    <button onClick={() => { setPanelMovil(false); alInmueble?.(x.id_inmueble); }}
                      className={cn('flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left hover:bg-foreground/[.04]', sel === x.id_inmueble && 'bg-foreground/[.06]')}>
                      <span className="w-6 text-right text-xs text-tinta-3 num">{x.posicion}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13px]">{x.barrio}</span>
                        <span className="block text-[11px] text-tinta-3">{AMENAZA[x.tipo_amenaza]}, {x.num_personas} personas</span>
                      </span>
                      <span className="titulo num text-base" style={{ color: NIVEL[x.nivel].tinta }}>{pt(x.puntaje)}</span>
                    </button>
                  </li>
                ))}
              </ol>
            </>
          )}
        </div></ScrollArea>

        <div className="space-y-1.5 border-t border-foreground/6 px-5 py-3 text-[11px] text-tinta-3">
          {!publico && <div className="flex items-center gap-2"><span className="h-2.5 w-4 rounded-sm border border-[#b4a9ff]/80 bg-amenaza/35" /> Amenaza alta <span className="ml-2 h-2.5 w-4 rounded-sm border border-[#b4a9ff]/40 bg-amenaza/12" /> Amenaza media</div>}
          <div className="flex items-center gap-2"><span className="h-0.5 w-4 rounded bg-cauce" /> Cauces y arroyos</div>
        </div>
          </>
  );

  return (
    <div className="absolute inset-0">
      <Mapa
        zonas={d.zonas}
        inmuebles={publico ? undefined : visibles}
        coloresZona={coloresZona}
        zonaActiva={zonaActiva}
        seleccionado={sel}
        alInmueble={alInmueble}
        alZona={(id) => setZonaActiva((z) => (z === id ? null : id))}
        descripcionZona={publico ? (id) => {
          const a = aggZona.get(id); if (!a) return null;
          return <div className="mt-2 w-52"><BarraNiveles por_nivel={a.por_nivel} /><div className="mt-1.5 text-xs text-tinta-2 num">{n(a.inmuebles)} inmuebles · {n(a.personas)} personas</div></div>;
        } : undefined}
      />

      <aside className="absolute top-4 left-4 bottom-4 z-10 hidden w-[324px] flex-col overflow-hidden rounded-xl border bg-card/95 shadow-lg backdrop-blur-md md:flex">
        {panel}
      </aside>

      {/* Móvil: el panel se abre como hoja inferior */}
      <Sheet open={panelMovil} onOpenChange={setPanelMovil}>
        <SheetTrigger asChild>
          <Button size="lg" className="absolute bottom-4 left-1/2 z-10 -translate-x-1/2 rounded-full px-5 shadow-lg md:hidden">
            <PanelBottomOpen /> {publico ? 'Ver zonas' : 'Niveles y urgentes'}
          </Button>
        </SheetTrigger>
        <SheetContent side="bottom" className="flex h-[78dvh] flex-col gap-0 rounded-t-xl p-0">
          <SheetTitle className="sr-only">{publico ? 'Riesgo por zona' : 'Mapa de riesgo'}</SheetTitle>
          <SheetDescription className="sr-only">Panel del mapa</SheetDescription>
          {panel}
        </SheetContent>
      </Sheet>

      {publico && zonaActiva && aggZona.get(zonaActiva) && (
        <TarjetaZona agg={aggZona.get(zonaActiva)!} nombre={nombreZona.get(zonaActiva)?.nombre_zona ?? zonaActiva} alCerrar={() => setZonaActiva(null)} />
      )}
    </div>
  );
}

function BarriosPublico({ agregados }: { agregados: Agregado[] }) {
  const [ver, setVer] = useState(false);
  const xs = [...agregados].sort((a, b) => b.por_nivel.critico + b.por_nivel.alto - (a.por_nivel.critico + a.por_nivel.alto));
  return (
    <div className="mt-5">
      <button onClick={() => setVer((v) => !v)} className="text-[13px] font-medium text-acento hover:underline">{ver ? 'Ocultar barrios' : `Ver los ${agregados.length} barrios`}</button>
      {ver && (
        <table className="mt-2 w-full text-xs">
          <thead><tr className="text-left text-tinta-3"><th className="py-1 font-normal">Barrio</th><th className="py-1 text-right font-normal">Inmuebles</th><th className="py-1 text-right font-normal">Alto o crítico</th></tr></thead>
          <tbody>
            {xs.map((a) => (
              <tr key={a.clave} className="border-t border-foreground/5">
                <td className="py-1.5 pr-2">{a.clave}</td>
                <td className="py-1.5 text-right num text-tinta-2">{a.inmuebles}</td>
                <td className="py-1.5 text-right num">{a.por_nivel.critico + a.por_nivel.alto}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

function TarjetaZona({ agg, nombre, alCerrar }: { agg: Agregado; nombre: string; alCerrar: () => void }) {
  return (
    <div className="absolute top-4 right-4 z-10 w-80 animate-aparece max-md:left-4 max-md:w-auto rounded-xl border bg-card p-5 shadow-lg backdrop-blur-md">
      <div className="flex items-start justify-between gap-2">
        <h2 className="titulo text-lg leading-tight font-semibold">{nombre}</h2>
        <button onClick={alCerrar} className="text-xs text-tinta-3 hover:text-tinta">Cerrar</button>
      </div>
      <div className="mt-3 flex gap-6">
        <div><div className="titulo num text-3xl">{n(agg.inmuebles)}</div><div className="text-xs text-tinta-3">inmuebles</div></div>
        <div><div className="titulo num text-3xl">{n(agg.personas)}</div><div className="text-xs text-tinta-3">personas</div></div>
      </div>
      <BarraNiveles por_nivel={agg.por_nivel} alto="h-2.5" className="mt-4" />
      <ul className="mt-3 grid grid-cols-2 gap-y-1.5">
        {NIVELES.map((k) => (
          <li key={k} className="flex items-center gap-2 text-[13px]"><EtiquetaNivel nivel={k} tam="sm" /><span className="num text-tinta-2">{agg.por_nivel[k]}</span></li>
        ))}
      </ul>
    </div>
  );
}
