// Apartado financiero de Prevención: cuánto cuesta el plan, cuánto se logra por etapas con un presupuesto limitado,
// cuánto cuesta proteger a cada persona, mitigar frente a reubicar, la inversión por año y lo que cuesta operar AlertMe.
import { useEffect, useState } from 'react';
import { ExternalLink, Wallet } from 'lucide-react';
import { api } from '@/lib/api';
import type { Finanzas, Rol } from '@/lib/types';
import { n } from '@/lib/dominio';
import { cn } from '@/lib/utils';

const mill = (x: number | null | undefined) => (x == null ? '—' : `${Math.round(x / 1e6).toLocaleString('es-CO')} M`);
const pesos = (x: number) => `$${Math.round(x).toLocaleString('es-CO')}`;
const NOMBRE_MEDIDA = { mitigar: 'Mitigar en el sitio', reubicar: 'Reubicar', vigilar: 'Vigilar', comunicar: 'Comunicar y preparar' } as const;

function Cifra({ valor, texto, tono }: { valor: string; texto: React.ReactNode; tono?: 'menta' | 'critico' }) {
  return (
    <div className="rounded-xl border bg-card p-4 shadow-xs">
      <div className={cn('titulo num text-3xl font-semibold', tono === 'menta' && 'text-menta', tono === 'critico' && 'text-critico')}>{valor}</div>
      <div className="mt-1 text-xs leading-snug text-tinta-2">{texto}</div>
    </div>
  );
}

