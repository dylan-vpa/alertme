import { useId, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Building2, Hand, Landmark, Loader2, LocateFixed, MapPin, MapPinned, Phone, Search, Signpost, TriangleAlert } from 'lucide-react';
import { cn } from '@/lib/utils';
import { publico, quitarTildes, type Amenaza, type BarrioLista, type Evaluacion, type LugarHallado, type PuntoBuscado, type Ubicacion } from '@/lib/publico';
import { AMENAZAS } from './contenido';

type Modo = 'direccion' | 'barrio' | 'mapa';
export type FiltroAmenaza = Amenaza | 'todas';
export interface PuntoUbicado { punto: PuntoBuscado; evaluacion: Evaluacion }

const MODOS: { k: Modo; nombre: string; corto: string; icono: typeof MapPin }[] = [
  { k: 'direccion', nombre: 'Mi dirección', corto: 'Dirección', icono: Signpost },
  { k: 'barrio', nombre: 'Mi barrio', corto: 'Barrio', icono: MapPin },
  { k: 'mapa', nombre: 'Tocar en el mapa', corto: 'Mapa', icono: Hand },
];

const FILTROS: { k: FiltroAmenaza; nombre: string }[] = [
  { k: 'todas', nombre: 'Todas' },
  { k: 'inundacion', nombre: AMENAZAS.inundacion.nombre },
  { k: 'deslizamiento', nombre: AMENAZAS.deslizamiento.nombre },
  { k: 'incendio_forestal', nombre: 'Incendio' },
];

/** Ejemplos para probar: una dirección dentro de una zona, otra fuera y un lugar por nombre. */
const EJEMPLOS = ['Calle 35 # 43-10', 'Calle 72 # 46-30', 'Carrera 21 # 8-40', 'Estadio Metropolitano'];

/** Caja de campo: ícono, etiqueta pequeña arriba y valor grande (patrón de buscador de reservas). */
const CAJA = 'flex min-h-[4.25rem] items-center gap-3 rounded-2xl border border-input bg-background px-4 transition-[border-color,box-shadow] focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/30';
const CHIP = 'inline-flex min-h-11 items-center gap-2 rounded-full border bg-background px-4 text-sm font-medium transition-colors hover:border-foreground';

/**
 * Buscador del servicio: tarjeta grande con pestañas en píldora (dirección, barrio o mapa), una fila de
 * campos (lugar, localidad que se llena sola, amenaza) y el botón «Ver mi riesgo».
 * Cualquier dirección de la ciudad se ubica en el servidor (mapa de calles local) y se marca en el mapa;
 * un lugar por nombre se busca en línea; si nada coincide, se ofrece el barrio o tocar el mapa.
 */
