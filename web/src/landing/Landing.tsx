import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import type { Amenaza } from '@/lib/publico';
import { MotionConfig, motion } from 'motion/react';
import {
  ArrowRight, BellRing, Megaphone, Search as Lupa, LifeBuoy, Building2, ClipboardCheck, Cpu, Globe2, HardHat, LogIn, MapPinned, Menu, ShieldCheck, WifiOff, X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { publico, type BarrioLista, type NivelPublico, type ResumenPublico } from '@/lib/publico';
import { NIVEL } from '@/lib/dominio';
import { Buscador } from './Buscador';
import { Resultado } from './Resultado';
import { Alertas } from './Alertas';
import { FichaAlerta } from './FichaAlerta';
import { Asistente } from './Asistente';
import { Preparacion } from './Preparacion';
import { Reportar } from './Reportar';
import { AMENAZAS, FAQ, PASOS } from './contenido';

const A_NIVEL = { muy_alto: 'critico', alto: 'alto', medio: 'medio', bajo: 'bajo' } as const;
const NOMBRE_NIVEL: Record<NivelPublico, string> = { muy_alto: 'Muy alto', alto: 'Alto', medio: 'Medio', bajo: 'Bajo' };

const Mapa = lazy(() => import('@/components/Mapa').then((m) => ({ default: m.Mapa })));

const NAV = [
  { href: '#servicios', nombre: 'Servicios' },
  { href: '#que-hago', nombre: 'Qué hacer' },
  { href: '#alertas', nombre: 'Alertas' },
  { href: '#reportar', nombre: 'Reportar' },
  { href: '#entidades', nombre: 'Entidades' },
];

/** Servicios ciudadanos (estilo ventanilla digital): qué puede hacer la persona, en línea y sin registro. */
const SERVICIOS = [
  { href: '#top', icono: Lupa, t: 'Consultar el riesgo de mi barrio', d: 'Nivel de riesgo, alerta por lluvia y qué hacer.', chips: ['Inmediato', 'Sin registro'] },
  { href: '#alertas', icono: BellRing, t: 'Inscribirme a alertas por lluvia', d: 'Aviso por WhatsApp, SMS o llamada cuando su zona pase el umbral.', chips: ['Con su permiso', 'Gratis'] },
  { href: '#reportar', icono: Megaphone, t: 'Reportar una situación de riesgo', d: 'Arroyo tapado, grietas, ladera que se mueve o quemas. Le damos un radicado.', chips: ['Anónimo', 'Con radicado'] },
  { href: '#que-hago', icono: LifeBuoy, t: '¿Qué hago ahora?', d: 'Pasos para antes, durante y después según la amenaza.', chips: ['3 preguntas', 'Sin datos'] },
];

const aparece = {
  initial: { opacity: 0, y: 16 },
  whileInView: { opacity: 1, y: 0 },
  viewport: { once: true, margin: '-80px' },
  transition: { duration: 0.5, ease: [0.2, 0.8, 0.2, 1] as const },
};

function Logo() {
  return (
    <a href="/" className="flex items-center gap-2.5 rounded-lg font-semibold tracking-tight" aria-label="Territorio Previene, inicio">
      <img src="/favicon.svg" alt="" className="size-8" />
      <span className="text-[1.0625rem] whitespace-nowrap">Territorio Previene</span>
    </a>
  );
}

/** Rotador del hero: una amenaza y su señal de alerta cada pocos segundos (se pausa con el puntero o el foco). */
function Rotador() {
  const claves = Object.keys(AMENAZAS) as Amenaza[];
  const [i, setI] = useState(0);
  const pausa = useRef(false);
  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const t = setInterval(() => { if (!pausa.current && !document.hidden) setI((x) => (x + 1) % claves.length); }, 4200);
    return () => clearInterval(t);
  }, [claves.length]);
  const a = AMENAZAS[claves[i]];
  return (
    <div className="mt-8 max-w-lg" onPointerEnter={() => (pausa.current = true)} onPointerLeave={() => (pausa.current = false)}
      onFocus={() => (pausa.current = true)} onBlur={() => (pausa.current = false)}>
      <motion.div key={i} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35 }} className="min-h-[4.75rem]">
        <span className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium" style={{ color: a.tono, borderColor: `color-mix(in oklab, ${a.tono} 45%, transparent)` }}>
          <a.icono className="size-3.5" aria-hidden />{a.nombre}
        </span>
        <p className="mt-2 text-pretty text-muted-foreground"><span className="font-medium text-foreground">Señal de alerta:</span> {a.senales.join(' · ').toLowerCase()}.</p>
      </motion.div>
      <div className="mt-2 flex gap-1.5">
        {claves.map((k, n) => (
          <button key={k} type="button" aria-label={`Ver ${AMENAZAS[k].nombre}`} aria-current={n === i ? 'true' : undefined} onClick={() => setI(n)}
            className="flex h-6 items-center"><span className={cn('block h-1.5 rounded-full transition-all', n === i ? 'w-8 bg-acento' : 'w-4 bg-foreground/20 hover:bg-foreground/40')} /></button>
        ))}
      </div>
    </div>
  );
}

