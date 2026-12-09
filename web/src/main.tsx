import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App';
import { TooltipProvider } from './components/ui/tooltip';

createRoot(document.getElementById('root')!).render(<StrictMode><TooltipProvider delayDuration={200}><App /></TooltipProvider></StrictMode>);

// PWA: el service worker (solo app shell, nunca /api) se registra únicamente en el build de producción.
// Los navegadores embebidos (Electron, como el panel de Claude) no registran service workers: se omite para no ensuciar la consola.
const embebido = /Electron|Claude\//.test(navigator.userAgent);
if (import.meta.env.PROD && 'serviceWorker' in navigator && !embebido) {
  window.addEventListener('load', () => { navigator.serviceWorker.register('/sw.js').catch(() => {}); });
}
