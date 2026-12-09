import { useEffect, useMemo, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import type { GeoJSONSource, StyleSpecification, ExpressionSpecification } from 'maplibre-gl';
import type { InmuebleRiesgo } from '@/lib/types';
import { AMENAZA, NIVEL, n, pt } from '@/lib/dominio';
import { EtiquetaNivel } from './ui/nivel';

// Fondo: teselas raster de OpenStreetMap (libres, sin clave), oscurecidas para el tema nocturno. Sin internet queda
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
    { id: 'fondo', type: 'background', paint: { 'background-color': '#0a1628' } },
    { id: 'base', type: 'raster', source: 'base', paint: { 'raster-opacity': 0.42, 'raster-saturation': -0.85, 'raster-contrast': 0.15, 'raster-brightness-max': 0.42, 'raster-brightness-min': 0.02 } },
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
}

type Hover = { x: number; y: number; tipo: 'inmueble'; d: InmuebleRiesgo } | { x: number; y: number; tipo: 'zona'; id: string; nombre: string; amenaza: string } | null;

export function Mapa({ zonas, inmuebles, coloresZona, zonasAlerta, zonaActiva, seleccionado, alInmueble, alZona, descripcionZona }: Props) {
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
        paint: { 'fill-color': '#9a8cff', 'fill-opacity': ['case', ['==', ['get', 'nivel_amenaza'], 'alta'], 0.2, 0.09] } });
      m.addLayer({ id: 'zona-borde', type: 'line', source: 'zonas', filter: esZona,
        paint: { 'line-color': '#b4a9ff', 'line-opacity': ['case', ['==', ['get', 'nivel_amenaza'], 'alta'], 0.75, 0.4], 'line-width': ['case', ['==', ['get', 'nivel_amenaza'], 'alta'], 1.4, 1], 'line-dasharray': [1, 0] } });
      m.addLayer({ id: 'zona-activa', type: 'line', source: 'zonas', filter: ['==', ['get', 'id_zona'], ''],
        paint: { 'line-color': '#5ee6c0', 'line-width': 2.2 } });
      m.addLayer({ id: 'zona-alerta', type: 'fill', source: 'zonas', filter: ['==', ['get', 'id_zona'], ''],
        paint: { 'fill-color': '#f6c945', 'fill-opacity': 0.28 } });
      m.addLayer({ id: 'zona-alerta-borde', type: 'line', source: 'zonas', filter: ['==', ['get', 'id_zona'], ''],
        paint: { 'line-color': '#f6c945', 'line-width': 2.6 } });
      m.addLayer({ id: 'cauces', type: 'line', source: 'zonas', filter: ['==', ['get', 'elemento'], 'cauce'],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#48c6ff', 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 1.5, 16, 5], 'line-opacity': 0.9 } });

      m.addLayer({ id: 'inm-halo', type: 'circle', source: 'inmuebles', filter: ['==', ['get', 'nivel'], 'critico'],
        paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 11, 5, 16, 16], 'circle-color': NIVEL.critico.color, 'circle-opacity': 0.18, 'circle-blur': 0.4 } });
      m.addLayer({ id: 'inm', type: 'circle', source: 'inmuebles',
        paint: {
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 11, ['+', 1.2, ['*', 0.12, ['get', 'personas']]], 13, ['+', 2, ['*', 0.2, ['get', 'personas']]], 16, ['+', 4, ['*', 0.5, ['get', 'personas']]]],
          'circle-color': colorNivel, 'circle-stroke-color': '#06101d', 'circle-stroke-width': 0.8,
          'circle-opacity': ['interpolate', ['linear'], ['zoom'], 11, 0.85, 15, 1],
        } });
      m.addLayer({ id: 'inm-sel', type: 'circle', source: 'inmuebles', filter: ['==', ['get', 'id'], ''],
        paint: { 'circle-radius': 11, 'circle-color': 'transparent', 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 2.2 } });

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
    if (!b.isEmpty()) m.fitBounds(b, { padding: { top: 40, bottom: 40, left: (div.current?.clientWidth ?? 0) > 900 ? 360 : 40, right: 40 }, duration: 0 });
  }, [zonas, listo]);

  // Relleno de zona: por defecto amenaza; con coloresZona, coroplético (vista pública)
  useEffect(() => {
    const m = mapa.current; if (!m || !listo) return;
    const entradas = Object.entries(coloresZona ?? {});
    if (entradas.length) {
      m.setPaintProperty('zona-relleno', 'fill-color', ['match', ['get', 'id_zona'], ...entradas.flat(), '#9a8cff'] as unknown as ExpressionSpecification);
      m.setPaintProperty('zona-relleno', 'fill-opacity', ['case', ['==', ['get', 'nivel_amenaza'], 'alta'], 0.5, 0.3]);
      m.setPaintProperty('zona-borde', 'line-color', ['match', ['get', 'id_zona'], ...entradas.flat(), '#b4a9ff'] as unknown as ExpressionSpecification);
    } else {
      m.setPaintProperty('zona-relleno', 'fill-color', '#9a8cff');
      m.setPaintProperty('zona-relleno', 'fill-opacity', ['case', ['==', ['get', 'nivel_amenaza'], 'alta'], 0.2, 0.09]);
      m.setPaintProperty('zona-borde', 'line-color', '#b4a9ff');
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
    if (x) m.easeTo({ center: [x.lon, x.lat], zoom: Math.max(m.getZoom(), 14.5), duration: 600, offset: [-200, 0] });
  }, [seleccionado, listo, porId]);

  useEffect(() => {
    const m = mapa.current; if (!m || !listo) return;
    m.setFilter('zona-activa', ['all', ['==', ['get', 'elemento'], 'zona'], ['==', ['get', 'id_zona'], zonaActiva ?? '']]);
  }, [zonaActiva, listo]);

  // Zonas en alerta por lluvia, con un pulso suave (se apaga con movimiento reducido)
  useEffect(() => {
    const m = mapa.current; if (!m || !listo) return;
    const f: ExpressionSpecification = ['all', ['==', ['get', 'elemento'], 'zona'], ['in', ['get', 'id_zona'], ['literal', zonasAlerta ?? []]]];
    m.setFilter('zona-alerta', f); m.setFilter('zona-alerta-borde', f);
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
  }, [zonasAlerta, listo]);

  return (
    <div className="relative h-full w-full overflow-hidden bg-noche-900">
      <div ref={div} className="!absolute inset-0" role="region" aria-label="Mapa de zonas de amenaza e inmuebles" />
      {hover && (
        <div className="pointer-events-none absolute z-10 max-w-64 -translate-x-1/2 -translate-y-[calc(100%+14px)] rounded-lg border border-white/10 bg-noche-850/95 px-3 py-2 text-sm shadow-xl backdrop-blur"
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
