import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { MotionConfig, motion, useMotionValueEvent, useScroll, useTransform } from 'motion/react';
import { satelitePorDefecto } from '@/lib/mapa-estilo';
import {
  CheckCircle2,
  ArrowRight, BellRing, CloudRain, Hand, Megaphone, Search as Lupa, LifeBuoy, Building2, ClipboardCheck, Globe2, HardHat, MapPin, Menu, Phone, RadioTower, ShieldCheck, X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { NOMBRE_FUENTE, publico, type Amenaza, type BarrioLista, type EstadoLluvia, type NivelPublico, type ResumenPublico } from '@/lib/publico';
import { NIVEL } from '@/lib/dominio';
import { BuscadorServicio, type FiltroAmenaza, type PuntoUbicado } from './BuscadorServicio';
import { FichaDireccion, fechaLarga } from './FichaDireccion';
import { Resultado } from './Resultado';
import { Alertas } from './Alertas';
import { FichaAlerta } from './FichaAlerta';
import { Asistente } from './Asistente';
import { Preparacion } from './Preparacion';
import { Reportar } from './Reportar';
import { AMENAZAS, FAQ, PASOS } from './contenido';
import { Lluvia, TituloGota } from './animaciones';
import { Pluviometro } from './Pluviometro';
import { BotonTema } from './tema';
import { MenuAccesibilidad, sinMovimiento, useQuieto } from './accesibilidad';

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
  { href: '#top', icono: Lupa, t: 'Consultar el riesgo de mi dirección', d: 'La marcamos en el mapa y le decimos si está en una zona de amenaza, si hay alerta y qué hacer.', chips: ['Inmediato', 'Sin registro'] },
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
// Con movimiento reducido no hay aparición gradual: el contenido está desde el principio (sin texto a medio opacar).
const QUIETO = { initial: false as const };
const useAparece = () => (useQuieto() ? QUIETO : aparece);

/** Marca AlertMe: una gota con ondas de aviso. */
import { Marca } from '@/components/ui/marca';

/** Margen lateral de la tarjeta del mapa en la portada inmersiva (la misma cuenta que --lado). */
const ladoPx = () => (typeof window === 'undefined' ? 48 : window.innerWidth >= 1280 ? Math.max(96, (window.innerWidth - 1440) / 2 + 96) : 48);

// El chat de la esquina se descarga aparte, después de la página.
const ChatFlotante = lazy(() => import('./ChatFlotante'));

// En la página pública el mapa abre en vista satelital, salvo que la persona ya haya elegido otro fondo.
satelitePorDefecto();

function Logo() {
  return (
    <a href="/" className="flex items-center gap-2.5 rounded-lg font-semibold tracking-tight" aria-label="AlertMe, inicio">
      <Marca className="size-8" />
      <span className="text-[1.125rem] whitespace-nowrap">Alert<span className="text-acento">Me</span></span>
    </a>
  );
}

/** Cifra que cuenta desde cero la primera vez que se ve. */
function Contar({ valor }: { valor: number | null }) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || valor == null) return;
    el.textContent = String(valor);
    if (sinMovimiento() || typeof IntersectionObserver === 'undefined' || valor < 2) return;
    let raf = 0;
    const io = new IntersectionObserver(([e]) => {
      if (!e?.isIntersecting) return;
      io.disconnect();
      const t0 = performance.now();
      const tick = (now: number) => {
        const t = Math.min((now - t0) / 1200, 1);
        el.textContent = String(Math.round(valor * (1 - Math.pow(1 - t, 3))));
        if (t < 1) raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
    }, { threshold: 0.6 });
    io.observe(el);
    return () => { io.disconnect(); cancelAnimationFrame(raf); el.textContent = String(valor); };
  }, [valor]);
  return <span ref={ref} className="tabular-nums">{valor ?? '—'}</span>;
}

