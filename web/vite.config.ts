import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import path from 'node:path';

export default defineConfig(({ mode }) => ({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@': path.resolve(import.meta.dirname, 'src') } },
  // Dos entradas: la landing pública en / (index.html) y la app interna en /app/ (app/index.html).
  ...(mode === 'movil' ? { base: './', envPrefix: ['VITE_', 'ALERTME_LAN_'] } : {}),
  build: { chunkSizeWarningLimit: 2500, rollupOptions: { input: mode === 'movil'
    ? path.resolve(import.meta.dirname, 'movil.html')
    : { landing: path.resolve(import.meta.dirname, 'index.html'), app: path.resolve(import.meta.dirname, 'app/index.html') } } },
  server: {
    port: 5173,
    proxy: { '/api': { target: `http://localhost:${process.env.API_PORT ?? 4321}`, changeOrigin: true }, '/basemap': { target: `http://localhost:${process.env.API_PORT ?? 4321}`, changeOrigin: true } },
  },
}));
