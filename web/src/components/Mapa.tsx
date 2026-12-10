import { useEffect, useMemo, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import type { GeoJSONSource, ExpressionSpecification, MapLayerMouseEvent } from 'maplibre-gl';
import type { InmuebleRiesgo, Nivel } from '@/lib/types';
import { AMENAZA, NIVEL, NIVELES, n, pt } from '@/lib/dominio';
import { ACENTO, CAUCE, COLOR_AMENAZA, COLOR_AMENAZA_OTRA, ESTILO_MAPA, RANGO, estiloEnLinea, agregarIconosNivel, pinturaCalor, puntosCalor, cifraGrupo, colorAmenaza, colorRango, estiloLocal, ATRIBUCION_SATELITE, ControlArroyos, ControlSatelite, arroyosVisibles, mostrarArroyos, URL_SATELITE, fondoSatelital } from '@/lib/mapa-estilo';
import type { StyleSpecification } from 'maplibre-gl';

// Fondo del mapa: si el servidor tiene el fondo de calles local (data/basemap), se usa ese y el mapa funciona sin internet;
// si no, un estilo en línea sin llave (OpenFreeMap); y si tampoco hay red, un fondo liso (zonas y puntos son locales).
const fondoMapa: Promise<StyleSpecification> = typeof window === 'undefined' ? Promise.resolve(ESTILO_MAPA)
  : fetch('/basemap/fuente.json', { cache: 'no-store' }).then((r) => r.ok).catch(() => false)
    .then((local) => (local ? estiloLocal(window.location.origin) : estiloEnLinea()));
import { EtiquetaNivel, MarcaNivel } from './ui/nivel';
import { CapaClima } from './clima/CapaClima';
import type { ClimaZonaMapa } from '@/lib/clima';

// Coordenadas: la API entrega lat/lon en WGS84 (EPSG:4326), ya con las 3 filas invertidas corregidas en
// server/datos/limpieza.js. MapLibre recibe siempre [lon, lat].

const ZONA: ExpressionSpecification = ['==', ['get', 'elemento'], 'zona'];
const ALTA: ExpressionSpecification = ['==', ['get', 'nivel_amenaza'], 'alta'];
const ES_GRUPO: ExpressionSpecification = ['has', 'point_count'];
const NO_GRUPO: ExpressionSpecification = ['!', ['has', 'point_count']];
const NINGUNA: ExpressionSpecification = ['==', ['get', 'id_zona'], '\u0000'];
// El relleno del polígono casi no se ve (sirve para tocar la zona): el cuerpo lo pinta la mancha suave (capas «calor-»).
const RELLENO_AMENAZA = 0.03;
const ZOOM_GRUPOS = 13; // a partir de 14 se ven los inmuebles uno por uno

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
  /** Espacio tapado a la derecha (panel flotante del Asistente): los encuadres lo dejan libre. */
  rellenoDerecho?: number;
  /** Propagación (chat): origen con pulso, cauce con trazo que avanza y viviendas escalonadas por salto. */
  propagacion?: { geojson: GeoJSON.FeatureCollection; n: number } | null;
  /** Leyenda propia del mapa (abajo a la izquierda). */
  leyenda?: boolean;
  /** false en páginas con scroll (landing): la rueda no hace zoom y en móvil se arrastra con dos dedos. */
  zoomConRueda?: boolean;
  /** Capas que se pueden apagar desde el selector del Asistente. Por defecto, todas encendidas. */
  capas?: { riesgo: boolean; alertas: boolean };
  /** Pronóstico real por zona (Open-Meteo) para la capa de clima; null la quita. */
  clima?: ClimaZonaMapa[] | null;
  /** Puntos de alerta (zonas con lluvia sobre el umbral y reportes ciudadanos): botones sobre el mapa. */
  puntos?: PuntoAlerta[];
  /** Punto buscado (la dirección o el lugar que la persona consultó): un pin que el mapa encuadra. */
  marcador?: { lon: number; lat: number; etiqueta: string; color?: string } | null;
  /** Clic en cualquier parte del mapa (consulta ciudadana por punto). Con esta función, el clic en una zona también llega aquí. */
  alPunto?: (lon: number, lat: number) => void;
  /** Vista pública: un marcador con el ícono de la amenaza en el centro de cada zona, trama de puntos en la franja alta y borde con brillo. */
  marcasZona?: boolean;
}

// Íconos de amenaza para los marcadores de zona (trazos simples, sin depender de fuentes ni sprites).
const ICONO_AMENAZA: Record<string, string> = {
  inundacion: '<path d="M12 3.5c3 3.8 4.6 6.5 4.6 8.7a4.6 4.6 0 0 1-9.2 0c0-2.2 1.6-4.9 4.6-8.7Z"/><path d="M4 19.5c1.3 0 1.3-1 2.7-1s1.3 1 2.6 1 1.4-1 2.7-1 1.3 1 2.7 1 1.3-1 2.6-1 1.4 1 2.7 1" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>',
  deslizamiento: '<path d="M3 19.5 9.5 7l3.6 6 2.2-3.2L21 19.5Z"/>',
  incendio_forestal: '<path d="M12 2.8c.6 3-1.9 4.4-3.3 6.5-1.2 1.8-1.9 3.4-1.9 5a5.2 5.2 0 0 0 10.4 0c0-1.9-.8-3.3-1.7-4.6-.5 1.1-1 1.7-1.8 2.1.3-3.200-.3-6.4-1.700-9Z"/>',
};

