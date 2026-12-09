// Resultado de «Vista previa (no envía)»: con el clima real del momento, qué zonas disparan, a quién le llegaría,
// qué falta configurar y los mensajes. No se envió nada.
import { AlertTriangle, CheckCircle2, CircleSlash, Eye, ShieldCheck } from 'lucide-react';
import { cn } from '@/lib/utils';
import { n } from '@/lib/dominio';
import type { ResultadoPrueba as R } from './tipos';
import { AMENAZA_TXT, NIVEL_TXT, dec } from './api';
import { Burbuja, Contador } from './Plantillas';

function Cifra({ valor, texto }: { valor: string | number; texto: string }) {
  return (
    <div className="rounded-xl border bg-background px-3 py-2">
      <p className="text-xl font-semibold tabular-nums">{typeof valor === 'number' ? n(valor) : valor}</p>
      <p className="text-xs text-muted-foreground">{texto}</p>
    </div>
  );
}

/** Lo que impide enviar hoy («Falta configurar …»). Se muestra igual en la vista previa y en la bandeja. */
export function Problemas({ problemas }: { problemas: string[] }) {
  if (!problemas.length) return null;
  return (
    <div className="rounded-xl border border-amber-600/40 bg-amber-50/60 p-3 text-sm dark:bg-amber-950/20">
      <p className="flex items-center gap-2 font-medium text-amber-900 dark:text-amber-200"><AlertTriangle className="size-4 shrink-0" aria-hidden /> Antes de poder enviar</p>
      <ul className="mt-1 list-disc pl-6 text-amber-900/90 dark:text-amber-100/90">{problemas.map((p) => <li key={p}>{p}</li>)}</ul>
    </div>
  );
}

