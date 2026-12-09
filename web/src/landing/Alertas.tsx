import { useEffect, useId, useState } from 'react';
import { motion } from 'motion/react';
import { CheckCircle2, MessageCircle, MessageSquareText, PhoneCall } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { publico, type BarrioLista, type Inscripcion } from '@/lib/publico';

const CANALES = [
  { id: 'whatsapp', nombre: 'WhatsApp', icono: MessageCircle },
  { id: 'sms', nombre: 'SMS', icono: MessageSquareText },
  { id: 'llamada', nombre: 'Llamada', icono: PhoneCall },
] as const;

/** Inscripción a alertas (SIMULADA): consentimiento explícito, sin guardar el número. */
export function Alertas({ barrios, barrioInicial }: { barrios: BarrioLista[]; barrioInicial: string | null }) {
  const id = useId();
  const [barrio, setBarrio] = useState(barrioInicial ?? '');
  const [canal, setCanal] = useState<string>('whatsapp');
  const [tel, setTel] = useState('');
  const [acepto, setAcepto] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<Inscripcion | null>(null);
  const [enviando, setEnviando] = useState(false);
  useEffect(() => { if (barrioInicial) { setBarrio(barrioInicial); setOk(null); } }, [barrioInicial]);

  const enviar = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!barrio) return setError('Elija su barrio.');
    if (!/^3\d{9}$/.test(tel.replace(/\D/g, ''))) return setError('Escriba un celular de 10 dígitos que empiece por 3.');
    if (!acepto) return setError('Para recibir alertas debe aceptar el tratamiento de sus datos.');
    setEnviando(true);
    try { setOk(await publico.inscribir({ barrio, canal, telefono: tel, consentimiento: acepto })); setTel(''); }
    catch (err) { setError((err as Error).message); }
    finally { setEnviando(false); }
  };

  if (ok) {
    return (
      <motion.div initial={{ opacity: 0, scale: 0.98 }} animate={{ opacity: 1, scale: 1 }} role="status"
        className="rounded-2xl border bg-card p-6 shadow-sm">
        <CheckCircle2 className="size-8 text-acento" aria-hidden />
        <p className="titulo mt-3 text-xl font-semibold">Listo (simulación)</p>
        <p className="mt-2 text-sm text-pretty text-muted-foreground">{ok.mensaje}</p>
        <p className="mt-3 text-sm">Barrio: <b>{ok.barrio}</b> · Canal: <b>{CANALES.find((c) => c.id === ok.canal)?.nombre}</b> · Número: <b className="tabular-nums">{ok.contacto}</b></p>
        <Button variant="outline" className="mt-5" onClick={() => setOk(null)}>Inscribir otro número</Button>
      </motion.div>
    );
  }

  return (
    <form onSubmit={enviar} noValidate className="rounded-2xl border bg-card p-5 shadow-sm sm:p-6" aria-describedby={`${id}-sim`}>
      <p id={`${id}-sim`} className="mb-5 inline-flex items-center gap-2 rounded-full bg-amber-50 px-3 py-1 text-xs font-medium text-amber-900 ring-1 ring-amber-200 dark:bg-amber-950/50 dark:text-amber-200 dark:ring-amber-800">
        Demo: no se guarda el número ni se envía ningún mensaje
      </p>
      <div className="grid gap-4">
        <div className="grid gap-1.5">
          <label htmlFor={`${id}-b`} className="text-sm font-medium">Barrio</label>
          <select id={`${id}-b`} value={barrio} onChange={(e) => setBarrio(e.target.value)}
            className="h-11 w-full min-w-0 rounded-xl border border-input bg-background px-3 text-base outline-none focus-visible:ring-3 focus-visible:ring-ring/40">
            <option value="">Elija su barrio</option>
            {barrios.map((b) => <option key={b.nombre} value={b.nombre}>{b.nombre} · {b.localidad}</option>)}
          </select>
        </div>
        <fieldset className="grid gap-1.5">
          <legend className="mb-1.5 text-sm font-medium">¿Por dónde quiere el aviso?</legend>
          <div className="grid grid-cols-3 gap-2">
            {CANALES.map(({ id: c, nombre, icono: Icono }) => (
              <label key={c} className={cn('flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-xl border px-2 text-sm font-medium transition-colors has-[:focus-visible]:ring-3 has-[:focus-visible]:ring-ring/40',
                canal === c ? 'border-acento bg-acento/5 text-acento' : 'hover:bg-muted')}>
                <input type="radio" name={`${id}-canal`} value={c} checked={canal === c} onChange={() => setCanal(c)} className="sr-only" />
                <Icono className="size-4" aria-hidden />{nombre}
              </label>
            ))}
          </div>
        </fieldset>
        <div className="grid gap-1.5">
          <label htmlFor={`${id}-t`} className="text-sm font-medium">Celular</label>
          <input id={`${id}-t`} type="tel" inputMode="numeric" autoComplete="tel-national" value={tel} onChange={(e) => setTel(e.target.value)}
            placeholder="300 000 0000" aria-invalid={!!error && /celular/i.test(error)}
            className="h-11 rounded-xl border border-input bg-background px-3 text-base tabular-nums outline-none focus-visible:ring-3 focus-visible:ring-ring/40" />
        </div>
        <label className="flex cursor-pointer gap-3 rounded-xl border bg-muted/40 p-3 text-sm">
          <input type="checkbox" checked={acepto} onChange={(e) => setAcepto(e.target.checked)} className="mt-0.5 size-4 shrink-0 accent-[var(--acento)]" />
          <span className="text-pretty">
            Autorizo a la Oficina de Gestión del Riesgo a usar mi número <b>solo</b> para enviarme alertas de riesgo de mi barrio, por el canal que elegí y a través de su proveedor de mensajería (ZommIA), según la Ley 1581 de 2012. Puedo darme de baja cuando quiera.
          </span>
        </label>
        {error && <p role="alert" className="text-sm font-medium text-red-800 dark:text-red-300">{error}</p>}
        <Button type="submit" size="lg" disabled={enviando} className="h-12 rounded-xl bg-acento text-base text-acento-foreground hover:bg-acento/90">
          {enviando ? 'Inscribiendo…' : 'Quiero recibir alertas'}
        </Button>
      </div>
    </form>
  );
}
