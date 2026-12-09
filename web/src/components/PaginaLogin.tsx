// /app/login (AlertMe): ingreso del equipo y cambio de la clave temporal. Formulario simple a la izquierda y,
// en pantallas grandes, un panel con el mapa real de las zonas de amenaza de fondo (sin viviendas).
// La página hace scroll como la app (barra al borde de la ventana). Respeta el tema claro/oscuro guardado.
import { useEffect, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import type { StyleSpecification } from 'maplibre-gl';
import { layers as capasProtomaps, namedFlavor } from '@protomaps/basemaps';
import { ArrowRight, Eye, EyeOff, Info, Loader2 } from 'lucide-react';
import { auth, useSesion, ROL_USUARIO } from '@/lib/sesion';
import { cn } from '@/lib/utils';
import { api } from '@/lib/api';
import { AMENAZA } from '@/lib/dominio';
import { COLOR_AMENAZA, ESTILO_MAPA, colorAmenaza } from '@/lib/mapa-estilo';
import { Logo } from './BarraSuperior';
import { Tooltip, TooltipContent, TooltipTrigger } from './ui/tooltip';

export const NOMBRE = 'AlertMe';
const ir = (ruta: string) => window.location.assign(ruta);

/* ---------- tema: el que guardó la landing (localStorage «tema»: 'oscuro' | 'claro'), o el del sistema ---------- */
function useTemaOscuro() {
  const leer = () => {
    const t = localStorage.getItem('tema');
    return t === 'oscuro' || t === 'dark' ? true : t === 'claro' || t === 'light' ? false : matchMedia('(prefers-color-scheme: dark)').matches;
  };
  const [oscuro, setOscuro] = useState(leer);
  useEffect(() => {
    const mq = matchMedia('(prefers-color-scheme: dark)');
    const cambio = () => setOscuro(leer());
    mq.addEventListener('change', cambio);
    window.addEventListener('storage', cambio);
    window.addEventListener('tema', cambio); // la landing lo emite al cambiar el toggle
    return () => { mq.removeEventListener('change', cambio); window.removeEventListener('storage', cambio); window.removeEventListener('tema', cambio); };
  }, []);
  useEffect(() => { document.documentElement.classList.toggle('dark', oscuro); }, [oscuro]);
  return oscuro;
}

// Entrada suave (tw-animate-css). Con «reducir movimiento» no se anima.
const aparece = 'animate-in fade-in slide-in-from-bottom-3 fill-mode-both duration-700 ease-out motion-reduce:animate-none';

const claseCampo = 'h-12 w-full rounded-2xl border border-input bg-background px-4 text-[0.95rem] shadow-xs outline-none transition-[border-color,box-shadow] '
  + 'placeholder:text-muted-foreground/70 focus:border-ring focus:ring-4 focus:ring-acento/15 '
  + 'aria-invalid:border-destructive aria-invalid:focus:ring-destructive/15 disabled:opacity-60';

function Campo({ id, etiqueta, ayuda, invalido, tipo = 'text', ...props }: {
  id: string; etiqueta: string; ayuda?: string; invalido?: boolean; tipo?: 'text' | 'password';
} & Omit<React.ComponentProps<'input'>, 'type'>) {
  const [visible, setVisible] = useState(false);
  const clave = tipo === 'password';
  return (
    <div className="grid gap-2">
      <label htmlFor={id} className="text-sm font-medium">{etiqueta}</label>
      <div className="relative">
        <input id={id} name={id} type={clave && !visible ? 'password' : 'text'} aria-invalid={invalido || undefined} aria-describedby={ayuda ? `${id}-ayuda` : undefined} className={cn(claseCampo, clave && 'pr-12')} {...props} />
        {clave && (
          <button type="button" onClick={() => setVisible((v) => !v)} aria-label={visible ? 'Ocultar contraseña' : 'Mostrar contraseña'} aria-pressed={visible}
            className="absolute top-1/2 right-2 flex size-9 -translate-y-1/2 items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
            {visible ? <EyeOff className="size-4" aria-hidden /> : <Eye className="size-4" aria-hidden />}
          </button>
        )}
      </div>
      {ayuda && <p id={`${id}-ayuda`} className="text-xs text-muted-foreground">{ayuda}</p>}
    </div>
  );
}

function BotonEnviar({ enviando, children }: { enviando: boolean; children: React.ReactNode }) {
  return (
    <button type="submit" disabled={enviando} aria-busy={enviando || undefined}
      className="group mt-1 flex h-12 w-full items-center justify-between gap-3 rounded-2xl bg-primary pr-2 pl-5 text-[0.95rem] font-medium text-primary-foreground shadow-xs transition-opacity hover:opacity-95 focus-visible:ring-4 focus-visible:ring-ring/40 focus-visible:outline-none disabled:cursor-progress disabled:opacity-80">
      {children}
      <span className="flex size-8 items-center justify-center rounded-xl bg-acento text-acento-foreground transition-transform group-hover:translate-x-0.5">
        {enviando ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <ArrowRight className="size-4" aria-hidden />}
      </span>
    </button>
  );
}

function Aviso({ tono = 'info', children }: { tono?: 'info' | 'error'; children: React.ReactNode }) {
  return (
    <p role={tono === 'error' ? 'alert' : 'status'}
      className={cn('flex items-start gap-2.5 rounded-2xl border px-4 py-3 text-sm animate-in fade-in slide-in-from-top-1 duration-300 motion-reduce:animate-none',
        tono === 'error' ? 'border-destructive/30 bg-destructive/5 text-destructive' : 'bg-card')}>
      <Info className="mt-0.5 size-4 shrink-0" aria-hidden />{children}
    </p>
  );
}

/* ---------- mapa de fondo: zonas de amenaza reales (/api/zonas, público), sin viviendas, sin interacción ---------- */
const fondoLocal: Promise<boolean> = fetch('/basemap/fuente.json', { cache: 'no-store' }).then((r) => r.ok).catch(() => false);

function estiloFondo(local: boolean, oscuro: boolean): StyleSpecification {
  if (local) {
    return {
      version: 8,
      sources: { protomaps: { type: 'vector', tiles: [`${window.location.origin}/basemap/{z}/{x}/{y}.mvt`], maxzoom: 15, attribution: '© OpenStreetMap · Protomaps' } },
      layers: capasProtomaps('protomaps', namedFlavor(oscuro ? 'black' : 'grayscale')) as StyleSpecification['layers'],
    };
  }
  if (!oscuro) return ESTILO_MAPA;
  return {
    ...ESTILO_MAPA,
    layers: [
      { id: 'fondo', type: 'background', paint: { 'background-color': '#18181b' } },
      { id: 'base', type: 'raster', source: 'base', paint: { 'raster-saturation': -1, 'raster-brightness-min': 0.9, 'raster-brightness-max': 0.05, 'raster-contrast': -0.2 } },
    ],
  };
}

function MapaFondo({ oscuro }: { oscuro: boolean }) {
  const div = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let mapa: maplibregl.Map | null = null;
    let vivo = true;
    Promise.all([fondoLocal, api.zonas('publico')]).then(([local, zonas]) => {
      if (!vivo || !div.current) return;
      mapa = new maplibregl.Map({ container: div.current, style: estiloFondo(local, oscuro), center: [-74.8, 10.965], zoom: 12, interactive: false, attributionControl: { compact: true } });
      const m = mapa;
      m.on('error', (e) => { const ev = e as unknown as { sourceId?: string }; if (ev.sourceId === 'base' && m.getLayer('base')) m.setLayoutProperty('base', 'visibility', 'none'); });
      m.on('load', () => {
        if (!zonas) return;
        const soloZonas = { ...zonas, features: zonas.features.filter((f) => f.properties?.elemento === 'zona') };
        m.addSource('zonas', { type: 'geojson', data: soloZonas });
        m.addLayer({ id: 'zona-relleno', type: 'fill', source: 'zonas', paint: { 'fill-color': colorAmenaza, 'fill-opacity': ['case', ['==', ['get', 'nivel_amenaza'], 'alta'], 0.42, 0.24] } });
        m.addLayer({ id: 'zona-borde', type: 'line', source: 'zonas', paint: { 'line-color': colorAmenaza, 'line-width': 1.2, 'line-opacity': 0.8 } });
        const b = new maplibregl.LngLatBounds();
        for (const f of soloZonas.features) {
          const g = f.geometry as GeoJSON.Polygon | GeoJSON.MultiPolygon;
          const anillos = g.type === 'Polygon' ? g.coordinates : g.coordinates.flat();
          for (const a of anillos) for (const c of a) b.extend(c as [number, number]);
        }
        // Las zonas quedan en la mitad inferior: el texto va arriba, sobre el velo.
        if (!b.isEmpty()) m.fitBounds(b, { padding: { top: 260, bottom: 60, left: 40, right: 40 }, animate: false });
      });
    });
    return () => { vivo = false; mapa?.remove(); };
  }, [oscuro]);
  // El contenedor de MapLibre recibe `position: relative` de su CSS: va dentro de una capa absoluta.
  return (
    <div className="absolute inset-0 [&_.maplibregl-ctrl-attrib]:!bg-background/70 [&_.maplibregl-ctrl-attrib]:text-[0.625rem] [&_.maplibregl-ctrl-attrib_a]:!text-muted-foreground">
      <div ref={div} className="size-full" />
    </div>
  );
}