/** Centro de un polígono (centroide por áreas del anillo exterior). */
function centroAnillo(anillo: number[][]): [number, number] | null {
  let a = 0, x = 0, y = 0;
  for (let i = 0, j = anillo.length - 1; i < anillo.length; j = i++) {
    const f = anillo[j][0] * anillo[i][1] - anillo[i][0] * anillo[j][1];
    a += f; x += (anillo[j][0] + anillo[i][0]) * f; y += (anillo[j][1] + anillo[i][1]) * f;
  }
  return Math.abs(a) < 1e-12 ? null : [x / (3 * a), y / (3 * a)];
}

export interface PuntoAlerta { id: string; tipo: 'zona' | 'reporte'; lon: number; lat: number; etiqueta: string; cifra?: number; alTocar: () => void }

type Hover =
  | { x: number; y: number; tipo: 'inmueble'; d: InmuebleRiesgo }
  | { x: number; y: number; tipo: 'grupo'; total: number; criticos: number; rango: number }
  | { x: number; y: number; tipo: 'zona'; id: string; nombre: string; amenaza: string; nivel: string }
  | null;

const NIVEL_DE_RANGO: Nivel[] = ['bajo', 'medio', 'alto', 'critico'];

export function Mapa({ zonas, inmuebles, coloresZona, zonasAlerta, zonaActiva, seleccionado, alInmueble, alZona, descripcionZona, encuadre, zonasResaltadas, colorAlerta = '#f59e0b', pulsoCriticos, seguirSeleccion = true, rellenoIzquierdo, rellenoDerecho = 0, propagacion, leyenda = true, zoomConRueda = true, capas, clima, puntos, marcador, alPunto, marcasZona = false }: Props) {
  const movReducido = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const div = useRef<HTMLDivElement>(null);
  const mapa = useRef<maplibregl.Map | null>(null);
  const [listo, setListo] = useState(false);
  const [ancho, setAncho] = useState(0);
  const [hover, setHover] = useState<Hover>(null);
  const cb = useRef({ alInmueble, alZona, alPunto });
  cb.current = { alInmueble, alZona, alPunto };
  const porId = useMemo(() => new Map((inmuebles ?? []).map((x) => [x.id_inmueble, x])), [inmuebles]);
  const porIdRef = useRef(porId); porIdRef.current = porId;
  // Espacio ocupado a la izquierda por paneles flotantes (la vista Mapa completo tiene uno desde 900 px).
  const izquierda = rellenoIzquierdo ?? (ancho > 900 ? 360 : 40);
  const izqRef = useRef(izquierda); izqRef.current = izquierda;
  // Leyenda: junto al panel flotante de «Mapa completo» (la única vista con alZona; el panel aparece desde md = 768 px).
  const izqLeyenda = rellenoIzquierdo != null ? Math.max(12, rellenoIzquierdo - 28) : alZona && ancho >= 768 ? 352 : 12;

  const [estilo, setEstilo] = useState<StyleSpecification | null>(null);
  useEffect(() => { let vivo = true; fondoMapa.then((e) => { if (vivo) setEstilo(e); }); return () => { vivo = false; }; }, []);

  // Crear el mapa una sola vez (cuando se sabe qué fondo usar)
  useEffect(() => {
    if (!div.current || !estilo) return;
    const m = new maplibregl.Map({
      container: div.current, style: estilo, center: [-74.8, 10.965], zoom: 12.3,
      attributionControl: { compact: true }, dragRotate: false, pitchWithRotate: false, touchPitch: false,
      ...(zoomConRueda ? {} : {
        cooperativeGestures: true,
        locale: {
          'CooperativeGesturesHandler.WindowsHelpText': 'Use Ctrl + rueda para acercar el mapa',
          'CooperativeGesturesHandler.MacHelpText': 'Use ⌘ + rueda para acercar el mapa',
          'CooperativeGesturesHandler.MobileHelpText': 'Use dos dedos para mover el mapa',
        },
      }),
    });
    m.touchZoomRotate.disableRotation();
    m.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'bottom-right');
    m.addControl(new ControlSatelite() as unknown as maplibregl.IControl, 'bottom-right');
    m.addControl(new ControlArroyos() as unknown as maplibregl.IControl, 'bottom-right');
    // Arroyo real bajo el cursor: nombre, estado y cuenca.
    m.on('click', 'arroyos-reales', (e) => {
      const p = e.features?.[0]?.properties as Record<string, string> | undefined;
      if (!p) return;
      const caja = document.createElement('div');
      const titulo = document.createElement('strong'); titulo.textContent = p.nombre || 'Arroyo sin nombre';
      const detalle = document.createElement('div'); detalle.textContent = [p.estado && p.estado !== 'null' ? p.estado.toLowerCase() : 'estado sin dato', p.cuenca && `cuenca ${p.cuenca}`].filter(Boolean).join(' · ');
      caja.append(titulo, detalle);
      new maplibregl.Popup({ closeButton: false, maxWidth: '260px' }).setLngLat(e.lngLat).setDOMContent(caja).addTo(m);
    });
    // Cifras de los grupos bajo demanda (sin glifos remotos).
    m.on('styleimagemissing', (e) => { const id = e.id; if (id.startsWith('cifra-')) cifraGrupo(m, id); });
    // Sin internet: si el fondo de OpenStreetMap no carga, se oculta y queda el fondo liso; zonas, cauces e inmuebles son locales.
    const sinFondo = () => { if (m.getLayer('base')) m.setLayoutProperty('base', 'visibility', 'none'); };
    if (typeof navigator !== 'undefined' && navigator.onLine === false) m.once('styledata', sinFondo);
    m.on('error', (e) => { const ev = e as unknown as { sourceId?: string }; if (ev.sourceId === 'base') sinFondo(); else if (ev.sourceId !== 'satelite') console.warn('[mapa]', e.error?.message ?? e); });
    const alVolver = () => { if (m.getLayer('base')) m.setLayoutProperty('base', 'visibility', 'visible'); };
    window.addEventListener('online', alVolver);
    m.once('remove', () => window.removeEventListener('online', alVolver));
    m.on('load', () => {
      m.resize();
      agregarIconosNivel(m);
      const vacio: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };
      // Imagen satelital: sobre el fondo de calles y debajo de zonas, cauces e inmuebles. Se enciende con el botón del mapa.
      m.addSource('satelite', { type: 'raster', tiles: [URL_SATELITE], tileSize: 256, maxzoom: 19, attribution: ATRIBUCION_SATELITE });
      m.addLayer({ id: 'satelite', type: 'raster', source: 'satelite', layout: { visibility: fondoSatelital() ? 'visible' : 'none' } });
      m.addSource('zonas', { type: 'geojson', data: vacio });
      m.addSource('inmuebles', {
        type: 'geojson', data: vacio, cluster: true, clusterMaxZoom: ZOOM_GRUPOS, clusterRadius: 34,
        clusterProperties: {
          rango: ['max', ['get', 'rango']],
          criticos: ['+', ['case', ['==', ['get', 'rango'], 3], 1, 0]],
        },
      });
      m.addSource('inm-foco', { type: 'geojson', data: vacio });
      m.addSource('prop', { type: 'geojson', data: vacio });

      // Zonas: relleno muy suave por tipo de amenaza (alta un poco más intensa) y borde fino
      m.addLayer({ id: 'zona-relleno', type: 'fill', source: 'zonas', filter: ZONA,
        paint: { 'fill-color': colorAmenaza, 'fill-opacity': RELLENO_AMENAZA } });
      m.addSource('zona-calor', { type: 'geojson', data: vacio });
      m.addLayer({ id: 'zona-foco-relleno', type: 'fill', source: 'zonas', filter: NINGUNA,
        paint: { 'fill-color': ACENTO, 'fill-opacity': 0 } });
      m.addLayer({ id: 'zona-alerta', type: 'fill', source: 'zonas', filter: NINGUNA,
        paint: { 'fill-color': colorAlerta, 'fill-opacity': 0.1 } });
      m.addLayer({ id: 'zona-borde', type: 'line', source: 'zonas', filter: ZONA,
        layout: { 'line-join': 'round' },
        // El límite exacto del polígono solo aparece de cerca, punteado y tenue: de lejos manda la mancha.
        paint: { 'line-color': colorAmenaza, 'line-dasharray': [1.5, 2.5], 'line-width': 1, 'line-opacity': ['interpolate', ['linear'], ['zoom'], 13.6, 0, 15, ['case', ALTA, 0.55, 0.35]] } });
      m.addLayer({ id: 'zona-alerta-borde', type: 'line', source: 'zonas', filter: NINGUNA,
        layout: { 'line-join': 'round' }, paint: { 'line-color': colorAlerta, 'line-width': 5, 'line-blur': 4 } });
      m.addLayer({ id: 'zona-resaltada', type: 'line', source: 'zonas', filter: NINGUNA,
        layout: { 'line-join': 'round' }, paint: { 'line-color': ACENTO, 'line-width': 4, 'line-blur': 3, 'line-opacity': 0.9 } });
      m.addLayer({ id: 'zona-activa-casco', type: 'line', source: 'zonas', filter: NINGUNA,
        layout: { 'line-join': 'round' }, paint: { 'line-color': '#ffffff', 'line-width': 9, 'line-blur': 6, 'line-opacity': 0 } });
      m.addLayer({ id: 'zona-activa', type: 'line', source: 'zonas', filter: NINGUNA,
        // La zona activa no lleva contorno: la marcan el pin, la ficha y su límite punteado, que se ve entero.
        layout: { 'line-join': 'round' }, paint: { 'line-color': '#0a1628', 'line-dasharray': [1.5, 2.5], 'line-width': 1.2, 'line-opacity': 0.55 } });
      m.addLayer({ id: 'cauces-casco', type: 'line', source: 'zonas', filter: ['==', ['get', 'elemento'], 'cauce'],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#ffffff', 'line-width': ['interpolate', ['linear'], ['zoom'], 12, 0, 14, 5, 17, 7.5], 'line-opacity': 0.9 } });
      m.addLayer({ id: 'cauces', type: 'line', source: 'zonas', filter: ['==', ['get', 'elemento'], 'cauce'],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': CAUCE, 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 1, 14, 2.6, 17, 4], 'line-opacity': 0.95 } });

      // Propagación: trazo rojo que avanza sobre el cauce
      m.addLayer({ id: 'prop-linea-fondo', type: 'line', source: 'prop', filter: ['==', ['get', '_k'], 'linea'],
        layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#dc2626', 'line-width': 6, 'line-opacity': 0.18 } });
      m.addLayer({ id: 'prop-linea', type: 'line', source: 'prop', filter: ['==', ['get', '_k'], 'linea'],
        layout: { 'line-cap': 'butt', 'line-join': 'round' }, paint: { 'line-color': '#dc2626', 'line-width': 3, 'line-dasharray': [0, 4, 3] } });

      // Grupos (zoom de ciudad): color del peor nivel que contienen y la cifra adentro
      m.addLayer({ id: 'grupo-halo', type: 'circle', source: 'inmuebles', filter: ES_GRUPO,
        paint: { 'circle-color': colorRango, 'circle-radius': ['step', ['get', 'point_count'], 16, 10, 19, 30, 22.5, 80, 26], 'circle-opacity': 0.2 } });
      m.addLayer({ id: 'grupo', type: 'circle', source: 'inmuebles', filter: ES_GRUPO,
        paint: {
          'circle-color': colorRango,
          'circle-radius': ['step', ['get', 'point_count'], 11, 10, 13, 30, 15.5, 80, 18],
          'circle-opacity': 1, 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 2,
        } });
      // La cifra se dibuja en canvas (cifraGrupo) para no depender de glifos descargados: funciona sin internet.
      m.addLayer({ id: 'grupo-cifra', type: 'symbol', source: 'inmuebles', filter: ES_GRUPO,
        layout: { 'icon-image': ['concat', 'cifra-', ['case', ['==', ['get', 'rango'], RANGO.medio], 'o', 'c'], '-', ['to-string', ['get', 'point_count']]],
          'icon-allow-overlap': true, 'icon-ignore-placement': true } });

      // Inmuebles uno por uno: forma y color por nivel, borde blanco, crecen con el zoom
      m.addLayer({ id: 'inm-halo', type: 'circle', source: 'inmuebles', filter: ['all', NO_GRUPO, ['==', ['get', 'rango'], RANGO.critico]],
        paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 13, 6, 17, 13], 'circle-color': NIVEL.critico.color, 'circle-opacity': 0.14, 'circle-blur': 0.5 } });
      m.addLayer({ id: 'inm', type: 'symbol', source: 'inmuebles', filter: NO_GRUPO,
        layout: {
          'icon-image': ['concat', 'nivel-', ['get', 'nivel']],
          'icon-size': ['interpolate', ['linear'], ['zoom'], 12, 0.58, 15, 0.75, 17, 0.95],
          'icon-allow-overlap': true, 'icon-ignore-placement': true,
          'symbol-sort-key': ['get', 'rango'],
        } });

      // Propagación: viviendas expuestas por salto y origen con pulso
      m.addLayer({ id: 'prop-viv', type: 'circle', source: 'prop', filter: ['all', ['==', ['get', '_k'], 'viv'], ['<=', ['get', '_s'], 0]],
        paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 11, 3, 16, 7], 'circle-color': '#dc2626', 'circle-opacity': 0.85, 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 1 } });
      m.addLayer({ id: 'prop-origen-pulso', type: 'circle', source: 'prop', filter: ['==', ['get', '_k'], 'origen'],
        paint: { 'circle-radius': 14, 'circle-color': '#dc2626', 'circle-opacity': 0.25 } });
      m.addLayer({ id: 'prop-origen', type: 'circle', source: 'prop', filter: ['==', ['get', '_k'], 'origen'],
        paint: { 'circle-radius': 6, 'circle-color': '#dc2626', 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 2 } });

      // Inmueble seleccionado: fuente aparte para que se vea aunque esté dentro de un grupo
      m.addLayer({ id: 'inm-sel', type: 'circle', source: 'inm-foco',
        paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 12, 8, 17, 12], 'circle-color': 'transparent', 'circle-stroke-color': '#18181b', 'circle-stroke-width': 2 } });

      // Interacción
      const sobrePunto = (e: MapLayerMouseEvent) => m.queryRenderedFeatures(e.point, { layers: ['inm', 'grupo'] }).length > 0;
      m.on('mousemove', 'inm', (e) => {
        const f = e.features?.[0]; if (!f) return;
        const d = porIdRef.current.get(String(f.properties.id)); if (!d) return;
        m.getCanvas().style.cursor = cb.current.alInmueble ? 'pointer' : '';
        setHover({ x: e.point.x, y: e.point.y, tipo: 'inmueble', d });
      });
      m.on('mouseleave', 'inm', () => { m.getCanvas().style.cursor = ''; setHover(null); });
      m.on('click', 'inm', (e) => { const f = e.features?.[0]; if (f) cb.current.alInmueble?.(String(f.properties.id)); });

      m.on('mousemove', 'grupo', (e) => {
        const p = e.features?.[0]?.properties; if (!p) return;
        m.getCanvas().style.cursor = 'pointer';
        setHover({ x: e.point.x, y: e.point.y, tipo: 'grupo', total: Number(p.point_count), criticos: Number(p.criticos), rango: Number(p.rango) });
      });
      m.on('mouseleave', 'grupo', () => { m.getCanvas().style.cursor = ''; setHover(null); });
      m.on('click', 'grupo', async (e) => {
        const f = e.features?.[0]; if (!f || f.geometry.type !== 'Point') return;
        const zoom = await (m.getSource('inmuebles') as GeoJSONSource).getClusterExpansionZoom(Number(f.properties.cluster_id));
        m.easeTo({ center: f.geometry.coordinates as [number, number], zoom: Math.max(zoom, ZOOM_GRUPOS + 1), duration: movReducido() ? 0 : 500 });
      });

      m.on('mousemove', 'zona-relleno', (e) => {
        if (sobrePunto(e)) return;
        const p = e.features?.[0]?.properties; if (!p) return;
        if (cb.current.alZona || cb.current.alPunto) m.getCanvas().style.cursor = 'pointer';
        setHover({ x: e.point.x, y: e.point.y, tipo: 'zona', id: p.id_zona, nombre: p.nombre_zona, amenaza: p.tipo_amenaza, nivel: p.nivel_amenaza });
      });
      m.on('mouseleave', 'zona-relleno', () => { m.getCanvas().style.cursor = ''; setHover((h) => (h?.tipo === 'zona' ? null : h)); });
      m.on('click', 'zona-relleno', (e) => {
        if (sobrePunto(e)) return;
        if (cb.current.alPunto) return; // el clic general de abajo evalúa el punto exacto
        const p = e.features?.[0]?.properties; if (p) cb.current.alZona?.(p.id_zona);
      });
      m.on('click', (e) => {
        if (!cb.current.alPunto || m.queryRenderedFeatures(e.point, { layers: ['inm', 'grupo'] }).length) return;
        cb.current.alPunto(e.lngLat.lng, e.lngLat.lat);
      });
      m.on('movestart', () => setHover(null));
      if (arroyosVisibles()) mostrarArroyos(m as never, true);
      setListo(true);
    });
    mapa.current = m;
    if (import.meta.env.DEV) (window as unknown as { __mapa: unknown }).__mapa = m;
    const ro = new ResizeObserver(() => { m.resize(); setAncho(div.current?.clientWidth ?? 0); });
    ro.observe(div.current);
    return () => { ro.disconnect(); m.remove(); mapa.current = null; };
  }, [estilo]);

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
    if (!b.isEmpty()) m.fitBounds(b, { padding: { top: 40, bottom: 40, left: izqRef.current, right: 40 }, duration: 0 });
  }, [zonas, listo]);

  // Relleno de zona: por defecto, tono por tipo de amenaza; con coloresZona, coroplético (vista pública)
  useEffect(() => {
    const m = mapa.current; if (!m || !listo) return;
    const entradas = Object.entries(coloresZona ?? {});
    if (entradas.length) {
      const porZona = ['match', ['get', 'id_zona'], ...entradas.flat(), '#a1a1aa'] as unknown as ExpressionSpecification;
      m.setPaintProperty('zona-relleno', 'fill-color', porZona);
      m.setPaintProperty('zona-borde', 'line-color', porZona);
    } else {
      m.setPaintProperty('zona-relleno', 'fill-color', colorAmenaza);
      m.setPaintProperty('zona-borde', 'line-color', colorAmenaza);
    }
    // Mancha suave: una capa de calor por color, debajo del relleno (que queda casi invisible).
    const fc = zonas ? puntosCalor(zonas, (p) => coloresZona?.[p.id_zona ?? ''] ?? COLOR_AMENAZA[p.tipo_amenaza ?? ''] ?? COLOR_AMENAZA_OTRA) : { type: 'FeatureCollection' as const, features: [] };
    (m.getSource('zona-calor') as GeoJSONSource).setData(fc);
    for (const l of m.getStyle().layers) if (l.id.startsWith('calor-')) m.removeLayer(l.id);
    for (const c of new Set(fc.features.map((f) => String(f.properties?.color)))) {
      m.addLayer({ id: `calor-${c}`, type: 'heatmap', source: 'zona-calor', filter: ['==', ['get', 'color'], c], paint: pinturaCalor(c),
        layout: { visibility: (capas?.riesgo ?? true) ? 'visible' : 'none' } }, 'zona-relleno');
    }
  }, [coloresZona, listo, marcasZona, zonas]);

  // Marcadores de zona (vista pública): un botón redondo con el ícono de la amenaza en el centro de cada zona.
  const clavesAlerta = (zonasAlerta ?? []).join('|');
  const claveColores = JSON.stringify(coloresZona ?? {});
  useEffect(() => {
    const m = mapa.current;
    if (!m || !listo || !zonas || !marcasZona) return;
    const vistas = new Map<string, { centro: [number, number]; nombre: string; tipo: string; alta: boolean }>();
    for (const f of zonas.features) {
      const p = f.properties as { elemento?: string; id_zona?: string; nombre_zona?: string; tipo_amenaza?: string; nivel_amenaza?: string } | null;
      if (p?.elemento !== 'zona' || !p.id_zona) continue;
      const g = f.geometry;
      const anillo = g.type === 'Polygon' ? g.coordinates[0] : g.type === 'MultiPolygon' ? g.coordinates[0]?.[0] : null;
      const centro = anillo ? centroAnillo(anillo as number[][]) : null;
      if (!centro) continue;
      const alta = p.nivel_amenaza === 'alta';
      // El centro de la franja alta gana: es el corazón de la zona.
      if (!vistas.has(p.id_zona) || (alta && !vistas.get(p.id_zona)!.alta)) vistas.set(p.id_zona, { centro, nombre: p.nombre_zona ?? p.id_zona, tipo: p.tipo_amenaza ?? '', alta });
    }
    const enAlerta = new Set(zonasAlerta ?? []);
    const marcas = [...vistas.entries()].map(([id, z]) => {
      const color = coloresZona?.[id] ?? COLOR_AMENAZA[z.tipo] ?? '#71717a';
      const el = document.createElement('button');
      el.type = 'button';
      el.className = 'marca-zona group relative grid size-9 place-items-center rounded-full border-[2.5px] border-white text-white shadow-[0_6px_16px_-4px_rgb(10_22_40/0.6)] outline-none transition-transform hover:z-10 focus-visible:z-10 hover:scale-110 focus-visible:scale-110 focus-visible:ring-3 focus-visible:ring-ring';
      el.style.background = color;
      el.innerHTML = `${enAlerta.has(id) ? '<span class="absolute -inset-1.5 animate-ping rounded-full border-2 motion-reduce:hidden" style="border-color:' + colorAlerta + '"></span>' : ''}<svg viewBox="0 0 24 24" class="relative size-4" fill="currentColor" aria-hidden="true">${ICONO_AMENAZA[z.tipo] ?? '<circle cx="12" cy="12" r="5"/>'}</svg>`;
      const etiqueta = `${z.nombre}${enAlerta.has(id) ? ' (en alerta por lluvia)' : ''}: ver su riesgo`;
      el.setAttribute('aria-label', etiqueta);
      // Nombre de la zona al pasar el cursor o al enfocar con teclado (el nombre accesible ya va en aria-label).
      const rotulo = document.createElement('span');
      rotulo.className = 'pointer-events-none absolute top-full left-1/2 mt-1.5 -translate-x-1/2 rounded-full bg-[#0a1628] px-2.5 py-1 text-[0.6875rem] font-medium whitespace-nowrap text-white opacity-0 shadow-lg transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100';
      rotulo.setAttribute('aria-hidden', 'true');
      rotulo.textContent = z.nombre.replace(/^(Inundación|Deslizamiento|Incendio forestal)\s+/i, '');
      el.appendChild(rotulo);
      el.addEventListener('click', (e) => { e.stopPropagation(); if (cb.current.alZona) cb.current.alZona(id); else cb.current.alPunto?.(z.centro[0], z.centro[1]); });
      return new maplibregl.Marker({ element: el }).setLngLat(z.centro).addTo(m);
    });
    return () => marcas.forEach((x) => x.remove());
  }, [zonas, listo, marcasZona, claveColores, clavesAlerta, colorAlerta]); // eslint-disable-line react-hooks/exhaustive-deps

  // Punto buscado: pin con pulso; el mapa se acerca a él dejando libre el panel de la izquierda.
  useEffect(() => {
    const m = mapa.current;
    if (!m || !listo || !marcador) return;
    const color = marcador.color ?? '#0a1628';
    const el = document.createElement('div');
    el.className = 'marca-punto pointer-events-none relative';
    el.setAttribute('role', 'img');
    el.setAttribute('aria-label', `Punto consultado: ${marcador.etiqueta}`);
    el.innerHTML = `<span class="absolute bottom-0 left-1/2 size-10 -translate-x-1/2 translate-y-1/2 animate-ping rounded-full opacity-40 motion-reduce:hidden" style="background:${color}"></span><span class="absolute bottom-0 left-1/2 size-3 -translate-x-1/2 translate-y-1/2 rounded-full bg-black/25 blur-[2px]"></span><svg viewBox="0 0 36 46" width="36" height="46" class="relative block drop-shadow-lg"><path d="M18 1.500C8.900 1.500 1.500 8.800 1.500 17.900c0 11.600 14.300 25.300 15.500 26.400a1.500 1.500 0 0 0 2 0c1.200-1.100 15.500-14.800 15.500-26.400C34.500 8.800 27.100 1.500 18 1.500Z" fill="${color}" stroke="#fff" stroke-width="2.500"/><circle cx="18" cy="18" r="6" fill="#fff"/></svg>`;
    const marca = new maplibregl.Marker({ element: el, anchor: 'bottom' }).setLngLat([marcador.lon, marcador.lat]).addTo(m);
    el.style.zIndex = '5';
    m.easeTo({ center: [marcador.lon, marcador.lat], zoom: Math.max(m.getZoom(), 14.6), duration: movReducido() ? 0 : 900,
      padding: { top: 40, bottom: 40, left: izqRef.current, right: 40 } });
    return () => { marca.remove(); };
  }, [marcador?.lon, marcador?.lat, marcador?.color, marcador?.etiqueta, listo]); // eslint-disable-line react-hooks/exhaustive-deps

  // Inmuebles (los más graves se dibujan encima)
  useEffect(() => {
    const m = mapa.current; if (!m || !listo) return;
    const fc: GeoJSON.FeatureCollection = {
      type: 'FeatureCollection',
      features: (inmuebles ?? []).map((x) => ({
        type: 'Feature', geometry: { type: 'Point', coordinates: [x.lon, x.lat] },
        properties: { id: x.id_inmueble, nivel: x.nivel, rango: RANGO[x.nivel] },
      })),
    };
    (m.getSource('inmuebles') as GeoJSONSource).setData(fc);
  }, [inmuebles, listo]);

  useEffect(() => {
    const m = mapa.current; if (!m || !listo) return;
    const x = seleccionado ? porId.get(seleccionado) : null;
    (m.getSource('inm-foco') as GeoJSONSource).setData({ type: 'FeatureCollection', features: x ? [{ type: 'Feature', geometry: { type: 'Point', coordinates: [x.lon, x.lat] }, properties: {} }] : [] });
    if (x && seguirSeleccion) m.easeTo({ center: [x.lon, x.lat], zoom: Math.max(m.getZoom(), 14.5), duration: 600, offset: [-200, 0] });
  }, [seleccionado, listo, porId, seguirSeleccion]);

  useEffect(() => {
    const m = mapa.current; if (!m || !listo) return;
    for (const id of ['zona-activa-casco', 'zona-activa']) m.setFilter(id, ['all', ZONA, ['==', ['get', 'id_zona'], zonaActiva ?? '\u0000']]);
  }, [zonaActiva, listo]);

  // Zonas en alerta por lluvia, con un pulso suave (se apaga con movimiento reducido)
  useEffect(() => {
    const m = mapa.current; if (!m || !listo) return;
    const f: ExpressionSpecification = ['all', ZONA, ['in', ['get', 'id_zona'], ['literal', zonasAlerta ?? []]]];
    m.setFilter('zona-alerta', f); m.setFilter('zona-alerta-borde', f);
    m.setPaintProperty('zona-alerta', 'fill-color', colorAlerta); m.setPaintProperty('zona-alerta-borde', 'line-color', colorAlerta);
    m.setPaintProperty('zona-alerta', 'fill-opacity', 0.1); m.setPaintProperty('zona-alerta-borde', 'line-opacity', 0.9);
    if (!zonasAlerta?.length || movReducido()) return;
    let raf = 0;
    const t0 = performance.now();
    const paso = (t: number) => {
      const k = (Math.sin((t - t0) / 420) + 1) / 2;
      m.setPaintProperty('zona-alerta', 'fill-opacity', 0.05 + 0.1 * k);
      m.setPaintProperty('zona-alerta-borde', 'line-opacity', 0.5 + 0.5 * k);
      raf = requestAnimationFrame(paso);
    };
    raf = requestAnimationFrame(paso);
    return () => cancelAnimationFrame(raf);
  }, [zonasAlerta, listo, colorAlerta]);

  // Zonas en foco: resaltadas por el chat o la zona activa, con el acento teal
  useEffect(() => {
    const m = mapa.current; if (!m || !listo) return;
    const ids = [...(zonasResaltadas ?? []), ...(zonaActiva ? [zonaActiva] : [])];
    m.setFilter('zona-resaltada', ['all', ZONA, ['in', ['get', 'id_zona'], ['literal', zonasResaltadas ?? []]]]);
    m.setFilter('zona-foco-relleno', ['all', ZONA, ['in', ['get', 'id_zona'], ['literal', ids]]]);
  }, [zonasResaltadas, zonaActiva, listo]);

  // Encuadre pedido por el chat: fitBounds a una caja o flyTo a un punto
  useEffect(() => {
    const m = mapa.current; if (!m || !listo || !encuadre) return;
    const duration = movReducido() ? 0 : 1400;
    // Con un panel abierto a la derecha, el encuadre se centra en la parte visible del mapa.
    const der = Math.min(rellenoDerecho, Math.max(0, m.getContainer().clientWidth - 220));
    if (encuadre.centro) m.flyTo({ center: encuadre.centro, zoom: encuadre.zoom ?? 16, duration, essential: true, padding: { top: 0, bottom: 0, left: 0, right: der } });
    else if (encuadre.bbox) m.fitBounds([[encuadre.bbox[0], encuadre.bbox[1]], [encuadre.bbox[2], encuadre.bbox[3]]], { padding: { top: 48, bottom: 48, left: 48, right: 48 + der }, duration, maxZoom: 15.5 });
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
      m.setPaintProperty('inm-halo', 'circle-opacity', 0.06 + 0.2 * k);
      raf = requestAnimationFrame(paso);
    };
    raf = requestAnimationFrame(paso);
    return () => cancelAnimationFrame(raf);
  }, [pulsoCriticos, listo]);

  // Selector de capas: Riesgo (zonas e inmuebles) y Puntos de alerta (zonas en alerta e inmuebles críticos).
  const capaRiesgo = capas?.riesgo ?? true, capaAlertas = capas?.alertas ?? true;
  useEffect(() => {
    const m = mapa.current;
    if (!m || !listo) return;
    const ver = (ids: string[], v: boolean) => ids.forEach((id) => { if (m.getLayer(id)) m.setLayoutProperty(id, 'visibility', v ? 'visible' : 'none'); });
    ver(['zona-relleno', 'zona-borde', 'grupo-halo', 'grupo', 'grupo-cifra', 'inm', ...m.getStyle().layers.map((l) => l.id).filter((id) => id.startsWith('calor-'))], capaRiesgo);
    ver(['zona-alerta', 'zona-alerta-borde', 'inm-halo'], capaAlertas);
  }, [listo, capaRiesgo, capaAlertas]);

  // Puntos de alerta: marcadores HTML (botones con nombre) que abren su panel al tocarlos.
  const puntosRef = useRef(puntos); puntosRef.current = puntos;
  const clavePuntos = (puntos ?? []).map((p) => `${p.id}:${p.cifra ?? ''}`).join('|');
  useEffect(() => {
    const m = mapa.current;
    if (!m || !listo || !capaAlertas) return;
    const marcas = (puntosRef.current ?? []).map((p) => {
      const el = document.createElement('button');
      el.type = 'button';
      el.className = p.tipo === 'zona'
        ? 'flex items-center gap-1 rounded-full border-2 border-white bg-red-600 px-2 py-0.5 text-[11px] font-semibold text-white shadow-md outline-none focus-visible:ring-3 focus-visible:ring-ring'
        : 'grid size-7 place-items-center rounded-full border-2 border-white bg-amber-500 text-[11px] font-bold text-black shadow-md outline-none focus-visible:ring-3 focus-visible:ring-ring';
      el.textContent = p.tipo === 'zona' ? '!' + (p.cifra != null ? ` ${p.cifra} %` : '') : String(p.cifra ?? '!');
      el.setAttribute('aria-label', p.etiqueta);
      el.title = p.etiqueta;
      el.addEventListener('click', (e) => { e.stopPropagation(); puntosRef.current?.find((x) => x.id === p.id)?.alTocar(); });
      return new maplibregl.Marker({ element: el }).setLngLat([p.lon, p.lat]).addTo(m);
    });
    return () => marcas.forEach((x) => x.remove());
  }, [listo, capaAlertas, clavePuntos]); // eslint-disable-line react-hooks/exhaustive-deps

  const conPuntos = !!inmuebles;
  const publico = !!coloresZona && Object.keys(coloresZona).length > 0;

  return (
    <div className={`relative h-full w-full overflow-hidden bg-muted${alPunto ? ' [&_.maplibregl-canvas]:cursor-crosshair' : ''}`}>
      <div ref={div} className="!absolute inset-0" role="region" data-inmuebles={inmuebles?.length ?? 0} aria-label={conPuntos ? 'Mapa de zonas de amenaza e inmuebles' : 'Mapa de zonas de amenaza'} />
      {clima && zonas && listo && <CapaClima mapa={mapa.current} geometria={zonas} zonas={clima} antesDe="grupo" />}
      {hover && (
        <div className="pointer-events-none absolute z-20 max-w-64 -translate-x-1/2 -translate-y-[calc(100%+12px)] rounded-md border bg-popover px-2.5 py-2 text-xs text-popover-foreground shadow-md"
          style={{ left: hover.x, top: hover.y }}>
          {hover.tipo === 'inmueble' ? (
            <>
              <div className="flex items-baseline justify-between gap-4">
                <span className="font-mono text-[11px] text-muted-foreground">{hover.d.id_inmueble}</span>
                <span className="num text-sm font-semibold leading-none">{pt(hover.d.puntaje)}<span className="ml-0.5 text-[10px] font-normal text-muted-foreground">/100</span></span>
              </div>
              <div className="mt-1.5 flex items-center gap-2">
                <EtiquetaNivel nivel={hover.d.nivel} tam="sm" />
                <span className="truncate text-muted-foreground">{hover.d.barrio}</span>
              </div>
            </>
          ) : hover.tipo === 'grupo' ? (
            <>
              <div className="font-medium">{n(hover.total)} inmuebles</div>
              <div className="mt-0.5 flex items-center gap-1.5 text-muted-foreground">
                <MarcaNivel nivel={NIVEL_DE_RANGO[hover.rango] ?? 'bajo'} />
                {hover.criticos ? `${n(hover.criticos)} en nivel crítico` : `Peor nivel: ${NIVEL[NIVEL_DE_RANGO[hover.rango] ?? 'bajo'].nombre.toLowerCase()}`}
              </div>
              <div className="mt-1 text-[11px] text-muted-foreground">Clic para acercar</div>
            </>
          ) : (
            <>
              <div className="font-medium">{hover.nombre}</div>
              <div className="text-muted-foreground">{AMENAZA[hover.amenaza] ?? hover.amenaza}{hover.nivel ? ` · amenaza ${hover.nivel}` : ''}</div>
              {descripcionZona?.(hover.id)}
            </>
          )}
        </div>
      )}
      {leyenda && (
        <div className="pointer-events-none absolute bottom-3 z-10 rounded-md border bg-card/95 px-2.5 py-2 text-[11px] leading-tight text-muted-foreground shadow-sm backdrop-blur max-sm:hidden"
          style={{ left: izqLeyenda, maxWidth: `calc(100% - ${izqLeyenda}px - 150px)` }}>
          {capaRiesgo && (conPuntos || publico) && (
            <>
              <div className="mb-1 font-medium text-foreground">{publico ? 'Proporción de críticos por zona' : 'Nivel de riesgo'}</div>
              <div className="flex flex-wrap gap-x-2.5 gap-y-1">
                {NIVELES.map((k) => (
                  <span key={k} className="flex items-center gap-1 whitespace-nowrap">
                    {publico ? <span className="size-2.5 rounded-[3px] opacity-70" style={{ background: NIVEL[k].color }} /> : <MarcaNivel nivel={k} />}
                    {NIVEL[k].nombre}
                  </span>
                ))}
              </div>
            </>
          )}
          {clima && (
            <div className={capaRiesgo && (conPuntos || publico) ? 'mt-1.5 border-t pt-1.5' : ''}>
              <div className="mb-1 font-medium text-foreground">{clima.some((z) => z.fuente === 'muestra') ? 'Lluvia de los datos de muestra (24 h)' : 'Lluvia pronosticada (24 h)'}</div>
              <div className="flex flex-wrap gap-x-2.5 gap-y-1">
                {([['Normal', NIVEL.bajo.color], ['Vigilancia', NIVEL.medio.color], ['Alerta', NIVEL.critico.color], ['Sin datos', '#71717a']] as const).map(([t, c]) => (
                  <span key={t} className="flex items-center gap-1 whitespace-nowrap"><span className="h-2 w-3 rounded-[2px] border" style={{ background: `${c}47`, borderColor: c }} />{t}</span>
                ))}
              </div>
            </div>
          )}
          <div className={(capaRiesgo && (conPuntos || publico)) || clima ? 'mt-1.5 flex flex-wrap gap-x-2.5 gap-y-1 border-t pt-1.5' : 'flex flex-wrap gap-x-2.5 gap-y-1'}>
            {capaRiesgo && conPuntos && <span className="flex items-center gap-1 whitespace-nowrap"><span className="grid size-3 place-items-center rounded-full bg-zinc-500 text-[7px] font-bold text-white">n</span>Grupo · peor nivel</span>}
            {capaRiesgo && !publico && Object.entries(COLOR_AMENAZA).map(([k, c]) => (
              <span key={k} className="flex items-center gap-1 whitespace-nowrap"><span className="h-2 w-3 rounded-[2px] border" style={{ background: `${c}30`, borderColor: `${c}b0` }} />{k === 'deslizamiento' ? 'Ladera' : k === 'incendio_forestal' ? 'Incendio' : AMENAZA[k]}</span>
            ))}
            <span className="flex items-center gap-1 whitespace-nowrap"><span className="h-0.5 w-3 rounded" style={{ background: CAUCE }} />Cauce</span>
            {capaAlertas && !!puntos?.length && (
              <>
                {puntos.some((p) => p.tipo === 'zona') && <span className="flex items-center gap-1 whitespace-nowrap"><span className="grid h-3 place-items-center rounded-full bg-red-600 px-1 text-[8px] font-bold text-white">!</span>Lluvia sobre el umbral</span>}
                {puntos.some((p) => p.tipo === 'reporte') && <span className="flex items-center gap-1 whitespace-nowrap"><span className="grid size-3 place-items-center rounded-full bg-amber-500 text-[8px] font-bold text-black">n</span>Reportes ciudadanos</span>}
              </>
            )}
            {capaAlertas && !!zonasAlerta?.length && <span className="flex items-center gap-1 whitespace-nowrap" style={{ color: colorAlerta }}><span className="h-2 w-3 rounded-[2px]" style={{ background: `${colorAlerta}66` }} />En alerta</span>}
          </div>
        </div>
      )}
    </div>
  );
}
