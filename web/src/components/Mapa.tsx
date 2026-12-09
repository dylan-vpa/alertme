import { useEffect, useMemo, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import type { GeoJSONSource, StyleSpecification, ExpressionSpecification } from 'maplibre-gl';
import type { InmuebleRiesgo } from '@/lib/types';
import { AMENAZA, NIVEL, n, pt } from '@/lib/dominio';
import { EtiquetaNivel } from './ui/nivel';

// Fondo: teselas raster de OpenStreetMap (libres, sin clave), desaturadas para el tema claro. Sin internet queda
// la capa de fondo lisa y las zonas e inmuebles se siguen viendo, porque son capas vectoriales locales.
const ESTILO: StyleSpecification = {
  version: 8,
  sources: {
    base: {
      type: 'raster', tileSize: 256, maxzoom: 19,
      tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
      attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    },
  },
  layers: [
    { id: 'fondo', type: 'background', paint: { 'background-color': '#f4f4f5' } },
    { id: 'base', type: 'raster', source: 'base', paint: { 'raster-opacity': 0.75, 'raster-saturation': -0.9, 'raster-contrast': -0.1, 'raster-brightness-min': 0.1 } },
  ],
};

const colorNivel: ExpressionSpecification = ['match', ['get', 'nivel'], 'critico', NIVEL.critico.color, 'alto', NIVEL.alto.color, 'medio', NIVEL.medio.color, NIVEL.bajo.color];

interface Props {
  zonas: GeoJSON.FeatureCollection | null;
  inmuebles?: InmuebleRiesgo[];
  coloresZona?: Record<string, string>;
  zonasAlerta?: string[];
  zonaActiva?: string | null;
  seleccionado?: string | null;
  alInmueble?: (id: string) => void;
  alZona?: (id: string) => void;
  descripcionZona?: (id: string) => React.ReactNode;
  /** Encuadre pedido desde fuera (chat): cambia `n` para volver a aplicarlo. */
  encuadre?: { bbox?: [number, number, number, number]; centro?: [number, number]; zoom?: number; n: number } | null;
  zonasResaltadas?: string[];
  colorAlerta?: string;
  pulsoCriticos?: boolean;
  seguirSeleccion?: boolean;
  rellenoIzquierdo?: number;
  /** Propagación (chat): origen con pulso, cauce con trazo que avanza y viviendas escalonadas por salto. */
  propagacion?: { geojson: GeoJSON.FeatureCollection; n: number } | null;
}

type Hover = { x: number; y: number; tipo: 'inmueble'; d: InmuebleRiesgo } | { x: number; y: number; tipo: 'zona'; id: string; nombre: string; amenaza: string } | null;

export function Mapa({ zonas, inmuebles, coloresZona, zonasAlerta, zonaActiva, seleccionado, alInmueble, alZona, descripcionZona, encuadre, zonasResaltadas, colorAlerta = '#f59e0b', pulsoCriticos, seguirSeleccion = true, rellenoIzquierdo, propagacion }: Props) {
  const movReducido = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const div = useRef<HTMLDivElement>(null);
  const mapa = useRef<maplibregl.Map | null>(null);
  const [listo, setListo] = useState(false);
  const [hover, setHover] = useState<Hover>(null);
  const cb = useRef({ alInmueble, alZona });
  cb.current = { alInmueble, alZona };
  const porId = useMemo(() => new Map((inmuebles ?? []).map((x) => [x.id_inmueble, x])), [inmuebles]);
  const porIdRef = useRef(porId); porIdRef.current = porId;

  // Crear el mapa una sola vez
  useEffect(() => {
    if (!div.current) return;
    const m = new maplibregl.Map({
      container: div.current, style: ESTILO, center: [-74.8, 10.965], zoom: 12.3,
      attributionControl: { compact: true }, dragRotate: false, pitchWithRotate: false,
    });
    m.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'bottom-right');
    m.on('load', () => {
      m.resize();
      const vacio: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };
      m.addSource('zonas', { type: 'geojson', data: vacio });
      m.addSource('inmuebles', { type: 'geojson', data: vacio });

      const esZona: ExpressionSpecification = ['==', ['get', 'elemento'], 'zona'];
      m.addLayer({ id: 'zona-relleno', type: 'fill', source: 'zonas', filter: esZona,
        paint: { 'fill-color': '#52525b', 'fill-opacity': ['case', ['==', ['get', 'nivel_amenaza'], 'alta'], 0.16, 0.07] } });
      m.addLayer({ id: 'zona-borde', type: 'line', source: 'zonas', filter: esZona,
        paint: { 'line-color': '#3f3f46', 'line-opacity': ['case', ['==', ['get', 'nivel_amenaza'], 'alta'], 0.7, 0.35], 'line-width': ['case', ['==', ['get', 'nivel_amenaza'], 'alta'], 1.4, 1], 'line-dasharray': [1, 0] } });
      m.addLayer({ id: 'zona-activa', type: 'line', source: 'zonas', filter: ['==', ['get', 'id_zona'], ''],
        paint: { 'line-color': '#0d9488', 'line-width': 2.6 } });
      m.addLayer({ id: 'zona-resaltada', type: 'line', source: 'zonas', filter: ['==', ['get', 'id_zona'], ''],
        paint: { 'line-color': '#0d9488', 'line-width': 2.4, 'line-opacity': 0.9 } });
      m.addLayer({ id: 'zona-alerta', type: 'fill', source: 'zonas', filter: ['==', ['get', 'id_zona'], ''],
        paint: { 'fill-color': '#f59e0b', 'fill-opacity': 0.28 } });
      m.addLayer({ id: 'zona-alerta-borde', type: 'line', source: 'zonas', filter: ['==', ['get', 'id_zona'], ''],
        paint: { 'line-color': '#b45309', 'line-width': 2.6 } });
      m.addLayer({ id: 'cauces', type: 'line', source: 'zonas', filter: ['==', ['get', 'elemento'], 'cauce'],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#0ea5e9', 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 1.5, 16, 5], 'line-opacity': 0.8 } });

      m.addSource('prop', { type: 'geojson', data: vacio });
      m.addLayer({ id: 'prop-linea-fondo', type: 'line', source: 'prop', filter: ['==', ['get', '_k'], 'linea'],
        layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#dc2626', 'line-width': 6, 'line-opacity': 0.18 } });
      m.addLayer({ id: 'prop-linea', type: 'line', source: 'prop', filter: ['==', ['get', '_k'], 'linea'],
        layout: { 'line-cap': 'butt', 'line-join': 'round' }, paint: { 'line-color': '#dc2626', 'line-width': 3, 'line-dasharray': [0, 4, 3] } });
      m.addLayer({ id: 'inm-halo', type: 'circle', source: 'inmuebles', filter: ['==', ['get', 'nivel'], 'critico'],
        paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 11, 5, 16, 16], 'circle-color': NIVEL.critico.color, 'circle-opacity': 0.16, 'circle-blur': 0.4 } });
      m.addLayer({ id: 'inm', type: 'circle', source: 'inmuebles',
        paint: {
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 11, ['+', 1.2, ['*', 0.12, ['get', 'personas']]], 13, ['+', 2, ['*', 0.2, ['get', 'personas']]], 16, ['+', 4, ['*', 0.5, ['get', 'personas']]]],
          'circle-color': colorNivel, 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 0.9,
          'circle-opacity': ['interpolate', ['linear'], ['zoom'], 11, 0.85, 15, 1],
        } });
      m.addLayer({ id: 'prop-viv', type: 'circle', source: 'prop', filter: ['all', ['==', ['get', '_k'], 'viv'], ['<=', ['get', '_s'], 0]],
        paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 11, 3.5, 16, 9], 'circle-color': '#dc2626', 'circle-opacity': 0.85, 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 1.2 } });
      m.addLayer({ id: 'prop-origen-pulso', type: 'circle', source: 'prop', filter: ['==', ['get', '_k'], 'origen'],
        paint: { 'circle-radius': 14, 'circle-color': '#dc2626', 'circle-opacity': 0.25 } });
      m.addLayer({ id: 'prop-origen', type: 'circle', source: 'prop', filter: ['==', ['get', '_k'], 'origen'],
        paint: { 'circle-radius': 6, 'circle-color': '#dc2626', 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 2 } });
      m.addLayer({ id: 'inm-sel', type: 'circle', source: 'inmuebles', filter: ['==', ['get', 'id'], ''],
        paint: { 'circle-radius': 11, 'circle-color': 'transparent', 'circle-stroke-color': '#18181b', 'circle-stroke-width': 2.4 } });

      m.on('mousemove', 'inm', (e) => {
        const f = e.features?.[0]; if (!f) return;
        const d = porIdRef.current.get(String(f.properties.id)); if (!d) return;
        m.getCanvas().style.cursor = 'pointer';
        setHover({ x: e.point.x, y: e.point.y, tipo: 'inmueble', d });
      });
      m.on('mouseleave', 'inm', () => { m.getCanvas().style.cursor = ''; setHover(null); });
      m.on('click', 'inm', (e) => { const f = e.features?.[0]; if (f) cb.current.alInmueble?.(String(f.properties.id)); });
      m.on('mousemove', 'zona-relleno', (e) => {
        if (m.queryRenderedFeatures(e.point, { layers: ['inm'] }).length) return;
        const p = e.features?.[0]?.properties; if (!p) return;
        if (cb.current.alZona) m.getCanvas().style.cursor = 'pointer';
        setHover({ x: e.point.x, y: e.point.y, tipo: 'zona', id: p.id_zona, nombre: p.nombre_zona, amenaza: p.tipo_amenaza });
      });
      m.on('mouseleave', 'zona-relleno', () => { m.getCanvas().style.cursor = ''; setHover((h) => (h?.tipo === 'zona' ? null : h)); });
      m.on('click', 'zona-relleno', (e) => {
        if (m.queryRenderedFeatures(e.point, { layers: ['inm'] }).length) return;
        const p = e.features?.[0]?.properties; if (p) cb.current.alZona?.(p.id_zona);
      });
      setListo(true);
    });
    mapa.current = m;
    if (import.meta.env.DEV) (window as unknown as { __mapa: unknown }).__mapa = m;
    const ro = new ResizeObserver(() => m.resize());
    ro.observe(div.current);
    return () => { ro.disconnect(); m.remove(); mapa.current = null; };
  }, []);

  // Zonas
  useEffect(() => {
    const m = mapa.current; if (!m || !listo || !zonas) return;
    (m.getSource('zonas') as GeoJSONSource).setData(zonas);
    const b = new maplibregl.LngLatBounds();
    zonas.features.forEach((f) => {
      const g = f.geometry;
      const pts = g.type === 'Polygon' ? g.coordinates.flat() : g.type === 'LineString' ? g.coordinates : g.type === 'MultiPolygon' ? g.coordinates.flat(2) : [];
      pts.forEach((p) => b.extend(p as [number, number]));
    });
    if (!b.isEmpty()) m.fitBounds(b, { padding: { top: 40, bottom: 40, left: rellenoIzquierdo ?? ((div.current?.clientWidth ?? 0) > 900 ? 360 : 40), right: 40 }, duration: 0 });
  }, [zonas, listo]);

  // Relleno de zona: por defecto amenaza; con coloresZona, coroplético (vista pública)
  useEffect(() => {
    const m = mapa.current; if (!m || !listo) return;
    const entradas = Object.entries(coloresZona ?? {});
    if (entradas.length) {
      m.setPaintProperty('zona-relleno', 'fill-color', ['match', ['get', 'id_zona'], ...entradas.flat(), '#a1a1aa'] as unknown as ExpressionSpecification);
      m.setPaintProperty('zona-relleno', 'fill-opacity', ['case', ['==', ['get', 'nivel_amenaza'], 'alta'], 0.45, 0.32]);
      m.setPaintProperty('zona-borde', 'line-color', ['match', ['get', 'id_zona'], ...entradas.flat(), '#71717a'] as unknown as ExpressionSpecification);
    } else {
      m.setPaintProperty('zona-relleno', 'fill-color', '#52525b');
      m.setPaintProperty('zona-relleno', 'fill-opacity', ['case', ['==', ['get', 'nivel_amenaza'], 'alta'], 0.16, 0.07]);
      m.setPaintProperty('zona-borde', 'line-color', '#3f3f46');
    }
  }, [coloresZona, listo]);

  // Inmuebles
  useEffect(() => {
    const m = mapa.current; if (!m || !listo) return;
    const fc: GeoJSON.FeatureCollection = {
      type: 'FeatureCollection',
      features: [...(inmuebles ?? [])].sort((a, b) => b.posicion - a.posicion).map((x) => ({
        type: 'Feature', geometry: { type: 'Point', coordinates: [x.lon, x.lat] },
        properties: { id: x.id_inmueble, nivel: x.nivel, personas: x.num_personas },
      })),
    };
    (m.getSource('inmuebles') as GeoJSONSource).setData(fc);
  }, [inmuebles, listo]);

  useEffect(() => {
    const m = mapa.current; if (!m || !listo) return;
    m.setFilter('inm-sel', ['==', ['get', 'id'], seleccionado ?? '']);
    const x = seleccionado ? porId.get(seleccionado) : null;
    if (x && seguirSeleccion) m.easeTo({ center: [x.lon, x.lat], zoom: Math.max(m.getZoom(), 14.5), duration: 600, offset: [-200, 0] });
  }, [seleccionado, listo, porId, seguirSeleccion]);

  useEffect(() => {
    const m = mapa.current; if (!m || !listo) return;
    m.setFilter('zona-activa', ['all', ['==', ['get', 'elemento'], 'zona'], ['==', ['get', 'id_zona'], zonaActiva ?? '']]);
  }, [zonaActiva, listo]);

  // Zonas en alerta por lluvia, con un pulso suave (se apaga con movimiento reducido)
  useEffect(() => {
    const m = mapa.current; if (!m || !listo) return;
    const f: ExpressionSpecification = ['all', ['==', ['get', 'elemento'], 'zona'], ['in', ['get', 'id_zona'], ['literal', zonasAlerta ?? []]]];
    m.setFilter('zona-alerta', f); m.setFilter('zona-alerta-borde', f);
    m.setPaintProperty('zona-alerta', 'fill-color', colorAlerta); m.setPaintProperty('zona-alerta-borde', 'line-color', colorAlerta);
    if (!zonasAlerta?.length || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let raf = 0;
    const t0 = performance.now();
    const paso = (t: number) => {
      const k = (Math.sin((t - t0) / 420) + 1) / 2;
      m.setPaintProperty('zona-alerta', 'fill-opacity', 0.16 + 0.2 * k);
      m.setPaintProperty('zona-alerta-borde', 'line-opacity', 0.5 + 0.5 * k);
      raf = requestAnimationFrame(paso);
    };
    raf = requestAnimationFrame(paso);
    return () => cancelAnimationFrame(raf);
  }, [zonasAlerta, listo, colorAlerta]);

  // Zonas resaltadas (filtro del chat)
  useEffect(() => {
    const m = mapa.current; if (!m || !listo) return;
    m.setFilter('zona-resaltada', ['all', ['==', ['get', 'elemento'], 'zona'], ['in', ['get', 'id_zona'], ['literal', zonasResaltadas ?? []]]]);
  }, [zonasResaltadas, listo]);

  // Encuadre pedido por el chat: fitBounds a una caja o flyTo a un punto
  useEffect(() => {
    const m = mapa.current; if (!m || !listo || !encuadre) return;
    const duration = movReducido() ? 0 : 1400;
    if (encuadre.centro) m.flyTo({ center: encuadre.centro, zoom: encuadre.zoom ?? 16, duration, essential: true });
    else if (encuadre.bbox) m.fitBounds([[encuadre.bbox[0], encuadre.bbox[1]], [encuadre.bbox[2], encuadre.bbox[3]]], { padding: 48, duration, maxZoom: 15.5 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [encuadre?.n, listo]);

  // Propagación: normaliza el geojson (origen / línea / vivienda con su salto) y lo anima
  useEffect(() => {
    const m = mapa.current; if (!m || !listo) return;
    const fuente = m.getSource('prop') as GeoJSONSource | undefined; if (!fuente) return;
    const feats = (propagacion?.geojson?.features ?? []).map((f) => {
      const p = (f.properties ?? {}) as Record<string, unknown>;
      const tipo = String(p.tipo ?? p.rol ?? p.elemento ?? '').toLowerCase();
      const linea = f.geometry?.type === 'LineString' || f.geometry?.type === 'MultiLineString';
      const _k = linea ? 'linea' : tipo.includes('origen') || p.origen === true ? 'origen' : 'viv';
      return { ...f, properties: { ...p, _k, _s: Number(p.salto ?? 1) || 1 } };
    });
    fuente.setData({ type: 'FeatureCollection', features: feats } as GeoJSON.FeatureCollection);
    if (!feats.length) return;
    const maxSalto = Math.max(1, ...feats.filter((f) => f.properties._k === 'viv').map((f) => f.properties._s));
    const filtroViv = (k: number) => m.setFilter('prop-viv', ['all', ['==', ['get', '_k'], 'viv'], ['<=', ['get', '_s'], k]]);
    if (movReducido()) { filtroViv(maxSalto); return; }
    // Viviendas escalonadas por salto
    const timers: number[] = [];
    filtroViv(0);
    for (let k = 1; k <= maxSalto; k++) timers.push(window.setTimeout(() => filtroViv(k), 700 + k * 650));
    // Trazo que avanza (patrón de guiones desplazado) y pulso del origen
    const pasos = [[0, 4, 3], [0.5, 4, 2.5], [1, 4, 2], [1.5, 4, 1.5], [2, 4, 1], [2.5, 4, 0.5], [3, 4, 0], [0, 0.5, 3, 3.5], [0, 1, 3, 3], [0, 1.5, 3, 2.5], [0, 2, 3, 2], [0, 2.5, 3, 1.5], [0, 3, 3, 1], [0, 3.5, 3, 0.5]];
    let raf = 0, i = -1; const t0 = performance.now();
    const paso = (t: number) => {
      const j = Math.floor((t - t0) / 70) % pasos.length;
      if (j !== i) { i = j; m.setPaintProperty('prop-linea', 'line-dasharray', pasos[j]); }
      const k = ((t - t0) % 1600) / 1600;
      m.setPaintProperty('prop-origen-pulso', 'circle-radius', 6 + 16 * k);
      m.setPaintProperty('prop-origen-pulso', 'circle-opacity', 0.35 * (1 - k));
      raf = requestAnimationFrame(paso);
    };
    raf = requestAnimationFrame(paso);
    return () => { cancelAnimationFrame(raf); timers.forEach(clearTimeout); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [propagacion?.n, listo]);

  // Pulso sobrio en el halo de los inmuebles críticos
  useEffect(() => {
    const m = mapa.current; if (!m || !listo || !pulsoCriticos || movReducido()) return;
    let raf = 0; const t0 = performance.now();
    const paso = (t: number) => {
      const k = (Math.sin((t - t0) / 600) + 1) / 2;
      m.setPaintProperty('inm-halo', 'circle-opacity', 0.08 + 0.22 * k);
      raf = requestAnimationFrame(paso);
    };
    raf = requestAnimationFrame(paso);
    return () => cancelAnimationFrame(raf);
  }, [pulsoCriticos, listo]);

  return (
    <div className="relative h-full w-full overflow-hidden bg-muted">
      <div ref={div} className="!absolute inset-0" role="region" aria-label="Mapa de zonas de amenaza e inmuebles" />
      {hover && (
        <div className="pointer-events-none absolute z-10 max-w-64 -translate-x-1/2 -translate-y-[calc(100%+14px)] rounded-lg border bg-popover/95 px-3 py-2 text-sm text-popover-foreground shadow-md backdrop-blur"
          style={{ left: hover.x, top: hover.y }}>
          {hover.tipo === 'inmueble' ? (
            <>
              <div className="flex items-center justify-between gap-3">
                <span className="font-medium">{hover.d.barrio}</span>
                <span className="titulo num text-lg leading-none">{pt(hover.d.puntaje)}</span>
              </div>
              <div className="mt-1 flex items-center gap-2 text-xs text-tinta-3">
                <EtiquetaNivel nivel={hover.d.nivel} tam="sm" />
                <span>{n(hover.d.num_personas)} personas</span>
              </div>
            </>
          ) : (
            <>
              <div className="font-medium">{hover.nombre}</div>
              <div className="text-xs text-tinta-3">{AMENAZA[hover.amenaza] ?? hover.amenaza}</div>
              {descripcionZona?.(hover.id)}
            </>
          )}
        </div>
      )}
    </div>
  );
}
