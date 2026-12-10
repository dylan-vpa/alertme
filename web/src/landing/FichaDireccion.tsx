import { motion } from 'motion/react';
import { BellRing, CloudRain, Flag, LifeBuoy, Map as MapaIcono, MapPin, MapPinned, Ruler, Waves } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { MarcaNivel } from '@/components/ui/nivel';
import { NIVEL } from '@/lib/dominio';
import type { Nivel } from '@/lib/types';
import { cn } from '@/lib/utils';
import { NOMBRE_FUENTE, type Exposicion, type NivelPublico } from '@/lib/publico';
import { AMENAZAS } from './contenido';
import type { PuntoUbicado } from './BuscadorServicio';

const A_NIVEL: Record<NivelPublico, Nivel> = { muy_alto: 'critico', alto: 'alto', medio: 'medio', bajo: 'bajo' };
const FONDO_OSC: Record<Nivel, string> = { critico: 'dark:bg-red-950/40', alto: 'dark:bg-orange-950/40', medio: 'dark:bg-yellow-950/30', bajo: 'dark:bg-blue-950/40' };
const TEXTO_OSC: Record<Nivel, string> = { critico: 'dark:text-red-300', alto: 'dark:text-orange-300', medio: 'dark:text-yellow-200', bajo: 'dark:text-blue-300' };
const EXPOSICION: Record<Exposicion, string> = { dentro_alta: 'Dentro de amenaza alta', dentro_media: 'Dentro de amenaza media', cerca: 'Cerca de una zona', fuera: 'Fuera de las zonas' };
const PRECISION: Record<string, string> = {
  cuadra: 'Ubicación aproximada: el cruce de su cuadra.',
  cruce_cercano: 'No hallamos ese cruce exacto: usamos el más cercano de la misma vía.',
  lugar: 'Ubicación del lugar según OpenStreetMap.',
  punto: 'El punto que tocó en el mapa.',
  gps: 'La ubicación que compartió su teléfono. No la guardamos.',
};

export const metros = (m: number) => (m >= 1000 ? `${(Math.round(m / 100) / 10).toLocaleString('es-CO')} km` : `${Math.round(m / 10) * 10} m`);
export const fechaLarga = (s: string | null | undefined) => {
  if (!s) return '';
  const d = new Date(s.replace(' ', 'T'));
  return Number.isNaN(+d) ? s : d.toLocaleString('es-CO', { day: 'numeric', month: 'long', year: 'numeric', hour: 'numeric', minute: '2-digit' });
};

