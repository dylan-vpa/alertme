import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../index.css';
import './accesibilidad.css';
import { Landing } from './Landing';
import { AvisoConexion } from './AvisoConexion';

// Landing pública (/). La app interna vive en /app/ (app/index.html → src/main.tsx).
createRoot(document.getElementById('root')!).render(<StrictMode><Landing /></StrictMode>);

// Aviso «Sin conexión» en su propia raíz, encima de la landing.
const aviso = document.body.appendChild(document.createElement('div'));
createRoot(aviso).render(<StrictMode><AvisoConexion /></StrictMode>);

const embebido = /Electron|Claude\//.test(navigator.userAgent);
if (import.meta.env.PROD && 'serviceWorker' in navigator && !embebido) {
  window.addEventListener('load', () => { navigator.serviceWorker.register('/sw.js').catch(() => {}); });
}