function Panel({ oscuro }: { oscuro: boolean }) {
  const tipos = ['inundacion', 'deslizamiento', 'incendio_forestal'];
  return (
    <aside aria-hidden className="relative hidden p-4 lg:sticky lg:top-0 lg:block lg:h-dvh">
      <div className="relative h-full overflow-hidden rounded-[2rem] border bg-muted">
        <MapaFondo oscuro={oscuro} />
        {/* Velo: el texto queda sobre un fondo casi sólido (contraste AA); el mapa se ve abajo. */}
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-background via-background/75 via-30% to-transparent" />
        <div className={cn('relative max-w-lg p-10 xl:p-12', aparece, 'delay-150')}>
          <p className="text-3xl leading-[1.08] font-semibold tracking-[-0.03em] text-balance xl:text-4xl">
            Qué viviendas atender primero, con qué medida y por qué. <span className="text-muted-foreground">Cada rol ve solo lo suyo.</span>
          </p>
        </div>
        <ul className="absolute bottom-6 left-6 flex flex-wrap gap-x-4 gap-y-1.5 rounded-xl bg-background/85 px-3.5 py-2 text-xs backdrop-blur">
          {tipos.map((t) => (
            <li key={t} className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm" style={{ background: COLOR_AMENAZA[t] }} />{AMENAZA[t]}</li>
          ))}
        </ul>
      </div>
    </aside>
  );
}