/** Ficha del punto consultado: qué tan expuesto está, a qué distancia queda la zona y el cauce, y qué sigue. */
export function FichaDireccion({ r, alInscribirse, alMapa }: { r: PuntoUbicado; alInscribirse: () => void; alMapa: () => void }) {
  const { punto, evaluacion: e } = r;
  const nivel = A_NIVEL[e.nivel];
  const amenaza = e.zona ? AMENAZAS[e.zona.tipo_amenaza] : null;
  const dentro = e.exposicion === 'dentro_alta' || e.exposicion === 'dentro_media';
  const lluvia = e.lluvia_fuente === 'muestra'
    ? `Datos de muestra al ${fechaLarga(e.fecha_demo)}`
    : e.lluvia_fuente ? `${NOMBRE_FUENTE[e.lluvia_fuente]} · ${fechaLarga(e.lluvia_fecha_hora)}` : 'Sin datos del servicio de clima';
  const ent = e.entorno ?? null;
  const arroyo = ent?.arroyos[0];
  const plan = ent?.plan_comunitario;
  const datos: { icono: typeof Ruler; t: string; v: string; d?: string }[] = [
    ...(e.zona ? [{
      icono: amenaza?.icono ?? Ruler, t: dentro ? 'Zona de amenaza' : 'Zona más cercana', v: e.zona.nombre_zona,
      d: dentro ? `${amenaza?.nombre ?? 'Amenaza'} · franja ${e.zona.franja ?? ''}` : `${amenaza?.nombre ?? 'Amenaza'} · a ${metros(e.zona.distancia_m)}`,
    }] : []),
    ...(arroyo ? [{ icono: Waves, t: 'Arroyo más cercano (Alcaldía)', v: arroyo.nombre, d: `${arroyo.estado} · ${arroyo.distancia_m ? `a ${metros(arroyo.distancia_m)}` : 'pasa por aquí'}${arroyo.distancia_m <= 100 ? '. No lo cruce cuando llueva.' : ''}` }]
      : e.cauce_m != null ? [{ icono: Waves, t: 'Arroyo o cauce más cercano', v: `a ${metros(e.cauce_m)}`, d: e.cauce_m <= 100 ? 'Muy cerca: no lo cruce cuando llueva.' : undefined }] : []),
    ...(ent?.barrio ? [{ icono: MapaIcono, t: 'Barrio según el POT', v: ent.barrio.nombre, d: [ent.barrio.localidad && `Localidad ${ent.barrio.localidad}`, ent.sector].filter(Boolean).join(' · ') || undefined }] : []),
    ...(plan?.punto_encuentro ? [{ icono: Flag, t: `Punto de encuentro del plan comunitario${plan.fecha ? ` (${plan.fecha})` : ''}`, v: plan.punto_encuentro, d: plan.ruta ? `Ruta de evacuación: ${plan.ruta}` : undefined }] : []),
    { icono: CloudRain, t: 'Lluvia', v: e.en_alerta ? 'Hay alerta por lluvia en su zona' : e.zonas_en_alerta ? `${e.zonas_en_alerta} ${e.zonas_en_alerta === 1 ? 'zona' : 'zonas'} de la ciudad en alerta` : 'Sin alerta por lluvia', d: lluvia },
  ];

  return (
    <motion.article initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35, ease: [0.2, 0.8, 0.2, 1] }}
      aria-labelledby="punto-titulo" className="overflow-hidden rounded-2xl border bg-card shadow-sm">
      <div className={cn('p-5 sm:p-7', NIVEL[nivel].fondo.replace(/border-\S+/, ''), FONDO_OSC[nivel])}>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="flex items-center gap-1.5 text-sm text-foreground/75"><MapPin className="size-4 shrink-0 text-acento" aria-hidden />
              <span className="truncate">Su consulta: <b className="font-semibold text-foreground">{punto.etiqueta}</b>{e.barrio_cercano ? ` · cerca de ${e.barrio_cercano.nombre}` : ''}</span></p>
            <h2 id="punto-titulo" tabIndex={-1} className="titulo mt-1.5 text-2xl font-semibold text-balance outline-none sm:text-3xl">{e.titulo}</h2>
          </div>
          <div className={cn('flex items-center gap-3 rounded-xl border bg-background px-4 py-3', NIVEL[nivel].texto, TEXTO_OSC[nivel])}>
            <MarcaNivel nivel={nivel} className="size-5" />
            <div>
              <p className="text-xs font-medium tracking-wide uppercase opacity-80">Exposición del punto</p>
              <p className="text-lg font-semibold">{EXPOSICION[e.exposicion]}</p>
            </div>
          </div>
        </div>
        <p className="mt-4 max-w-3xl text-pretty text-foreground/90">{e.explicacion}</p>
        <p className="mt-2 text-sm text-foreground/75">{PRECISION[punto.precision] ?? ''}</p>
      </div>

      <ul className="grid gap-px border-t bg-border sm:grid-cols-2 lg:grid-cols-3">
        {datos.map(({ icono: Icono, t, v, d }) => (
          <li key={t} className="flex gap-3 bg-card p-5">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-acento/10 text-acento"><Icono className="size-5" aria-hidden /></span>
            <div className="min-w-0">
              <p className="text-xs text-muted-foreground">{t}</p>
              <p className="mt-0.5 font-semibold text-pretty">{v}</p>
              {d && <p className="text-sm text-pretty text-muted-foreground">{d}</p>}
            </div>
          </li>
        ))}
      </ul>

      <div className="flex flex-col gap-2 border-t p-5 sm:flex-row sm:flex-wrap sm:items-center sm:p-6">
        <Button size="lg" onClick={alInscribirse} className="h-12 rounded-full bg-acento px-6 text-base text-acento-foreground hover:bg-acento/90">
          <BellRing className="size-5" aria-hidden />Recibir alertas para esta dirección
        </Button>
        <Button size="lg" variant="outline" onClick={alMapa} className="h-12 rounded-full px-5 text-base"><MapPinned className="size-5" aria-hidden />Ver en el mapa</Button>
        {!e.resumen_zona && (
          <a href="#que-hago" className="inline-flex h-12 items-center justify-center gap-2 rounded-full px-5 text-base font-medium underline-offset-4 hover:underline">
            <LifeBuoy className="size-5 text-acento" aria-hidden />¿Qué hago si llueve fuerte?
          </a>
        )}
      </div>
    </motion.article>
  );
}
