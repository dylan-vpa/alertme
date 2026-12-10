import { useEffect, useState } from 'react';
import { Dialog } from 'radix-ui';
import { Printer, X, Phone } from 'lucide-react';
import type { InmuebleRiesgo } from '@/lib/types';
import { AMENAZA, MEDIDA, NIVEL } from '@/lib/dominio';
import { useIA } from '@/lib/useIA';
import { htmlDocumento, imprimirHtml } from '@/lib/documentos';
import { BotonDescarga } from './ui/boton-descarga';
import { Boton } from './ui/boton';
import { MessageResponse } from './ai-elements/message';

const PALABRAS: Record<string, string> = {
  critico: 'Muy alto. Hay que actuar pronto.',
  alto: 'Alto. Conviene prepararse y hacer los arreglos recomendados.',
  medio: 'Medio. Esté atento a las alertas de lluvia.',
  bajo: 'Bajo. Mantenga las precauciones de siempre.',
};

// Ficha en lenguaje sencillo para entregar a la familia. Mientras la IA local escribe se ve el borrador;
// al terminar se muestra la hoja final (server/documentos/ficha.js), que se descarga en PDF o se imprime.
export function FichaFamilia({ x, alCerrar }: { x: InmuebleRiesgo; alCerrar: () => void }) {
  const ia = useIA('ficha-familia', 'funcionario');
  const { iniciar } = ia;
  useEffect(() => { iniciar({ id_inmueble: x.id_inmueble }); }, [x.id_inmueble, iniciar]);
  const escribiendo = ia.estado === 'pensando' || ia.estado === 'escribiendo';
  // Hoja final: la arma el servidor con el texto de la IA (o con un texto base si la IA no respondió).
  const [hoja, setHoja] = useState<string | null>(null);
  const cuerpo = { id_inmueble: x.id_inmueble, texto: ia.texto };
  useEffect(() => {
    setHoja(null);
    if (ia.estado !== 'listo' && ia.estado !== 'error') return;
    let vivo = true;
    htmlDocumento('/api/documentos/ficha', 'funcionario', { id_inmueble: x.id_inmueble, texto: ia.texto }).then((h) => { if (vivo) setHoja(h); }, () => {});
    return () => { vivo = false; };
  }, [ia.estado, ia.texto, x.id_inmueble]);
  const hoy = new Date().toLocaleDateString('es-CO', { day: 'numeric', month: 'long', year: 'numeric' });

  return (
    <Dialog.Root open onOpenChange={(o) => !o && alCerrar()}>
      <Dialog.Portal>
        <Dialog.Overlay className="velo fixed inset-0 z-[60] bg-noche-950/80 backdrop-blur-sm" />
        <Dialog.Content className="ficha-contenedor fixed inset-0 z-[70] overflow-y-auto px-4 py-6 focus:outline-none" aria-describedby={undefined}>
          <div className="no-imprimir mx-auto mb-4 flex max-w-[720px] items-center gap-2">
            <Dialog.Title className="titulo text-lg font-semibold text-tinta">Ficha para la familia</Dialog.Title>
            <span className="text-sm text-tinta-3">{escribiendo ? 'La IA local está escribiendo…' : 'Lista para descargar'}</span>
            <div className="ml-auto flex gap-2">
              <BotonDescarga variante="primario" ruta="/api/documentos/ficha" rol="funcionario" nombre={`ficha-familia-${x.id_inmueble.toLowerCase()}`} cuerpo={cuerpo} disabled={escribiendo}>Descargar PDF</BotonDescarga>
              <Boton variante="secundario" tam="sm" disabled={escribiendo} onClick={() => (hoja ? imprimirHtml(hoja) : window.print())}><Printer className="size-4" /> Imprimir</Boton>
              <Dialog.Close asChild><Boton variante="secundario" tam="sm"><X className="size-4" /> Cerrar</Boton></Dialog.Close>
            </div>
          </div>

          {hoja && (
            <div className="mx-auto max-w-full overflow-x-auto" style={{ width: '214mm' }}>
              <iframe title="Vista previa de la ficha para la familia" srcDoc={hoja} className="block animate-aparece rounded-sm bg-white shadow-[0_30px_80px_-20px_rgb(0_0_0/.7)]" style={{ width: '214mm', height: '318mm', border: 0 }} />
            </div>
          )}
          <article id="ficha-imprimible" hidden={!!hoja} className="mx-auto max-w-[720px] animate-aparece rounded-sm bg-[#fbfcfd] p-10 text-[#0d1b2e] shadow-[0_30px_80px_-20px_rgb(0_0_0/.7)] print:max-w-none print:p-0">
            <header className="flex items-start justify-between gap-6 border-b-2 border-[#0d1b2e] pb-5">
              <div>
                <p className="text-sm text-[#4a5d78]">Alcaldía, gestión del riesgo</p>
                <h1 className="titulo mt-1 text-3xl leading-tight font-semibold">Información para su familia</h1>
                <p className="mt-2 text-[0.9375rem] text-[#4a5d78]">{x.barrio}, {x.localidad}. Vivienda {x.id_inmueble}.</p>
              </div>
              <svg viewBox="0 0 32 32" className="size-12 shrink-0" aria-hidden>
                <path d="M5.5 22c4.2-7.4 8.3-10.6 10.5-10.6S22.3 14.6 26.5 22" fill="none" stroke="#0f8f70" strokeWidth="2.4" strokeLinecap="round" />
                <circle cx="16" cy="11.4" r="2.6" fill="#d9a400" />
              </svg>
            </header>

            <section className="mt-6 grid grid-cols-[auto_1fr] items-center gap-5 rounded-lg p-5" style={{ background: `${NIVEL[x.nivel].color}1f`, border: `2px solid ${NIVEL[x.nivel].color}` }}>
              <div className="text-center">
                <div className="text-xs font-medium text-[#4a5d78]">Riesgo</div>
                <div className="titulo text-2xl font-bold">{NIVEL[x.nivel].nombre}</div>
              </div>
              <div>
                <p className="text-lg leading-snug font-medium">{PALABRAS[x.nivel]}</p>
                <p className="mt-1 text-[0.9375rem] text-[#33465f]">Amenaza principal: {AMENAZA[x.tipo_amenaza]?.toLowerCase()}. Medida acordada: {MEDIDA[x.medida].nombre.toLowerCase()}.</p>
              </div>
            </section>

            <section className="mt-7">
              <h2 className="titulo text-xl font-semibold">Lo que debe saber</h2>
              <div className="mt-3 min-h-24 text-[1.0625rem] leading-[1.65] whitespace-pre-wrap">
                {ia.texto ? <MessageResponse className="inline text-[1.0625rem] leading-[1.65]">{ia.texto}</MessageResponse> : (escribiendo && <span className="text-[#7a8aa0]">Preparando el texto con la IA local…</span>)}
                {escribiendo && <span className="no-imprimir ml-0.5 inline-block h-4 w-[2px] translate-y-0.5 animate-cursor bg-[#0f8f70]" />}
              </div>
            </section>

            <section className="mt-8 grid gap-4 border-t border-[#d5dde8] pt-6 sm:grid-cols-2 print:grid-cols-2">
              <div className="flex items-center gap-3 rounded-lg bg-[#0d1b2e] p-4 text-white">
                <Phone className="size-6 shrink-0 text-[#5ee6c0]" />
                <div><div className="text-sm opacity-80">En una emergencia llame al</div><div className="titulo text-3xl font-bold">123</div></div>
              </div>
              <ul className="space-y-1.5 text-[0.9375rem]">
                <li>Tenga lista una bolsa con documentos, agua, linterna y medicamentos.</li>
                <li>Acuerde con su familia un punto de encuentro seguro.</li>
              </ul>
            </section>

            <footer className="mt-8 flex justify-between border-t border-[#d5dde8] pt-3 text-xs text-[#6a7b93]">
              <span>Entregada el {hoy}</span>
              <span>AlertMe. Texto generado con IA local y revisado por el funcionario.</span>
            </footer>
          </article>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
