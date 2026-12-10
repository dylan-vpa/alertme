// Pantalla de carga de AlertMe: un mapa blanco que se va llenando de gris. Los estilos (.am-carga…) viven en el <head>
// de cada HTML para que la misma pantalla se vea antes de que cargue la app y mientras espera la sesión, sin salto.
const MAPA = (
  <svg viewBox="0 0 216 150" fill="none" stroke="currentColor" strokeLinecap="round" aria-hidden><path d="M150 -6c-10 30 26 52 14 86s16 52 10 78" strokeWidth="17" opacity=".7"/><path d="M-6 104 222 58" strokeWidth="7"/><path d="M-6 44 120 18" strokeWidth="5"/><path d="M58 -6 92 156" strokeWidth="6"/><path d="M16 -6 30 156M104 -6l22 162M-6 74l150-30M-6 132l140-28M184 -6l14 70M170 96l52-10M176 124l46-9M30 22l-36 8" strokeWidth="2.6"/></svg>
);

export function PantallaCarga({ texto = 'Cargando…' }: { texto?: string }) {
  return (
    <div className="am-carga" role="status" aria-live="polite">
      <div className="am-carga-caja">
        <div className="am-carga-mapa">
          <div className="am-carga-base">{MAPA}</div>
          <div className="am-carga-avance">{MAPA}</div>
        </div>
        <div className="am-carga-texto">{texto}</div>
      </div>
    </div>
  );
}

/** Carga del mapa: velo con cuadrícula tenue y una etiqueta, hasta que el mapa tiene su fondo y sus capas. */
export function CargaMapa({ texto = 'Cargando el mapa…' }: { texto?: string }) {
  return (
    <div className="pointer-events-none absolute inset-0 z-10 grid place-items-center bg-muted" role="status" aria-live="polite">
      <div className="absolute inset-0 animate-pulse opacity-60 motion-reduce:animate-none"
        style={{ backgroundImage: 'linear-gradient(to right, rgba(100,116,139,.14) 1px, transparent 1px), linear-gradient(to bottom, rgba(100,116,139,.14) 1px, transparent 1px)', backgroundSize: '56px 56px' }} />
      <div className="relative flex items-center gap-2.5 rounded-full border bg-card/95 px-4 py-2 text-sm text-muted-foreground shadow-sm backdrop-blur">
        <span className="relative flex size-2.5">
          <span className="absolute inline-flex size-full animate-ping rounded-full bg-acento opacity-60 motion-reduce:animate-none" />
          <span className="relative inline-flex size-2.5 rounded-full bg-acento" />
        </span>
        {texto}
      </div>
    </div>
  );
}
