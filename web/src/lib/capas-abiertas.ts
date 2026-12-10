import * as maplibregl from 'maplibre-gl';

/* Capas reales de Barranquilla (datos abiertos; fuentes y licencias en docs/datos-abiertos-barranquilla.md).
   Son de referencia: se encienden desde el botón de capas del mapa, no entran al cálculo de riesgo y no tocan la
   muestra sintética. Cada archivo se descarga solo cuando se enciende su capa. */
interface Capa {
  id: string;
  nombre: string;
  nota: string;
  archivo: string;
  tipo: 'linea' | 'area';
  color: maplibregl.ExpressionSpecification | string;
  relleno?: maplibregl.ExpressionSpecification | number;
  punteado?: boolean;
  zoomMin?: number;
  fuente: string;
}

export const CAPAS_ABIERTAS: Capa[] = [
  { id: 'arroyos', nombre: 'Arroyos', nota: '264 tramos: canalizados, en obra y sin canalizar', archivo: 'arroyos-barranquilla.geojson', tipo: 'linea',
    color: ['match', ['get', 'clase'], 'canalizado', '#38a3e8', 'en obra', '#8b5cf6', '#1d4ed8'], fuente: 'Alcaldía de Barranquilla' },
  { id: 'barrios', nombre: 'Barrios', nota: '189 barrios del POT; en verde, los que tienen plan comunitario de riesgo', archivo: 'barrios-barranquilla.geojson', tipo: 'area',
    color: ['match', ['get', 'clase'], 'con plan', '#0d9488', '#64748b'], relleno: ['match', ['get', 'clase'], 'con plan', 0.22, 0.02], fuente: 'Alcaldía de Barranquilla (POT)' },
  { id: 'sectores', nombre: 'Sectores', nota: '1.202 sectores dentro de los barrios (se ven al acercar)', archivo: 'sectores-barranquilla.geojson', tipo: 'area',
    color: '#a16207', relleno: 0.01, zoomMin: 12.5, fuente: 'Secretaría de Salud de Barranquilla' },
  { id: 'proteccion', nombre: 'Suelo de protección y cuencas', nota: 'Suelo de protección del POT y zonas de manejo de la cuenca Mallorquín', archivo: 'proteccion-barranquilla.geojson', tipo: 'area',
    color: ['match', ['get', 'clase'], 'cuenca', '#0e7490', '#15803d'], relleno: 0.2, fuente: 'Alcaldía de Barranquilla (POT, POMCA 2007)' },
  { id: 'cienagas', nombre: 'Ciénagas y cuerpos de agua', nota: 'Ciénagas del entorno de la ciudad', archivo: 'cienagas-barranquilla.geojson', tipo: 'area',
    color: '#0284c7', relleno: 0.35, fuente: 'Alcaldía de Barranquilla (POT)' },
  { id: 'perimetro', nombre: 'Perímetro urbano', nota: 'Suelo urbano, de expansión y rural', archivo: 'perimetro-barranquilla.geojson', tipo: 'area',
    color: '#111827', relleno: 0, punteado: true, fuente: 'Alcaldía de Barranquilla (POT)' },
];

const CLAVE = 'mapa-capas';
export function capasEncendidas(): Set<string> {
  try {
    const v = JSON.parse(localStorage.getItem(CLAVE) ?? 'null');
    if (Array.isArray(v)) return new Set(v.filter((x) => CAPAS_ABIERTAS.some((c) => c.id === x)));
    return new Set(localStorage.getItem('mapa-arroyos') === '1' ? ['arroyos'] : []); // elección de la versión anterior
  } catch { return new Set(); }
}
const guardar = (s: Set<string>) => { try { localStorage.setItem(CLAVE, JSON.stringify([...s])); } catch { /* sin almacenamiento: vale para esta vista */ } };

const idsDe = (c: Capa) => (c.tipo === 'linea' ? [`ab-${c.id}-casco`, `ab-${c.id}`] : [`ab-${c.id}`, `ab-${c.id}-borde`]);

