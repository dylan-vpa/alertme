// /app/login: ingreso del equipo (admin, prevención, campo) y cambio de la clave temporal.
// Pantalla partida: formulario a la izquierda y, en pantallas grandes, un panel visual con una maqueta del
// producto. La ciudadanía no necesita login: entra directo a /app.
import { useEffect, useState } from 'react';
import { ArrowRight, Eye, EyeOff, Info, KeyRound, Loader2, ShieldCheck, Users, WifiOff } from 'lucide-react';
import { auth, useSesion, ROL_USUARIO } from '@/lib/sesion';
import { cn } from '@/lib/utils';
import { Logo } from './BarraSuperior';
import { api } from '@/lib/api';
import { AMENAZA, NIVELES } from '@/lib/dominio';

const ir = (ruta: string) => window.location.assign(ruta);

// Entrada escalonada (tw-animate-css). Con «reducir movimiento» no se anima.
const aparece = 'animate-in fade-in slide-in-from-bottom-3 fill-mode-both duration-700 ease-out motion-reduce:animate-none';

const claseCampo = 'h-12 w-full rounded-2xl border bg-background px-4 text-[0.95rem] shadow-xs outline-none transition-[border-color,box-shadow] '
  + 'placeholder:text-muted-foreground/70 focus:border-foreground/30 focus:ring-4 focus:ring-acento/15 '
  + 'aria-invalid:border-destructive/60 aria-invalid:focus:ring-destructive/15 disabled:opacity-60';

function Campo({ id, etiqueta, ayuda, invalido, tipo = 'text', ...props }: {
  id: string; etiqueta: string; ayuda?: string; invalido?: boolean; tipo?: 'text' | 'password';
} & Omit<React.ComponentProps<'input'>, 'type'>) {
  const [visible, setVisible] = useState(false);
  const [mayus, setMayus] = useState(false);
  const clave = tipo === 'password';
  const leerMayus = (e: React.KeyboardEvent<HTMLInputElement>) => setMayus(e.getModifierState?.('CapsLock') ?? false);
  return (
    <div className="grid gap-2">
      <label htmlFor={id} className="text-sm font-medium">{etiqueta}</label>
      <div className="relative">
        <input id={id} name={id} type={clave && !visible ? 'password' : 'text'} aria-invalid={invalido || undefined}
          aria-describedby={ayuda || mayus ? `${id}-ayuda` : undefined}
          onKeyUp={clave ? leerMayus : undefined} onKeyDown={clave ? leerMayus : undefined}
          className={cn(claseCampo, clave && 'pr-12')} {...props} />
        {clave && (
          <button type="button" onClick={() => setVisible((v) => !v)} aria-label={visible ? 'Ocultar contraseña' : 'Mostrar contraseña'} aria-pressed={visible}
            className="absolute top-1/2 right-2 flex size-9 -translate-y-1/2 items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
            {visible ? <EyeOff className="size-4" aria-hidden /> : <Eye className="size-4" aria-hidden />}
          </button>
        )}
      </div>
      {(ayuda || mayus) && (
        <p id={`${id}-ayuda`} className="text-xs text-muted-foreground">
          {mayus ? <span className="font-medium text-amber-700">Bloq Mayús está activado. </span> : null}{ayuda}
        </p>
      )}
    </div>
  );
}

function BotonEnviar({ enviando, children }: { enviando: boolean; children: React.ReactNode }) {
  return (
    <button type="submit" disabled={enviando} aria-busy={enviando || undefined}
      className="group mt-1 flex h-12 w-full items-center justify-between gap-3 rounded-2xl bg-primary pr-2 pl-5 text-[0.95rem] font-medium text-primary-foreground shadow-xs transition-[opacity,box-shadow] hover:opacity-95 focus-visible:ring-4 focus-visible:ring-ring/40 focus-visible:outline-none disabled:cursor-progress disabled:opacity-80">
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
      className={cn('flex items-start gap-2.5 rounded-2xl border px-4 py-3 text-sm shadow-xs animate-in fade-in slide-in-from-top-1 duration-300 motion-reduce:animate-none',
        tono === 'error' ? 'border-destructive/30 bg-destructive/5 text-destructive' : 'bg-card')}>
      <Info className="mt-0.5 size-4 shrink-0" aria-hidden />{children}
    </p>
  );
}

