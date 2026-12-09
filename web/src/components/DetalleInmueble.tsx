import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, ArrowRight, Sparkles, FileHeart, Square } from 'lucide-react';
import { api } from '@/lib/api';
import type { InmuebleDetalle, Modelo, Rol } from '@/lib/types';
import { AMENAZA, MEDIDA, NIVEL, n, pt } from '@/lib/dominio';
import { useIA } from '@/lib/useIA';
import { cn } from '@/lib/utils';
import { PanelLateral } from './ui/panel-lateral';
import { EtiquetaNivel } from './ui/nivel';
import { Boton } from './ui/boton';
import { Medidor } from './Medidor';
import { RespuestaIA } from './RespuestaIA';
import { FichaFamilia } from './FichaFamilia';

const COMPONENTES = [
  ['amenaza', 'Amenaza', 'Qué tan expuesto está el sitio'],
  ['vuln_fisica', 'Vulnerabilidad física', 'Material, estado y obras de la vivienda'],
  ['vuln_social', 'Vulnerabilidad social', 'Niños, mayores, discapacidad, ingresos'],
  ['exposicion', 'Exposición', 'Cuántas personas viven allí'],
] as const;

export function DetalleInmueble({ rol, id, modelo, alCerrar }: { rol: Rol; id: string | null; modelo: Modelo | null; alCerrar: () => void }) {
  const [x, setX] = useState<InmuebleDetalle | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ficha, setFicha] = useState(false);
  const ia = useIA('explicar', 'funcionario');
  const zonaIA = useRef<HTMLDivElement>(null);
  const { reiniciar } = ia;

  useEffect(() => {
    if (!id) return;
    let vivo = true;
    setError(null); reiniciar();
    api.inmueble(rol, id).then((r) => vivo && setX(r)).catch((e: Error) => vivo && setError(e.message));
    return () => { vivo = false; };
  }, [id, rol, reiniciar]);

  const abierto = !!id;
  const listo = x && x.id_inmueble === id;
  const maxAporte = listo ? Math.max(...x.contribuciones.map((c) => Math.abs(c.aporte)), 1) : 1;

  return (
    <>
      <PanelLateral
        abierto={abierto}
        alCerrar={() => { ia.detener(); alCerrar(); }}
        titulo={<h2 className="titulo truncate text-2xl font-semibold">{listo ? x.barrio : 'Cargando…'}</h2>}
        descripcion={listo && <p className="mt-0.5 text-[0.8125rem] text-tinta-3">{x.id_inmueble}, zona {x.id_zona}, {x.localidad}. Puesto {n(x.posicion)} en la lista.</p>}
      >
        {error && <p className="p-6 text-alerta">{error}</p>}
        {listo && (
          <div className="pb-28">
            {/* Puntaje */}
            <section className="grid grid-cols-[auto_1fr] items-center gap-6 px-6 pt-6 pb-2">
              <Medidor puntaje={x.puntaje} nivel={x.nivel} rangos={modelo?.rangos} />
              <div className="min-w-0">
                <EtiquetaNivel nivel={x.nivel} />
                <p className="mt-2 text-sm text-tinta-2">{AMENAZA[x.tipo_amenaza]}, amenaza {x.nivel_amenaza}.</p>
                <dl className="mt-4 space-y-2.5">
                  {COMPONENTES.map(([k, nombre, ayuda]) => (
                    <div key={k} title={ayuda}>
                      <div className="flex justify-between text-xs"><dt className="text-tinta-2">{nombre}</dt><dd className="num text-tinta">{x.componentes[k].toFixed(2).replace('.', ',')}</dd></div>
                      <div className="mt-1 h-1 overflow-hidden rounded-full bg-foreground/6"><div className="h-full rounded-full bg-tinta-2/70" style={{ width: `${x.componentes[k] * 100}%` }} /></div>
                    </div>
                  ))}
                </dl>
              </div>
            </section>
            <p className="px-6 text-[0.6875rem] text-tinta-3">Riesgo = Amenaza × ({modelo?.pesos.w1_vuln_fisica != null ? pt(modelo.pesos.w1_vuln_fisica) : 'w₁'} · Vuln. física + {modelo?.pesos.w2_vuln_social != null ? pt(modelo.pesos.w2_vuln_social) : 'w₂'} · Vuln. social) × Exposición{modelo?.version ? `. Modelo ${modelo.version}.` : ''}</p>

            <div ref={zonaIA} className="scroll-mt-4 px-6"><RespuestaIA ia={ia} className="mt-5" /></div>

            {/* Contribuciones */}
            <section className="mt-7 px-6">
              <h3 className="text-[0.9375rem] font-semibold">Qué sube el puntaje</h3>
              <p className="mt-0.5 text-xs text-tinta-3">Puntos que aporta cada variable, de mayor a menor.</p>
              <ul className="mt-4 space-y-3">
                {x.contribuciones.map((c) => (
                  <li key={c.variable} className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-3">
                    <div className="min-w-0 text-[0.8125rem]"><span className="text-tinta">{c.etiqueta}</span> <span className="text-tinta-3">{String(c.valor)}</span></div>
                    <span className={cn('num text-[0.8125rem] font-medium', c.aporte >= 0 ? 'text-tinta' : 'text-bajo')}>{c.aporte >= 0 ? '+' : '−'}{Math.abs(c.aporte).toLocaleString('es-CO', { maximumFractionDigits: 1 })}</span>
                    <div className="col-span-2 mt-1 h-2 overflow-hidden rounded-sm bg-foreground/[.04]">
                      <div className="h-full rounded-sm" style={{ width: `${(Math.abs(c.aporte) / maxAporte) * 100}%`, background: c.aporte >= 0 ? NIVEL[x.nivel].color : NIVEL.bajo.color, opacity: 0.85 }} />
                    </div>
                  </li>
                ))}
              </ul>
            </section>

            {/* Medida y antes/después */}
            <section className="mt-7 px-6">
              <h3 className="text-[0.9375rem] font-semibold">Medida recomendada</h3>
              <div className="mt-3 rounded-xl border border-menta/20 bg-menta/[.05] p-4">
                <div className="titulo text-xl font-semibold text-menta">{MEDIDA[x.medida].nombre}</div>
                <p className="mt-1 text-sm text-tinta-2">{MEDIDA[x.medida].descripcion}</p>
                <div className="mt-4 grid grid-cols-[1fr_auto_1fr] items-center gap-3">
                  <div>
                    <div className="text-xs text-tinta-3">Hoy</div>
                    <div className="titulo num text-3xl" style={{ color: NIVEL[x.nivel].tinta }}>{pt(x.puntaje)}</div>
                    <EtiquetaNivel nivel={x.nivel} tam="sm" />
                  </div>
                  <ArrowRight className="size-5 text-tinta-3" />
                  <div>
                    <div className="text-xs text-tinta-3">Después de {MEDIDA[x.medida].nombre.toLowerCase()}</div>
                    <div className="titulo num text-3xl" style={{ color: NIVEL[x.nivel_post].tinta }}>{pt(x.puntaje_post)}</div>
                    <EtiquetaNivel nivel={x.nivel_post} tam="sm" />
                  </div>
                </div>
                <div className="relative mt-4 h-2 rounded-full bg-foreground/6" aria-hidden>
                  <div className="absolute inset-y-0 left-0 rounded-full opacity-35" style={{ width: `${x.puntaje}%`, background: NIVEL[x.nivel].color }} />
                  <div className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${x.puntaje_post}%`, background: NIVEL[x.nivel_post].color }} />
                </div>
                <p className="mt-2 text-xs text-tinta-2 num">Baja {pt(x.puntaje - x.puntaje_post)} puntos.</p>
              </div>
            </section>

            {/* Calidad de datos */}
            {(x.alertas_calidad.length > 0 || !x.material_predominante || !x.estado_estructural) && (
              <section className="mt-7 px-6">
                <h3 className="text-[0.9375rem] font-semibold">Calidad de los datos</h3>
                <ul className="mt-3 space-y-2">
                  {[...x.alertas_calidad, ...(!x.material_predominante ? ['Falta el material predominante'] : []), ...(!x.estado_estructural ? ['Falta el estado estructural'] : [])]
                    .filter((v, i, a) => a.indexOf(v) === i)
                    .map((a) => (
                      <li key={a} className="flex gap-2.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
                        <AlertTriangle className="mt-0.5 size-4 shrink-0 text-alerta" />{a}
                      </li>
                    ))}
                </ul>
              </section>
            )}

            {/* Vivienda y hogar */}
            <section className="mt-7 px-6">
              <h3 className="text-[0.9375rem] font-semibold">Vivienda y hogar</h3>
              <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-3 text-sm sm:grid-cols-3">
                {([
                  ['Personas', n(x.num_personas)], ['Menores de 5', n(x.menores_5)], ['Adultos mayores', n(x.adultos_mayores)],
                  ['Con discapacidad', n(x.personas_discapacidad)], ['Material', x.material_predominante ?? 'Sin dato'], ['Estado', x.estado_estructural ?? 'Sin dato'],
                  ['Construcción', String(x.anio_construccion_aprox || '—')], ['Última visita', x.fecha_ultima_visita ?? 'Sin visita'], ['Ocupación', x.tipo_ocupacion],
                ] as const).map(([k, v]) => (
                  <div key={k}><dt className="text-xs text-tinta-3">{k}</dt><dd className={cn('mt-0.5', (v === 'Sin dato' || v === 'Sin visita') && 'text-alerta')}>{v}</dd></div>
                ))}
              </dl>
              {x.hogares && x.hogares.length > 0 && (
                <p className="mt-4 text-xs text-tinta-3">
                  {x.hogares.length} {x.hogares.length === 1 ? 'hogar' : 'hogares'}; {x.hogares.filter((h) => String(h.acepta_notificaciones).toLowerCase() === 'true').length} aceptan notificaciones. El teléfono no se muestra.
                </p>
              )}
            </section>
          </div>
        )}

        {listo && (
          <div className="absolute inset-x-0 bottom-0 flex gap-2 bg-background/95 px-6 py-4 backdrop-blur">
            {ia.estado === 'pensando' || ia.estado === 'escribiendo' ? (
              <Boton variante="secundario" className="flex-1" onClick={ia.detener}><Square className="size-3.5" /> Detener</Boton>
            ) : (
              <Boton variante="primario" className="flex-1" onClick={() => {
                ia.iniciar({ id_inmueble: x.id_inmueble });
                setTimeout(() => {
                  const behavior = matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
                  zonaIA.current?.scrollIntoView({ behavior, block: 'start' });
                }, 50);
              }}>
                <Sparkles className="size-4" /> {ia.estado === 'listo' ? 'Explicar de nuevo' : 'Explicar con IA local'}
              </Boton>
            )}
            <Boton variante="secundario" className="flex-1" onClick={() => setFicha(true)}><FileHeart className="size-4" /> Ficha para la familia</Boton>
          </div>
        )}
      </PanelLateral>
      {ficha && listo && <FichaFamilia x={x} alCerrar={() => setFicha(false)} />}
    </>
  );
}