export default function PaginaLogin() {
  const oscuro = useTemaOscuro();
  const { sesion, setSesion } = useSesion();
  const params = new URLSearchParams(window.location.search);
  const vencida = params.get('vencida') === '1';
  const [error, setError] = useState<{ mensaje: string; campos: boolean } | null>(null);
  const [enviando, setEnviando] = useState(false);

  // Ya tiene sesión y no debe cambiar la clave: a la app.
  useEffect(() => { if (sesion?.autenticado && !sesion.debe_cambiar && params.get('cambiar') !== '1') ir('/app'); }, [sesion]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { document.title = `Ingresar · ${NOMBRE}`; }, []);

  const cambiar = !!sesion?.autenticado && (sesion.debe_cambiar || params.get('cambiar') === '1');

  async function entrar(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setEnviando(true); setError(null);
    try {
      const s = await auth.login(String(f.get('usuario') ?? ''), String(f.get('clave') ?? ''));
      setSesion(s);
      if (!s.debe_cambiar) ir('/app');
    } catch (err) {
      const status = (err as { status?: number }).status;
      setError({ mensaje: (err as Error).message, campos: status === 401 || status === 400 });
    } finally { setEnviando(false); }
  }

  async function cambiarClave(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const nueva = String(f.get('nueva') ?? '');
    if (nueva !== String(f.get('repetir') ?? '')) { setError({ mensaje: 'Las contraseñas nuevas no coinciden.', campos: true }); return; }
    setEnviando(true); setError(null);
    try {
      await auth.cambiarClave(String(f.get('actual') ?? ''), nueva);
      ir('/app');
    } catch (err) {
      setError({ mensaje: (err as Error).message, campos: true });
    } finally { setEnviando(false); }
  }

  const invalido = !!error?.campos;
  const quitarError = () => error && setError(null);

  return (
    <div className="grid min-h-dvh bg-background text-foreground lg:grid-cols-[1fr_1.05fr] [--input:oklch(0.58_0_0)] [--ring:oklch(0.5_0_0)] dark:[--input:oklch(1_0_0/45%)] dark:[--ring:oklch(0.78_0_0)]">
      <main className="flex min-h-dvh flex-col px-5 py-5 sm:px-10 lg:px-14">
        <header>
          <a href="/" className="inline-flex items-center gap-2.5 rounded-lg focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none" aria-label={`${NOMBRE}, inicio`}>
            <Logo /><span className="text-[1.05rem] font-semibold tracking-tight">{NOMBRE}</span>
          </a>
        </header>

        <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-10">
          <h1 className={cn('text-[2.25rem] leading-[1.04] font-semibold tracking-[-0.035em] text-balance sm:text-[2.6rem]', aparece)}>
            {cambiar
              ? <>Elija su contraseña. <span className="text-muted-foreground">Solo usted la conoce.</span></>
              : <>Hola de nuevo. <span className="text-muted-foreground">Ingrese a su cuenta.</span></>}
          </h1>
          {cambiar && sesion?.usuario && (
            <p className={cn('mt-3 text-muted-foreground', aparece, 'delay-75')}>
              {sesion.usuario.nombre} · {ROL_USUARIO[sesion.usuario.rol].nombre}{sesion.debe_cambiar ? '. Su clave es temporal.' : ''}
            </p>
          )}

          <div className={cn('mt-8 grid gap-5', aparece, 'delay-150')}>
            {vencida && !cambiar && !error && <Aviso>Su sesión terminó. Ingrese de nuevo.</Aviso>}
            {error && <Aviso tono="error">{error.mensaje}</Aviso>}

            {sesion === null ? (
              <div className="flex h-56 items-center justify-center text-muted-foreground"><Loader2 className="size-5 animate-spin" aria-label="Cargando" /></div>
            ) : cambiar ? (
              <form className="grid gap-5" onSubmit={cambiarClave} aria-busy={enviando || undefined}>
                <Campo id="actual" etiqueta={sesion.debe_cambiar ? 'Clave temporal' : 'Contraseña actual'} tipo="password" autoComplete="current-password" required autoFocus invalido={invalido} disabled={enviando} />
                <Campo id="nueva" etiqueta="Contraseña nueva" ayuda="Mínimo 10 caracteres." tipo="password" autoComplete="new-password" minLength={10} required invalido={invalido} disabled={enviando} />
                <Campo id="repetir" etiqueta="Repita la contraseña nueva" tipo="password" autoComplete="new-password" minLength={10} required invalido={invalido} disabled={enviando} />
                <BotonEnviar enviando={enviando}>{enviando ? 'Guardando…' : 'Guardar y entrar'}</BotonEnviar>
                <button type="button" className="justify-self-center rounded-lg px-2 py-1 text-sm text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                  onClick={() => auth.logout().finally(() => ir('/app/login'))}>Salir</button>
              </form>
            ) : (
              <form className="grid gap-5" onSubmit={entrar} aria-busy={enviando || undefined}>
                <Campo id="usuario" etiqueta="Usuario" placeholder="Su nombre de usuario" autoComplete="username" autoCapitalize="none" spellCheck={false}
                  required autoFocus invalido={invalido} disabled={enviando} onChange={quitarError} />
                <Campo id="clave" etiqueta="Contraseña" tipo="password" placeholder="Su contraseña" autoComplete="current-password"
                  required invalido={invalido} disabled={enviando} onChange={quitarError} />
                <BotonEnviar enviando={enviando}>{enviando ? 'Verificando…' : 'Ingresar'}</BotonEnviar>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button type="button" className="justify-self-center rounded-lg px-2 py-1 text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
                      ¿Olvidó su contraseña?
                    </button>
                  </TooltipTrigger>
                  <TooltipContent side="bottom" className="max-w-64 text-center">Pídale a la administración que la restablezca.</TooltipContent>
                </Tooltip>
              </form>
            )}
          </div>
        </div>

        <footer className="text-xs text-muted-foreground">Datos protegidos según la Ley 1581 de 2012.</footer>
      </main>
      <Panel oscuro={oscuro} />
    </div>
  );
}