/* ---------- panel visual (decorativo, solo pantallas grandes) ----------
   Las 4 primeras zonas del plan real del territorio (orden de atención, amenaza, críticos y reparto por nivel),
   leídas en carga de /api/plan y /api/agregados?por=zona: los mismos datos públicos que ve la app. */
interface FilaMaqueta { zona: string; amenaza: string; criticos: number; n: number[] }
const COLOR = ['bg-critico', 'bg-alto', 'bg-medio', 'bg-bajo'];

function usePrimerasZonas() {
  const [filas, setFilas] = useState<FilaMaqueta[] | null>(null);
  useEffect(() => {
    let vivo = true;
    Promise.all([api.plan('publico'), api.agregados('publico', 'zona')]).then(([plan, agregados]) => {
      if (!vivo) return;
      const porZona = new Map(agregados.map((a) => [a.clave, a]));
      setFilas([...plan].sort((a, b) => a.orden - b.orden).slice(0, 4).map((z) => ({
        zona: z.nombre_zona, amenaza: AMENAZA[z.tipo_amenaza] ?? z.tipo_amenaza, criticos: z.criticos,
        n: NIVELES.map((k) => porZona.get(z.id_zona)?.por_nivel[k] ?? 0),
      })));
    }).catch(() => vivo && setFilas([]));
    return () => { vivo = false; };
  }, []);
  return filas;
}

function Maqueta() {
  const filas = usePrimerasZonas();
  return (
    <div className="relative rounded-2xl border bg-background/95 p-5 shadow-lg backdrop-blur [animation:flota_7s_ease-in-out_infinite] motion-reduce:[animation:none]">
      <div className="flex items-center justify-between gap-3">
        <p className="flex items-center gap-2 text-sm font-semibold"><span className="flex size-6 items-center justify-center rounded-md bg-acento/10 text-acento"><ShieldCheck className="size-3.5" /></span> Plan por zona</p>
        <span className="rounded-full border px-2 py-0.5 text-[0.6875rem] text-muted-foreground">Orden de atención</span>
      </div>
      <ul className="mt-4 grid gap-3">
        {filas === null && [0, 1, 2, 3].map((k) => <li key={k} className="h-9 animate-pulse rounded-lg bg-muted" />)}
        {filas?.map((z, i) => {
          const total = z.n.reduce((a, b) => a + b, 0) || 1;
          return (
            <li key={z.zona} className="grid grid-cols-[1.25rem_1fr_auto] items-center gap-x-3 gap-y-1.5">
              <span className="row-span-2 text-xs font-medium tabular-nums text-muted-foreground">{i + 1}</span>
              <span className="truncate text-sm font-medium" title={`${z.zona} · ${z.amenaza}`}>{z.zona} <span className="font-normal text-muted-foreground">· {z.amenaza}</span></span>
              <span className="text-xs tabular-nums text-muted-foreground">{z.criticos} {z.criticos === 1 ? 'crítico' : 'críticos'}</span>
              <span className="col-span-2 flex h-2 overflow-hidden rounded-full bg-muted">
                {z.n.map((v, k) => <span key={k} className={COLOR[k]} style={{ width: `${(v / total) * 100}%` }} />)}
              </span>
            </li>
          );
        })}
      </ul>
      <div className="mt-4 flex items-center justify-between border-t pt-3 text-xs text-muted-foreground">
        <span>Riesgo = Amenaza × Vulnerabilidad × Exposición</span>
        <span className="rounded-lg bg-primary px-2.5 py-1 font-medium text-primary-foreground">Ver plan</span>
      </div>
      <div className="absolute -top-4 -right-4 flex items-center gap-2 rounded-xl border bg-background px-3 py-2 text-xs font-medium shadow-md [animation:flota_6s_ease-in-out_-2s_infinite] motion-reduce:[animation:none]">
        <span className="size-2 animate-pulso rounded-full bg-acento" aria-hidden /> IA local · sin internet
      </div>
    </div>
  );
}