export function mostrarCapa(m: maplibregl.Map, c: Capa, ver: boolean) {
  const fuente = `ab-${c.id}`;
  if (ver && !m.getSource(fuente)) {
    m.addSource(fuente, { type: 'geojson', data: `/abiertos/${c.archivo}`, attribution: `${c.nombre}: ${c.fuente}` });
    // Debajo de zonas, cauces e inmuebles de AlertMe; los arroyos, encima de las áreas.
    const antes = c.tipo === 'linea' ? (m.getLayer('cauces-casco') ? 'cauces-casco' : undefined) : (m.getLayer('zona-relleno') ? 'zona-relleno' : undefined);
    const minzoom = c.zoomMin ?? 0;
    if (c.tipo === 'linea') {
      m.addLayer({ id: `ab-${c.id}-casco`, type: 'line', source: fuente, minzoom, layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#ffffff', 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 2.5, 16, 7], 'line-opacity': 0.75 } }, antes);
      m.addLayer({ id: `ab-${c.id}`, type: 'line', source: fuente, minzoom, layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': c.color, 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 1.2, 16, 4.5] } }, antes);
    } else {
      m.addLayer({ id: `ab-${c.id}`, type: 'fill', source: fuente, minzoom, paint: { 'fill-color': c.color, 'fill-opacity': c.relleno ?? 0.1 } }, antes);
      m.addLayer({ id: `ab-${c.id}-borde`, type: 'line', source: fuente, minzoom, layout: { 'line-join': 'round' },
        paint: { 'line-color': c.color, 'line-width': c.punteado ? 2 : 1.1, 'line-opacity': 0.85, ...(c.punteado ? { 'line-dasharray': [3, 2] } : {}) } }, antes);
    }
  }
  for (const id of idsDe(c)) if (m.getLayer(id)) m.setLayoutProperty(id, 'visibility', ver ? 'visible' : 'none');
}

/** Ficha del elemento real bajo el clic (el de la capa más específica): nombre, detalle y, en barrios con plan
 *  comunitario de gestión del riesgo, sus puntos de encuentro y rutas de evacuación. */
function fichaAlClic(m: maplibregl.Map) {
  const orden = ['arroyos', 'sectores', 'cienagas', 'proteccion', 'barrios', 'perimetro'];
  m.on('click', (e) => {
    const capas = orden.map((id) => `ab-${id}`).filter((id) => m.getLayer(id) && m.getLayoutProperty(id, 'visibility') !== 'none');
    if (!capas.length) return;
    const margen = 4;
    const caja: [maplibregl.PointLike, maplibregl.PointLike] = [[e.point.x - margen, e.point.y - margen], [e.point.x + margen, e.point.y + margen]];
    const halladas = m.queryRenderedFeatures(caja, { layers: capas });
    const f = capas.map((id) => halladas.find((x) => x.layer.id === id)).find(Boolean);
    const p = f?.properties as Record<string, string> | undefined;
    if (!p) return;
    const cont = document.createElement('div');
    cont.style.cssText = 'font-size:12px;line-height:1.35;color:#111827';
    const linea = (texto: string, fuerte = false) => {
      const d = document.createElement(fuerte ? 'strong' : 'div');
      d.textContent = texto; if (fuerte) d.style.display = 'block';
      cont.append(d);
    };
    linea(p.nombre || 'Sin nombre', true);
    if (p.detalle) linea(p.detalle);
    if (p.plan_encuentro) {
      linea(`Plan comunitario de gestión del riesgo${p.plan_fecha ? ` (${p.plan_fecha})` : ''}`, true);
      linea(`Puntos de encuentro: ${p.plan_encuentro}`);
      if (p.plan_rutas) linea(`Rutas de evacuación: ${p.plan_rutas}`);
    }
    new maplibregl.Popup({ closeButton: false, maxWidth: '300px' }).setLngLat(e.lngLat).setDOMContent(cont).addTo(m);
  });
}

/** Botón del mapa con la lista de capas reales para encender o apagar. La elección se recuerda en el equipo. */
export class ControlCapas implements maplibregl.IControl {
  private caja?: HTMLDivElement;
  onAdd(m: maplibregl.Map) {
    const caja = this.caja = document.createElement('div');
    caja.className = 'maplibregl-ctrl maplibregl-ctrl-group';
    caja.style.position = 'relative';
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.capas = 'boton';
    b.title = 'Capas reales de Barranquilla';
    b.setAttribute('aria-label', b.title);
    b.setAttribute('aria-expanded', 'false');
    b.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="margin:auto"><path d="m12 3 9 5-9 5-9-5 9-5z"/><path d="m3 13 9 5 9-5"/><path d="m3 17.5 9 5 9-5" opacity=".55"/></svg>';
    const panel = document.createElement('div');
    panel.dataset.capas = 'panel';
    panel.hidden = true;
    panel.style.cssText = 'position:absolute;right:calc(100% + 8px);bottom:0;width:250px;max-width:70vw;padding:10px 12px;border-radius:10px;background:#fff;color:#111827;box-shadow:0 4px 18px rgba(0,0,0,.22);font-size:12px;line-height:1.3;text-align:left;cursor:default';
    const titulo = document.createElement('div');
    titulo.textContent = 'Barranquilla real (datos abiertos)';
    titulo.style.cssText = 'font-weight:600;margin-bottom:6px';
    panel.append(titulo);
    const encendidas = capasEncendidas();
    const pintar = () => { b.style.color = encendidas.size ? '#0d9488' : ''; };
    for (const c of CAPAS_ABIERTAS) {
      const fila = document.createElement('label');
      fila.style.cssText = 'display:flex;gap:8px;align-items:flex-start;padding:4px 0;cursor:pointer';
      const caja2 = document.createElement('input');
      caja2.type = 'checkbox'; caja2.checked = encendidas.has(c.id); caja2.dataset.capa = c.id;
      caja2.style.cssText = 'margin-top:2px;flex:none';
      const texto = document.createElement('span');
      const nombre = document.createElement('span'); nombre.textContent = c.nombre; nombre.style.cssText = 'display:block;font-weight:500';
      const nota = document.createElement('span'); nota.textContent = c.nota; nota.style.cssText = 'display:block;color:#6b7280;font-size:11px';
      texto.append(nombre, nota);
      fila.append(caja2, texto);
      caja2.addEventListener('change', () => {
        if (caja2.checked) encendidas.add(c.id); else encendidas.delete(c.id);
        guardar(encendidas); mostrarCapa(m, c, caja2.checked); pintar();
        // Mientras baja el archivo de la capa, la fila lo dice.
        if (caja2.checked && !m.isSourceLoaded(`ab-${c.id}`)) {
          nota.textContent = 'Cargando la capa…';
          const listo = () => { if (!m.getSource(`ab-${c.id}`) || m.isSourceLoaded(`ab-${c.id}`)) { nota.textContent = c.nota; m.off('sourcedata', listo); } };
          m.on('sourcedata', listo);
        } else nota.textContent = c.nota;
      });
      panel.append(fila);
    }
    const pie = document.createElement('div');
    pie.textContent = 'Referencia: no cambian el cálculo de riesgo ni los datos de muestra.';
    pie.style.cssText = 'margin-top:6px;color:#6b7280;font-size:11px';
    panel.append(pie);
    b.addEventListener('click', () => { panel.hidden = !panel.hidden; b.setAttribute('aria-expanded', String(!panel.hidden)); });
    pintar();
    caja.append(b, panel);
    const alCargar = () => { for (const c of CAPAS_ABIERTAS) if (encendidas.has(c.id)) mostrarCapa(m, c, true); };
    if (m.loaded()) alCargar(); else m.once('load', alCargar);
    fichaAlClic(m);
    return caja;
  }
  onRemove() { this.caja?.remove(); }
}
