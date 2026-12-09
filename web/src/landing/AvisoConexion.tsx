import { useEffect, useState } from 'react';
import { WifiOff } from 'lucide-react';
import { EVENTO_SIN_CONEXION } from '../lib/publico';

const hora = (t: number) => new Intl.DateTimeFormat('es-CO', { dateStyle: 'medium', timeStyle: 'short' }).format(t);

/** Aviso «Sin conexión»: aparece si el navegador pierde la red o si una consulta se respondió con la copia guardada. */
export function AvisoConexion() {
  const [enLinea, setEnLinea] = useState(() => navigator.onLine);
  const [copia, setCopia] = useState<number | null>(null);

  useEffect(() => {
    const on = () => { setEnLinea(true); setCopia(null); };
    const off = () => setEnLinea(false);
    const guardada = (e: Event) => { setEnLinea(false); setCopia((e as CustomEvent<{ fecha: number }>).detail.fecha); };
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    window.addEventListener(EVENTO_SIN_CONEXION, guardada);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
      window.removeEventListener(EVENTO_SIN_CONEXION, guardada);
    };
  }, []);

  if (enLinea) return null;
  return (
    <div role="status" aria-live="polite" data-testid="aviso-sin-conexion"
      className="fixed inset-x-3 bottom-3 z-50 mx-auto flex max-w-xl items-start gap-3 rounded-2xl border bg-background px-4 py-3 text-sm shadow-lg">
      <WifiOff className="mt-0.5 size-5 shrink-0" aria-hidden />
      <p>
        <strong>Sin conexión.</strong>{' '}
        {copia
          ? <>Le mostramos la última información guardada en este equipo, consultada el {hora(copia)}. Puede haber cambiado.</>
          : <>Lo que ya consultó sigue disponible; para datos nuevos, vuelva a conectarse.</>}
      </p>
    </div>
  );
}
