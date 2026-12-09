import type { ExpressionSpecification, StyleSpecification } from 'maplibre-gl';
import type { Nivel } from './types';
import { NIVEL } from './dominio';

// Fondo claro tipo Positron. Las teselas raster de CARTO (light_all) hoy devuelven una imagen «API KEY REQUIRED»
// con código 200, así que se usa OpenStreetMap (libre, sin clave) desaturado y aclarado para que se parezca.
// Sin internet queda la capa de fondo lisa y las zonas e inmuebles se siguen viendo (son capas locales).
// Glifos de OpenFreeMap (sin clave): solo se usan para la cifra dentro de los grupos de inmuebles.
export const ESTILO_MAPA: StyleSpecification = {
  version: 8,
  glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
  sources: {
    base: {
      type: 'raster', tileSize: 256, maxzoom: 19,
      tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
      attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    },
  },
  layers: [
    { id: 'fondo', type: 'background', paint: { 'background-color': '#f5f5f4' } },
    { id: 'base', type: 'raster', source: 'base',
      paint: { 'raster-saturation': -1, 'raster-contrast': -0.1, 'raster-brightness-min': 0.42, 'raster-brightness-max': 1 } },
  ],
};

export const FUENTE_CIFRAS = ['Noto Sans Bold'];

export const ACENTO = '#0d9488';
export const CAUCE = '#3d8fd1';

/** Tono sobrio por tipo de amenaza (relleno muy suave y borde fino). */
export const COLOR_AMENAZA: Record<string, string> = {
  inundacion: '#4f7da3',
  deslizamiento: '#8a7550',
  incendio_forestal: '#9a6157',
};
export const COLOR_AMENAZA_OTRA = '#71717a';

export const colorAmenaza: ExpressionSpecification = ['match', ['get', 'tipo_amenaza'],
  'inundacion', COLOR_AMENAZA.inundacion, 'deslizamiento', COLOR_AMENAZA.deslizamiento, 'incendio_forestal', COLOR_AMENAZA.incendio_forestal, COLOR_AMENAZA_OTRA];

/** Rango numérico del nivel: permite que un grupo tome el color del peor nivel que contiene. */
export const RANGO: Record<Nivel, number> = { critico: 3, alto: 2, medio: 1, bajo: 0 };
export const colorRango: ExpressionSpecification = ['match', ['get', 'rango'],
  3, NIVEL.critico.color, 2, NIVEL.alto.color, 1, NIVEL.medio.color, NIVEL.bajo.color];

// Íconos de los inmuebles: la misma forma por nivel que MarcaNivel (triángulo, rombo, cuadrado, círculo),
// relleno del color del nivel y borde blanco de 1 px. Se dibujan en canvas a la densidad de la pantalla.
const LADO = 12; // px CSS a icon-size 1 (incluye el borde)
export function agregarIconosNivel(m: { addImage: (id: string, img: ImageData, o: { pixelRatio: number }) => void; hasImage: (id: string) => boolean }) {
  const r = Math.max(2, Math.ceil(window.devicePixelRatio || 1));
  const s = LADO * r;
  for (const nivel of Object.keys(NIVEL) as Nivel[]) {
    const id = `nivel-${nivel}`; if (m.hasImage(id)) continue;
    const c = document.createElement('canvas'); c.width = c.height = s;
    const g = c.getContext('2d'); if (!g) continue;
    g.scale(r, r);
    g.beginPath();
    const a = 1.2, b = LADO - 1.2, mid = LADO / 2;
    if (nivel === 'critico') { g.moveTo(mid, 0.6); g.lineTo(LADO - 0.4, LADO - 1.4); g.lineTo(0.4, LADO - 1.4); g.closePath(); }
    else if (nivel === 'alto') { g.moveTo(mid, a - 0.4); g.lineTo(b + 0.4, mid); g.lineTo(mid, b + 0.4); g.lineTo(a - 0.4, mid); g.closePath(); }
    else if (nivel === 'medio') { g.roundRect(a + 0.9, a + 0.9, b - a - 1.8, b - a - 1.8, 1.6); }
    else { g.arc(mid, mid, mid - 1.6, 0, Math.PI * 2); }
    g.fillStyle = NIVEL[nivel].color; g.fill();
    g.lineJoin = 'round'; g.lineWidth = 1.1; g.strokeStyle = '#ffffff'; g.stroke();
    m.addImage(id, g.getImageData(0, 0, s, s), { pixelRatio: r });
  }
}
