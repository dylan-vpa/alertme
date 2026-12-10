// Base común de los documentos descargables (plan por zona, plan territorial y ficha para la familia).
// Cada documento es una página HTML autónoma, pensada para A4, que el navegador local convierte a PDF (ver pdf.js).
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '../..');

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const nf = new Intl.NumberFormat('es-CO');
export const num = (x) => (x == null || Number.isNaN(x) ? '—' : nf.format(x));
/** Pesos en corto: $ 4.591 millones, $ 6,7 millones, $ 850.000. */
export function cop(x) {
  if (x == null) return '—';
  if (x >= 1e9) return `$ ${nf.format(Math.round(x / 1e6))} millones`;
  if (x >= 1e6) return `$ ${new Intl.NumberFormat('es-CO', { maximumFractionDigits: 1 }).format(x / 1e6)} millones`;
  return `$ ${nf.format(Math.round(x))}`;
}
export const fechaLarga = (d = new Date()) => d.toLocaleDateString('es-CO', { day: 'numeric', month: 'long', year: 'numeric' });

export const AMENAZA = {
  inundacion: { nombre: 'Inundación', color: '#2f7dbd', suave: '#e8f1f9' },
  deslizamiento: { nombre: 'Deslizamiento', color: '#a4702a', suave: '#f6efe4' },
  incendio_forestal: { nombre: 'Incendio forestal', color: '#c0523f', suave: '#f9ebe8' },
};
export const amenaza = (t) => AMENAZA[t] ?? { nombre: t, color: '#5b6b82', suave: '#eef1f5' };
export const NIVEL = {
  critico: { nombre: 'Crítico', sencillo: 'Muy alto', color: '#b91c1c', suave: '#fdecec' },
  alto: { nombre: 'Alto', sencillo: 'Alto', color: '#ea580c', suave: '#fef0e6' },
  medio: { nombre: 'Medio', sencillo: 'Medio', color: '#ca8a04', suave: '#fdf6dc' },
  bajo: { nombre: 'Bajo', sencillo: 'Bajo', color: '#2563eb', suave: '#e8f0fe' },
};
export const MEDIDA = {
  reubicar: { nombre: 'Reubicar', color: '#b91c1c' },
  mitigar: { nombre: 'Mitigar', color: '#ea580c' },
  vigilar: { nombre: 'Vigilar', color: '#ca8a04' },
  comunicar: { nombre: 'Comunicar', color: '#2563eb' },
};

const trazo = (d, extra = '') => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" ${extra}>${d}</svg>`;
export const ICONO = {
  inundacion: trazo('<path d="M2 7c1.5 0 2-1 3.5-1s2 1 3.5 1 2-1 3.5-1 2 1 3.5 1 2-1 3.5-1 1.5 1 2.5 1"/><path d="M2 12c1.5 0 2-1 3.5-1s2 1 3.5 1 2-1 3.5-1 2 1 3.5 1 2-1 3.5-1 1.5 1 2.5 1"/><path d="M2 17c1.5 0 2-1 3.5-1s2 1 3.5 1 2-1 3.5-1 2 1 3.5 1 2-1 3.5-1 1.5 1 2.5 1"/>'),
  deslizamiento: trazo('<path d="m8 3 4 8 5-5 5 15H2L8 3z"/>'),
  incendio_forestal: trazo('<path d="M12 3c1 3 4 4.5 4 8.5a4 4 0 0 1-8 0c0-1.2.5-2.3 1.2-3C9.5 10 10.5 10 11 9c.6-1.3.3-3.5 1-6z"/><path d="M6 21h12"/>'),
  telefono: trazo('<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z"/>'),
  personas: trazo('<circle cx="9" cy="8" r="3.2"/><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6"/><circle cx="17.5" cy="9" r="2.4"/><path d="M16.5 14.2c2.6.3 4.5 2.6 4.5 5.3"/>'),
  casa: trazo('<path d="M3 11.5 12 4l9 7.5"/><path d="M5.5 10v10h13V10"/><path d="M10 20v-5.5h4V20"/>'),
  lluvia: trazo('<path d="M7 16a4.5 4.5 0 1 1 1.2-8.8A5.5 5.5 0 0 1 19 9.5 3.5 3.5 0 0 1 18 16"/><path d="M9 19v2M13 18v3M17 19v2"/>'),
  calendario: trazo('<rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/>'),
  mochila: trazo('<path d="M7 8a5 5 0 0 1 10 0v11a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2V8z"/><path d="M9.5 4.5V3h5v1.5M7 13h10M10 13v3"/>'),
  reloj: trazo('<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>'),
  alerta: trazo('<path d="M12 4 2.8 19.5h18.4L12 4z"/><path d="M12 10v4.5M12 17.2v.1"/>'),
  ok: trazo('<circle cx="12" cy="12" r="8.5"/><path d="m8.5 12.2 2.4 2.4 4.6-5"/>'),
  ubicacion: trazo('<path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.4"/>'),
  campana: trazo('<path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15L6 16z"/><path d="M10 20.5a2.2 2.2 0 0 0 4 0"/>'),
};
/** Marca de AlertMe: mapa blanco con pin verde, igual a la de la app (web/public/favicon.svg). */
export const marca = (tam = 30) => `<svg viewBox="0 0 64 64" width="${tam}" height="${tam}" aria-hidden="true"><rect width="64" height="64" rx="15" fill="#fff"/><rect x=".75" y=".75" width="62.5" height="62.5" rx="14.25" fill="none" stroke="#e2e8f0" stroke-width="1.5"/><path d="M8 24 56 14M8 46l48-10M20 8l8 48M44 8l6 48" fill="none" stroke="#cbd5e1" stroke-width="2.6" stroke-linecap="round"/><path d="M32 12c-8.3 0-15 6.6-15 14.8C17 38 32 53 32 53s15-15 15-26.2C47 18.6 40.3 12 32 12z" fill="#0d9488" transform="translate(4.8 3.5) scale(.85)"/><circle cx="32" cy="26.2" r="5.2" fill="#fff"/></svg>`;

