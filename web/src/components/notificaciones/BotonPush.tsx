import { useEffect, useState } from 'react';
import { Bell, BellOff } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { activarPush, desactivarPush, probarPush, pushDisponible, suscritoPush } from '@/lib/push';

/** Activa las notificaciones push en este dispositivo. Equipo: alertas nuevas y avisos por aprobar. Ciudadanía: alertas de su barrio. */
export function BotonPush({ ambito, barrio, className }: { ambito: 'funcionario' | 'ciudadano'; barrio?: string; className?: string }) {
  const [activo, setActivo] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [nota, setNota] = useState('');
  useEffect(() => { suscritoPush().then(setActivo, () => {}); }, []);
  if (!pushDisponible()) return null;

  const alternar = async () => {
    setOcupado(true); setNota('');
    try {
      if (activo) { await desactivarPush(); setActivo(false); setNota('Notificaciones apagadas en este dispositivo.'); }
      else {
        const r = await activarPush(ambito, barrio);
        setActivo(true);
        setNota(ambito === 'funcionario'
          ? 'Listo: te avisamos aquí cuando haya una alerta nueva o un aviso por aprobar.'
          : r.modo === 'prueba' ? `Quedó registrado para ${r.barrio}. AlertMe está en modo prueba: las alertas a la ciudadanía empiezan cuando la Oficina pase a modo real.` : `Listo: te avisamos aquí si hay alerta en ${r.barrio}.`);
      }
    } catch (e) { setNota((e as Error).message); }
    finally { setOcupado(false); }
  };
  const probar = async () => {
    setOcupado(true);
    try { const r = await probarPush(); setNota(r.enviados ? `Prueba enviada a ${r.enviados} dispositivo(s) del equipo.` : 'No hay dispositivos del equipo suscritos.'); }
    catch (e) { setNota((e as Error).message); }
    finally { setOcupado(false); }
  };

  return (
    <div className={className}>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" size="sm" disabled={ocupado || (ambito === 'ciudadano' && !barrio && !activo)} onClick={alternar}>
          {activo ? <BellOff className="size-4" aria-hidden /> : <Bell className="size-4" aria-hidden />}
          {activo ? 'Apagar notificaciones' : ambito === 'funcionario' ? 'Activar notificaciones push' : 'Recibir alertas en este dispositivo'}
        </Button>
        {activo && ambito === 'funcionario' && <Button type="button" variant="ghost" size="sm" disabled={ocupado} onClick={probar}>Enviar prueba</Button>}
      </div>
      {nota && <p role="status" className="mt-1.5 text-xs text-muted-foreground">{nota}</p>}
    </div>
  );
}
