import { useMemo, useState } from 'react';
import { AlertTriangle, Baby, Accessibility, PersonStanding, X } from 'lucide-react';
import type { Datos } from '@/App';
import type { Filtros } from '@/lib/types';
import { AMENAZA, MEDIDA, NIVEL, NIVELES, n, pt } from '@/lib/dominio';
import { cn } from '@/lib/utils';
import { Selector } from './ui/selector';
import { Card, CardContent } from './ui/card';
import { EtiquetaNivel, MarcaNivel } from './ui/nivel';

const VACIO: Filtros = { localidad: '', barrio: '', zona: '', tipo: '', nivel: '' };
const PAGINA = 60;

export function VistaPrioridad({ d, sel, alInmueble }: { d: Datos; sel: string | null; alInmueble: (id: string) => void }) {
  const [f, setF] = useState<Filtros>(VACIO);
  const [limite, setLimite] = useState(PAGINA);
  const set = (k: keyof Filtros) => (v: string) => { setF((p) => ({ ...p, [k]: v, ...(k === 'localidad' ? { barrio: '', zona: '' } : {}) })); setLimite(PAGINA); };

  const xs = d.inmuebles;
  const unicos = (vals: string[]) => [...new Set(vals)].sort((a, b) => a.localeCompare(b, 'es'));
  const localidades = useMemo(() => unicos(xs.map((x) => x.localidad)), [xs]);
  const barrios = useMemo(() => unicos(xs.filter((x) => !f.localidad || x.localidad === f.localidad).map((x) => x.barrio)), [xs, f.localidad]);
  const zonas = useMemo(() => d.plan.filter((z) => !f.localidad || z.localidad === f.localidad), [d.plan, f.localidad]);

  const filtrados = useMemo(() => xs.filter((x) =>
    (!f.localidad || x.localidad === f.localidad) && (!f.barrio || x.barrio === f.barrio) && (!f.zona || x.id_zona === f.zona) &&
    (!f.tipo || x.tipo_amenaza === f.tipo) && (!f.nivel || x.nivel === f.nivel)).sort((a, b) => a.posicion - b.posicion), [xs, f]);

  const resumen = useMemo(() => ({
    personas: filtrados.reduce((a, x) => a + x.num_personas, 0),
    criticos: filtrados.filter((x) => x.nivel === 'critico').length,
    conAlertas: filtrados.filter((x) => x.alertas_calidad.length).length,
  }), [filtrados]);
  const hayFiltros = Object.values(f).some(Boolean);

  return (
    <div className="scroll-fino absolute inset-0 overflow-y-auto bg-background">
      <div className="mx-auto max-w-7xl p-4 @2xl:p-6">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Lista priorizada</h1>
          <p className="mt-1 max-w-xl text-sm text-muted-foreground">Inmuebles ordenados por puntaje de riesgo, de 0 a 100. El primero es el que más urge atender.</p>
        </div>
        <dl className="mt-5 grid grid-cols-3 gap-3">
          <Card size="sm" className="shadow-xs"><CardContent><dt className="text-xs text-muted-foreground">Inmuebles</dt><dd className="num text-2xl font-semibold">{n(filtrados.length)}</dd></CardContent></Card>
          <Card size="sm" className="shadow-xs"><CardContent><dt className="text-xs text-muted-foreground">Personas</dt><dd className="num text-2xl font-semibold">{n(resumen.personas)}</dd></CardContent></Card>
          <Card size="sm" className="shadow-xs"><CardContent><dt className="text-xs text-muted-foreground">En crítico</dt><dd className="num text-2xl font-semibold text-critico">{n(resumen.criticos)}</dd></CardContent></Card>
        </dl>

        <div className="sticky top-0 z-10 -mx-4 mt-2 grid grid-cols-2 gap-3 bg-background px-4 py-3 @2xl:-mx-6 @2xl:px-6 @3xl:grid-cols-6">
          <Selector etiqueta="Localidad" valor={f.localidad} alCambiar={set('localidad')} opciones={localidades.map((v) => ({ valor: v, texto: v.replace('Localidad ', '') }))} />
          <Selector etiqueta="Barrio" valor={f.barrio} alCambiar={set('barrio')} todas="Todos" opciones={barrios.map((v) => ({ valor: v, texto: v }))} />
          <Selector etiqueta="Zona" valor={f.zona} alCambiar={set('zona')} opciones={zonas.map((z) => ({ valor: z.id_zona, texto: `${z.id_zona}, ${z.nombre_zona.replace(/^(Inundación|Ladera|Incendio)\s*/, '')}` }))} />
          <Selector etiqueta="Tipo de amenaza" valor={f.tipo} alCambiar={set('tipo')} opciones={Object.entries(AMENAZA).map(([v, t]) => ({ valor: v, texto: t }))} />
          <Selector etiqueta="Nivel" valor={f.nivel} alCambiar={set('nivel')} todas="Todos" opciones={NIVELES.map((k) => ({ valor: k, texto: NIVEL[k].nombre }))} />
          <div className="flex items-end">
            <button onClick={() => { setF(VACIO); setLimite(PAGINA); }} disabled={!hayFiltros}
              className="inline-flex h-11 items-center gap-1.5 rounded-lg px-3 text-sm text-tinta-2 outline-none hover:bg-muted hover:text-tinta focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-0 @3xl:h-9">
              <X className="size-4" /> Quitar filtros
            </button>
          </div>
        </div>

        <Card className="mt-1 gap-0 py-0 shadow-xs">
        <div className="scroll-fino overflow-x-auto">
          <table className="w-full min-w-[920px] border-separate border-spacing-0 text-sm [&_td:first-child]:pl-4 [&_td:last-child]:pr-4 [&_th:first-child]:pl-4 [&_th:last-child]:pr-4">
            <thead>
              <tr className="text-left text-xs text-tinta-3">
                <th className="py-3 pr-3 text-right font-normal">Puesto</th>
                <th className="py-3 pr-3 font-normal">Inmueble</th>
                <th className="py-3 pr-3 font-normal">Amenaza</th>
                <th className="py-3 pr-3 font-normal">Personas</th>
                <th className="w-56 py-3 pr-3 font-normal">Puntaje</th>
                <th className="py-3 pr-3 font-normal">Nivel</th>
                <th className="py-3 pr-3 font-normal">Medida</th>
                <th className="py-3 font-normal">Después</th>
              </tr>
            </thead>
            <tbody>
              {filtrados.slice(0, limite).map((x) => (
                <tr key={x.id_inmueble} tabIndex={0} onClick={() => alInmueble(x.id_inmueble)}
                  onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), alInmueble(x.id_inmueble))}
                  className={cn('group cursor-pointer outline-none [&>td]:border-t [&>td]:py-2.5 hover:bg-muted/50 focus-visible:bg-muted focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring', sel === x.id_inmueble && 'bg-muted')}>
                  <td className="pr-3 text-right text-tinta-3 num">{x.posicion}</td>
                  <td className="pr-3">
                    <div className="flex items-center gap-1.5 font-medium">
                      {x.barrio}
                      {x.alertas_calidad.length > 0 && <AlertTriangle className="size-3.5 text-alerta" aria-label="Tiene alertas de calidad de datos" />}
                    </div>
                    <div className="text-xs text-tinta-3">{x.id_inmueble}, zona {x.id_zona}</div>
                  </td>
                  <td className="pr-3 text-tinta-2">{AMENAZA[x.tipo_amenaza]} <span className="text-tinta-3">({x.nivel_amenaza})</span></td>
                  <td className="pr-3">
                    <div className="flex items-center gap-2.5 num">
                      <span className="w-5">{x.num_personas}</span>
                      {x.menores_5 > 0 && <span className="inline-flex items-center gap-0.5 text-xs text-tinta-2" title="Menores de 5 años"><Baby className="size-3.5" />{x.menores_5}</span>}
                      {x.adultos_mayores > 0 && <span className="inline-flex items-center gap-0.5 text-xs text-tinta-2" title="Adultos mayores"><PersonStanding className="size-3.5" />{x.adultos_mayores}</span>}
                      {x.personas_discapacidad > 0 && <span className="inline-flex items-center gap-0.5 text-xs text-tinta-2" title="Personas con discapacidad"><Accessibility className="size-3.5" />{x.personas_discapacidad}</span>}
                    </div>
                  </td>
                  <td className="pr-3">
                    <div className="flex items-center gap-3">
                      <span className="titulo w-10 text-right text-base num">{pt(x.puntaje)}</span>
                      <span className="relative h-1.5 flex-1 overflow-hidden rounded-full bg-foreground/6">
                        <span className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${x.puntaje}%`, background: NIVEL[x.nivel].color }} />
                      </span>
                    </div>
                  </td>
                  <td className="pr-3"><EtiquetaNivel nivel={x.nivel} tam="sm" /></td>
                  <td className="pr-3 text-tinta-2">{MEDIDA[x.medida].nombre}</td>
                  <td>
                    <span className="inline-flex items-center gap-1.5 text-tinta-2 num"><MarcaNivel nivel={x.nivel_post} />{pt(x.puntaje_post)}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {filtrados.length === 0 && (
            <div className="py-16 text-center text-tinta-2">Ningún inmueble cumple esos filtros. <button className="min-h-11 rounded-md text-menta outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50" onClick={() => setF(VACIO)}>Quitar filtros</button></div>
          )}
          {filtrados.length > limite && (
            <div className="py-6 text-center">
              <button onClick={() => setLimite((l) => l + PAGINA)} className="min-h-11 rounded-lg border bg-background px-4 py-2 text-sm text-tinta-2 shadow-xs outline-none hover:bg-muted hover:text-tinta focus-visible:ring-3 focus-visible:ring-ring/50">
                Mostrar {Math.min(PAGINA, filtrados.length - limite)} más de {n(filtrados.length - limite)} restantes
              </button>
            </div>
          )}
        </div>
        </Card>
      </div>
    </div>
  );
}