let fuente;
/** Geist incrustada (va dentro del HTML: el PDF no depende de la red). Si no está compilada la web, usa la fuente del sistema. */
function fuenteIncrustada() {
  if (fuente !== undefined) return fuente;
  fuente = '';
  const lugares = [
    [path.join(ROOT, 'web/dist/assets'), /^geist-latin-wght-normal.*\.woff2$/],
    [path.join(ROOT, 'web/node_modules/@fontsource-variable/geist/files'), /^geist-latin-wght-normal\.woff2$/],
  ];
  for (const [dir, re] of lugares) {
    try {
      const f = fs.readdirSync(dir).find((x) => re.test(x));
      if (!f) continue;
      fuente = `@font-face{font-family:'Geist';font-weight:100 900;font-style:normal;src:url(data:font/woff2;base64,${fs.readFileSync(path.join(dir, f)).toString('base64')}) format('woff2');}`;
      break;
    } catch { /* sin esa carpeta */ }
  }
  return fuente;
}

const CSS = `
*{box-sizing:border-box;margin:0;padding:0}
html{-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{font-family:'Geist',system-ui,'Segoe UI',Helvetica,Arial,sans-serif;color:#0d1b2e;font-size:9.6pt;line-height:1.5;background:#fff;font-feature-settings:'tnum' 1}
@page{size:A4;margin:15mm 0 17mm}
@page:first{margin-top:0}
@page{@bottom-left{content:var(--pie);font-family:'Geist',system-ui,sans-serif;font-size:7.5pt;color:#7a889c;padding-left:15mm;vertical-align:top;padding-top:5mm}
      @bottom-right{white-space:nowrap;content:counter(page) ' / ' counter(pages);font-family:'Geist',system-ui,sans-serif;font-size:7.5pt;color:#7a889c;padding-right:15mm;vertical-align:top;padding-top:5mm}}
svg{display:block}
.px{padding-left:15mm;padding-right:15mm}
.portada{background:#0a1628;color:#fff;padding:11mm 15mm 11mm;position:relative;overflow:hidden}
.portada::after{content:'';position:absolute;right:-38mm;top:-52mm;width:120mm;height:120mm;border-radius:50%;background:radial-gradient(circle,var(--tono,#0f8f70) 0,transparent 68%);opacity:.5}
.portada>*{position:relative;z-index:1}
.cinta{display:flex;align-items:center;gap:3mm;font-size:8pt;letter-spacing:.09em;text-transform:uppercase;color:#a9b8cd;font-weight:500}
.cinta b{color:#fff;font-weight:600;letter-spacing:.02em;text-transform:none;font-size:10.5pt}
.cinta .der{margin-left:auto;text-align:right;letter-spacing:.04em;text-transform:none}
h1{font-size:25pt;line-height:1.08;font-weight:650;letter-spacing:-.02em;margin-top:7mm;max-width:165mm}
.bajada{margin-top:3mm;color:#c8d3e2;font-size:10.5pt;max-width:150mm}
.chips{display:flex;flex-wrap:wrap;gap:2mm;margin-top:5mm}
.chip{display:inline-flex;align-items:center;gap:1.6mm;border-radius:99px;padding:1.2mm 3.2mm;font-size:8.4pt;font-weight:500;background:rgba(255,255,255,.1);color:#e6edf6;border:.25mm solid rgba(255,255,255,.16)}
.chip svg{width:3.6mm;height:3.6mm}
.chip.fuerte{background:#fff;color:#0a1628;border-color:#fff;font-weight:600}
h2{font-size:12.5pt;font-weight:650;letter-spacing:-.01em;display:flex;align-items:center;gap:2.4mm;margin:7mm 0 3mm;break-after:avoid}
h2 .n{display:grid;place-items:center;width:6mm;height:6mm;border-radius:2mm;background:#0a1628;color:#fff;font-size:8.5pt;font-weight:600}
h3{font-size:9.6pt;font-weight:600}
p.txt{color:#33465f}
.sub{font-size:8pt;color:#6a7b93}
.kpis{display:grid;grid-template-columns:repeat(4,1fr);gap:3mm;margin-top:-7mm;position:relative;z-index:2}
.kpi{background:#fff;border:.25mm solid #dfe5ee;border-radius:3.2mm;padding:3.6mm 4mm;box-shadow:0 1.2mm 4mm -1.5mm rgba(10,22,40,.25)}
.kpi .v{font-size:17pt;font-weight:650;letter-spacing:-.02em;line-height:1.1}
.kpi .v small{font-size:9pt;font-weight:500;color:#6a7b93}
.kpi .k{font-size:7.8pt;color:#5b6b82;margin-top:1mm;line-height:1.3}
.dos{display:grid;grid-template-columns:1.45fr 1fr;gap:6mm;align-items:start}
.caja{border:.25mm solid #dfe5ee;border-radius:3.2mm;padding:4mm;break-inside:avoid}
.caja.suave{background:#f4f7fa;border-color:#e6ebf2}
.dato{display:flex;justify-content:space-between;gap:3mm;padding:1.05mm 0;border-top:.2mm solid #e6ebf2;font-size:8.8pt}
.dato:first-of-type{border-top:0}
.dato span{color:#5b6b82}.dato b{font-weight:600;white-space:nowrap}
table{width:100%;border-collapse:collapse;font-size:8.8pt}
th{font-size:7.4pt;font-weight:500;color:#6a7b93;text-align:left;padding:1.6mm 2mm;border-bottom:.3mm solid #0d1b2e;text-transform:uppercase;letter-spacing:.05em}
td{padding:1.7mm 2mm;border-bottom:.2mm solid #e6ebf2;vertical-align:middle}
tr{break-inside:avoid}
.d{text-align:right;white-space:nowrap}
tfoot td{font-weight:650;border-bottom:0;border-top:.3mm solid #0d1b2e}
.punto{display:inline-block;width:2.4mm;height:2.4mm;border-radius:50%;margin-right:1.8mm;vertical-align:.1mm}
.barra{height:2mm;border-radius:99px;background:#eef1f5;overflow:hidden;min-width:22mm}
.barra i{display:block;height:100%;border-radius:99px}
.pill{display:inline-block;border-radius:99px;padding:.6mm 2.6mm;font-size:7.6pt;font-weight:600;white-space:nowrap}
.nota{font-size:7.6pt;color:#6a7b93;line-height:1.45}
.nota a{color:inherit}
.evitar{break-inside:avoid}
.salto{break-before:page}
`;

