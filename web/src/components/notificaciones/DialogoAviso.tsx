import { useState } from 'react';
import { Send } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { NIVEL, NIVELES } from '@/lib/dominio';
import { ErrorAviso, notificaciones, type Aviso, type Borrador } from '@/lib/notificaciones';
import type { Nivel } from '@/lib/types';

function etiquetaModo(borrador: Borrador) {
  if (borrador.modo === 'prueba') return `Prueba: solo a ${borrador.numeros_prueba} números autorizados`;
  return 'Real: el aviso se enviará a los hogares con consentimiento y teléfono verificado';
}

const ACEPTADOS = new Set(['en_cola', 'aceptado', 'enviado', 'entregado', 'completado']);

/** Pasos para configurar la mensajería en el servidor. Solo nombres de variables: los valores nunca se muestran. */
function FaltaConfigurar({ error }: { error: ErrorAviso }) {
  return (
    <div role="alert" className="grid gap-2 rounded-lg border border-destructive/40 p-3 text-sm">
      <p className="font-semibold text-destructive">{error.message}</p>
      <p>No se envió ningún mensaje. Para habilitar los avisos, el administrador del servidor debe:</p>
      <ol className="list-decimal space-y-1 pl-5">
        <li>Definir en el archivo <code>.env</code> del servidor estas variables:{' '}
          {error.faltantes.map((v, i) => <span key={v}>{i > 0 && ', '}<code className="font-mono text-xs">{v}</code></span>)}.</li>
        <li>Reiniciar el servidor de AlertMe.</li>
        <li>Volver a preparar el aviso y revisar la vista previa.</li>
      </ol>
      <p className="text-muted-foreground">La guía está en docs/integracion.md, sección «Avisos por SMS, llamada y WhatsApp».</p>
    </div>
  );
}

export function DialogoAviso({ zona, nombre, alCambiar }: { zona: string; nombre: string; alCambiar?: () => void }) {
  const [abierto, setAbierto] = useState(false);
  const [nivel, setNivel] = useState<Nivel>('alto');
  const [borrador, setBorrador] = useState<Borrador>();
  const [resultado, setResultado] = useState<Aviso>();
  const [pendiente, setPendiente] = useState(false);
  const [error, setError] = useState<ErrorAviso | Error>();

  function cerrar() {
    setAbierto(false);
    setBorrador(undefined);
    setResultado(undefined);
    setError(undefined);
  }

  async function actuar(accion: 'borrador' | 'aprobar' | 'cancelar') {
    setPendiente(true);
    setError(undefined);
    try {
      if (accion === 'borrador') {
        setBorrador(await notificaciones.borrador(zona, nivel));
      } else if (borrador) {
        if (accion === 'aprobar') setResultado(await notificaciones.aprobar(borrador.id));
        else {
          await notificaciones.cancelar(borrador.id);
          cerrar();
        }
      }
      alCambiar?.();
    } catch (e) {
      setError(e instanceof Error ? e : new Error('No se pudo completar la operación.'));
      alCambiar?.();
    } finally {
      setPendiente(false);
    }
  }

  return (
    <Dialog open={abierto} onOpenChange={(visible) => {
      if (visible) setAbierto(true);
      else if (!pendiente) cerrar();
    }}>
      <DialogTrigger asChild><Button variant="outline" size="sm"><Send /> Preparar aviso</Button></DialogTrigger>
      <DialogContent showCloseButton={false} className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Aviso para {nombre}</DialogTitle>
          <DialogDescription>Revise el mensaje y a quién va dirigido antes de aprobarlo.</DialogDescription>
        </DialogHeader>
        {!borrador ? (
          <label className="grid gap-2 font-medium">
            Nivel de riesgo de los hogares
            <select className="h-10 rounded-md border bg-background px-3 text-foreground"
              value={nivel} disabled={pendiente} onChange={(e) => setNivel(e.target.value as Nivel)}>
              {NIVELES.map((n) => <option key={n} value={n}>{NIVEL[n].nombre}</option>)}
            </select>
          </label>
        ) : (
          <>
            <div className="grid gap-1 rounded-lg border border-ring/40 bg-accent p-3 text-accent-foreground">
              <p className="font-semibold">{etiquetaModo(borrador)}</p>
              <p>{borrador.destinatarios} hogares con consentimiento · Riesgo {borrador.nivel ? NIVEL[borrador.nivel].nombre.toLowerCase() : "sin dato"}</p>
              <p>{borrador.intentos} envíos previstos · tope diario de {borrador.limite}.</p>
              {borrador.requiere_sesion && <p>Inicie sesión en Prevención para aprobar.</p>}
              {borrador.requiere_confirmacion && <p>El envío real requiere habilitación en el servidor.</p>}
            </div>
            <Tabs defaultValue="whatsapp">
              <TabsList aria-label="Canales del aviso">
                {borrador.vista_previa.map((c) => <TabsTrigger key={c.canal} value={c.canal}>{c.nombre}</TabsTrigger>)}
              </TabsList>
              {borrador.vista_previa.map((c) => (
                <TabsContent key={c.canal} value={c.canal} className="space-y-2 rounded-lg border bg-background p-3">
                  <p className="text-xs text-muted-foreground">
                    {c.hogares} hogares · vía {c.proveedor}{c.canal === 'llamada' ? ' · guion que lee el agente de voz' : ''}
                    {c.canal === 'sms' && c.proveedor === 'Sendblue' ? ' · llega por iMessage o SMS según la cobertura' : ''}
                  </p>
                  {c.configuracion && <p role="note" className="font-medium text-destructive">{c.configuracion}</p>}
                  <p>{c.mensaje}</p>
                </TabsContent>
              ))}
            </Tabs>
          </>
        )}
        {resultado && <p role="status" className="font-medium">
          {`Aviso tramitado. ${resultado.resultados?.filter((r) => ACEPTADOS.has(r.estado)).length ?? 0} envíos aceptados por el proveedor.`}
          {' '}Consulte el detalle en la bitácora.
        </p>}
        {error && (error instanceof ErrorAviso && error.codigo === 'MENSAJERIA_SIN_CONFIGURAR'
          ? <FaltaConfigurar error={error} />
          : <p role="alert" className="text-destructive">{error.message}</p>)}
        <DialogFooter>
          {error && borrador && <Button variant="ghost" disabled={pendiente} onClick={cerrar}>Cerrar</Button>}
          <Button variant="outline" disabled={pendiente} onClick={() => borrador && !resultado ? void actuar('cancelar') : cerrar()}>
            {resultado ? 'Cerrar' : 'Cancelar'}
          </Button>
          {!resultado && (borrador ? (
            <Button disabled={pendiente || borrador.requiere_sesion || borrador.requiere_confirmacion}
              onClick={() => void actuar('aprobar')}>{pendiente ? 'Procesando…' : 'Aprobar y enviar'}</Button>
          ) : (
            <Button disabled={pendiente} onClick={() => void actuar('borrador')}>{pendiente ? 'Preparando…' : 'Ver vista previa'}</Button>
          ))}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
