import type { ExpressionSpecification, LayerSpecification, StyleSpecification } from 'maplibre-gl';
import { layers as capasProtomaps, namedFlavor } from '@protomaps/basemaps';
import type { Nivel } from './types';
import { NIVEL } from './dominio';

// Fondo liso: lo que queda sin internet y sin fondo local. Las zonas e inmuebles se siguen viendo (son capas locales).
// Sin glifos remotos: la cifra de los grupos se dibuja en canvas (cifraGrupo), así funciona sin internet.
export const ESTILO_MAPA: StyleSpecification = {
  version: 8,
  sources: {},
  layers: [{ id: 'fondo', type: 'background', paint: { 'background-color': '#eaeff4' } }],
};

/** Fondo en línea sin llave: estilo claro de OpenFreeMap (datos de OpenStreetMap). No se usan las teselas de
 *  tile.openstreetmap.org: su política de uso bloquea a las aplicaciones (403 «Access blocked»).
 *  Si no responde en 4 s (sin red), queda el fondo liso. Se cambia con VITE_MAPA_ESTILO_URL al compilar. */
const URL_ESTILO = (import.meta.env?.VITE_MAPA_ESTILO_URL as string | undefined) || 'https://tiles.openfreemap.org/styles/positron';
export async function estiloEnLinea(): Promise<StyleSpecification> {
  try {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return ESTILO_MAPA;
    const r = await fetch(URL_ESTILO, { signal: AbortSignal.timeout(4000) });
    if (!r.ok) return ESTILO_MAPA;
    const e = await r.json() as StyleSpecification;
    return e?.version === 8 && Array.isArray(e.layers) ? e : ESTILO_MAPA;
  } catch { return ESTILO_MAPA; }
}


/** Fondo de calles local (sin internet): teselas de Protomaps (OSM) servidas por el propio servidor en /basemap.
 *  Gris y sin rótulos, así no necesita glifos ni sprites remotos. */
export function estiloLocal(origen: string): StyleSpecification {
  return {
    version: 8,
    sources: {
      protomaps: {
        type: 'vector', tiles: [`${origen}/basemap/{z}/{x}/{y}.mvt`], maxzoom: 15,
        attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> · <a href="https://protomaps.com">Protomaps</a>',
      },
    },
    layers: capasProtomaps('protomaps', namedFlavor('grayscale')) as LayerSpecification[],
  };
}

/** Vista satelital: imágenes de Esri World Imagery (sin llave, con atribución). Solo viajan las coordenadas de las teselas.
 *  Se cambia con VITE_MAPA_SATELITE_URL al compilar (plantilla {z}/{x}/{y}). */
export const URL_SATELITE = (import.meta.env?.VITE_MAPA_SATELITE_URL as string | undefined)
  || 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';
export const ATRIBUCION_SATELITE = 'Imágenes © <a href="https://www.esri.com">Esri</a>, Maxar, Earthstar Geographics';
const CLAVE_FONDO = 'mapa-fondo';
export const fondoSatelital = () => { try { return localStorage.getItem(CLAVE_FONDO) === 'satelite'; } catch { return false; } };

/** Botón del mapa que alterna entre calles y satélite. La elección se recuerda en el equipo. */
export class ControlSatelite {
  private caja?: HTMLDivElement;
  onAdd(m: { getLayer: (id: string) => unknown; setLayoutProperty: (id: string, p: string, v: string) => void }) {
    const caja = this.caja = document.createElement('div');
    caja.className = 'maplibregl-ctrl maplibregl-ctrl-group';
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.fondo = 'boton';
    const pintar = (sat: boolean) => {
      b.setAttribute('aria-pressed', String(sat));
      b.title = sat ? 'Ver mapa de calles' : 'Ver imagen satelital';
      b.setAttribute('aria-label', b.title);
      b.innerHTML = sat
        ? '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="margin:auto"><path d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2z"/><path d="M9 4v14M15 6v14"/></svg>'
        : '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="margin:auto"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/></svg>';
    };
    pintar(fondoSatelital());
    b.addEventListener('click', () => {
      const sat = !fondoSatelital();
      try { localStorage.setItem(CLAVE_FONDO, sat ? 'satelite' : 'calles'); } catch { /* sin almacenamiento: vale para esta vista */ }
      if (m.getLayer('satelite')) m.setLayoutProperty('satelite', 'visibility', sat ? 'visible' : 'none');
      pintar(m.getLayer('satelite') ? sat : false);
    });
    caja.append(b);
    return caja;
  }
  onRemove() { this.caja?.remove(); }
}

/** Arroyos reales de Barranquilla (capa abierta de la Alcaldía, ver docs/datos-abiertos-barranquilla.md).
 *  Es una capa de referencia que se enciende con su botón: no entra al cálculo de riesgo ni cambia los datos de muestra. */