/** Envuelve el cuerpo en un documento completo. `pie` va en el margen inferior de cada página. */
export function documento({ titulo, pie, cuerpo, css = '', imprimir = false }) {
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>${esc(titulo)}</title><meta name="viewport" content="width=device-width,initial-scale=1">
<style>${fuenteIncrustada()}${CSS}${css}html{--pie:'${String(pie).replace(/['\\]/g, '')}'}
@media screen{html{background:#e9edf2}body{width:210mm;margin:8mm auto;box-shadow:0 4mm 14mm -4mm rgba(10,22,40,.35);padding-bottom:12mm}}</style></head>
<body>${cuerpo}${imprimir ? '<script>addEventListener("load",()=>setTimeout(()=>print(),150))</script>' : ''}</body></html>`;
}

/** Portada a sangre: cinta con la marca, título, bajada y etiquetas. */
export function portada({ tipo, titulo, bajada, chips = [], tono = '#0f8f70', derecha = '' }) {
  return `<header class="portada" style="--tono:${tono}">
  <div class="cinta">${marca()}<b>AlertMe</b><span>${esc(tipo)}</span><span class="der">${derecha}</span></div>
  <h1>${esc(titulo)}</h1>${bajada ? `<p class="bajada">${esc(bajada)}</p>` : ''}
  ${chips.length ? `<div class="chips">${chips.join('')}</div>` : ''}
</header>`;
}
export const chip = (texto, { icono = '', fuerte = false } = {}) => `<span class="chip${fuerte ? ' fuerte' : ''}">${icono}${esc(texto)}</span>`;
export const kpi = (v, k) => `<div class="kpi"><div class="v">${v}</div><div class="k">${esc(k)}</div></div>`;