function Panel() {
  return (
    <aside aria-hidden className="relative hidden p-4 lg:sticky lg:top-0 lg:block lg:h-dvh">
      <div className="relative flex h-full flex-col justify-between overflow-hidden rounded-[2rem] border p-10 xl:p-12"
        style={{ background: 'radial-gradient(120% 90% at 100% 0%, color-mix(in oklab, var(--acento) 30%, transparent), transparent 60%), linear-gradient(160deg, color-mix(in oklab, var(--acento) 6%, var(--background)), color-mix(in oklab, var(--acento) 22%, var(--background)))' }}>
        <div className={cn('max-w-md', aparece, 'delay-150')}>
          <p className="text-sm font-medium text-acento">Gestión del riesgo, en este equipo</p>
          <p className="mt-3 text-3xl leading-[1.05] font-semibold tracking-[-0.035em] text-balance xl:text-4xl">
            Qué viviendas atender primero, con qué medida y por qué. <span className="text-muted-foreground">Cada rol ve solo lo suyo.</span>
          </p>
        </div>
        <div className={cn('relative mx-auto w-full max-w-md py-8', aparece, 'delay-300')}><Maqueta /></div>
        <ul className={cn('grid grid-cols-2 gap-3 text-sm [@media(max-height:820px)]:hidden', aparece, 'delay-500')}>
          {[
            { Icono: Users, t: 'Ciudadanía, campo y prevención: cada uno con su vista (Ley 1581)' },
            { Icono: WifiOff, t: 'Usuarios y claves cifradas en este equipo, sin servicios externos' },
          ].map((x) => (
            <li key={x.t} className="flex items-start gap-2.5 rounded-2xl bg-background/70 p-3.5 backdrop-blur">
              <x.Icono className="mt-0.5 size-4 shrink-0 text-acento" />{x.t}
            </li>
          ))}
        </ul>
      </div>
    </aside>
  );
}

