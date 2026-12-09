import { useEffect, useState } from 'react';
import { CircleAlert, CloudRain, ExternalLink, Handshake, Home, RadioTower, School, Siren, Users } from 'lucide-react';
import { api, ErrorPermiso } from '@/lib/api';
import type { DatosAbiertos, FuenteAbierta, Rol } from '@/lib/types';
import { n } from '@/lib/dominio';
import { cn } from '@/lib/utils';

const fecha = (iso?: string | null) => iso
  ? new Date(iso).toLocaleDateString('es-CO', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'America/Bogota' })
  : 'sin fecha publicada';
const pct = (x: number) => `${String(x).replace('.', ',')} %`;

const ICONO: Record<string, typeof Users> = {
  dnp_sisben_grupos: Users, dane_viviendas: Home, men_poblacion_escolar: School,
  ungrd_emergencias: Siren, ideam_precipitacion: CloudRain, ideam_estaciones: RadioTower,
};

type D = Record<string, unknown> & {
  por_grupo?: { grupo: string; pct: number }[]; por_evento?: { tipo: string; cantidad: number }[];
};

/** La cifra principal y una línea de detalle de cada fuente, con los nombres de campo del servidor. */
function cifra(f: FuenteAbierta): { valor: string; detalle: string } | null {
  const d = f.datos as D | null | undefined;
  if (!d) return null;
  switch (f.id) {
    case 'dnp_sisben_grupos': {
      const ab = (d.por_grupo ?? []).filter((g) => g.grupo === 'A' || g.grupo === 'B').reduce((s, g) => s + g.pct, 0);
      return { valor: pct(Math.round(ab * 10) / 10), detalle: `en pobreza (grupos A y B) · ${(d.por_grupo ?? []).map((g) => `${g.grupo} ${pct(g.pct)}`).join(' · ')} · corte ${d.corte}` };
    }
    case 'dane_viviendas': return { valor: n(d.viviendas as number), detalle: `viviendas en ${d.anio}; ${n(d.viviendas_anio_final as number)} en ${d.anio_final}` };
    case 'men_poblacion_escolar': return { valor: n(d.poblacion_5_16 as number), detalle: `niños y jóvenes de 5 a 16 años (${d.anio})` };
    case 'ungrd_emergencias': return {
      valor: n(d.eventos as number),
      detalle: `emergencias en ${String(d.desde).slice(0, 4)}${d.por_evento?.length ? `: ${d.por_evento.map((e) => `${e.tipo.toLowerCase()} ${e.cantidad}`).join(', ')}` : ''}`,
    };
    case 'ideam_precipitacion': return {
      valor: `${String(d.maximo_mm).replace('.', ',')} mm`,
      detalle: `máximo en 10 min, últimas 48 h, ${d.estaciones} estaciones · última lectura ${String(d.ultima_observacion).replace('T', ' ').slice(0, 16)}`,
    };
    case 'ideam_estaciones': return { valor: n(d.activas as number), detalle: `estaciones activas de ${n(d.estaciones as number)} registradas` };
    default: return null;
  }
}

const ESTADO: Record<FuenteAbierta['estado'], { texto: string; clase: string }> = {
  en_uso: { texto: 'En uso', clase: 'bg-menta/10 text-menta' },
  sin_datos: { texto: 'Sin datos del municipio', clase: 'bg-muted text-tinta-2' },
  sin_respuesta: { texto: 'Sin respuesta', clase: 'bg-alto/10 text-alto' },
  requiere_convenio: { texto: 'Requiere convenio', clase: 'bg-muted text-tinta-2' },
  consultando: { texto: 'Consultando…', clase: 'bg-muted text-tinta-2' },
};

/** Contexto del municipio con datos abiertos de datos.gov.co (solo Prevención). Cada cifra lleva su fuente y fecha. */
export function ContextoMunicipal({ rol }: { rol: Rol }) {
  const [datos, setDatos] = useState<DatosAbiertos | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (rol !== 'funcionario') return;
    let vivo = true;
    api.datosAbiertos(rol).then((r) => { if (vivo) setDatos(r); }).catch((e) => {
      if (vivo) setError(e instanceof ErrorPermiso ? null : e instanceof Error ? e.message : 'No se pudo consultar datos.gov.co.');
    });
    return () => { vivo = false; };
  }, [rol]);
  if (rol !== 'funcionario') return null;

  return (
    <section aria-labelledby="t-contexto" className="mt-5 rounded-xl border bg-card p-5 shadow-xs md:p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="t-contexto" className="text-base font-semibold tracking-tight">Contexto del municipio · datos abiertos</h2>
        <a href="https://www.datos.gov.co/" target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 text-xs font-medium text-acento underline-offset-4 hover:underline">
          datos.gov.co <ExternalLink className="size-3" aria-hidden /><span className="sr-only">(se abre en otra pestaña)</span>
        </a>
      </div>
      <p className="mt-1 text-sm text-tinta-2">
        Cifras agregadas de {datos?.municipio ?? 'el municipio'} (DIVIPOLA {datos?.divipola ?? '…'}) en el portal de datos abiertos. No vienen del sample del reto ni de datos personales.
      </p>
      {error && <p role="alert" className="mt-3 flex items-center gap-2 text-sm text-alto"><CircleAlert className="size-4" aria-hidden />{error}</p>}
      {!datos && !error && <p role="status" className="mt-3 text-sm text-tinta-2">Consultando datos.gov.co…</p>}
      {datos && (
        <>
          <ul className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {datos.fuentes.map((f) => {
              const c = cifra(f);
              const Icono = ICONO[f.id] ?? Users;
              const e = ESTADO[f.estado];
              return (
                <li key={f.id} className="flex flex-col gap-1.5 rounded-lg border p-4">
                  <div className="flex items-start justify-between gap-2">
                    <span className="flex items-center gap-2 text-sm font-medium"><Icono className="size-4 shrink-0 text-tinta-2" aria-hidden />{f.nombre}</span>
                    <span className={cn('shrink-0 rounded-full px-2 py-0.5 text-[0.6875rem] font-medium', e.clase)}>{e.texto}</span>
                  </div>
                  {c ? (
                    <>
                      <span className="titulo num text-3xl font-semibold">{c.valor}</span>
                      <span className="text-xs leading-snug text-tinta-2">{c.detalle}</span>
                    </>
                  ) : (
                    <span className="text-sm text-tinta-2">
                      {f.estado === 'sin_respuesta' ? 'El portal no respondió y no hay una copia guardada.' : 'El portal no tiene registros de este municipio.'}
                    </span>
                  )}
                  <span className="mt-auto pt-1 text-[0.6875rem] text-tinta-3">
                    Fuente: {f.entidad} ·{' '}
                    {f.url ? <a href={f.url} target="_blank" rel="noreferrer noopener" className="underline underline-offset-2">{f.dataset}</a> : f.dataset}
                    {' '}· actualizado {fecha(f.actualizado_en)}{f.desactualizado ? ' · copia guardada' : ''} · {f.licencia}
                  </span>
                </li>
              );
            })}
          </ul>
          <ul className="mt-3 flex flex-col gap-1.5">
            {datos.convenio.map((c) => (
              <li key={c.id} className="flex items-start gap-2 text-xs text-tinta-2">
                <Handshake className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                <span><b className="font-medium text-foreground">{c.nombre}: requiere convenio.</b> {c.nota}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
