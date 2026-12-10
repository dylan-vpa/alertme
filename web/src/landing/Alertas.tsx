import { useEffect, useId, useState } from 'react';
import { motion } from 'motion/react';
import { CheckCircle2, MapPin, MessageCircle, MessageSquareText, PhoneCall } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { BotonPush } from '@/components/notificaciones/BotonPush';
import { publico, type BarrioLista, type Inscripcion } from '@/lib/publico';

const CANALES = [
  { id: 'whatsapp', nombre: 'WhatsApp', icono: MessageCircle },
  { id: 'sms', nombre: 'SMS', icono: MessageSquareText },
  { id: 'llamada', nombre: 'Llamada', icono: PhoneCall },
] as const;

/** Inscripción a alertas: consentimiento explícito; el número se guarda solo en el servidor de la Oficina. */
/** Con `punto` (la dirección que la persona buscó) la inscripción queda ligada a esa cuadra y a su zona de amenaza. */
export function Alertas({ barrios, barrioInicial, punto, alQuitarPunto }: {
  barrios: BarrioLista[]; barrioInicial: string | null;
  punto?: { lon: number; lat: number; etiqueta: string } | null; alQuitarPunto?: () => void;
}) {
  const id = useId();
  const [barrio, setBarrio] = useState(barrioInicial ?? '');
  const [canal, setCanal] = useState<string>('whatsapp');
  const [tel, setTel] = useState('');
  const [acepto, setAcepto] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<Inscripcion | null>(null);
  const [enviando, setEnviando] = useState(false);
  useEffect(() => { if (barrioInicial) { setBarrio(barrioInicial); setOk(null); } }, [barrioInicial]);
  useEffect(() => { if (punto) setOk(null); }, [punto]);

  const enviar = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!punto && !barrio) return setError('Elija su barrio o busque su dirección arriba.');
    if (!/^3\d{9}$/.test(tel.replace(/\D/g, ''))) return setError('Escriba un celular de 10 dígitos que empiece por 3.');
    if (!acepto) return setError('Para recibir alertas debe aceptar el tratamiento de sus datos.');
    setEnviando(true);
    try { setOk(await publico.inscribir({ ...(punto ? { punto } : { barrio }), canal, telefono: tel, consentimiento: acepto })); setTel(''); }
    catch (err) { setError((err as Error).message); }
    finally { setEnviando(false); }
  };

  if (ok) {
    return (
      <motion.div initial={{ opacity: 0, scale: 0.98 }} animate={{ opacity: 1, scale: 1 }} role="status"
        className="rounded-2xl border bg-card p-6 shadow-sm">
        <CheckCircle2 className="size-8 text-acento" aria-hidden />
        <p className="titulo mt-3 text-xl font-semibold">Listo</p>
        <p className="mt-2 text-sm text-pretty text-muted-foreground">{ok.mensaje}</p>
        <p className="mt-3 text-sm">{ok.referencia ? <>Dirección: <b>{ok.referencia}</b></> : <>Barrio: <b>{ok.barrio}</b></>} · Canal: <b>{CANALES.find((c) => c.id === ok.canal)?.nombre}</b> · Número: <b className="tabular-nums">{ok.contacto}</b></p>
        <Button variant="outline" className="mt-5" onClick={() => setOk(null)}>Inscribir otro número</Button>
      </motion.div>
    );
  }

  return (
    <form onSubmit={enviar} noValidate className="rounded-2xl border bg-card p-5 shadow-sm sm:p-6" aria-describedby={`${id}-sim`}>
      <p id={`${id}-sim`} className="mb-5 text-xs text-muted-foreground">
        Su número se guarda solo en el equipo de la Oficina de Gestión del Riesgo y se usa únicamente para los avisos que apruebe una persona.
      </p>
      <div className="grid gap-4">
        {punto ? (
          <div className="grid gap-1.5">
            <p className="text-sm font-medium">Dirección</p>
            <div className="flex min-h-11 items-center gap-2 rounded-xl border border-acento/40 bg-acento/5 px-3 py-2">
              <MapPin className="size-4 shrink-0 text-acento" aria-hidden />
              <span className="min-w-0 flex-1 truncate font-medium">{punto.etiqueta}</span>
              <button type="button" onClick={alQuitarPunto} className="shrink-0 rounded-full px-2 py-1 text-sm underline underline-offset-4 hover:bg-background">Usar mi barrio</button>
            </div>
            <p className="text-xs text-muted-foreground">Guardamos solo la cuadra y la zona de amenaza, no la puerta de su casa.</p>
          </div>
        ) : (
          <div className="grid gap-1.5">
            <label htmlFor={`${id}-b`} className="text-sm font-medium">Barrio</label>
            <select id={`${id}-b`} value={barrio} onChange={(e) => setBarrio(e.target.value)}
              className="h-11 w-full min-w-0 rounded-xl border border-input bg-background px-3 text-base outline-none focus-visible:ring-3 focus-visible:ring-ring/40">
              <option value="">Elija su barrio</option>
              {barrios.map((b) => <option key={b.nombre} value={b.nombre}>{b.nombre} · {b.localidad}</option>)}
            </select>
            <p className="text-xs text-muted-foreground">¿Su barrio no aparece? Busque su dirección arriba y vuelva aquí: la alerta queda ligada a ese punto.</p>
          </div>
        )}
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
            Autorizo a la Oficina de Gestión del Riesgo a usar mi número <b>solo</b> para enviarme alertas de riesgo de mi barrio o de la zona de la dirección que busqué, por el canal que elegí y a través de su proveedor de mensajería (ZommIA), según la Ley 1581 de 2012. Puedo darme de baja cuando quiera.
          </span>
        </label>
        {error && <p role="alert" className="text-sm font-medium text-red-800 dark:text-red-300">{error}</p>}
        <Button type="submit" size="lg" disabled={enviando} className="h-12 rounded-xl bg-acento text-base text-acento-foreground hover:bg-acento/90">
          {enviando ? 'Inscribiendo…' : 'Quiero recibir alertas'}
        </Button>
        <div className="grid gap-1 border-t pt-3">
          <p className="text-sm font-medium">¿Sin dar su número?</p>
          <p className="text-xs text-muted-foreground">Reciba la alerta de su barrio como notificación en este celular o computador. No guardamos datos personales.</p>
          <BotonPush ambito="ciudadano" barrio={barrio || undefined} />
        </div>
      </div>
    </form>
  );
}