const fechaCorta = (s: string) => {
  const d = new Date(s.replace(' ', 'T'));
  return Number.isNaN(+d) ? s : d.toLocaleString('es-CO', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
};

const EXT = { target: '_blank', rel: 'noreferrer' } as const;
const COLUMNAS: { t: string; items: { n: string; href?: string; ext?: boolean }[] }[] = [
  { t: 'Servicios', items: [{ n: 'Consultar mi dirección', href: '#top' }, { n: 'Alertas por lluvia', href: '#alertas' }, { n: 'Reportar una situación', href: '#reportar' }, { n: '¿Qué hago ahora?', href: '#que-hago' }] },
  { t: 'Ciudadanía', items: [{ n: 'Las tres amenazas', href: '#amenazas' }, { n: 'Prepare su hogar', href: '#preparacion' }, { n: 'Cómo funciona', href: '#como-funciona' }, { n: 'Preguntas frecuentes', href: '#preguntas' }, { n: 'Accesibilidad', href: '#accesibilidad' }] },
  { t: 'Entidades', items: [{ n: 'Para entidades', href: '#entidades' }] },
  { t: 'Fuentes oficiales', items: [
    { n: 'UNGRD · Plan Familiar de Emergencias', href: 'https://portal.gestiondelriesgo.gov.co/simulacro/Documents/FORMATO-PLAN-FAMILIAR.pdf', ext: true },
    { n: 'UNGRD · Gestión del riesgo', href: 'https://portal.gestiondelriesgo.gov.co/', ext: true },
    { n: 'IDEAM · Tiempo y clima', href: 'https://www.ideam.gov.co/', ext: true },
    { n: 'SGC · Servicio Geológico Colombiano', href: 'https://www.sgc.gov.co/', ext: true },
    { n: 'IGAC · Cartografía oficial', href: 'https://www.igac.gov.co/', ext: true },
  ] },
  { t: 'Legal', items: [
    { n: 'Ley 1581 de 2012 · Datos personales', href: 'https://www.funcionpublica.gov.co/eva/gestornormativo/norma.php?i=49981', ext: true },
    { n: 'Ley 1523 de 2012 · Gestión del riesgo', href: 'https://www.funcionpublica.gov.co/eva/gestornormativo/norma.php?i=47141', ext: true },
    { n: 'Mapa: © OpenStreetMap (ODbL)', href: 'https://www.openstreetmap.org/copyright', ext: true },
    { n: 'Estilo del mapa: Protomaps', href: 'https://protomaps.com/', ext: true },
  ] },
];

function Footer() {
  const anio = new Date().getFullYear();
  return (
    <footer className="border-t bg-muted/30">
      <div className="mx-auto max-w-[90rem] px-6 md:px-12 xl:px-24">
        {/* Emergencias */}
        <div className="grid gap-4 border-b py-10 md:grid-cols-[1.2fr_1fr] md:items-center">
          <div>
            <p className="text-sm font-medium text-acento">En una emergencia</p>
            <p className="titulo mt-1 text-2xl font-semibold tracking-tight text-balance sm:text-3xl">No espere el mensaje: si hay peligro, llame.</p>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row md:justify-end">
            <a href="tel:123" className="inline-flex min-h-12 items-center justify-center gap-2 rounded-full bg-red-700 px-6 font-semibold text-white transition-colors hover:bg-red-800">
              <Phone className="size-4" aria-hidden />Línea de emergencias 123
            </a>
            <a href="tel:119" className="inline-flex min-h-12 items-center justify-center gap-2 rounded-full border px-6 font-semibold transition-colors hover:bg-muted">
              <Phone className="size-4" aria-hidden />Bomberos 119
            </a>
          </div>
        </div>

        <div className="grid gap-10 py-12 sm:grid-cols-2 lg:grid-cols-[1.3fr_repeat(5,minmax(0,1fr))]">
          <div className="sm:col-span-2 lg:col-span-1">
            <Logo />
            <p className="mt-4 max-w-xs text-sm text-pretty text-muted-foreground">Busque su dirección, sepa si está en riesgo, reciba la alerta cuando llueva fuerte y sepa qué hacer. Gratis y sin crear cuenta.</p>
            <p className="mt-4 max-w-xs text-sm text-pretty text-muted-foreground"><ShieldCheck className="mr-1 inline size-4 text-acento" aria-hidden />Solo mostramos cifras por barrio o zona: nunca una casa ni una familia. No guardamos la dirección que busca (Ley 1581 de 2012).</p>
          </div>
          {COLUMNAS.map((c) => (
            <nav key={c.t} aria-label={c.t}>
              <p className="text-sm font-semibold">{c.t}</p>
              <ul className="mt-4 space-y-2.5 text-sm">
                {c.items.map((x) => (
                  <li key={x.n}>
                    {x.href ? (
                      <a href={x.href} {...(x.ext ? EXT : {})} className="text-muted-foreground underline-offset-4 transition-colors hover:text-foreground hover:underline">
                        {x.n}{x.ext && <span className="sr-only"> (abre en otra pestaña)</span>}
                      </a>
                    ) : <span className="text-muted-foreground">{x.n}</span>}
                  </li>
                ))}
              </ul>
            </nav>
          ))}
        </div>

        <div className="flex flex-col gap-4 border-t py-6 text-sm text-muted-foreground md:flex-row md:items-center md:justify-between">
          <p className="text-pretty">© {anio} AlertMe · Demo con datos sintéticos. Propuesta para la Alcaldía de Barranquilla; no es un sitio oficial.</p>
          <div className="flex flex-wrap items-center gap-2 self-start md:self-auto">
            <MenuAccesibilidad arriba conTexto />
            <BotonTema conTexto />
          </div>
        </div>
      </div>
    </footer>
  );
}

function Seccion({ id, eyebrow, titulo, texto, children, className }: { id: string; eyebrow: string; titulo: string; texto?: string; children: React.ReactNode; className?: string }) {
  const ap = useAparece();
  return (
    <section id={id} aria-labelledby={`${id}-t`} className={cn('scroll-mt-20 py-16 sm:py-24', className)}>
      <div className="mx-auto max-w-[90rem] px-6 md:px-12 xl:px-24">
        <motion.div {...ap} className="max-w-2xl">
          <p className="text-sm font-medium text-acento">{eyebrow}</p>
          <h2 id={`${id}-t`} tabIndex={-1} className="outline-none titulo mt-2 text-3xl font-semibold tracking-tight text-balance sm:text-[2.75rem] sm:leading-[1.05]"><TituloGota texto={titulo} /></h2>
          {texto && <p className="mt-3 text-lg text-pretty text-muted-foreground">{texto}</p>}
        </motion.div>
        <div className="mt-10">{children}</div>
      </div>
    </section>
  );
}

export function Landing() {
  const quieto = useQuieto();
  const ap = quieto ? QUIETO : aparece;
  const [barrios, setBarrios] = useState<BarrioLista[]>([]);
  const [zonas, setZonas] = useState<GeoJSON.FeatureCollection | null>(null);
  const [colores, setColores] = useState<Record<string, string> | undefined>(undefined);
  const [nivelZona, setNivelZona] = useState<Record<string, NivelPublico>>({});
  const [res, setRes] = useState<ResumenPublico | null>(null);
  const [consulta, setConsulta] = useState<{ tipo: 'barrio' | 'zona'; clave: string } | null>(null);
  const [pico, setPico] = useState(false);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [menu, setMenu] = useState(false);
  const [barrioAlertas, setBarrioAlertas] = useState<string | null>(null);
  // Punto consultado (dirección, lugar, GPS o toque en el mapa) con su evaluación; y el que se lleva al formulario de alertas.
  const [ubic, setUbic] = useState<PuntoUbicado | null>(null);
  const [puntoAlertas, setPuntoAlertas] = useState<{ lon: number; lat: number; etiqueta: string } | null>(null);
  const precargada = useRef<ResumenPublico | null>(null);
  const [amenaza, setAmenaza] = useState<Amenaza | null>(null);
  const [estado, setEstado] = useState<EstadoLluvia | null>(null);
  const [verPico, setVerPico] = useState(false);
  const [ancho, setAncho] = useState(() => typeof window !== 'undefined' && matchMedia('(min-width: 1024px)').matches);
  const zonaRef = useRef<HTMLDivElement>(null);
  // Portada inmersiva (pantallas anchas, con movimiento): el mapa llena la portada y, al bajar, se recoge en la tarjeta del mapa.
  const pistaRef = useRef<HTMLDivElement>(null);
  const inm = ancho && !quieto;
  const { scrollYProgress: avance } = useScroll({ target: pistaRef, offset: ['start start', 'end end'] });
  const opPortada = useTransform(avance, [0, 0.45], [1, 0]);
  const yPortada = useTransform(avance, [0, 0.45], [0, -48]);
  const opTarjeta = useTransform(avance, [0.5, 0.95], [0, 1]);
  const [recogido, setRecogido] = useState(false);
  // La animación nunca se queda a medias: si la persona deja de mover la página en mitad del recorrido, se completa
  // sola hacia donde iba (bajando, hasta la tarjeta del mapa; subiendo, de vuelta a la portada).
  const reloj = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useMotionValueEvent(avance, 'change', (v) => {
    setRecogido(v > 0.5);
    clearTimeout(reloj.current);
    if (!inm || v <= 0.002 || v >= 0.998) return;
    const baja = v > (avance.getPrevious() ?? v);
    reloj.current = setTimeout(() => {
      const r = pistaRef.current?.getBoundingClientRect();
      if (r) window.scrollTo({ top: window.scrollY + (baja ? r.bottom - window.innerHeight : r.top), behavior: 'smooth' });
    }, 90);
  });
  useEffect(() => () => clearTimeout(reloj.current), []);
  /** Lleva la vista a la tarjeta del mapa (en la portada inmersiva, al final del recorrido). */
  const verMapa = () => {
    const behavior = sinMovimiento() ? 'auto' : 'smooth';
    if (inm && pistaRef.current) window.scrollTo({ top: window.scrollY + pistaRef.current.getBoundingClientRect().bottom - window.innerHeight, behavior });
    else zonaRef.current?.scrollIntoView({ behavior, block: 'center' });
  };

  useEffect(() => {
    const m = matchMedia('(min-width: 1024px)');
    const f = () => setAncho(m.matches);
    m.addEventListener('change', f);
    return () => m.removeEventListener('change', f);
  }, []);

  useEffect(() => {
    publico.barrios().then(setBarrios).catch(() => setError('No pudimos cargar los barrios. Intente de nuevo en un momento.'));
    publico.zonas().then(setZonas).catch(() => {});
    publico.estado().then(setEstado).catch(() => {});
    publico.nivelesZona().then((l) => { setColores(Object.fromEntries(l.map((z) => [z.id_zona, NIVEL[A_NIVEL[z.nivel]].color]))); setNivelZona(Object.fromEntries(l.map((z) => [z.id_zona, z.nivel]))); }).catch(() => {});
  }, []);

  // Consulta (barrio o zona) y la opción de simular la hora de más lluvia del mes.
  useEffect(() => {
    if (!consulta) return;
    // La ficha de la zona ya vino con la evaluación del punto: no se pide otra vez (salvo al simular el día de más lluvia).
    if (precargada.current && !pico) { precargada.current = null; return; }
    precargada.current = null;
    let vivo = true;
    setCargando(true); setError(null);
    const fh = pico ? res?.lluvia_hora_pico ?? estado?.hora_pico ?? null : null;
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
    if (ubic && res === ubic.evaluacion.resumen_zona) return; // tras buscar una dirección, la vista se queda en el mapa
    requestAnimationFrame(() => {
      document.getElementById('resultado')?.scrollIntoView({ behavior: sinMovimiento() ? 'auto' : 'smooth', block: 'start' });
      document.getElementById('resultado-titulo')?.focus({ preventScroll: true });
    });
  }, [res, consulta, ubic]);

  /** Un punto ya evaluado por el servidor: se marca en el mapa y se muestra su ficha (y la de la zona, si cae dentro o cerca). */
  const aplicarPunto = (r: PuntoUbicado, filtro: FiltroAmenaza = 'todas') => {
    const z = r.evaluacion.resumen_zona;
    setError(null); setPico(false); setAmenaza(filtro === 'todas' ? null : filtro);
    setUbic(r);
    precargada.current = z;
    setRes(z);
    setConsulta(z?.id_zona ? { tipo: 'zona', clave: z.id_zona } : null);
    requestAnimationFrame(() => {
      verMapa();
      document.getElementById('punto-resumen')?.focus({ preventScroll: true });
    });
  };

  const tocarMapa = (lon: number, lat: number) => {
    setCargando(true); setError(null);
    publico.punto({ lon, lat, origen: 'mapa' }).then((r) => aplicarPunto(r))
      .catch((e) => setError((e as Error).message)).finally(() => setCargando(false));
  };

  const limpiarPunto = () => { setUbic(null); setPuntoAlertas(null); setRes(null); setConsulta(null); };

  const irDetalle = () => {
    document.getElementById('resultado')?.scrollIntoView({ behavior: sinMovimiento() ? 'auto' : 'smooth', block: 'start' });
    document.getElementById('punto-titulo')?.focus({ preventScroll: true });
  };

  const irAlertas = () => {
    setPuntoAlertas(ubic ? { lon: ubic.punto.lon, lat: ubic.punto.lat, etiqueta: ubic.punto.etiqueta } : null);
    setBarrioAlertas(res?.barrio ?? res?.barrios?.[0] ?? null);
    document.getElementById('alertas')?.scrollIntoView({ behavior: sinMovimiento() ? 'auto' : 'smooth', block: 'start' });
    document.getElementById('alertas-t')?.focus({ preventScroll: true });
  };

  const irMapa = () => {
    verMapa();
    zonaRef.current?.focus({ preventScroll: true });
  };

  const alertaZonas = verPico ? estado?.zonas_en_alerta_pico : estado?.zonas_en_alerta;
  const enAlerta = !!alertaZonas?.length;
  const fechaLluvia = verPico ? estado?.hora_pico : estado?.fecha_hora;
  // Con el clima en tiempo real apagado, la lluvia sale de los datos de muestra en la fecha exacta de la demo, y se dice.
  const deMuestra = estado?.fuente === 'muestra';
  const prefijo = verPico ? 'Simulación: ' : deMuestra ? 'Datos de muestra: ' : `Lluvia (${estado?.fuente ? NOMBRE_FUENTE[estado.fuente] : 'clima'}): `;
  const fechaVista = verPico ? fechaLluvia : deMuestra ? estado?.fecha_demo ?? fechaLluvia : fechaLluvia;
  const estadoTexto = !estado ? 'Consultando la lluvia…'
    : !verPico && estado.codigo === 'CLIMA_SIN_DATOS' ? 'Lluvia: sin datos del servicio de clima'
      : `${prefijo}${fechaVista ? fechaCorta(fechaVista) : ''}${!verPico && estado.desactualizado ? ' (desactualizado)' : ''} · ${enAlerta ? `${alertaZonas!.length} ${alertaZonas!.length === 1 ? 'zona' : 'zonas'} en alerta` : 'sin zonas en alerta'}`;

  const zonasCount = zonas ? new Set(zonas.features.filter((f) => f.properties?.elemento === 'zona').map((f) => f.properties?.id_zona)).size : null;

  return (
    <MotionConfig reducedMotion={quieto ? 'always' : 'user'}>
      {/* En oscuro el acento se aclara para pasar AA sobre fondo oscuro; bordes de campos y anillo de foco a 3:1 o más (solo en la landing). */}
      <div className="landing-raiz overflow-x-clip [--input:oklch(0.58_0_0)] [--ring:oklch(0.5_0_0)] dark:[--input:oklch(1_0_0/45%)] dark:[--ring:oklch(0.78_0_0)] dark:[--acento:#2dd4bf] dark:[--color-acento:#2dd4bf] dark:[--acento-foreground:#042f2e] dark:[--color-acento-foreground:#042f2e]">
      <a href="#contenido" className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-lg focus:bg-background focus:px-3 focus:py-2 focus:shadow">Saltar al contenido</a>

      {/* Aviso de demo: no es un sitio oficial */}
      <p className="bg-foreground px-4 py-2 text-center text-xs text-background">
        Demo con datos sintéticos. Propuesta para la Alcaldía de Barranquilla; no es un sitio oficial.
        {deMuestra && estado?.fecha_demo && <span className="opacity-80"> Datos de muestra al {fechaLarga(estado.fecha_demo)}.</span>}
      </p>

      {/* Barra superior */}
      <header className="sticky top-2 z-40 -mb-16 px-3 pt-2 sm:top-3 md:px-9 xl:px-[5.25rem]">
        <div className="relative mx-auto flex h-14 max-w-[88rem] items-center justify-between gap-4 rounded-full border bg-background/80 pr-2 pl-4 shadow-[0_8px_30px_-12px_rgb(10_22_40/0.25)] backdrop-blur-md supports-[backdrop-filter]:bg-background/65 sm:pl-5">
          <Logo />
          <nav aria-label="Principal" className="hidden lg:block">
            <ul className="flex items-center gap-1 text-sm">
              {NAV.map((x) => <li key={x.href}><a href={x.href} className="rounded-full px-3 py-2 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground">{x.nombre}</a></li>)}
            </ul>
          </nav>
          <div className="flex items-center gap-1.5 sm:gap-2">
            <MenuAccesibilidad />
            <BotonTema className="hidden sm:inline-flex" />
            <Button variant="ghost" size="icon" className="size-11 lg:hidden" aria-expanded={menu} aria-controls="menu-movil" aria-label={menu ? 'Cerrar menú' : 'Abrir menú'} onClick={() => setMenu((v) => !v)}>
              {menu ? <X aria-hidden /> : <Menu aria-hidden />}
            </Button>
          </div>
        </div>
        {menu && (
          <nav id="menu-movil" aria-label="Principal (móvil)" className="mx-auto mt-2 max-w-[88rem] rounded-3xl border bg-background/95 shadow-lg backdrop-blur-md lg:hidden">
            <ul className="grid gap-1 p-3">
              {NAV.map((x) => <li key={x.href}><a href={x.href} onClick={() => setMenu(false)} className="flex min-h-11 items-center rounded-lg px-3 text-base hover:bg-muted">{x.nombre}</a></li>)}
            </ul>
            <div className="flex items-center justify-between gap-2 border-t px-3 py-3 sm:hidden">
              <span className="text-sm text-muted-foreground">Apariencia</span>
              <BotonTema conTexto />
            </div>
          </nav>
        )}
      </header>

      <main id="contenido" tabIndex={-1} className="outline-none">
        {/* Hero: título corto, buscador en tarjeta y banda con el mapa */}
        <section id="top" aria-labelledby="hero-t" className={cn('relative scroll-mt-20', !inm && 'overflow-x-clip')}>
          {!inm && <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[34rem] bg-[linear-gradient(180deg,color-mix(in_oklab,var(--acento)_9%,var(--background))_0%,var(--background)_100%)]" />}
          <div ref={pistaRef} className={cn(inm && 'relative h-[175svh]')}>
          <div className={cn(inm ? 'sticky top-0 h-svh overflow-hidden' : 'mx-auto max-w-[90rem] px-6 pt-24 sm:pt-28 md:px-12 lg:pt-32 xl:px-24')}>
            <motion.div style={inm ? { opacity: opPortada, y: yPortada } : undefined}
              className={cn(inm && 'pointer-events-none absolute inset-x-0 top-0 z-20 mx-auto max-w-[90rem] px-12 pt-28 text-white xl:px-24 [&_h1]:[text-shadow:0_2px_24px_rgb(0_0_0/0.45)]', inm && recogido && 'invisible')}>
            <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
              <div className="max-w-3xl">
                <motion.p initial={quieto ? false : { opacity: 0 }} animate={{ opacity: 1 }} className="inline-flex items-center gap-2 rounded-full border bg-background px-3 py-1 text-xs text-muted-foreground">
                  <span className="size-1.5 rounded-full bg-acento" aria-hidden />Servicio ciudadano de gestión del riesgo · Barranquilla
                </motion.p>
                <h1 id="hero-t" className="titulo mt-4 text-[2.5rem] leading-[1.02] font-semibold tracking-tight text-balance sm:text-6xl lg:text-[4.25rem]">
                  <TituloGota alCargar texto="¿Su dirección está en riesgo?" />
                </h1>
              </div>
              <motion.div initial={quieto ? false : { opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6, delay: 0.2 }} className="max-w-sm lg:pb-2">
                <p className={cn('text-lg text-pretty', inm ? 'text-white/90 [text-shadow:0_1px_12px_rgb(0_0_0/0.5)]' : 'text-muted-foreground')}>Escriba cualquier dirección de Barranquilla: la marcamos en el mapa y le decimos si está en una zona de amenaza, si hay alerta por lluvia y qué hacer.</p>
              </motion.div>
            </div>

            <motion.div initial={quieto ? false : { opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6, delay: 0.15, ease: [0.2, 0.8, 0.2, 1] }} className={cn('relative z-20 mt-8', inm && 'pointer-events-auto text-foreground')}>
              <BuscadorServicio barrios={barrios} localidad={res?.localidad ?? null} cargando={cargando}
                alBuscar={(b, a) => { setPico(false); setUbic(null); setPuntoAlertas(null); setAmenaza(a === 'todas' ? null : a); setConsulta({ tipo: 'barrio', clave: b }); }}
                alUbicar={aplicarPunto}
                alMapa={irMapa} />
              {error && <p role="alert" className={cn('mt-3 text-sm font-medium', inm ? 'w-fit rounded-full bg-background px-3 py-1 text-red-800 dark:text-red-300' : 'text-red-800 dark:text-red-300')}>{error}</p>}
            </motion.div>
            </motion.div>

            {/* Banda: mensaje sobre el mapa (en escritorio la tarjeta flota sobre el mapa) */}
            <motion.div initial={quieto || inm ? false : { opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.7, delay: 0.25, ease: [0.2, 0.8, 0.2, 1] }}
              ref={zonaRef} id="mapa" tabIndex={-1} style={inm ? ({ '--p': avance } as React.CSSProperties & Record<string, unknown>) : undefined}
              className={cn('overflow-hidden bg-[#0a1628] outline-none focus-visible:ring-4 focus-visible:ring-acento/50', inm
                // El mapa no cambia de tamaño al bajar (redibujarlo en cada cuadro es lo caro): solo se recorta, y los
                // controles y la tarjeta se corren hacia dentro con la misma cuenta.
                ? 'absolute inset-0 will-change-[clip-path] [--lado:3rem] xl:[--lado:max(6rem,calc((100vw-90rem)/2+6rem))] [--t:calc(var(--p)*5.5rem)] [--x:calc(var(--p)*var(--lado))] [--b:calc(var(--p)*1.5rem)] [clip-path:inset(var(--t)_var(--x)_var(--b)_var(--x)_round_calc(var(--p)*2rem))] [&_.maplibregl-ctrl-bottom-right]:[right:var(--x)]! [&_.maplibregl-ctrl-bottom-right]:[bottom:var(--b)]!'
                : 'relative mt-6 flex scroll-mt-24 flex-col rounded-[2rem] lg:block lg:h-[36rem]')}>
              {/* En la portada el mapa es fondo: no recibe el puntero hasta que se recoge en la tarjeta. */}
              <div className={cn('relative order-2 h-[22rem] sm:h-[26rem] lg:absolute lg:inset-0 lg:h-auto', inm && !recogido && 'pointer-events-none')}>
                <Suspense fallback={<div className="h-full animate-pulse bg-muted" />}>
                  {zonas && <Mapa zonas={zonas} coloresZona={colores} rellenoIzquierdo={ancho ? 560 + (inm ? ladoPx() : 0) : 16} leyenda={false} zoomConRueda={false} seguirSeleccion={false}
                    zonasAlerta={verPico ? estado?.zonas_en_alerta_pico : estado?.zonas_en_alerta}
                    zonaActiva={consulta?.tipo === 'zona' ? consulta.clave : null}
                    marcasZona alPunto={tocarMapa}
                    marcador={ubic ? { lon: ubic.punto.lon, lat: ubic.punto.lat, etiqueta: ubic.punto.etiqueta, color: NIVEL[A_NIVEL[ubic.evaluacion.nivel]].color } : null}
                    alZona={(id) => { setUbic(null); setPuntoAlertas(null); setPico(verPico); setAmenaza(null); setConsulta({ tipo: 'zona', clave: id }); }} />}
                </Suspense>
                {inm && <motion.div aria-hidden style={{ opacity: opPortada }} className="pointer-events-none absolute inset-0 bg-[linear-gradient(180deg,rgb(4_12_24/0.72)_0%,rgb(4_12_24/0.38)_45%,rgb(4_12_24/0.12)_100%)]" />}
                <motion.div style={inm ? { opacity: opTarjeta } : undefined} className={cn('pointer-events-none absolute', inm ? '[top:var(--t)] [right:var(--x)] [bottom:var(--b)] [left:var(--x)]' : 'inset-0')}>
                <div className="pointer-events-none absolute top-3 right-3 flex items-center gap-2 rounded-full border bg-background/90 px-3 py-2 text-xs shadow-sm backdrop-blur">
                  <Hand className="size-4 text-acento" aria-hidden />Toque cualquier punto para ver su riesgo
                </div>
                <ul aria-label="Nivel de riesgo de cada zona" className="pointer-events-none absolute top-14 left-3 flex flex-wrap gap-1.5 text-xs lg:top-auto lg:bottom-10 lg:left-[34.5rem]">
                  {(Object.keys(A_NIVEL) as NivelPublico[]).map((k) => (
                    <li key={k} className="flex items-center gap-1.5 rounded-full border bg-background/90 px-2.5 py-1 backdrop-blur">
                      <span className="size-2.5 rounded-full" style={{ background: NIVEL[A_NIVEL[k]].color }} aria-hidden />{NOMBRE_NIVEL[k]}
                    </li>
                  ))}
                </ul>
                </motion.div>
              </div>

              <motion.div style={inm ? { opacity: opTarjeta } : undefined} inert={inm && !recogido}
                className={cn('relative order-1 m-3 rounded-[1.5rem] bg-[#0a1628]/95 p-6 text-white sm:m-4 sm:p-8 lg:absolute lg:m-0 lg:flex lg:w-[31rem] lg:flex-col lg:justify-between lg:p-10 lg:shadow-2xl',
                  inm ? 'bg-[#0a1628]/[0.97] [top:calc(var(--t)+1.5rem)] [bottom:calc(var(--b)+1.5rem)] [left:calc(var(--x)+1.5rem)]' : 'lg:top-6 lg:bottom-6 lg:left-6 lg:backdrop-blur', inm && !recogido && 'pointer-events-none')}>
                <Lluvia intensidad={verPico ? 0.85 : 0.18} className="rounded-[1.5rem]" />
                <div className="relative">
                  <p className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-xs text-white/85">
                    <span className={cn('relative flex size-2', enAlerta ? 'text-amber-400' : 'text-[#5ee6c0]')} aria-hidden>
                      <span className="absolute inline-flex size-full animate-ping rounded-full bg-current opacity-60 motion-reduce:animate-none" />
                      <span className="relative inline-flex size-2 rounded-full bg-current" />
                    </span>
                    {estadoTexto}
                  </p>
                  {ubic ? (
                    <div aria-live="polite">
                      <p className="mt-5 flex items-center gap-2 text-sm text-white/80">
                        <span className="flex size-7 shrink-0 items-center justify-center rounded-full" style={{ background: NIVEL[A_NIVEL[ubic.evaluacion.nivel]].color }}><MapPin className="size-4 text-white" aria-hidden /></span>
                        <span className="min-w-0 truncate font-medium text-white">{ubic.punto.etiqueta}</span>
                        <button type="button" onClick={limpiarPunto} className="ml-auto inline-flex min-h-9 shrink-0 items-center gap-1 rounded-full border border-white/25 px-3 text-xs hover:bg-white/10"><X className="size-3.5" aria-hidden />Quitar</button>
                      </p>
                      <h2 id="punto-resumen" tabIndex={-1} className="titulo mt-3 text-3xl leading-[1.05] font-semibold tracking-tight text-balance outline-none sm:text-4xl">{ubic.evaluacion.titulo}.</h2>
                      <p className="mt-3 line-clamp-4 text-pretty text-white/75">{ubic.evaluacion.explicacion}</p>
                      {ubic.evaluacion.en_alerta && <p className="mt-3 inline-flex items-center gap-2 rounded-full bg-amber-400/15 px-3 py-1.5 text-sm font-medium text-amber-200"><CloudRain className="size-4" aria-hidden />Hay alerta por lluvia en esta zona</p>}
                    </div>
                  ) : (
                    <>
                      <h2 className="titulo mt-5 text-4xl leading-[1.02] font-semibold tracking-tight text-balance sm:text-5xl">Sépalo antes de que llueva.</h2>
                      <p className="mt-4 text-pretty text-white/75 sm:text-lg">Busque su dirección o toque el mapa. Cuando la lluvia pase el umbral de su zona, le avisamos por WhatsApp, SMS o llamada con qué hacer.</p>
                    </>
                  )}
                </div>
                <div className="relative mt-7 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
                  <a href="#alertas" onClick={(e) => { e.preventDefault(); irAlertas(); }}
                    className="inline-flex min-h-13 items-center justify-center gap-2 rounded-full bg-white px-6 text-base font-semibold text-[#0a1628] transition-transform hover:bg-white/90 active:scale-[0.98]">
                    <BellRing className="size-5" aria-hidden />{ubic ? 'Recibir alertas aquí' : 'Inscribirme a alertas'}
                  </a>
                  {ubic && (
                    <button type="button" onClick={irDetalle}
                      className="inline-flex min-h-13 items-center justify-center gap-2 rounded-full border border-white/30 px-5 text-sm font-medium text-white transition-colors hover:bg-white/10">
                      <LifeBuoy className="size-4" aria-hidden />Ver el detalle y qué hacer
                    </button>
                  )}
                  {estado?.hora_pico && !ubic && (
                    <button type="button" aria-pressed={verPico} onClick={() => setVerPico((v) => !v)}
                      className="inline-flex min-h-13 items-center justify-center gap-2 rounded-full border border-white/30 px-5 text-sm font-medium text-white transition-colors hover:bg-white/10">
                      <CloudRain className="size-4" aria-hidden />{verPico ? 'Volver a la lectura actual' : 'Ver el día de más lluvia'}
                    </button>
                  )}
                </div>
              </motion.div>
            </motion.div>
          </div>
          </div>

          <div className="mx-auto max-w-[90rem] px-6 md:px-12 xl:px-24">
            <div className="relative">
            <dl className="grid grid-cols-2 gap-x-6 gap-y-6 py-8 sm:py-10 lg:grid-cols-4">
              {([
                [1364, 'calles y carreras de la ciudad para ubicar su dirección'],
                [zonasCount, 'zonas de amenaza vigiladas'],
                [123, 'línea de emergencias, las 24 horas'],
                [3, 'amenazas: inundación, deslizamiento e incendio'],
              ] as [number | null, string][]).map(([v, t]) => (
                <div key={t} className="flex flex-col-reverse">
                  <dt className="mt-1 text-sm leading-snug text-muted-foreground">{t}</dt>
                  <dd className="titulo text-4xl font-semibold tracking-tight sm:text-5xl"><Contar valor={v} /></dd>
                </div>
              ))}
            </dl>
            </div>
          </div>
        </section>

        {/* Alternativa al mapa para teclado y lector de pantalla: la misma ficha que tocar una zona. */}
        {zonas && (
          <div className="mx-auto -mt-2 max-w-[90rem] px-6 md:px-12 xl:px-24 pb-8">
            <label htmlFor="zona-lista" className="text-sm font-medium">¿Prefiere una lista? Elija una zona de amenaza</label>
            <select id="zona-lista" value={consulta?.tipo === 'zona' ? consulta.clave : ''}
              onChange={(e) => { if (e.target.value) { setUbic(null); setPuntoAlertas(null); setPico(verPico); setAmenaza(null); setConsulta({ tipo: 'zona', clave: e.target.value }); } }}
              className="mt-1.5 block h-12 w-full max-w-xl rounded-xl border border-input bg-background px-3 text-base">
              <option value="">Elija una zona…</option>
              {(['inundacion', 'deslizamiento', 'incendio'] as Amenaza[]).map((t) => {
                const fs = zonas.features.filter((f, i, todas) => f.properties?.elemento === 'zona' && f.properties?.tipo_amenaza === t && todas.findIndex((g) => g.properties?.id_zona === f.properties?.id_zona && g.properties?.elemento === 'zona') === i);
                return fs.length ? (
                  <optgroup key={t} label={AMENAZAS[t].nombre}>
                    {fs.map((f) => {
                      const p = f.properties as { id_zona: string; nombre_zona: string };
                      const n = nivelZona[p.id_zona];
                      return <option key={p.id_zona} value={p.id_zona}>{p.nombre_zona}{n ? ` · nivel ${NOMBRE_NIVEL[n].toLowerCase()}` : ''}</option>;
                    })}
                  </optgroup>
                ) : null;
              })}
            </select>
          </div>
        )}

        {/* Resultado */}
        <div id="resultado" className="scroll-mt-20" aria-live="polite">
          {(ubic || res) && (
            <div className="mx-auto grid max-w-[90rem] gap-4 px-6 md:px-12 xl:px-24 pb-6">
              {ubic && <FichaDireccion r={ubic} alInscribirse={irAlertas} alMapa={irMapa} />}
              {res && <Resultado r={res} simulandoPico={pico} alSimularPico={setPico} alInscribirse={irAlertas} amenazaPreferida={amenaza} />}
              <p className="text-xs text-muted-foreground">{ubic ? ubic.evaluacion.nota : res?.nota}</p>
            </div>
          )}
        </div>

        {/* Servicios */}
        <section id="servicios" aria-labelledby="servicios-t" className="scroll-mt-20 py-14 sm:py-20">
          <div className="mx-auto max-w-[90rem] px-6 md:px-12 xl:px-24">
            <motion.div {...ap} className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <p className="text-sm font-medium text-acento">Servicios para la ciudadanía</p>
                <h2 id="servicios-t" className="titulo mt-2 text-3xl font-semibold text-balance sm:text-4xl">¿Qué necesita hacer hoy?</h2>
              </div>
              <p className="max-w-sm text-sm text-muted-foreground">En línea, gratis y sin crear una cuenta. Funciona también en el celular.</p>
            </motion.div>
            <ul className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {SERVICIOS.map((x, i) => (
                <motion.li key={x.href} {...ap} transition={{ ...aparece.transition, delay: i * 0.06 }}>
                  <a href={x.href} className="group flex h-full flex-col rounded-2xl border bg-card p-5 transition-colors hover:border-acento/50 hover:bg-acento/[0.03]">
                    <span className="flex size-11 items-center justify-center rounded-xl bg-acento/10 text-acento"><x.icono className="size-5" aria-hidden /></span>
                    <span className="mt-4 font-semibold text-pretty">{x.t}</span>
                    <span className="mt-1 flex-1 text-sm text-pretty text-muted-foreground">{x.d}</span>
                    <span className="mt-4 flex flex-wrap items-center gap-1.5">
                      {x.chips.map((c) => <span key={c} className="rounded-full bg-muted px-2 py-0.5 text-xs text-foreground/80">{c}</span>)}
                      <ArrowRight className="ml-auto size-4 text-acento transition-transform group-hover:translate-x-0.5" aria-hidden />
                    </span>
                  </a>
                </motion.li>
              ))}
            </ul>
          </div>
        </section>

        <Pluviometro />

        {/* Cómo funciona */}
        <Seccion id="como-funciona" eyebrow="Cómo funciona" titulo="Tres pasos, sin registrarse" texto="Consultar es abierto y no pide datos personales.">
          <div className="grid gap-10 lg:grid-cols-[1fr_1.1fr] lg:items-center lg:gap-14">
            <ol className="grid">
              {PASOS.map((p, i) => (
                <motion.li key={p.titulo} {...ap} transition={{ ...aparece.transition, delay: i * 0.08 }} className="grid grid-cols-[3.25rem_1fr] gap-4 border-t py-6 first:border-t-0 first:pt-0">
                  <span className="titulo text-5xl leading-none font-semibold text-acento tabular-nums" aria-hidden>{i + 1}</span>
                  <div>
                    <h3 className="text-lg font-semibold">{p.titulo}</h3>
                    <p className="mt-1 text-pretty text-muted-foreground">{p.texto}</p>
                  </div>
                </motion.li>
              ))}
            </ol>
            <motion.div {...ap}><FichaAlerta /></motion.div>
          </div>
        </Seccion>

        {/* Amenazas */}
        <Seccion id="amenazas" eyebrow="Las tres amenazas" titulo="Qué puede pasar y cómo reconocerlo" className="bg-muted/40">
          <div className="grid gap-4 md:grid-cols-3">
            {Object.entries(AMENAZAS).map(([k, a], i) => (
              <motion.article key={k} {...ap} transition={{ ...aparece.transition, delay: i * 0.08 }} className="flex flex-col rounded-2xl border bg-card p-6">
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
          <p className="mt-6 text-sm text-muted-foreground">Busque su dirección arriba para ver qué hacer antes, durante y después según la amenaza de su zona.</p>
        </Seccion>

        {/* Asistente */}
        <section id="que-hago" aria-labelledby="que-hago-t" className="relative z-10 -mt-8 scroll-mt-16 rounded-t-[2rem] bg-[#0a1628] py-16 sm:py-24 dark:bg-[#060b16]">
          <div className="mx-auto grid max-w-[90rem] px-6 md:px-12 xl:px-24 gap-10 lg:grid-cols-[0.85fr_1.15fr] lg:gap-16">
            <motion.div {...ap}>
              <p className="text-sm font-medium text-[#5ee6c0]">Asistente</p>
              <h2 id="que-hago-t" className="titulo mt-2 text-3xl font-semibold tracking-tight text-balance text-white sm:text-[2.75rem]"><TituloGota texto="¿Qué hago ahora?" /></h2>
              <p className="mt-3 text-lg text-pretty text-white/70">Responda tres preguntas y le decimos qué hacer, paso a paso. No pedimos ni guardamos ningún dato.</p>
              <p className="mt-6 text-sm text-white/60">Si hay peligro inmediato no espere: llame al <a href="tel:123" className="font-semibold text-white underline underline-offset-4">123</a>.</p>
            </motion.div>
            <motion.div {...ap}><Asistente /></motion.div>
          </div>
        </section>

        {/* Preparación */}
        <Seccion id="preparacion" eyebrow="Prepárese" titulo="¿Qué tan preparado está su hogar?" texto="Marque lo que ya tiene. En un minuto sabe qué le falta.">
          <Preparacion />
        </Seccion>

        {/* Alertas */}
        <Seccion id="alertas" className="bg-muted/40" eyebrow="Alertas por lluvia" titulo="Le avisamos cuando la lluvia pase el umbral de su zona"
          texto="Las estaciones miden la lluvia cada hora. Si supera el límite de su zona, le llega un aviso corto con qué hacer.">
          <div className="grid grid-cols-[minmax(0,1fr)] gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] lg:items-start">
            <motion.ul {...ap} className="space-y-4">
              {[
                [BellRing, 'Solo alertas de su zona', 'Nada de publicidad ni cadenas. Un aviso cuando hay riesgo real cerca de la dirección que buscó.'],
                [ShieldCheck, 'Con su permiso', 'Solo si usted lo autoriza (Ley 1581 de 2012). Puede darse de baja cuando quiera.'],
                [Globe2, 'Por el canal que ya usa', 'WhatsApp, SMS o llamada de voz. Para quien no tiene celular, la alerta general de la zona llega por perifoneo, emisora y líderes comunales.'],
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
            <motion.div {...ap}><Alertas barrios={barrios} barrioInicial={barrioAlertas} punto={puntoAlertas} alQuitarPunto={() => setPuntoAlertas(null)} /></motion.div>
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
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
            {[
              { i: Building2, t: 'Prevención', d: 'Ven el riesgo de cada vivienda explicado en palabras simples, un plan por zona (reubicar, reforzar, vigilar o avisar) con meta y costo, y envían avisos por lluvias fuertes a los hogares que aceptaron.' },
              { i: HardHat, t: 'Campo', d: 'Visitas técnicas pendientes por prioridad, lista de verificación por amenaza y registro de la visita, sin ver datos sensibles de los hogares.' },
              { i: Globe2, t: 'Sirve en cualquier municipio', d: 'Otros municipios pueden usarla con sus propios mapas y datos, sin volver a construir la herramienta.' },
              { i: RadioTower, t: 'Sigue funcionando si se cae la red', d: 'Corre en los equipos de la oficina: en plena emergencia, el equipo puede seguir consultando y avisando.' },
            ].map(({ i: Icono, t, d }, k) => (
              <motion.article key={t} {...ap} transition={{ ...aparece.transition, delay: k * 0.08 }} className="rounded-2xl border bg-card p-6">
                <Icono className="size-6 text-acento" aria-hidden />
                <h3 className="mt-4 text-lg font-semibold">{t}</h3>
                <p className="mt-1.5 text-pretty text-muted-foreground">{d}</p>
              </motion.article>
            ))}
          </div>
          <p className="mt-6 flex items-center gap-2 text-sm text-muted-foreground"><ClipboardCheck className="size-4" aria-hidden />La herramienta interna se usa en una dirección aparte, solo para funcionarios autorizados.</p>
        </Seccion>

        {/* FAQ */}
        <Seccion id="accesibilidad" eyebrow="Accesibilidad" titulo="Un servicio que todas las personas puedan usar"
          texto="Nuestra meta es cumplir las pautas WCAG 2.2 en nivel AA. Es una meta de diseño: este sitio no tiene una certificación de accesibilidad.">
          <div className="grid gap-4 md:grid-cols-3">
            {[
              { t: 'Lo que ofrece hoy', l: ['Menú de accesibilidad: texto grande o muy grande, alto contraste, reducir movimiento, subrayar enlaces y más espacio para leer. Se guarda en este navegador.', 'Lectura en voz alta con la voz de su propio navegador, si tiene una en español.', 'Todo se usa con teclado y con lector de pantalla; el mapa tiene una lista de zonas como alternativa.', 'Modo claro y oscuro, y un enlace para saltar al contenido.'] },
              { t: 'Lo que estamos mejorando', l: ['Revisamos cada cambio con pruebas automáticas de accesibilidad y con teclado.', 'Escribimos en lenguaje claro, sin palabras técnicas.', 'Si algo no le funciona, es un error nuestro y queremos saberlo.'] },
              { t: 'Cómo reportar una barrera', l: ['Anote dónde ocurrió (sección, botón o texto), qué usa (lector de pantalla, teclado, ampliación, celular) y qué esperaba que pasara.', 'Esta es una demo y todavía no tiene un canal oficial para estos reportes. Cuando el servicio opere, la Alcaldía publicará un correo y un teléfono de atención.', 'Si está en peligro, no espere: llame al 123.'] },
            ].map((c) => (
              <article key={c.t} className="rounded-2xl border bg-card p-6">
                <h3 className="text-lg font-semibold">{c.t}</h3>
                <ul className="mt-3 space-y-2 text-pretty text-muted-foreground">
                  {c.l.map((x) => <li key={x} className="flex gap-2"><CheckCircle2 className="mt-1 size-4 shrink-0 text-acento" aria-hidden /><span>{x}</span></li>)}
                </ul>
              </article>
            ))}
          </div>
        </Seccion>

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
        <section aria-labelledby="cierre-t" className="relative z-10 -mt-8 rounded-t-[2rem] bg-[#0a1628] py-20 sm:py-28 dark:bg-[#060b16]">
          <div className="mx-auto max-w-[90rem] px-6 md:px-12 xl:px-24 text-center">
            <h2 id="cierre-t" className="titulo mx-auto max-w-4xl text-4xl font-semibold tracking-tight text-balance text-white sm:text-6xl"><TituloGota texto="Que la próxima lluvia no lo tome por sorpresa." /></h2>
            <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
              <a href="#top" className="inline-flex min-h-12 items-center justify-center rounded-xl bg-[#5ee6c0] px-6 font-semibold text-[#0a1628] hover:bg-[#7cf0d0]">Buscar mi dirección</a>
            </div>
          </div>
        </section>
      </main>
      <Suspense fallback={null}><ChatFlotante /></Suspense>

      {/* Footer completo */}
      <Footer />
      </div>
    </MotionConfig>
  );
}
