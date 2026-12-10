// Marca de AlertMe: mapa blanco con pin verde. Es el mismo dibujo de web/public/favicon.svg.
export function Marca({ className = 'size-8' }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden>
      <rect width="64" height="64" rx="15" fill="#fff"/><rect x=".75" y=".75" width="62.5" height="62.5" rx="14.25" fill="none" stroke="#e2e8f0" strokeWidth="1.5"/><path d="M8 24 56 14M8 46l48-10M20 8l8 48M44 8l6 48" fill="none" stroke="#cbd5e1" strokeWidth="2.6" strokeLinecap="round"/><path d="M32 12c-8.3 0-15 6.6-15 14.8C17 38 32 53 32 53s15-15 15-26.2C47 18.6 40.3 12 32 12z" fill="#0d9488" transform="translate(4.8 3.5) scale(.85)"/><circle cx="32" cy="26.2" r="5.2" fill="#fff"/>
    </svg>
  );
}