export function ResultadoPrueba({ r }: { r: R }) {
  const conUmbral = r.zonas.some((z) => z.umbral_mm_h != null && z.lluvia_mm_h != null);
  return (
    <div className="grid gap-5">
      <p className="flex items-start gap-2 rounded-xl border border-acento/30 bg-acento/5 p-3 text-sm">
        <Eye className="mt-0.5 size-4 shrink-0 text-acento" aria-hidden />
        <span><strong className="font-semibold">No se envió nada.</strong> {r.escenario.nota}</span>
      </p>
      <Problemas problemas={r.problemas} />

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Cifra valor={r.zonas_disparadas} texto={r.zonas_disparadas === 1 ? 'zona dispara el flujo' : 'zonas disparan el flujo'} />
        <Cifra valor={r.viviendas} texto="viviendas en esas zonas" />
        {r.hogares
          ? <><Cifra valor={r.hogares.con_consentimiento} texto="hogares aceptaron notificaciones" /><Cifra valor={r.hogares.recibirian} texto="se podrían enviar hoy" /></>
          : <Cifra valor={r.destinatarios_internos.map((d) => d.nombre).join(' y ') || '—'} texto="lo verían" />}
      </div>

      {r.requiere_aprobacion && (
        <p className="flex items-center gap-2 text-sm text-amber-800 dark:text-amber-300"><ShieldCheck className="size-4 shrink-0" aria-hidden /> Al ejecutarlo, el aviso espera en la bandeja hasta que una persona de Prevención lo apruebe.</p>
      )}

      <section aria-labelledby="pr-pasos" className="grid gap-2">
        <h4 id="pr-pasos" className="text-sm font-semibold">Paso a paso</h4>
        <ol className="grid gap-1.5">
          {r.pasos.map((p) => (
            <li key={p.tipo} className={cn('flex gap-2 text-sm', !p.activo && 'text-muted-foreground')}>
              {p.activo ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-acento" aria-hidden /> : <CircleSlash className="mt-0.5 size-4 shrink-0" aria-hidden />}
              <span><span className="font-medium">{p.nombre}:</span> {p.resultado}</span>
            </li>
          ))}
        </ol>
      </section>

      {r.hogares && (
        <section aria-labelledby="pr-hogares" className="grid gap-2">
          <h4 id="pr-hogares" className="text-sm font-semibold">Hogares</h4>
          <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
            {Object.entries(r.hogares.por_canal).map(([k, v]) => (
              <div key={k} className="flex justify-between gap-2"><dt className="text-muted-foreground">Por {r.mensajes.find((m) => m.canal === k)?.nombre ?? k}</dt><dd className="tabular-nums">{n(v ?? 0)}</dd></div>
            ))}
            <div className="flex justify-between gap-2"><dt className="text-muted-foreground">Sin consentimiento (alerta general o visita)</dt><dd className="tabular-nums">{n(r.hogares.sin_consentimiento)}</dd></div>
            <div className="flex justify-between gap-2"><dt className="text-muted-foreground">Sin teléfono verificado</dt><dd className="tabular-nums">{n(r.hogares.sin_telefono_verificado)}</dd></div>
            <div className="flex justify-between gap-2"><dt className="text-muted-foreground">Con personas vulnerables</dt><dd className="tabular-nums">{n(r.hogares.con_personas_vulnerables)}</dd></div>
            <div className="flex justify-between gap-2"><dt className="text-muted-foreground">Sin canal digital (visita o alerta general)</dt><dd className="tabular-nums">{n(r.hogares.sin_canal_digital)}</dd></div>
            {r.hogares.canal_fuera_del_flujo > 0 && <div className="flex justify-between gap-2"><dt className="text-muted-foreground">Prefieren un canal que este flujo no usa</dt><dd className="tabular-nums">{n(r.hogares.canal_fuera_del_flujo)}</dd></div>}
          </dl>
        </section>
      )}

      {conUmbral && (
        <section aria-labelledby="pr-zonas" className="grid gap-2">
          <h4 id="pr-zonas" className="text-sm font-semibold">Lluvia contra el umbral</h4>
          <ul className="grid gap-1.5">
            {r.zonas.filter((z) => z.umbral_mm_h != null).slice(0, 8).map((z) => (
              <li key={z.id_zona} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 text-sm">
                <span className="truncate">{z.nombre_zona} <span className="text-muted-foreground">({AMENAZA_TXT[z.tipo_amenaza] ?? z.tipo_amenaza})</span></span>
                <span className={cn('tabular-nums', z.dispara ? 'font-semibold text-red-700 dark:text-red-400' : 'text-muted-foreground')}>
                  {dec(z.lluvia_mm_h)} de {dec(z.umbral_mm_h)} mm/h{z.probabilidad_pct != null ? `, ${z.probabilidad_pct} %` : ''}{z.dispara ? ', dispara' : ''}
                </span>
                <div className="col-span-2 h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
                  <div className={cn('h-full rounded-full', z.dispara ? 'bg-red-600' : 'bg-acento/60')} style={{ width: `${Math.min(100, z.pct_umbral ?? 0)}%` }} />
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {r.prioridad.length > 0 && (
        <section aria-labelledby="pr-prio" className="grid gap-2">
          <h4 id="pr-prio" className="text-sm font-semibold">Primeras viviendas de la lista</h4>
          <div className="overflow-x-auto rounded-xl border">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
                <tr><th scope="col" className="px-3 py-2 font-medium">Vivienda</th><th scope="col" className="px-3 py-2 font-medium">Barrio</th><th scope="col" className="px-3 py-2 font-medium">Nivel</th><th scope="col" className="px-3 py-2 text-right font-medium">Puntaje</th><th scope="col" className="px-3 py-2 text-right font-medium">Personas vulnerables</th></tr>
              </thead>
              <tbody className="divide-y">
                {r.prioridad.map((x) => (
                  <tr key={x.id_inmueble}><td className="px-3 py-1.5 font-mono text-xs">{x.id_inmueble}</td><td className="px-3 py-1.5">{x.barrio}</td><td className="px-3 py-1.5">{NIVEL_TXT[x.nivel]}</td><td className="px-3 py-1.5 text-right tabular-nums">{dec(x.puntaje)}</td><td className="px-3 py-1.5 text-right tabular-nums">{x.personas_vulnerables}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {r.mensajes.length > 0 && (
        <section aria-labelledby="pr-msg" className="grid gap-2">
          <h4 id="pr-msg" className="text-sm font-semibold">Mensajes</h4>
          <div className="grid gap-3 md:grid-cols-2">
            {r.mensajes.map((m) => (
              <div key={m.canal} className="grid gap-1.5">
                <p className="text-xs font-medium">{m.nombre}</p>
                <Burbuja canal={m.canal} texto={m.texto} />
                <Contador n={m.caracteres} max={m.max} sms={m.canal === 'sms'} />
              </div>
            ))}
          </div>
        </section>
      )}
      <p className="text-xs text-muted-foreground">{r.nota}</p>
    </div>
  );
}
