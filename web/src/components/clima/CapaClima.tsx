import { useEffect } from 'react';
import { Marker, type ExpressionSpecification, type Map as Mapa } from 'maplibre-gl';
import type { FeatureCollection } from 'geojson';
import { avisoDesactualizado, etiquetaClima, nombreFuenteClima, numeroClima, type ClimaZonaMapa } from '@/lib/clima';
import { NIVEL } from '@/lib/dominio';

const FUENTE = 'pronostico-zonas';
const RELLENO = 'pronostico-relleno';
const CONTORNO = 'pronostico-contorno';
const COLOR: ExpressionSpecification = ['match', ['get', 'estado'],
  'normal', NIVEL.bajo.color, 'vigilancia', NIVEL.medio.color, 'alerta', NIVEL.critico.color, '#71717a'];

interface Props {
  mapa: Mapa | null;
  geometria: FeatureCollection;
  zonas: ClimaZonaMapa[];
  antesDe?: string;
}

/** Superpone el pronóstico sobre el mapa existente y se retira al desmontar. */
export function CapaClima({ mapa, geometria, zonas, antesDe }: Props) {
  useEffect(() => {
    if (!mapa) return;
    const porId = new Map(zonas.map((z) => [z.id_zona, z]));
    const datos: FeatureCollection = {
      type: 'FeatureCollection',
      features: geometria.features.flatMap((f) => {
        const zona = porId.get(f.properties?.id_zona);
        if (!zona || f.properties?.elemento !== 'zona' || !['Polygon', 'MultiPolygon'].includes(f.geometry?.type)) return [];
        return [{ type: 'Feature', geometry: f.geometry, properties: { estado: zona.max_24h_mm_h === null ? 'sin_datos' : zona.estado } }];
      }),
    };
    const montar = () => {
      if (!mapa.isStyleLoaded() || mapa.getSource(FUENTE)) return;
      const antes = antesDe && mapa.getLayer(antesDe) ? antesDe : undefined;
      mapa.addSource(FUENTE, { type: 'geojson', data: datos });
      mapa.addLayer({ id: RELLENO, type: 'fill', source: FUENTE, paint: { 'fill-color': COLOR, 'fill-opacity': 0.28 } }, antes);
      mapa.addLayer({ id: CONTORNO, type: 'line', source: FUENTE, paint: { 'line-color': COLOR, 'line-width': 1.5 } }, antes);
    };
    mapa.on('styledata', montar);
    mapa.on('load', montar);
    mapa.on('idle', montar);
    montar();

    // Las etiquetas HTML usan los tokens del tema y funcionan con los mapas sin glifos.
    const marcas = zonas.flatMap((zona) => {
      if (!zona.centroide) return [];
      const el = document.createElement('div');
      el.className = 'pointer-events-none rounded-2xl border bg-card px-2 py-1 text-xs font-medium text-card-foreground shadow-sm';
      const max = zona.max_24h_mm_h;
      const prob = zona.probabilidad_max_pct;
      const estado = etiquetaClima(zona);
      const resumen = max === null ? estado : `${estado} · ${numeroClima.format(max)} mm/h · ${prob === null ? 'Sin prob.' : `${prob} %`}`;
      const aviso = avisoDesactualizado(zona);
      el.textContent = aviso ? `Sin conexión · ${resumen}` : resumen;
      const fuente = aviso ? `${aviso}. ` : `${nombreFuenteClima(zona.fuente)}. `;
      el.setAttribute('role', 'img');
      el.setAttribute('aria-label', `${zona.nombre_zona}. ${fuente}${estado}. ${zona.texto}`);
      return [new Marker({ element: el }).setLngLat(zona.centroide).addTo(mapa)];
    });
    return () => {
      mapa.off('styledata', montar);
      mapa.off('load', montar);
      mapa.off('idle', montar);
      marcas.forEach((m) => m.remove());
      if (!mapa.getStyle()) return;
      if (mapa.getLayer(CONTORNO)) mapa.removeLayer(CONTORNO);
      if (mapa.getLayer(RELLENO)) mapa.removeLayer(RELLENO);
      if (mapa.getSource(FUENTE)) mapa.removeSource(FUENTE);
    };
  }, [mapa, geometria, zonas, antesDe]);

  return null;
}
