// Pantalla de carga de AlertMe. Los estilos (.am-carga…) viven en el <head> de cada HTML para que la misma pantalla
// se vea antes de que cargue la app y mientras la app espera la sesión, sin salto entre una y otra.
export function PantallaCarga({ texto = 'Cargando…' }: { texto?: string }) {
  return (
    <div className="am-carga" role="status" aria-live="polite">
      <div className="am-carga-caja">
        <div className="am-carga-marca">
          <svg viewBox="0 0 32 32" width="48" height="48" aria-hidden="true">
            <path className="am-carga-arco" d="M6 21c4-7 8-10 10-10s6 3 10 10" fill="none" stroke="#5ee6c0" strokeWidth="2.6" strokeLinecap="round" />
            <circle className="am-carga-sol" cx="16" cy="11" r="2.6" fill="#f6c945" />
          </svg>
        </div>
        <div className="am-carga-nombre">AlertMe</div>
        <div className="am-carga-barra" />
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
