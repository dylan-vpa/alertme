import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { NIVEL } from '@/lib/dominio';
import { BotonPush } from './BotonPush';
import { notificaciones, type Aviso, type EstadoDestino, type RegistroAvisos } from '@/lib/notificaciones';

const estadoAviso: Record<Aviso['estado'], string> = {
  borrador: 'Borrador', vencido: 'Vencido', procesando: 'En proceso', seguimiento: 'En seguimiento', finalizado: 'Tramitado',
  cancelado: 'Cancelado', interrumpido: 'Interrumpido',
};
const modos = { prueba: 'Prueba', real: 'Real' };
const canales: Record<string, string> = { whatsapp: 'WhatsApp', sms: 'SMS', llamada: 'Llamada', app: 'App', telegram: 'Telegram', correo: 'Correo' };
const estadoDestino: Record<EstadoDestino, string> = {
  pendiente: 'Pendiente', en_cola: 'En cola del proveedor', aceptado: 'Aceptado por el proveedor', enviado: 'Enviado',
  entregado: 'Entregado', completado: 'Llamada completada', rechazado: 'No enviado', error: 'Error',
};
const proveedores: Record<string, string> = { zommia: 'ZommIA', sendblue: 'Sendblue', twilio: 'Twilio' };
const fecha = (s: string) => new Date(s).toLocaleString('es-CO', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Bogota' });

export function Bitacora({ revision = 0 }: { revision?: number }) {
  const [abierta, setAbierta] = useState(false);
  const [actualizacion, setActualizacion] = useState(0);
  const [registro, setRegistro] = useState<RegistroAvisos>();
  const [error, setError] = useState('');

  useEffect(() => {
    if (!abierta) return;
    let vigente = true;
    notificaciones.bitacora().then(
      (datos) => { if (vigente) { setRegistro(datos); setError(''); } },
      (e: Error) => { if (vigente) { setRegistro(undefined); setError(e.message); } },
    );
    return () => { vigente = false; };
  }, [abierta, revision, actualizacion]);

  return (
    <details className="mt-5 rounded-xl border bg-card p-3" onToggle={(e) => setAbierta(e.currentTarget.open)}>
      <summary className="cursor-pointer font-medium">Bitácora de avisos</summary>
      <div className="mt-3 grid gap-3">
        <BotonPush ambito="funcionario" />
        <Button className="justify-self-start" size="sm" variant="outline" onClick={() => setActualizacion((n) => n + 1)}>Actualizar bitácora</Button>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {!registro && !error && <p role="status" className="text-sm text-muted-foreground">Consultando avisos…</p>}
        {registro?.avisos.length === 0 && <p className="text-sm text-muted-foreground">Todavía no hay avisos registrados.</p>}
        {registro?.avisos.map((a) => (
          <details key={a.id} className="rounded-lg border p-2.5 text-sm">
            <summary className="cursor-pointer font-medium">{a.tipo === 'campana' ? 'Campaña: ' : ''}{a.nombre_zona} · {estadoAviso[a.estado]}</summary>
            <p className="mt-2 text-muted-foreground">{fecha(a.creado_en)} · {modos[a.modo]} · {a.tipo === 'campana' ? `${a.barrios?.length ?? 0} ${a.barrios?.length === 1 ? 'barrio' : 'barrios'}` : `Riesgo ${a.nivel ? NIVEL[a.nivel].nombre.toLowerCase() : 'sin dato'}`}</p>
            <p className="text-muted-foreground">{a.destinatarios} {a.tipo === 'campana' ? 'inscritos y hogares con consentimiento' : 'hogares con consentimiento'}{a.aprobado_por && ` · Aprobó ${a.aprobado_por}`}</p>
            {a.resultados && a.resultados.length > 0 && (
              <ul aria-label="Resultados por destinatario" className="mt-2 max-h-60 divide-y overflow-auto">
                {a.resultados.map((r, i) => (
                  <li key={i} className="py-2">
                    <p>{canales[r.canal ?? ''] ?? 'Sin canal'} · {r.telefono ?? 'Sin teléfono'} · {estadoDestino[r.estado] ?? r.estado}{r.proveedor && ` · ${proveedores[r.proveedor] ?? r.proveedor}`}{r.prueba && ' · Número de prueba'}</p>
                    {r.motivo && <p className="text-xs text-muted-foreground">{r.motivo}</p>}
                  </li>
                ))}
              </ul>
            )}
          </details>
        ))}
        {registro && registro.sms_entrantes.length > 0 && (
          <section>
            <h3 className="text-sm font-medium">SMS recibidos</h3>
            <ul className="mt-2 space-y-1 text-sm text-muted-foreground">
              {registro.sms_entrantes.map((sms, i) => <li key={i}>{fecha(sms.recibido)} · {sms.telefono}</li>)}
            </ul>
          </section>
        )}
      </div>
    </details>
  );
}