export function VistaFinanzas({ rol }: { rol: Rol }) {
  const [f, setF] = useState<Finanzas | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let vivo = true;
    api.finanzas(rol).then((r) => { if (vivo) setF(r); }).catch((e: Error) => { if (vivo) setError(e.message); });
    return () => { vivo = false; };
  }, [rol]);
  if (error) return <div className="p-6 text-sm text-tinta-2">{error}</div>;
  if (!f) return <div className="p-6 text-sm text-muted-foreground">Cargando finanzas…</div>;
  const maxMedida = Math.max(...f.medidas.map((m) => m.costo_cop), 1);
  const maxPersona = Math.max(...f.zonas.map((z) => z.costo_por_persona_cop ?? 0), 1);

  return (
    <div className="scroll-fino absolute inset-0 overflow-y-auto bg-background">
      <div className="mx-auto max-w-6xl p-4 @2xl:p-6">
        <h1 className="flex items-center gap-2 text-xl font-semibold tracking-tight"><Wallet className="size-5 text-menta" /> Finanzas del plan</h1>
        <p className="mt-1 max-w-3xl text-sm text-muted-foreground">La Alcaldía no tiene plata de sobra: por eso el plan es de prevención y se puede hacer por etapas, primero lo que más baja el riesgo por cada peso.</p>

        <div className="mt-5 grid grid-cols-2 gap-3 @3xl:grid-cols-4">
          <Cifra valor={mill(f.costo_plan_cop)} texto={<>cuesta el plan completo; baja los críticos de <span className="num">{f.criticos.antes}</span> a <span className="num">{f.criticos.despues}</span></>} />
          <Cifra valor={mill(f.costo_por_persona_cop)} texto={<>por persona que baja de riesgo (<span className="num">{n(f.personas_que_bajan)}</span> personas)</>} />
          <Cifra tono="menta" valor={mill(f.ahorro_frente_a_reubicar_cop)} texto={<>menos que reubicar a todos los hogares en riesgo alto o crítico ({mill(f.reubicar_todos_cop)})</>} />
          <Cifra tono="menta" valor={f.afectados_evitados == null ? '—' : `−${n(f.afectados_evitados)}`} texto={<>personas afectadas que se evitan en {f.por_anio.length} años</>} />
        </div>

        <div className="mt-5 grid gap-5 @5xl:grid-cols-2">
          <section className="rounded-xl border bg-card p-5 shadow-xs">
            <h2 className="text-base font-semibold tracking-tight">Por etapas: qué se logra con menos plata</h2>
            <p className="mt-0.5 text-xs text-tinta-3">Monto necesario para cada parte de la meta, financiando primero lo más eficiente.</p>
            <ul className="mt-4 space-y-3">
              {f.etapas.map((e) => (
                <li key={e.meta_pct} className="grid grid-cols-[4.5rem_1fr_auto] items-center gap-3 text-sm">
                  <span className="num font-medium">{e.meta_pct} %</span>
                  <div className="h-2.5 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-menta" style={{ width: `${(e.monto_cop / f.costo_plan_cop) * 100}%` }} /></div>
                  <span className="num text-right">{mill(e.monto_cop)}</span>
                  <span className="col-span-3 -mt-2 text-xs text-tinta-3"><span className="num">{e.criticos_que_bajan}</span> críticos menos y <span className="num">{e.vulnerables_que_salen_de_critico}</span> personas vulnerables fuera de crítico</span>
                </li>
              ))}
            </ul>
          </section>

          <section className="rounded-xl border bg-card p-5 shadow-xs">
            <h2 className="text-base font-semibold tracking-tight">Inversión por año</h2>
            <p className="mt-0.5 text-xs text-tinta-3">El plan repartido en {f.por_anio.length} años con el mismo monto cada año.</p>
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr className="border-b text-left text-xs text-tinta-3"><th className="py-2 font-normal">Año</th><th className="font-normal">Inversión</th><th className="font-normal">Acumulado</th><th className="font-normal">Críticos</th><th className="font-normal">Afectados evitados</th></tr></thead>
                <tbody>
                  {f.por_anio.map((a) => (
                    <tr key={a.anio} className="border-b last:border-0">
                      <td className="py-2 num font-medium">{a.anio}</td>
                      <td className="num">{mill(a.inversion_cop)}</td>
                      <td className="num">{mill(a.acumulado_cop)} <span className="text-tinta-3">({a.avance_pct} %)</span></td>
                      <td className="num">{a.criticos}</td>
                      <td className="num text-menta">{n(a.afectados_evitados)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="rounded-xl border bg-card p-5 shadow-xs">
            <h2 className="text-base font-semibold tracking-tight">En qué se gasta: por medida</h2>
            <p className="mt-0.5 text-xs text-tinta-3">Reubicar se deja solo para donde el riesgo no se puede bajar en el sitio: cuesta varias veces más por persona.</p>
            <ul className="mt-4 space-y-3">
              {f.medidas.map((m) => (
                <li key={m.medida} className="text-sm">
                  <div className="flex items-baseline justify-between gap-3"><span>{NOMBRE_MEDIDA[m.medida]}</span><span className="num">{mill(m.costo_cop)}</span></div>
                  <div className="mt-1 h-2 overflow-hidden rounded-full bg-muted"><div className={cn('h-full rounded-full', m.medida === 'reubicar' ? 'bg-critico' : 'bg-menta')} style={{ width: `${(m.costo_cop / maxMedida) * 100}%` }} /></div>
                  <div className="mt-0.5 text-xs text-tinta-3"><span className="num">{m.inmuebles}</span> inmuebles, <span className="num">{n(m.personas)}</span> personas · {m.costo_por_persona_cop ? <><span className="num">{pesos(m.costo_por_persona_cop)}</span> por persona</> : 'sin costo'}</div>
                </li>
              ))}
              {f.obras_colectivas_cop > 0 && <li className="text-xs text-tinta-3">Además, <span className="num">{mill(f.obras_colectivas_cop)}</span> en obras colectivas por zona (limpieza de cauces, muros, franjas cortafuego).</li>}
            </ul>
          </section>

          <section className="rounded-xl border bg-card p-5 shadow-xs">
            <h2 className="text-base font-semibold tracking-tight">Costo por persona protegida, por zona</h2>
            <p className="mt-0.5 text-xs text-tinta-3">En el orden del plan. La barra es el costo por persona que baja de riesgo.</p>
            <ul className="mt-4 space-y-2">
              {f.zonas.map((z) => (
                <li key={z.id_zona} className="grid grid-cols-[1.5rem_1fr_5.5rem] items-center gap-2 text-sm" title={`${z.nombre_zona}: ${mill(z.costo_cop)} en total, ${z.personas_protegidas} personas protegidas`}>
                  <span className="num text-xs text-tinta-3">{z.orden}</span>
                  <div className="min-w-0">
                    <div className="truncate text-xs">{z.nombre_zona}</div>
                    <div className="mt-0.5 h-1.5 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-tinta-2/60" style={{ width: `${((z.costo_por_persona_cop ?? 0) / maxPersona) * 100}%` }} /></div>
                  </div>
                  <span className="num text-right text-xs">{mill(z.costo_por_persona_cop)}</span>
                </li>
              ))}
            </ul>
          </section>
        </div>

        <section className="mt-5 grid gap-3 rounded-xl border bg-card p-5 shadow-xs @3xl:grid-cols-[1fr_1fr]">
          <div>
            <h2 className="text-base font-semibold tracking-tight">Lo que cuesta operar AlertMe</h2>
            <ul className="mt-3 space-y-1.5 text-sm">
              <li className="flex justify-between gap-3"><span className="text-tinta-2">Licencias</span><span className="num font-medium">{pesos(f.sistema.licencias_cop)}</span></li>
              <li className="flex justify-between gap-3"><span className="text-tinta-2">Cada consulta de IA</span><span className="num font-medium">{pesos(f.sistema.ia_por_consulta_cop)}</span></li>
              <li className="flex justify-between gap-3"><span className="text-tinta-2">Equipo (PC de 16 GB, una vez)</span><span className="num font-medium">{pesos(f.sistema.pc_referencia_cop)}</span></li>
              <li className="flex justify-between gap-3"><span className="text-tinta-2">Cada SMS de alerta</span><span className="num font-medium">{pesos(f.sistema.sms_cop)}</span></li>
            </ul>
            <p className="mt-2 text-xs text-tinta-3">{f.sistema.nota}</p>
          </div>
          <div className="rounded-lg bg-muted/50 p-4">
            <h2 className="text-sm font-medium">Por qué prevenir sale más barato</h2>
            <p className="mt-1 text-sm text-tinta-2">Referencia internacional: cada peso en mitigación ahorra unos <span className="num font-semibold text-tinta">{f.referencia_ahorro.por_peso}</span> en daños y atención de emergencias.</p>
            <a href={f.referencia_ahorro.url} target="_blank" rel="noreferrer" className="mt-1 inline-flex items-center gap-1 text-xs text-tinta-3 underline underline-offset-2 hover:text-tinta">{f.referencia_ahorro.fuente}<ExternalLink className="size-3" /></a>
            <p className="mt-2 text-xs text-tinta-3">Es una referencia de EE. UU., no un cálculo de esta muestra.</p>
          </div>
        </section>
        <p className="mt-4 text-xs text-tinta-3">{f.nota}</p>
      </div>
    </div>
  );
}