const CLAVE_ARROYOS = 'mapa-arroyos';
export const arroyosVisibles = () => { try { return localStorage.getItem(CLAVE_ARROYOS) === '1'; } catch { return false; } };
type MapaArroyos = {
  getLayer: (id: string) => unknown; getSource: (id: string) => unknown;
  addSource: (id: string, s: object) => void; addLayer: (c: object, antes?: string) => void;
  setLayoutProperty: (id: string, p: string, v: string) => void;
};
export function mostrarArroyos(m: MapaArroyos, ver: boolean) {
  if (ver && !m.getSource('arroyos-reales')) {
    m.addSource('arroyos-reales', { type: 'geojson', data: '/abiertos/arroyos-barranquilla.geojson', attribution: 'Arroyos: Alcaldía de Barranquilla' });
    const antes = m.getLayer('cauces-casco') ? 'cauces-casco' : undefined;
    m.addLayer({ id: 'arroyos-reales-casco', type: 'line', source: 'arroyos-reales', layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': '#ffffff', 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 2.5, 16, 7], 'line-opacity': 0.75 } }, antes);
    m.addLayer({ id: 'arroyos-reales', type: 'line', source: 'arroyos-reales', layout: { 'line-cap': 'round', 'line-join': 'round' },
      // Canalizados en azul pleno; sin canalizar (o sin dato), en azul más oscuro: son los que más preocupan en lluvia.
      paint: { 'line-color': ['match', ['get', 'estado'], ['CANALIZADO', 'VIACANAL', 'CANALETA'], '#38a3e8', 'EN EJECUCION', '#8b5cf6', '#1d4ed8'],
        'line-width': ['interpolate', ['linear'], ['zoom'], 11, 1.2, 16, 4.5] } }, antes);
  }
  for (const id of ['arroyos-reales-casco', 'arroyos-reales']) if (m.getLayer(id)) m.setLayoutProperty(id, 'visibility', ver ? 'visible' : 'none');
}

/** Botón del mapa que muestra u oculta los arroyos reales. */
export class ControlArroyos {
  private caja?: HTMLDivElement;
  onAdd(m: MapaArroyos) {
    const caja = this.caja = document.createElement('div');
    caja.className = 'maplibregl-ctrl maplibregl-ctrl-group';
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.arroyos = 'boton';
    b.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="margin:auto"><path d="M2 7c2-2 4-2 6 0s4 2 6 0 4-2 6 0M2 13c2-2 4-2 6 0s4 2 6 0 4-2 6 0M2 19c2-2 4-2 6 0s4 2 6 0 4-2 6 0"/></svg>';
    const pintar = (ver: boolean) => {
      b.setAttribute('aria-pressed', String(ver));
      b.title = ver ? 'Ocultar arroyos reales de Barranquilla' : 'Ver arroyos reales de Barranquilla';
      b.setAttribute('aria-label', b.title);
      b.style.color = ver ? '#1d4ed8' : '';
    };
    pintar(arroyosVisibles());
    b.addEventListener('click', () => {
      const ver = !arroyosVisibles();
      try { localStorage.setItem(CLAVE_ARROYOS, ver ? '1' : '0'); } catch { /* sin almacenamiento */ }
      mostrarArroyos(m, ver);
      pintar(ver);
    });
    caja.append(b);
    return caja;
  }
  onRemove() { this.caja?.remove(); }
}

export const ACENTO = '#0d9488';
export const CAUCE = '#2b86d9';

/** Trama de puntos de un color («trama-#rrggbb»): marca la franja de amenaza alta sin depender solo del color. */
export function agregarTrama(m: { addImage: (id: string, img: ImageData, o: { pixelRatio: number }) => void; hasImage: (id: string) => boolean }, color: string) {
  const nombre = `trama-${color}`;
  if (m.hasImage(nombre)) return nombre;
  const lienzo = document.createElement('canvas'); lienzo.width = lienzo.height = 16;
  const g = lienzo.getContext('2d'); if (!g) return nombre;
  g.fillStyle = color; g.globalAlpha = 0.55;
  // Dos puntos al tresbolillo: la trama se ve tejida, no en cuadrícula.
  for (const [x, y] of [[4, 4], [12, 12]]) { g.beginPath(); g.arc(x, y, 1.7, 0, Math.PI * 2); g.fill(); }
  m.addImage(nombre, g.getImageData(0, 0, 16, 16), { pixelRatio: 2 });
  return nombre;
}

/** Tono por tipo de amenaza: agua, tierra y fuego, con contraste suficiente sobre el fondo gris. */
export const COLOR_AMENAZA: Record<string, string> = {
  inundacion: '#2f7dbd',
  deslizamiento: '#a4702a',
  incendio_forestal: '#c0523f',
};
export const COLOR_AMENAZA_OTRA = '#71717a';

export const colorAmenaza: ExpressionSpecification = ['match', ['get', 'tipo_amenaza'],
  'inundacion', COLOR_AMENAZA.inundacion, 'deslizamiento', COLOR_AMENAZA.deslizamiento, 'incendio_forestal', COLOR_AMENAZA.incendio_forestal, COLOR_AMENAZA_OTRA];

/* ---------- Zonas como mancha suave ----------
   Los polígonos del reto son figuras simples (corredores rectos a lado y lado del cauce, elipses en laderas y coberturas).
   En vez de dibujar su contorno duro, cada zona se pinta como una mancha difuminada: se siembran puntos dentro del
   polígono real (cada 45 m) y una capa de calor los funde. La franja alta suma más peso y queda más intensa. */
const dentro = (x: number, y: number, anillo: number[][]) => {
  let d = false;
  for (let i = 0, j = anillo.length - 1; i < anillo.length; j = i++) {
    const [xi, yi] = anillo[i], [xj, yj] = anillo[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) d = !d;
  }
  return d;
};
const PASO_M = 45;
export function puntosCalor(zonas: GeoJSON.FeatureCollection, colorDe: (p: { id_zona?: string; tipo_amenaza?: string }) => string): GeoJSON.FeatureCollection {
  const features: GeoJSON.Feature[] = [];
  for (const f of zonas.features) {
    const p = f.properties as { elemento?: string; id_zona?: string; tipo_amenaza?: string; nivel_amenaza?: string } | null;
    if (p?.elemento !== 'zona') continue;
    const g = f.geometry;
    const anillos = g.type === 'Polygon' ? [g.coordinates[0]] : g.type === 'MultiPolygon' ? g.coordinates.map((x) => x[0]) : [];
    const color = colorDe(p), peso = p.nivel_amenaza === 'alta' ? 0.24 : 0.13;
    for (const anillo of anillos as number[][][]) {
      const xs = anillo.map((c) => c[0]), ys = anillo.map((c) => c[1]);
      const lat = (Math.min(...ys) + Math.max(...ys)) / 2;
      const dy = PASO_M / 110_574, dx = PASO_M / (111_320 * Math.cos((lat * Math.PI) / 180));
      for (let y = Math.min(...ys) + dy / 2; y < Math.max(...ys); y += dy) {
        for (let x = Math.min(...xs) + dx / 2; x < Math.max(...xs); x += dx) {
          if (dentro(x, y, anillo)) features.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [x, y] }, properties: { color, peso } });
        }
      }
    }
  }
  return { type: 'FeatureCollection', features };
}
const rgba = (hex: string, a: number) => { const n = parseInt(hex.slice(1), 16); return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`; };
/** Pintura de la capa de calor de un color: desde el zoom 12 el radio equivale a unos 150 m en el terreno;
 *  a escala de ciudad se agranda un poco para que la mancha no desaparezca. */
export const pinturaCalor = (color: string) => ({
  'heatmap-weight': ['get', 'peso'],
  'heatmap-radius': ['interpolate', ['exponential', 2], ['zoom'], 9, 3.5, 12, 8, 19, 1024],
  'heatmap-color': ['interpolate', ['linear'], ['heatmap-density'], 0, rgba(color, 0), 0.08, rgba(color, 0.06), 0.4, rgba(color, 0.3), 0.75, rgba(color, 0.5), 1, rgba(color, 0.66)],
  'heatmap-opacity': 1,
}) as unknown as Record<string, ExpressionSpecification>;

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

/** Dibuja la cifra de un grupo («cifra-c-45» clara u «cifra-o-12» oscura) con la fuente del sistema, sin red. */
export function cifraGrupo(m: { addImage: (id: string, img: ImageData, o: { pixelRatio: number }) => void; hasImage: (id: string) => boolean }, id: string) {
  if (m.hasImage(id)) return;
  const [, tono, num] = id.split('-');
  const valor = Number(num);
  const texto = valor >= 1000 ? `${(valor / 1000).toFixed(1).replace('.0', '')}k` : String(valor);
  const r = Math.max(2, Math.ceil(window.devicePixelRatio || 1));
  const w = 34, h = 16;
  const c = document.createElement('canvas'); c.width = w * r; c.height = h * r;
  const g = c.getContext('2d'); if (!g) return;
  g.scale(r, r);
  g.font = '600 11px Geist, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillStyle = tono === 'o' ? '#422006' : '#ffffff';
  g.fillText(texto, w / 2, h / 2 + 0.5);
  m.addImage(id, g.getImageData(0, 0, w * r, h * r), { pixelRatio: r });
}
