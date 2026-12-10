// Vista «Calidad de datos» (GET /api/calidad). Los 3 roles ven el resumen; el registro fila por fila lo ve
// el equipo de prevención (completo) y el funcionario de campo (sin la tabla hogares).
import { useEffect, useMemo, useState } from 'react';
import { Database, Search } from 'lucide-react';
import { api } from '@/lib/api';
import { erroresYObservaciones, type AccionCalidad, type Calidad, type CifrasImpacto, type ContrasteReal, type Rol } from '@/lib/types';
import { cop, n } from '@/lib/dominio';
import { cn } from '@/lib/utils';
import { Badge } from './ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select';
import { Skeleton } from './ui/skeleton';

const ACCION: Record<AccionCalidad, { nombre: string; clase: string }> = {
  corregido: { nombre: 'Corregido', clase: 'border-teal-300 bg-teal-50 text-teal-900' },
  imputado: { nombre: 'Imputado', clase: 'border-blue-200 bg-blue-50 text-blue-800' },
  excluido: { nombre: 'Excluido', clase: 'border-red-200 bg-red-50 text-red-800' },
  marcado: { nombre: 'Marcado', clase: 'border-amber-300 bg-amber-50 text-amber-900' },
};
const CONF: Record<string, { color: string; texto: string }> = {
  alta: { color: '#0f766e', texto: 'Alta' }, media: { color: '#b45309', texto: 'Media' }, baja: { color: '#b91c1c', texto: 'Baja' },
};
const valor = (v: unknown) => (v === null || v === undefined || v === '' ? '—' : typeof v === 'object' ? JSON.stringify(v) : String(v));