export function BuscadorServicio({ barrios, localidad, cargando, alBuscar, alMapa, alUbicar }: {
  barrios: BarrioLista[]; localidad: string | null; cargando?: boolean;
  alBuscar: (barrio: string, amenaza: FiltroAmenaza) => void; alMapa: () => void;
  alUbicar: (r: PuntoUbicado, amenaza: FiltroAmenaza) => void;
}) {
  const [modo, setModo] = useState<Modo>('direccion');
  const [texto, setTexto] = useState('');
  const [amenaza, setAmenaza] = useState<FiltroAmenaza>('todas');
  const [abierto, setAbierto] = useState(false);
  const [activo, setActivo] = useState(0);
  const [aviso, setAviso] = useState<string | null>(null);
  const [ubic, setUbic] = useState<Ubicacion | null>(null);
  const [ubicando, setUbicando] = useState(false);
  const [elegido, setElegido] = useState<BarrioLista | null>(null);
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);

  const opciones = useMemo(() => {
    const t = quitarTildes(texto);
    if (!t) return barrios;
    const empieza = barrios.filter((b) => quitarTildes(b.nombre).startsWith(t));
    const contiene = barrios.filter((b) => !empieza.includes(b) && (quitarTildes(b.nombre).includes(t) || quitarTildes(b.localidad).includes(t)));
    return [...empieza, ...contiene];
  }, [texto, barrios]);

  const cambiarModo = (m: Modo, foco = true) => {
    setModo(m); setAviso(null); setUbic(null); setAbierto(false);
    if (m === 'barrio' && elegido) setTexto(elegido.nombre);
    else if (m !== 'mapa') setTexto('');
    if (foco && m !== 'mapa') requestAnimationFrame(() => input.current?.focus());
  };

  const elegir = (b: BarrioLista) => {
    setElegido(b); setAbierto(false); setAviso(null); setUbic(null);
    if (modo === 'barrio') setTexto(b.nombre);
    alBuscar(b.nombre, amenaza);
  };

  const buscarDireccion = async (t: string) => {
    if (!t.trim()) { setAviso('Escriba su dirección, por ejemplo: Calle 72 # 46-30.'); input.current?.focus(); return; }
    setUbicando(true); setAviso(null); setUbic(null);
    try {
      const u = await publico.ubicar(t);
      setUbic(u);
      if (u.estado === 'ubicada' && u.punto && u.evaluacion) alUbicar({ punto: u.punto, evaluacion: u.evaluacion }, amenaza);
      else if (u.estado === 'barrio' && u.candidatos[0]) elegir(u.candidatos[0]);
    } catch (err) {
      setAviso((err as Error).message);
    } finally { setUbicando(false); }
  };

  const elegirLugar = async (l: LugarHallado) => {
    setUbicando(true); setAviso(null);
    try {
      const r = await publico.punto({ lon: l.lon, lat: l.lat, origen: 'lugar', etiqueta: l.etiqueta });
      setUbic(null); setTexto(l.etiqueta);
      alUbicar(r, amenaza);
    } catch (err) { setAviso((err as Error).message); } finally { setUbicando(false); }
  };

  const miUbicacion = () => {
    if (!('geolocation' in navigator)) { setAviso('Este navegador no permite usar su ubicación. Escriba su dirección.'); return; }
    setUbicando(true); setAviso(null); setUbic(null);
    navigator.geolocation.getCurrentPosition(async (pos) => {
      try { alUbicar(await publico.punto({ lon: pos.coords.longitude, lat: pos.coords.latitude, origen: 'gps' }), amenaza); }
      catch (err) { setAviso((err as Error).message); } finally { setUbicando(false); }
    }, () => { setUbicando(false); setAviso('No pudimos leer su ubicación. Revise el permiso del navegador o escriba su dirección.'); },
    { enableHighAccuracy: true, timeout: 10_000, maximumAge: 60_000 });
  };

  const enviar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (modo === 'mapa') { alMapa(); return; }
    if (modo === 'direccion') { await buscarDireccion(texto); return; }
    const exacto = barrios.find((b) => quitarTildes(b.nombre) === quitarTildes(texto));
    const b = exacto ?? (abierto ? opciones[activo] : opciones.length === 1 ? opciones[0] : undefined);
    if (b) elegir(b);
    else { setAviso(texto.trim() ? `No encontramos «${texto.trim()}». Elija un barrio de la lista.` : 'Escriba el nombre de su barrio.'); setAbierto(true); input.current?.focus(); }
  };

  const tecla = (e: React.KeyboardEvent) => {
    if (modo !== 'barrio') return;
    if (e.key === 'ArrowDown') { e.preventDefault(); setAbierto(true); setActivo((a) => Math.min(a + 1, opciones.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActivo((a) => Math.max(a - 1, 0)); }
    else if (e.key === 'Escape') setAbierto(false);
  };

  // Flechas entre pestañas (patrón tabs de ARIA).
  const teclaTab = (e: React.KeyboardEvent, i: number) => {
    const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    const j = (i + d + MODOS.length) % MODOS.length;
    cambiarModo(MODOS[j].k, false);
    tabs.current[j]?.focus();
  };

  const listaId = `${id}-lista`;
  const mostrarLista = modo === 'barrio' && abierto && opciones.length > 0;
  const ocupado = cargando || ubicando;
  const localidadVista = localidad ?? elegido?.localidad ?? null;
  // Estados de la dirección que necesitan una decisión de la persona (elegir, corregir o cambiar de método).
  const pendiente = ubic && ubic.estado !== 'barrio' && ubic.estado !== 'ubicada' ? ubic : null;

  return (
    <div className="rounded-[1.75rem] border bg-card p-3 shadow-[0_28px_70px_-30px_rgb(10_22_40/0.38)] sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="tablist" aria-label="Cómo quiere buscar" className="grid w-full grid-cols-3 gap-1 rounded-2xl bg-muted p-1 sm:inline-flex sm:w-auto sm:max-w-full sm:rounded-full">
          {MODOS.map(({ k, nombre, corto, icono: Icono }, i) => (
            <button key={k} ref={(el) => { tabs.current[i] = el; }} role="tab" type="button" id={`${id}-tab-${k}`}
              aria-selected={modo === k} aria-controls={`${id}-panel`} tabIndex={modo === k ? 0 : -1}
              onClick={() => cambiarModo(k)} onKeyDown={(e) => teclaTab(e, i)}
              className={cn('relative inline-flex min-h-14 min-w-0 flex-col items-center justify-center gap-1 rounded-xl px-1 py-1.5 text-xs font-medium transition-colors sm:h-11 sm:min-h-0 sm:shrink-0 sm:flex-row sm:gap-2 sm:rounded-full sm:px-5 sm:py-0 sm:text-[0.9375rem] sm:whitespace-nowrap',
                modo === k ? 'text-foreground' : 'text-foreground/75 hover:text-foreground')}>
              {modo === k && <motion.span layoutId={`${id}-pildora`} className="absolute inset-0 rounded-xl bg-background shadow-sm sm:rounded-full" transition={{ type: 'spring', bounce: 0.18, duration: 0.45 }} />}
              <Icono className="relative size-4" aria-hidden />
              <span className="relative max-w-full truncate sm:hidden" aria-hidden>{corto}</span><span className="relative max-sm:sr-only">{nombre}</span>
            </button>
          ))}
        </div>
        <a href="tel:123" className="hidden h-11 items-center gap-2 rounded-full border px-4 text-sm font-medium transition-colors hover:bg-muted lg:inline-flex">
          <Phone className="size-4 text-red-700" aria-hidden />¿Emergencia? Llame al 123
        </a>
      </div>

      <form id={`${id}-panel`} role="tabpanel" aria-labelledby={`${id}-tab-${modo}`} onSubmit={enviar} noValidate
        className="mt-4 grid gap-2.5 md:grid-cols-[minmax(0,0.75fr)_minmax(0,1.25fr)] lg:grid-cols-[minmax(0,1.55fr)_minmax(0,0.8fr)_minmax(0,1.6fr)_auto]">
        {modo === 'mapa' ? (
          <div className={cn(CAJA, 'md:col-span-2 lg:col-span-3')}>
            <MapPinned className="size-5 shrink-0 text-acento" aria-hidden />
            <p className="py-3 text-pretty"><span className="block text-xs text-muted-foreground">Sin escribir nada</span>
              <span className="font-medium">Toque cualquier punto del mapa: lo marcamos y le decimos si está en una zona de amenaza.</span></p>
          </div>
        ) : (
          <>
            {/* Lugar: dirección o barrio */}
            <div className={cn('relative md:col-span-2', modo === 'direccion' ? 'lg:col-span-2' : 'lg:col-span-1')}>
              <div className={cn(CAJA, 'h-full')}>
                {modo === 'direccion' ? <Signpost className="size-5 shrink-0 text-muted-foreground" aria-hidden /> : <MapPin className="size-5 shrink-0 text-muted-foreground" aria-hidden />}
                <div className="min-w-0 flex-1">
                  <label htmlFor={`${id}-q`} className="block text-xs text-muted-foreground">{modo === 'direccion' ? 'Dirección o lugar de Barranquilla' : 'Barrio'}</label>
                  <input ref={input} id={`${id}-q`} value={texto} autoComplete={modo === 'direccion' ? 'street-address' : 'off'}
                    placeholder={modo === 'direccion' ? 'Calle 72 # 46-30' : 'Ej.: Las Garzas'}
                    onChange={(e) => { setTexto(e.target.value); setAbierto(true); setActivo(0); setAviso(null); if (modo === 'direccion') setUbic(null); }}
                    onClick={() => modo === 'barrio' && setAbierto(true)}
                    onBlur={() => setTimeout(() => setAbierto(false), 120)}
                    onKeyDown={tecla}
                    {...(modo === 'barrio' ? {
                      role: 'combobox', 'aria-expanded': mostrarLista, 'aria-controls': listaId, 'aria-autocomplete': 'list' as const,
                      'aria-activedescendant': mostrarLista ? `${id}-op-${activo}` : undefined,
                    } : {})}
                    aria-describedby={`${id}-aviso`}
                    className="w-full truncate bg-transparent text-lg font-medium outline-none placeholder:font-normal placeholder:text-muted-foreground" />
                </div>
                {modo === 'direccion' && (
                  <button type="button" onClick={miUbicacion} disabled={ocupado} title="Usar mi ubicación"
                    className="inline-flex size-11 shrink-0 items-center justify-center gap-2 rounded-full border text-sm font-medium transition-colors hover:bg-muted disabled:opacity-60 sm:w-auto sm:px-4">
                    <LocateFixed className="size-4 text-acento" aria-hidden /><span className="max-sm:sr-only">Usar mi ubicación</span>
                  </button>
                )}
              </div>
              {mostrarLista && (
                <ul id={listaId} role="listbox" aria-label="Barrios del territorio"
                  className="absolute top-[calc(100%+6px)] right-0 left-0 z-30 max-h-72 overflow-auto rounded-2xl border bg-popover p-1 shadow-xl">
                  {opciones.map((b, i) => (
                    <li key={b.nombre} id={`${id}-op-${i}`} role="option" aria-selected={i === activo}
                      onMouseDown={(e) => { e.preventDefault(); elegir(b); }} onMouseEnter={() => setActivo(i)}
                      className={cn('flex min-h-11 cursor-pointer items-center justify-between gap-3 rounded-xl px-3 text-sm', i === activo && 'bg-muted')}>
                      <span className="flex items-center gap-2 font-medium"><MapPin className="size-4 text-muted-foreground" aria-hidden />{b.nombre}</span>
                      <span className="truncate text-xs text-muted-foreground">{b.localidad}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* Localidad: se llena sola (solo al buscar por barrio; la dirección usa ese espacio) */}
            {modo === 'barrio' && (
              <div className={cn(CAJA, 'bg-muted/40')}>
                <Building2 className="size-5 shrink-0 text-muted-foreground" aria-hidden />
                <div className="min-w-0">
                  <p id={`${id}-loc`} className="text-xs text-muted-foreground">Localidad</p>
                  <output aria-labelledby={`${id}-loc`} className={cn('block truncate text-lg font-medium', !localidadVista && 'font-normal text-muted-foreground')}>
                    {localidadVista ? localidadVista.replace(/^Localidad /, '') : 'Se llena sola'}
                  </output>
                </div>
              </div>
            )}

            {/* Amenaza */}
            <fieldset className={cn(CAJA, 'py-2.5', modo === 'direccion' && 'md:col-span-2 lg:col-span-1')}>
              <legend className="sr-only">Amenaza</legend>
              <TriangleAlert className="size-5 shrink-0 text-muted-foreground md:hidden" aria-hidden />
              <div className="min-w-0 flex-1">
                <p aria-hidden className="text-xs text-muted-foreground">Amenaza</p>
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {FILTROS.map((f) => (
                    <label key={f.k} className={cn('inline-flex h-8 cursor-pointer items-center rounded-full border px-2.5 text-[0.8125rem] font-medium transition-colors has-[:focus-visible]:ring-3 has-[:focus-visible]:ring-ring/40',
                      amenaza === f.k ? 'border-foreground bg-foreground text-background' : 'bg-background hover:bg-muted')}>
                      <input type="radio" name={`${id}-amenaza`} value={f.k} checked={amenaza === f.k} onChange={() => setAmenaza(f.k)} className="sr-only" />
                      {f.nombre}
                    </label>
                  ))}
                </div>
              </div>
            </fieldset>
          </>
        )}

        <button type="submit" disabled={ocupado}
          className="inline-flex min-h-[4.25rem] items-center justify-center gap-2 rounded-full bg-foreground px-8 text-lg font-semibold text-background transition-[transform,background-color] hover:bg-foreground/90 active:scale-[0.98] disabled:opacity-70 md:col-span-2 lg:col-span-1">
          {ocupado ? <Loader2 className="size-5 animate-spin" aria-hidden /> : modo === 'mapa' ? <MapPinned className="size-5" aria-hidden /> : <Search className="size-5" aria-hidden />}
          {ocupado ? 'Buscando…' : modo === 'mapa' ? 'Ir al mapa' : 'Ver mi riesgo'}
        </button>
      </form>

      {/* Aviso y, si la dirección no basta, las salidas: elegir el lugar o el barrio, o tocar el mapa */}
      <div id={`${id}-aviso`} aria-live="polite">
        <AnimatePresence initial={false}>
          {(aviso || pendiente) && (
            <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} className="overflow-hidden">
              <div className="mt-3 rounded-2xl bg-muted/60 p-4">
                <p className="text-pretty">{aviso ?? pendiente?.mensaje}</p>
                {pendiente && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {pendiente.lugares.map((l) => (
                      <button key={`${l.etiqueta}|${l.lon}|${l.lat}`} type="button" onClick={() => elegirLugar(l)} className={CHIP}>
                        <Landmark className="size-4 text-acento" aria-hidden />{l.etiqueta}
                        {l.detalle && <span className="text-xs font-normal text-muted-foreground">{l.detalle}</span>}
                      </button>
                    ))}
                    {pendiente.candidatos.map((b) => (
                      <button key={b.nombre} type="button" onClick={() => elegir(b)} className={CHIP}>
                        <MapPin className="size-4 text-acento" aria-hidden />{b.nombre}
                        <span className="text-xs font-normal text-muted-foreground">{b.localidad.replace(/^Localidad /, '')}</span>
                      </button>
                    ))}
                    {pendiente.estado === 'falta_cruce' ? (
                      <button type="button" onClick={() => input.current?.focus()}
                        className="inline-flex min-h-11 items-center rounded-full px-4 text-sm font-medium underline underline-offset-4 hover:bg-background">Completar la dirección</button>
                    ) : (
                      <button type="button" onClick={() => cambiarModo('barrio')}
                        className="inline-flex min-h-11 items-center rounded-full px-4 text-sm font-medium underline underline-offset-4 hover:bg-background">
                        {pendiente.candidatos.length ? 'Otro barrio' : 'Buscar por barrio'}
                      </button>
                    )}
                    <button type="button" onClick={() => { cambiarModo('mapa', false); alMapa(); }}
                      className="inline-flex min-h-11 items-center gap-1.5 rounded-full px-4 text-sm font-medium underline underline-offset-4 hover:bg-background">
                      <Hand className="size-4" aria-hidden />Tocar en el mapa
                    </button>
                  </div>
                )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
      {modo === 'direccion' && !pendiente && !aviso && (
        <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1.5 px-1 text-xs text-muted-foreground">
          <span>Pruebe con:</span>
          {EJEMPLOS.map((e) => (
            <button key={e} type="button" disabled={ocupado} onClick={() => { setTexto(e); void buscarDireccion(e); }}
              className="inline-flex min-h-8 items-center rounded-full border bg-background px-3 font-medium text-foreground/85 transition-colors hover:border-foreground disabled:opacity-60">{e}</button>
          ))}
          <span className="basis-full sm:basis-auto sm:pl-1">Marcamos la cuadra en el mapa. No guardamos su dirección.</span>
        </div>
      )}
      <a href="tel:123" className="mt-3 flex min-h-11 items-center justify-center gap-2 rounded-full border px-4 text-sm font-medium lg:hidden">
        <Phone className="size-4 text-red-700" aria-hidden />¿Emergencia? Llame al 123
      </a>
    </div>
  );
}