/** Frase que aparece palabra por palabra al entrar en vista. */
function Frase({ texto }: { texto: string }) {
  const palabras = texto.split(' ');
  return (
    <motion.p initial="no" whileInView="si" viewport={{ once: true, margin: '-100px' }} transition={{ staggerChildren: 0.035 }}
      className="titulo max-w-4xl text-3xl leading-tight font-semibold text-balance text-white sm:text-5xl" >
      <span className="sr-only">{texto}</span>
      {palabras.map((w, i) => (
        <motion.span key={i} aria-hidden variants={{ no: { opacity: 0.18 }, si: { opacity: 1 } }} transition={{ duration: 0.3 }}>{w}{i < palabras.length - 1 ? ' ' : ''}</motion.span>
      ))}
    </motion.p>
  );
}

function Seccion({ id, eyebrow, titulo, texto, children, className }: { id: string; eyebrow: string; titulo: string; texto?: string; children: React.ReactNode; className?: string }) {
  return (
    <section id={id} aria-labelledby={`${id}-t`} className={cn('scroll-mt-20 py-16 sm:py-24', className)}>
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <motion.div {...aparece} className="max-w-2xl">
          <p className="text-sm font-medium text-acento">{eyebrow}</p>
          <h2 id={`${id}-t`} className="titulo mt-2 text-3xl font-semibold text-balance sm:text-4xl">{titulo}</h2>
          {texto && <p className="mt-3 text-lg text-pretty text-muted-foreground">{texto}</p>}
        </motion.div>
        <div className="mt-10">{children}</div>
      </div>
    </section>
  );
}