export default function PaginaLogin() {
  const { sesion, setSesion } = useSesion();
  const params = new URLSearchParams(window.location.search);
  const vencida = params.get('vencida') === '1';
  const [error, setError] = useState<{ mensaje: string; campos: boolean } | null>(null);
  const [enviando, setEnviando] = useState(false);

  // Ya tiene sesión y no debe cambiar la clave: a la app.
  useEffect(() => { if (sesion?.autenticado && !sesion.debe_cambiar && params.get('cambiar') !== '1') ir('/app'); }, [sesion]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { document.title = 'Ingresar · Territorio Previene'; }, []);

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

  return (
    <div className="grid min-h-dvh bg-background lg:grid-cols-[1fr_1.05fr]">
      <style>{'@keyframes flota { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(-8px); } }'}</style>
      <main className="flex min-h-dvh flex-col px-5 py-5 sm:px-10 lg:h-dvh lg:min-h-0 lg:overflow-y-auto lg:px-14">
        <header className="flex items-center justify-between">
          <a href="/" className="flex items-center gap-2.5 rounded-lg focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none" aria-label="Territorio Previene, inicio">
            <Logo /><span className="text-[0.95rem] font-semibold tracking-tight">Territorio Previene</span>
          </a>
          <a href="/app" className="rounded-lg px-2 py-1 text-sm text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">Ver mi barrio</a>
        </header>

        <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-8">
          <h1 className={cn('text-[2.25rem] leading-[1.02] font-semibold tracking-[-0.035em] text-balance sm:text-[2.6rem]', aparece)}>
            {cambiar
              ? <>Elija su contraseña. <span className="text-muted-foreground">Solo usted la conoce.</span></>
              : <>Hola de nuevo. <span className="text-muted-foreground">Ingrese al equipo.</span></>}
          </h1>
          <p className={cn('mt-4 text-muted-foreground', aparece, 'delay-75')}>
            {cambiar
              ? `${sesion?.usuario?.nombre ?? ''}${sesion?.usuario ? ` · ${ROL_USUARIO[sesion.usuario.rol].nombre}` : ''}. ${sesion?.debe_cambiar ? 'Su clave es temporal: cámbiela para continuar.' : ''}`
              : 'Prevención, campo y administración. Use el usuario y la contraseña que le entregó la administración.'}
          </p>

          <div className={cn('mt-7 grid gap-5', aparece, 'delay-150')}>
            {vencida && !cambiar && !error && <Aviso>Su sesión terminó. Ingrese de nuevo.</Aviso>}
            {error && <Aviso tono="error">{error.mensaje}</Aviso>}

            {sesion === null ? (
              <div className="flex h-56 items-center justify-center text-muted-foreground"><Loader2 className="size-5 animate-spin" aria-label="Cargando" /></div>
            ) : cambiar ? (
              <form className="grid gap-5" onSubmit={cambiarClave} aria-busy={enviando || undefined}>
                <Campo id="actual" etiqueta={sesion.debe_cambiar ? 'Clave temporal' : 'Contraseña actual'} tipo="password" autoComplete="current-password" required autoFocus invalido={invalido} disabled={enviando} />
                <Campo id="nueva" etiqueta="Contraseña nueva" tipo="password" autoComplete="new-password" minLength={10} required invalido={invalido} disabled={enviando}
                  ayuda="Mínimo 10 caracteres. Una frase larga es más segura y fácil de recordar." />
                <Campo id="repetir" etiqueta="Repita la contraseña nueva" tipo="password" autoComplete="new-password" minLength={10} required invalido={invalido} disabled={enviando} />
                <BotonEnviar enviando={enviando}>{enviando ? 'Guardando…' : 'Guardar y entrar'}</BotonEnviar>
                <button type="button" className="justify-self-center rounded-lg px-2 py-1 text-sm text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                  onClick={() => auth.logout().finally(() => ir('/app/login'))}>Salir</button>
              </form>
            ) : (
              <form className="grid gap-5" onSubmit={entrar} aria-busy={enviando || undefined}>
                <Campo id="usuario" etiqueta="Usuario" placeholder="Su nombre de usuario" autoComplete="username" autoCapitalize="none" spellCheck={false}
                  required autoFocus invalido={invalido} disabled={enviando} onChange={() => error && setError(null)} />
                <Campo id="clave" etiqueta="Contraseña" tipo="password" placeholder="Su contraseña" autoComplete="current-password"
                  required invalido={invalido} disabled={enviando} onChange={() => error && setError(null)} />
                <BotonEnviar enviando={enviando}>{enviando ? 'Verificando…' : 'Ingresar'}</BotonEnviar>
              </form>
            )}
          </div>

          {!cambiar && (
            <div className={cn('mt-6 grid gap-3 text-sm text-muted-foreground', aparece, 'delay-300')}>
              <p className="flex items-start gap-2.5">
                <KeyRound className="mt-0.5 size-4 shrink-0" aria-hidden />
                ¿Olvidó su contraseña? Pídale a la administración que la restablezca: recibirá una clave temporal.
              </p>
              <a href="/app" className="flex items-start gap-2.5 rounded-lg hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
                <Users className="mt-0.5 size-4 shrink-0" aria-hidden />
                <span>¿Es ciudadano? Vea el riesgo de su barrio sin ingresar <ArrowRight className="inline size-3.5" aria-hidden /></span>
              </a>
              {sesion?.demo && <p className="rounded-xl bg-muted px-3 py-2 text-xs">Modo demo activo: en la app se puede cambiar de rol sin ingresar.</p>}
            </div>
          )}
        </div>

        <footer className="text-xs text-muted-foreground">Barranquilla · Datos sintéticos del reto · Tratamiento de datos conforme a la Ley 1581 de 2012</footer>
      </main>
      <Panel />
    </div>
  );
}
