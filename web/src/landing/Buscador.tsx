import { useId, useMemo, useRef, useState } from 'react';
import { MapPin, Search, Signpost } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { barrioEnDireccion, quitarTildes, type BarrioLista } from '@/lib/publico';

type Modo = 'barrio' | 'direccion';

/** Buscador por barrio (autocompletar accesible, patrón combobox de ARIA) o por dirección. */
export function Buscador({ barrios, alBuscar, cargando }: { barrios: BarrioLista[]; alBuscar: (barrio: string) => void; cargando?: boolean }) {
  const [modo, setModo] = useState<Modo>('barrio');
  const [texto, setTexto] = useState('');
  const [abierto, setAbierto] = useState(false);
  const [activo, setActivo] = useState(0);
  const [aviso, setAviso] = useState<string | null>(null);
  const id = useId();
  const input = useRef<HTMLInputElement>(null);

  const opciones = useMemo(() => {
    const t = quitarTildes(texto);
    if (!t) return barrios;
    const empieza = barrios.filter((b) => quitarTildes(b.nombre).startsWith(t));
    const contiene = barrios.filter((b) => !empieza.includes(b) && (quitarTildes(b.nombre).includes(t) || quitarTildes(b.localidad).includes(t)));
    return [...empieza, ...contiene];
  }, [texto, barrios]);

  const elegir = (b: BarrioLista) => {
    setTexto(b.nombre); setAbierto(false); setAviso(null);
    alBuscar(b.nombre);
  };

  const enviar = (e: React.FormEvent) => {
    e.preventDefault();
    if (modo === 'direccion') {
      const b = barrioEnDireccion(texto, barrios);
      if (b) { setAviso(`Encontramos el barrio «${b.nombre}» en su dirección.`); alBuscar(b.nombre); }
      else setAviso('Todavía no ubicamos direcciones: sin internet no hay geocodificador y falta el catastro del municipio. Escriba el nombre de su barrio en la dirección o toque su zona en el mapa.');
      return;
    }
    const exacto = barrios.find((b) => quitarTildes(b.nombre) === quitarTildes(texto));
    const b = exacto ?? (abierto ? opciones[activo] : opciones.length === 1 ? opciones[0] : undefined);
    if (b) elegir(b);
    else { setAviso(texto.trim() ? `No encontramos «${texto.trim()}». Elija un barrio de la lista.` : 'Escriba el nombre de su barrio.'); setAbierto(true); }
  };

  const tecla = (e: React.KeyboardEvent) => {
    if (modo !== 'barrio') return;
    if (e.key === 'ArrowDown') { e.preventDefault(); setAbierto(true); setActivo((a) => Math.min(a + 1, opciones.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActivo((a) => Math.max(a - 1, 0)); }
    else if (e.key === 'Escape') setAbierto(false);
  };

  const listaId = `${id}-lista`;
  const mostrarLista = modo === 'barrio' && abierto && opciones.length > 0;

  return (
    <div className="rounded-2xl border bg-card p-2 shadow-sm shadow-black/5">
      <div role="tablist" aria-label="Buscar por" className="flex gap-1 p-1">
        {([['barrio', 'Por barrio', MapPin], ['direccion', 'Por dirección', Signpost]] as const).map(([k, nombre, Icono]) => (
          <button key={k} role="tab" type="button" aria-selected={modo === k} aria-controls={`${id}-panel`}
            onClick={() => { setModo(k); setAviso(null); setAbierto(false); input.current?.focus(); }}
            className={cn('inline-flex min-h-9 items-center gap-1.5 rounded-lg px-3 text-sm font-medium transition-colors',
              modo === k ? 'bg-muted text-foreground' : 'text-muted-foreground hover:text-foreground')}>
            <Icono className="size-4" aria-hidden />{nombre}
          </button>
        ))}
      </div>
      <form id={`${id}-panel`} role="tabpanel" onSubmit={enviar} className="relative flex flex-col gap-2 p-1 sm:flex-row">
        <label htmlFor={`${id}-q`} className="sr-only">{modo === 'barrio' ? 'Nombre de su barrio' : 'Su dirección, con el barrio'}</label>
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3.5 size-5 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <input ref={input} id={`${id}-q`} value={texto} autoComplete="off"
            placeholder={modo === 'barrio' ? 'Su barrio, ej.: Las Garzas' : 'Ej.: Calle 5 # 3-20, Villa Paraíso'}
            onChange={(e) => { setTexto(e.target.value); setAbierto(true); setActivo(0); setAviso(null); }}
            onFocus={() => modo === 'barrio' && setAbierto(true)}
            onBlur={() => setTimeout(() => setAbierto(false), 120)}
            onKeyDown={tecla}
            {...(modo === 'barrio' ? {
              role: 'combobox', 'aria-expanded': mostrarLista, 'aria-controls': listaId, 'aria-autocomplete': 'list' as const,
              'aria-activedescendant': mostrarLista ? `${id}-op-${activo}` : undefined,
            } : {})}
            aria-describedby={aviso ? `${id}-aviso` : undefined}
            className="h-12 w-full rounded-xl border border-input bg-background pr-3 pl-11 text-base outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/40" />
          {mostrarLista && (
            <ul id={listaId} role="listbox" aria-label="Barrios del territorio"
              className="absolute top-[calc(100%+6px)] right-0 left-0 z-30 max-h-72 overflow-auto rounded-xl border bg-popover p-1 shadow-lg">
              {opciones.map((b, i) => (
                <li key={b.nombre} id={`${id}-op-${i}`} role="option" aria-selected={i === activo}
                  onMouseDown={(e) => { e.preventDefault(); elegir(b); }} onMouseEnter={() => setActivo(i)}
                  className={cn('flex cursor-pointer items-baseline justify-between gap-3 rounded-lg px-3 py-2 text-sm', i === activo && 'bg-muted')}>
                  <span className="font-medium">{b.nombre}</span>
                  <span className="truncate text-xs text-muted-foreground">{b.localidad}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <Button type="submit" size="lg" disabled={cargando} className="h-12 rounded-xl bg-acento px-5 text-base text-acento-foreground hover:bg-acento/90">
          {cargando ? 'Buscando…' : 'Ver mi riesgo'}
        </Button>
      </form>
      <p id={`${id}-aviso`} aria-live="polite" className={cn('px-2 text-sm', aviso ? 'pt-1 pb-2' : 'sr-only')}>
        {aviso}
      </p>
    </div>
  );
}