export function Landing() {
  const [barrios, setBarrios] = useState<BarrioLista[]>([]);
  const [zonas, setZonas] = useState<GeoJSON.FeatureCollection | null>(null);
  const [colores, setColores] = useState<Record<string, string> | undefined>(undefined);
  const [res, setRes] = useState<ResumenPublico | null>(null);
  const [consulta, setConsulta] = useState<{ tipo: 'barrio' | 'zona'; clave: string } | null>(null);
  const [pico, setPico] = useState(false);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [menu, setMenu] = useState(false);
  const [barrioAlertas, setBarrioAlertas] = useState<string | null>(null);
  const zonaRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    publico.barrios().then(setBarrios).catch(() => setError('No pudimos cargar los barrios. ¿Está encendido el servidor local?'));
    publico.zonas().then(setZonas).catch(() => {});
    publico.nivelesZona().then((l) => setColores(Object.fromEntries(l.map((z) => [z.id_zona, NIVEL[A_NIVEL[z.nivel]].color])))).catch(() => {});
  }, []);

  // Consulta (barrio o zona) y la opción de simular la hora de más lluvia del mes.
  useEffect(() => {
    if (!consulta) return;
    let vivo = true;
    setCargando(true); setError(null);
    const fh = pico ? res?.lluvia_hora_pico ?? null : null;
    (consulta.tipo === 'barrio' ? publico.barrio(consulta.clave, fh) : publico.zona(consulta.clave, fh))
      .then((r) => { if (!vivo) return; setRes(r); })
      .catch((e) => vivo && setError((e as Error).message))
      .finally(() => vivo && setCargando(false));
    return () => { vivo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [consulta, pico]);

  // Al llegar un resultado nuevo, se lleva el foco (y la vista) al título, para teclado y lector de pantalla.
  const ultima = useRef<string | null>(null);
  useEffect(() => {
    const clave = consulta ? `${consulta.tipo}:${consulta.clave}` : null;
    if (!res || clave === ultima.current) return;
    ultima.current = clave;
    requestAnimationFrame(() => {
      document.getElementById('resultado')?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
      document.getElementById('resultado-titulo')?.focus({ preventScroll: true });
    });
  }, [res, consulta]);

  const irAlertas = () => {
    setBarrioAlertas(res?.barrio ?? res?.barrios?.[0] ?? null);
    document.getElementById('alertas')?.scrollIntoView({ behavior: 'smooth' });
  };

  const zonasCount = zonas ? new Set(zonas.features.filter((f) => f.properties?.elemento === 'zona').map((f) => f.properties?.id_zona)).size : null;

  return (
    <MotionConfig reducedMotion="user">
      <a href="#contenido" className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-lg focus:bg-background focus:px-3 focus:py-2 focus:shadow">Saltar al contenido</a>

      {/* Aviso de demo: no es un sitio oficial */}
      <p className="bg-foreground px-4 py-2 text-center text-xs text-background">
        Demo con datos sintéticos. Propuesta para la Alcaldía de Barranquilla; no es un sitio oficial.
      </p>

      {/* Barra superior */}
      <header className="sticky top-0 z-40 border-b bg-background/85 backdrop-blur supports-[backdrop-filter]:bg-background/70">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
          <Logo />
          <nav aria-label="Principal" className="hidden lg:block">
            <ul className="flex items-center gap-1 text-sm">
              {NAV.map((x) => <li key={x.href}><a href={x.href} className="rounded-lg px-3 py-2 text-muted-foreground transition-colors hover:text-foreground">{x.nombre}</a></li>)}
            </ul>
          </nav>
          <div className="flex items-center gap-2">
            <Button asChild variant="outline" size="lg" className="hidden h-10 rounded-xl px-3 sm:inline-flex">
              <a href="/login"><LogIn data-icon="inline-start" aria-hidden />Iniciar sesión</a>
            </Button>
            <Button variant="ghost" size="icon" className="size-11 lg:hidden" aria-expanded={menu} aria-controls="menu-movil" aria-label={menu ? 'Cerrar menú' : 'Abrir menú'} onClick={() => setMenu((v) => !v)}>
              {menu ? <X aria-hidden /> : <Menu aria-hidden />}
            </Button>
          </div>
        </div>
        {menu && (
          <nav id="menu-movil" aria-label="Principal (móvil)" className="border-t lg:hidden">
            <ul className="mx-auto grid max-w-6xl gap-1 px-4 py-3">
              {NAV.map((x) => <li key={x.href}><a href={x.href} onClick={() => setMenu(false)} className="flex min-h-11 items-center rounded-lg px-3 text-base hover:bg-muted">{x.nombre}</a></li>)}
              <li><a href="/login" className="flex min-h-11 items-center gap-2 rounded-lg px-3 text-base font-medium hover:bg-muted"><LogIn className="size-4" aria-hidden />Iniciar sesión</a></li>
            </ul>
          </nav>
        )}
      </header>

      <main id="contenido">
        {/* Hero + buscador */}
        <section id="top" aria-labelledby="hero-t" className="relative scroll-mt-20 overflow-hidden">
          <div aria-hidden className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(60rem_30rem_at_10%_-10%,color-mix(in_oklab,var(--acento)_10%,transparent),transparent_70%)]" />
          <div className="mx-auto grid max-w-6xl gap-10 px-4 pt-10 pb-14 sm:px-6 sm:pt-16 lg:grid-cols-[1.05fr_1fr] lg:items-center lg:gap-12 lg:pb-20">
            <div>
              <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="inline-flex items-center gap-2 rounded-full border bg-background px-3 py-1 text-xs text-muted-foreground">
                <span className="size-1.5 rounded-full bg-acento" aria-hidden />Servicio ciudadano de gestión del riesgo · Barranquilla
              </motion.p>
              <motion.h1 id="hero-t" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5 }}
                className="titulo mt-5 text-[2.5rem] leading-[1.05] font-semibold text-balance sm:text-6xl lg:text-[3.5rem]">
                ¿Su barrio está en riesgo?<br /><span className="text-muted-foreground">Sépalo antes de que llueva.</span>
              </motion.h1>
              <motion.p initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5, delay: 0.06 }}
                className="mt-5 max-w-xl text-lg text-pretty text-muted-foreground">
                Territorio Previene le dice, en palabras simples, qué tan expuesto está su barrio a inundaciones, deslizamientos e incendios, si hay alerta por lluvia y qué hacer.
              </motion.p>
              <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5, delay: 0.12 }} className="mt-7">
                <Buscador barrios={barrios} cargando={cargando} alBuscar={(b) => { setPico(false); setConsulta({ tipo: 'barrio', clave: b }); }} />
                {error && <p role="alert" className="mt-3 text-sm font-medium text-red-800">{error}</p>}
              </motion.div>
              <dl className="mt-8 grid max-w-lg grid-cols-3 gap-4">
                {[
                  [barrios.length ? String(barrios.length) : '—', 'barrios con su nivel de riesgo'],
                  [zonasCount != null ? String(zonasCount) : '—', 'zonas de amenaza vigiladas'],
                  ['0', 'datos que salen del equipo'],
                ].map(([v, t]) => (
                  <div key={t}>
                    <dt className="sr-only">{t}</dt>
                    <dd className="titulo text-3xl font-semibold tabular-nums">{v}</dd>
                    <dd className="mt-1 text-xs leading-snug text-muted-foreground">{t}</dd>
                  </div>
                ))}
              </dl>
              <Rotador />
            </div>

            <motion.div initial={{ opacity: 0, scale: 0.98 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.6, delay: 0.1 }}
              ref={zonaRef} className="relative h-[22rem] overflow-hidden rounded-2xl border bg-muted shadow-sm sm:h-[28rem] lg:h-[32rem]">
              <Suspense fallback={<div className="h-full animate-pulse bg-muted" />}>
                {zonas && <Mapa zonas={zonas} coloresZona={colores} rellenoIzquierdo={16} leyenda={false} zoomConRueda={false} seguirSeleccion={false}
                  zonaActiva={consulta?.tipo === 'zona' ? consulta.clave : null}
                  alZona={(id) => { setPico(false); setConsulta({ tipo: 'zona', clave: id }); }} />}
              </Suspense>
              <div className="pointer-events-none absolute top-3 left-3 flex items-center gap-2 rounded-lg border bg-background/90 px-3 py-2 text-xs shadow-sm backdrop-blur">
                <MapPinned className="size-4 text-acento" aria-hidden />Toque una zona para ver su riesgo
              </div>
              <ul aria-label="Nivel de riesgo de cada zona" className="pointer-events-none absolute bottom-3 left-3 flex flex-wrap gap-1.5 text-xs">
                {(Object.keys(A_NIVEL) as NivelPublico[]).map((k) => (
                  <li key={k} className="flex items-center gap-1.5 rounded-md border bg-background/90 px-2 py-1 backdrop-blur">
                    <span className="size-2.5 rounded-sm" style={{ background: NIVEL[A_NIVEL[k]].color }} aria-hidden />{NOMBRE_NIVEL[k]}
                  </li>
                ))}
              </ul>
            </motion.div>
          </div>
        </section>

        {/* Resultado */}
        <div id="resultado" className="scroll-mt-20" aria-live="polite">
          {res && (
            <div className="mx-auto max-w-6xl px-4 pb-6 sm:px-6">
              <Resultado r={res} simulandoPico={pico} alSimularPico={setPico} alInscribirse={irAlertas} />
              <p className="mt-3 text-xs text-muted-foreground">{res.nota}</p>
            </div>
          )}
        </div>

        {/* Servicios */}
        <section id="servicios" aria-labelledby="servicios-t" className="scroll-mt-20 py-14 sm:py-20">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <motion.div {...aparece} className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <p className="text-sm font-medium text-acento">Servicios para la ciudadanía</p>
                <h2 id="servicios-t" className="titulo mt-2 text-3xl font-semibold text-balance sm:text-4xl">¿Qué necesita hacer hoy?</h2>
              </div>
              <p className="max-w-sm text-sm text-muted-foreground">En línea, gratis y sin crear una cuenta. Funciona también en el celular.</p>
            </motion.div>
            <ul className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {SERVICIOS.map((x, i) => (
                <motion.li key={x.href} {...aparece} transition={{ ...aparece.transition, delay: i * 0.06 }}>
                  <a href={x.href} className="group flex h-full flex-col rounded-2xl border bg-card p-5 transition-colors hover:border-acento/50 hover:bg-acento/[0.03]">
                    <span className="flex size-11 items-center justify-center rounded-xl bg-acento/10 text-acento"><x.icono className="size-5" aria-hidden /></span>
                    <span className="mt-4 font-semibold text-pretty">{x.t}</span>
                    <span className="mt-1 flex-1 text-sm text-pretty text-muted-foreground">{x.d}</span>
                    <span className="mt-4 flex flex-wrap items-center gap-1.5">
                      {x.chips.map((c) => <span key={c} className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">{c}</span>)}
                      <ArrowRight className="ml-auto size-4 text-acento transition-transform group-hover:translate-x-0.5" aria-hidden />
                    </span>
                  </a>
                </motion.li>
              ))}
            </ul>
          </div>
        </section>

        {/* Frase */}
        <section aria-label="Nuestro enfoque" className="bg-[#0a1628] py-20 sm:py-28">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <Frase texto="Saber si su barrio está en riesgo no debería depender de tener internet, ni de entregar sus datos." />
            <p className="mt-6 max-w-2xl text-lg text-pretty text-white/70">Consultar es abierto y anónimo. Funciona sin conexión en el computador de la oficina, y nunca muestra una casa o una familia.</p>
          </div>
        </section>

        {/* Cómo funciona */}
        <Seccion id="como-funciona" eyebrow="Cómo funciona" titulo="Tres pasos, sin registrarse" texto="Consultar es abierto y no pide datos personales.">
          <div className="grid gap-10 lg:grid-cols-[1fr_1.1fr] lg:items-center lg:gap-14">
            <ol className="grid gap-4">
              {PASOS.map((p, i) => (
                <motion.li key={p.titulo} {...aparece} transition={{ ...aparece.transition, delay: i * 0.08 }} className="flex gap-4 rounded-2xl border bg-card p-5">
                  <span className="titulo flex size-9 shrink-0 items-center justify-center rounded-full bg-acento/10 font-semibold text-acento">{i + 1}</span>
                  <div>
                    <h3 className="text-lg font-semibold">{p.titulo}</h3>
                    <p className="mt-1 text-pretty text-muted-foreground">{p.texto}</p>
                  </div>
                </motion.li>
              ))}
            </ol>
            <motion.div {...aparece}><FichaAlerta /></motion.div>
          </div>
        </Seccion>

        {/* Amenazas */}
        <Seccion id="amenazas" eyebrow="Las tres amenazas" titulo="Qué puede pasar y cómo reconocerlo" className="bg-muted/40">
          <div className="grid gap-4 md:grid-cols-3">
            {Object.entries(AMENAZAS).map(([k, a], i) => (
              <motion.article key={k} {...aparece} transition={{ ...aparece.transition, delay: i * 0.08 }} className="flex flex-col rounded-2xl border bg-card p-6">
                <span className="flex size-11 items-center justify-center rounded-xl" style={{ background: `color-mix(in oklab, ${a.tono} 14%, transparent)`, color: a.tono }}>
                  <a.icono className="size-5" aria-hidden />
                </span>
                <h3 className="mt-4 text-lg font-semibold">{a.nombre}</h3>
                <p className="mt-1.5 text-pretty text-muted-foreground">{a.que}</p>
                <p className="mt-4 text-sm font-medium">Señales de alerta</p>
                <ul className="mt-2 space-y-1.5 text-sm">
                  {a.senales.map((s) => <li key={s} className="flex gap-2"><span className="mt-2 size-1.5 shrink-0 rounded-full" style={{ background: a.tono }} aria-hidden />{s}</li>)}
                </ul>
              </motion.article>
            ))}
          </div>
          <p className="mt-6 text-sm text-muted-foreground">Busque su barrio arriba para ver qué hacer antes, durante y después según la amenaza de su zona.</p>
        </Seccion>

        {/* Asistente */}
        <section id="que-hago" aria-labelledby="que-hago-t" className="scroll-mt-16 bg-[#0a1628] py-16 sm:py-24">
          <div className="mx-auto grid max-w-6xl gap-10 px-4 sm:px-6 lg:grid-cols-[0.85fr_1.15fr] lg:gap-16">
            <motion.div {...aparece}>
              <p className="text-sm font-medium text-[#5ee6c0]">Asistente</p>
              <h2 id="que-hago-t" className="titulo mt-2 text-3xl font-semibold text-balance text-white sm:text-4xl">¿Qué hago ahora?</h2>
              <p className="mt-3 text-lg text-pretty text-white/70">Responda tres preguntas y le decimos qué hacer, paso a paso. No pedimos ni guardamos ningún dato.</p>
              <p className="mt-6 text-sm text-white/60">Si hay peligro inmediato no espere: llame al <a href="tel:123" className="font-semibold text-white underline underline-offset-4">123</a>.</p>
            </motion.div>
            <motion.div {...aparece}><Asistente /></motion.div>
          </div>
        </section>

        {/* Preparación */}
        <Seccion id="preparacion" eyebrow="Prepárese" titulo="¿Qué tan preparado está su hogar?" texto="Marque lo que ya tiene. En un minuto sabe qué le falta.">
          <Preparacion />
        </Seccion>

        {/* Alertas */}
        <Seccion id="alertas" className="bg-muted/40" eyebrow="Alertas por lluvia" titulo="Le avisamos cuando la lluvia pase el umbral de su zona"
          texto="Las estaciones miden la lluvia cada hora. Si supera el límite de su zona, le llega un aviso corto con qué hacer.">
          <div className="grid gap-8 lg:grid-cols-[1fr_1.1fr] lg:items-start">
            <motion.ul {...aparece} className="space-y-4">
              {[
                [BellRing, 'Solo alertas de su barrio', 'Nada de publicidad ni cadenas. Un aviso cuando hay riesgo real.'],
                [ShieldCheck, 'Con su permiso', 'Solo si usted lo autoriza (Ley 1581 de 2012). Puede darse de baja cuando quiera.'],
                [Globe2, 'Por el canal que ya usa', 'WhatsApp, SMS o llamada de voz, a través de ZommIA. Para quien no tiene celular, la alerta general de la zona llega por perifoneo, emisora y líderes comunales.'],
              ].map(([I, t, d]) => {
                const Icono = I as typeof BellRing;
                return (
                  <li key={t as string} className="flex gap-4">
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-acento/10 text-acento"><Icono className="size-5" aria-hidden /></span>
                    <div><p className="font-semibold">{t as string}</p><p className="mt-0.5 text-pretty text-muted-foreground">{d as string}</p></div>
                  </li>
                );
              })}
            </motion.ul>
            <motion.div {...aparece}><Alertas barrios={barrios} barrioInicial={barrioAlertas} /></motion.div>
          </div>
        </Seccion>

        {/* Reportar */}
        <Seccion id="reportar" eyebrow="Reportar" titulo="¿Vio algo que puede causar una emergencia?"
          texto="Cuéntenos y el equipo de gestión del riesgo lo revisa. Es anónimo y le damos un número para consultar cómo va.">
          <Reportar barrios={barrios} barrioInicial={res?.barrio ?? null} />
        </Seccion>

        {/* Entidades */}
        <Seccion id="entidades" className="bg-muted/40" eyebrow="Para entidades" titulo="La misma herramienta, del lado de la Alcaldía"
          texto="Las oficinas de gestión del riesgo ven el detalle por vivienda para decidir qué atender primero, con qué medida y por qué.">
          <div className="grid gap-4 md:grid-cols-2">
            {[
              { i: Building2, t: 'Prevención', d: 'Riesgo explicable de 0 a 100 por vivienda, plan por zona (reubicar, mitigar, vigilar o comunicar) con meta y costo, alerta CAP por lluvia y notificaciones a los hogares que aceptaron.' },
              { i: HardHat, t: 'Campo', d: 'Visitas técnicas pendientes por prioridad, lista de verificación por amenaza y registro de la visita, sin ver datos sensibles de los hogares.' },
            ].map(({ i: Icono, t, d }, k) => (
              <motion.article key={t} {...aparece} transition={{ ...aparece.transition, delay: k * 0.08 }} className="rounded-2xl border bg-card p-6">
                <Icono className="size-6 text-acento" aria-hidden />
                <h3 className="mt-4 text-lg font-semibold">{t}</h3>
                <p className="mt-1.5 text-pretty text-muted-foreground">{d}</p>
              </motion.article>
            ))}
          </div>
          <div className="mt-6 flex flex-col gap-3 sm:flex-row">
            <Button asChild size="lg" className="h-12 rounded-xl px-5 text-base">
              <a href="/login"><LogIn data-icon="inline-start" aria-hidden />Iniciar sesión</a>
            </Button>
            <p className="flex items-center gap-2 text-sm text-muted-foreground"><ClipboardCheck className="size-4" aria-hidden />Acceso solo para funcionarios autorizados.</p>
          </div>
        </Seccion>

        {/* Réplica + IA local */}
        <section aria-label="Réplica e IA local" className="py-16 sm:py-24">
          <div className="mx-auto grid max-w-6xl gap-4 px-4 sm:px-6 md:grid-cols-2">
            <motion.article {...aparece} className="rounded-2xl border bg-card p-7">
              <Globe2 className="size-6 text-acento" aria-hidden />
              <p className="mt-4 text-sm font-medium text-acento">Cualquier municipio de Colombia</p>
              <h2 className="titulo mt-1 text-2xl font-semibold text-balance">Se replica con un archivo de configuración</h2>
              <p className="mt-2 text-pretty text-muted-foreground">Cada municipio se describe con su código DIVIPOLA, sus archivos y las capas abiertas que aplican. Se cambia el territorio sin tocar el código.</p>
            </motion.article>
            <motion.article {...aparece} transition={{ ...aparece.transition, delay: 0.08 }} className="rounded-2xl border bg-card p-7">
              <div className="flex gap-2 text-acento"><Cpu className="size-6" aria-hidden /><WifiOff className="size-6" aria-hidden /></div>
              <p className="mt-4 text-sm font-medium text-acento">IA local, sin internet</p>
              <h2 className="titulo mt-1 text-2xl font-semibold text-balance">Funciona aunque se caiga la red</h2>
              <p className="mt-2 text-pretty text-muted-foreground">Las explicaciones las escribe una IA que corre en el computador de la oficina (QVAC, de Tether). Ningún dato de las familias sale del equipo, y el mapa tiene su propio fondo de calles sin conexión.</p>
            </motion.article>
          </div>
        </section>

        {/* FAQ */}
        <Seccion id="preguntas" eyebrow="Preguntas frecuentes" titulo="Lo que suelen preguntarnos" className="bg-muted/40">
          <div className="max-w-3xl divide-y rounded-2xl border bg-card">
            {FAQ.map((f) => (
              <details key={f.p} className="group px-5 py-1">
                <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 font-medium [&::-webkit-details-marker]:hidden">
                  {f.p}
                  <ArrowRight className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-90" aria-hidden />
                </summary>
                <p className="pb-4 text-pretty text-muted-foreground">{f.r}</p>
              </details>
            ))}
          </div>
        </Seccion>
        {/* Cierre */}
        <section aria-labelledby="cierre-t" className="bg-[#0a1628] py-20 sm:py-24">
          <div className="mx-auto max-w-6xl px-4 text-center sm:px-6">
            <motion.h2 {...aparece} id="cierre-t" className="titulo mx-auto max-w-3xl text-3xl font-semibold text-balance text-white sm:text-5xl">Que la próxima lluvia no lo tome por sorpresa.</motion.h2>
            <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
              <a href="#top" className="inline-flex min-h-12 items-center justify-center rounded-xl bg-[#5ee6c0] px-6 font-semibold text-[#0a1628] hover:bg-[#7cf0d0]">Buscar mi barrio</a>
              <a href="/login" className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-white/25 px-6 text-white hover:bg-white/10"><LogIn className="size-4" aria-hidden />Soy funcionario</a>
            </div>
          </div>
        </section>
      </main>

      {/* Footer: fuentes y licencias */}
      <footer className="border-t">
        <div className="mx-auto grid max-w-6xl gap-8 px-4 py-12 text-sm sm:px-6 md:grid-cols-[1.2fr_1fr_1fr]">
          <div>
            <Logo />
            <p className="mt-3 max-w-sm text-pretty text-muted-foreground">Reto «Territorio Previene», Tether Caribe Hack, Barranquilla, diciembre de 2026. En una emergencia llame al 123.</p>
          </div>
          <div>
            <p className="font-medium">Fuentes</p>
            <ul className="mt-3 space-y-2 text-muted-foreground">
              <li><a className="underline-offset-4 hover:text-foreground hover:underline" href="https://portal.gestiondelriesgo.gov.co/simulacro/Documents/FORMATO-PLAN-FAMILIAR.pdf" target="_blank" rel="noreferrer">UNGRD: Plan Familiar de Emergencias</a></li>
              <li>Ley 1523 de 2012 (gestión del riesgo)</li>
              <li>Ley 1581 de 2012 (protección de datos)</li>
              <li>Datos sintéticos del reto (mentores), no oficiales</li>
              <li>Propuesta para la Alcaldía de Barranquilla. No es un sitio oficial ni usa su marca.</li>
            </ul>
          </div>
          <div>
            <p className="font-medium">Licencias</p>
            <ul className="mt-3 space-y-2 text-muted-foreground">
              <li>Mapa: © <a className="underline-offset-4 hover:text-foreground hover:underline" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> (ODbL), esquema de Protomaps</li>
              <li>IA local: QVAC (Tether)</li>
              <li>Mensajería simulada: ZommIA</li>
            </ul>
          </div>
        </div>
      </footer>
    </MotionConfig>
  );
}