export function VistaCalidad({ rol }: { rol: Rol }) {
  const [c, setC] = useState<Calidad | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [regla, setRegla] = useState('todas');
  const [q, setQ] = useState('');
  useEffect(() => {
    let vivo = true;
    setC(null); setError(null);
    api.calidad(rol).then((x) => vivo && setC(x)).catch((e) => vivo && setError(e instanceof Error ? e.message : 'No se pudo cargar'));
    return () => { vivo = false; };
  }, [rol]);

  const filas = useMemo(() => (c?.registro ?? []).filter((f) => (regla === 'todas' || f.regla === regla) && (!q.trim() || f.id_registro.toLowerCase().includes(q.trim().toLowerCase()))), [c, regla, q]);

  if (error) return <p className="p-4 text-sm @2xl:p-6 text-muted-foreground">No se pudo cargar la calidad de datos: {error}</p>;
  if (!c) return <div className="mx-auto max-w-6xl space-y-3 p-4 @2xl:p-6"><Skeleton className="h-24 w-full rounded-xl" /><Skeleton className="h-64 w-full rounded-xl" /></div>;

  const eo = erroresYObservaciones(c);
  const tot: [string, number][] = [['Hallazgos', c.hallazgos], ['Corregidos', c.corregidos], ['Imputados', c.imputados], ['Excluidos', c.excluidos], ['Marcados', c.marcados]];
  return (
    <div className="scroll-fino absolute inset-0 overflow-y-auto bg-background">
      <div className="mx-auto max-w-6xl space-y-5 p-4 @2xl:p-6">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-semibold tracking-tight"><Database className="size-5 text-acento" aria-hidden /> Calidad de datos</h1>
          <p className="mt-1 text-sm text-muted-foreground"><strong className="text-foreground">Nada se borra en silencio.</strong> {((t) => t.charAt(0).toUpperCase() + t.slice(1))(c.nota.replace(/^.*?Nada se borra en silencio:?\s*/i, ''))}</p>
        </div>

        <p className="text-sm">
          La carga tenía <strong className="tabular-nums">{n(eo.errores)} errores</strong> y <strong className="tabular-nums">{n(eo.observaciones)} observaciones</strong>
          {c.confiabilidad_global_pct != null && <> · confiabilidad global <strong className="tabular-nums">{c.confiabilidad_global_pct.toLocaleString('es-CO')}&nbsp;%</strong></>}.
        </p>

        <dl className="grid grid-cols-2 gap-3 @2xl:grid-cols-3 @5xl:grid-cols-5">
          {tot.map(([k, v]) => (
            <Card key={k} size="sm" className="shadow-xs"><CardContent><dt className="text-xs text-muted-foreground">{k}</dt><dd className="text-2xl font-semibold tabular-nums">{n(v)}</dd></CardContent></Card>
          ))}
        </dl>

        {c.impacto && <Impacto i={c.impacto} />}

        <div className="grid gap-5 @5xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
          <Card size="sm" className="shadow-xs">
            <CardHeader><CardTitle>Por regla</CardTitle><CardDescription>Qué se encontró y qué se hizo en cada caso.</CardDescription></CardHeader>
            <CardContent className="overflow-x-auto">
              <table className="w-full min-w-[34rem] text-sm">
                <caption className="sr-only">Hallazgos por regla de validación</caption>
                <thead><tr className="text-left text-xs text-muted-foreground">
                  <th scope="col" className="py-1.5 font-normal">Regla</th><th scope="col" className="py-1.5 font-normal">Tabla</th>
                  <th scope="col" className="py-1.5 pl-2 text-right font-normal">Registros</th><th scope="col" className="py-1.5 pl-2 text-right font-normal">Corr.</th>
                  <th scope="col" className="py-1.5 pl-2 text-right font-normal">Imp.</th><th scope="col" className="py-1.5 pl-2 text-right font-normal">Excl.</th><th scope="col" className="py-1.5 pl-2 text-right font-normal">Marc.</th>
                </tr></thead>
                <tbody>
                  {c.por_regla.map((r) => (
                    <tr key={r.tabla + r.regla} className="border-t align-top">
                      <td className="py-2 pr-2"><span className="font-medium">{r.nombre}</span>{r.ejemplo && <span className="mt-0.5 block text-xs text-muted-foreground">{r.ejemplo}</span>}</td>
                      <td className="py-2 pr-2 text-muted-foreground">{r.tabla}</td>
                      <td className="py-2 text-right font-medium tabular-nums">{n(r.registros)}</td>
                      <td className="py-2 text-right tabular-nums">{n(r.corregidos)}</td><td className="py-2 text-right tabular-nums">{n(r.imputados)}</td>
                      <td className="py-2 text-right tabular-nums">{n(r.excluidos)}</td><td className="py-2 text-right tabular-nums">{n(r.marcados)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </CardContent>
          </Card>

          <Card size="sm" className="shadow-xs">
            <CardHeader><CardTitle>Confiabilidad por zona</CardTitle><CardDescription>Porcentaje de inmuebles sin hallazgos.</CardDescription></CardHeader>
            <CardContent>
              <ul className="space-y-2">
                {c.confiabilidad_por_zona.map((z) => (
                  <li key={z.id_zona} className="grid grid-cols-[3.5rem_minmax(0,1fr)_6.5rem] items-center gap-2 text-sm">
                    <span className="font-medium" title={z.nombre_zona}>{z.id_zona}</span>
                    <span className="h-2.5 overflow-hidden rounded-full bg-muted" role="img" aria-label={`${z.id_zona}: ${z.confiable_pct} % confiable, nivel ${CONF[z.nivel]?.texto ?? z.nivel}`}>
                      <span className="block h-full rounded-full" style={{ width: `${z.confiable_pct}%`, background: CONF[z.nivel]?.color }} />
                    </span>
                    <span className="text-right text-xs whitespace-nowrap tabular-nums"><span style={{ color: CONF[z.nivel]?.color }} className="font-medium">{CONF[z.nivel]?.texto}</span> {z.confiable_pct}&nbsp;%</span>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        </div>

        {c.contraste_real && !('error' in c.contraste_real) && <Contraste k={c.contraste_real} />}

        {c.registro && (
          <Card size="sm" className="shadow-xs">
            <CardHeader>
              <CardTitle>Registro de cambios</CardTitle>
              <CardDescription>{rol === 'campo' ? 'Inmuebles, eventos y lluvia (sin la tabla de hogares).' : 'Cada fila con su valor original y su corrección.'} {n(filas.length)} de {n(c.registro.length)} filas.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex flex-wrap gap-2">
                <div className="min-w-52 flex-1">
                  <label htmlFor="filtro-regla" className="sr-only">Filtrar por regla</label>
                  <Select value={regla} onValueChange={setRegla}>
                    <SelectTrigger id="filtro-regla" className="h-11 w-full @3xl:h-10"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="todas">Todas las reglas</SelectItem>
                      {[...new Map(c.por_regla.map((r) => [r.regla, r.nombre]))].map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                <div className="relative min-w-44 flex-1">
                  <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
                  <label htmlFor="buscar-id" className="sr-only">Buscar por id</label>
                  <input id="buscar-id" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar id (INM-00020)"
                    className="h-11 w-full rounded-lg border bg-background pr-3 pl-9 text-base @3xl:h-10 @3xl:text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/40" />
                </div>
              </div>
              <div className="scroll-fino max-h-[32rem] overflow-auto rounded-lg border">
                <table className="w-full min-w-[44rem] text-sm">
                  <caption className="sr-only">Registro de la validación de datos</caption>
                  <thead className="sticky top-0 bg-muted text-left text-xs text-muted-foreground"><tr>
                    <th scope="col" className="px-3 py-2 font-normal">Id</th><th scope="col" className="px-3 py-2 font-normal">Campo</th>
                    <th scope="col" className="px-3 py-2 font-normal">Original</th><th scope="col" className="px-3 py-2 font-normal">Corregido</th>
                    <th scope="col" className="px-3 py-2 font-normal">Acción</th><th scope="col" className="px-3 py-2 font-normal">Motivo</th>
                  </tr></thead>
                  <tbody>
                    {filas.slice(0, 300).map((f, i) => (
                      <tr key={`${f.id_registro}-${f.regla}-${f.campo}-${i}`} className="border-t align-top">
                        <td className="px-3 py-2 font-mono text-xs whitespace-nowrap">{f.id_registro}</td>
                        <td className="px-3 py-2 text-xs">{f.campo}</td>
                        <td className="px-3 py-2 text-xs"><span className="line-through decoration-muted-foreground/60">{valor(f.valor_original)}</span></td>
                        <td className="px-3 py-2 text-xs font-medium">{valor(f.valor_corregido)}</td>
                        <td className="px-3 py-2"><Badge variant="outline" className={cn('font-normal', ACCION[f.accion]?.clase)}>{ACCION[f.accion]?.nombre ?? f.accion}</Badge></td>
                        <td className="px-3 py-2 text-xs text-muted-foreground">{f.motivo}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {filas.length > 300 && <p className="p-3 text-xs text-muted-foreground">Se muestran las primeras 300 filas. Filtre por regla o busque un id.</p>}
              </div>
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}

// «Sin validar → validado»: cómo cambian las cifras del modelo por la validación.
function Impacto({ i }: { i: NonNullable<Calidad['impacto']> }) {
  const filas: { k: keyof CifrasImpacto; t: string; f: (v: number) => string }[] = [
    { k: 'inmuebles', t: 'Inmuebles', f: n }, { k: 'personas', t: 'Personas', f: n },
    { k: 'altos_y_criticos', t: 'Altos y críticos', f: n }, { k: 'personas_que_bajan', t: 'Personas que bajan de nivel', f: n },
    { k: 'costo_total_cop', t: 'Costo del plan', f: cop },
  ];
  const signo = (v: number, f: (v: number) => string) => (v > 0 ? `+${f(v)}` : v < 0 ? `−${f(Math.abs(v))}` : 'igual');
  return (
    <Card size="sm" className="shadow-xs">
      <CardHeader><CardTitle>Sin validar → validado</CardTitle><CardDescription>Las mismas cifras del modelo, calculadas con los datos crudos y con los datos validados.</CardDescription></CardHeader>
      <CardContent className="overflow-x-auto">
        <table className="w-full min-w-[30rem] text-sm">
          <caption className="sr-only">Impacto de la validación en las cifras del modelo</caption>
          <thead><tr className="text-left text-xs text-muted-foreground">
            <th scope="col" className="py-1.5 font-normal">Cifra</th><th scope="col" className="py-1.5 text-right font-normal">Sin validar</th>
            <th scope="col" className="py-1.5 text-right font-normal">Validado</th><th scope="col" className="py-1.5 text-right font-normal">Diferencia</th>
          </tr></thead>
          <tbody>
            {filas.map(({ k, t, f }) => {
              const a = Number(i.sin_validar[k] ?? 0), b = Number(i.validado[k] ?? 0), d = Number(i.diferencia[k] ?? b - a);
              return (
                <tr key={k} className="border-t">
                  <th scope="row" className="py-2 text-left font-medium">{t}</th>
                  <td className="py-2 text-right tabular-nums text-muted-foreground">{f(a)}</td>
                  <td className="py-2 text-right font-medium tabular-nums">{f(b)}</td>
                  <td className={cn('py-2 text-right tabular-nums', d !== 0 && 'font-medium')}>{signo(d, f)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </CardContent>
    </Card>
  );
}

// «Contra la geografía real»: qué tanto de la muestra corresponde a un lugar real de la ciudad. Solo marca.
function Contraste({ k }: { k: ContrasteReal }) {
  const r = k.resumen;
  const pct = (a: number, b: number) => `${Math.round((100 * a) / Math.max(1, b))} %`;
  const cifras: [string, string][] = [
    ['Puntos con barrio real del POT', `${n(r.con_barrio_real)} de ${n(r.inmuebles)}`],
    ['Barrio escrito = barrio real', n(r.barrio_coincide)],
    ['Dirección que no corresponde al punto', `${n(r.direccion_no_cuadra)} (${pct(r.direccion_no_cuadra, r.direccion_evaluada)})`],
    ['Puntos en una ciénaga', n(r.en_cuerpo_de_agua)],
    ['Puntos fuera del Distrito', `${n(r.fuera_del_distrito)}${r.fuera_por_municipio?.length ? ` (${r.fuera_por_municipio.map((m) => `${m.nombre} ${n(m.inmuebles)}`).join(', ')})` : ''}`],
  ];
  return (
    <Card size="sm" className="shadow-xs">
      <CardHeader>
        <CardTitle>Contra la geografía real</CardTitle>
        <CardDescription>{k.nota}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <dl className="grid grid-cols-2 gap-3 @3xl:grid-cols-5">
          {cifras.map(([t, v]) => <div key={t}><dt className="text-xs text-muted-foreground">{t}</dt><dd className="text-lg font-semibold tabular-nums">{v}</dd></div>)}
        </dl>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[40rem] text-sm">
            <caption className="sr-only">Contraste por zona con la geografía real</caption>
            <thead><tr className="text-left text-xs text-muted-foreground">
              <th scope="col" className="py-1.5 font-normal">Zona</th><th scope="col" className="py-1.5 font-normal">Dónde cae de verdad</th>
              <th scope="col" className="py-1.5 pl-2 text-right font-normal">En ciénaga</th><th scope="col" className="py-1.5 pl-2 text-right font-normal">Fuera</th>
              <th scope="col" className="py-1.5 pl-2 text-right font-normal">Arroyo real / dato</th>
            </tr></thead>
            <tbody>
              {k.por_zona.map((z) => (
                <tr key={z.id_zona} className="border-t align-top">
                  <th scope="row" className="py-2 pr-2 text-left font-medium">{z.id_zona}</th>
                  <td className="py-2 pr-2 text-xs text-muted-foreground">{z.barrios_reales.map((b) => `${b.nombre} (${n(b.inmuebles)})`).join(', ') || '—'}</td>
                  <td className="py-2 text-right tabular-nums">{n(z.en_cuerpo_de_agua)}</td>
                  <td className="py-2 text-right tabular-nums" title={z.municipios_fuera?.map((m) => `${m.nombre}: ${m.inmuebles}`).join(', ')}>{n(z.fuera_del_distrito)}{z.municipios_fuera?.length ? <span className="block text-xs text-muted-foreground">{z.municipios_fuera.map((m) => m.nombre).join(', ')}</span> : null}</td>
                  <td className="py-2 text-right text-xs whitespace-nowrap tabular-nums">{z.arroyo_real_mediana_m != null ? `${n(z.arroyo_real_mediana_m)} m / ${n(z.distancia_cauce_dato_mediana_m ?? 0)} m` : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {k.fuentes.length > 0 && <p className="text-xs text-muted-foreground">Fuentes: {k.fuentes.join(' · ')}.</p>}
      </CardContent>
    </Card>
  );
}
