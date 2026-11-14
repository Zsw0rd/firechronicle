'use client';

import { useEffect, useRef, useState } from 'react';
import { Maximize2, Minus, Plus } from 'lucide-react';
import type { FeatureCollection, Point } from 'geojson';
import type { Map, GeoJSONSource, Popup } from 'maplibre-gl';
import { platformLabels, type Hotspot, type Region } from '@/lib/types';

const colors: Record<string, string> = { terra: '#8edeef', aqua: '#8edeef', noaa20: '#ff9b52', noaa21: '#ffde83', snpp: '#f58b9d' };
const empty: FeatureCollection = { type: 'FeatureCollection', features: [] };

export default function StudyMap({ regions, selected, points, onSelect }: {
  regions: Region[]; selected: Region; points: Hotspot[]; onSelect: (region: string) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const map = useRef<Map | null>(null);
  const popup = useRef<Popup | null>(null);
  const choose = useRef(onSelect);
  const [ready, setReady] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  useEffect(() => { choose.current = onSelect; }, [onSelect]);

  useEffect(() => {
    let mounted = true;
    import('maplibre-gl').then(({ Map, Popup, AttributionControl, LngLatBounds, setWorkerUrl }) => {
      if (!mounted || !host.current) return;
      setWorkerUrl('/maplibre-worker.mjs');
      const bounds = new LngLatBounds();
      regions.forEach((r) => bounds.extend([[r.bounds[0], r.bounds[1]], [r.bounds[2], r.bounds[3]]]));
      const instance = new Map({
        container: host.current, bounds, fitBoundsOptions: { padding: 40 }, maxZoom: 12, minZoom: 1,
        attributionControl: false, dragRotate: false, pitchWithRotate: false,
        style: {
          version: 8,
          sources: {
            countries: { type: 'geojson', data: '/world.json', attribution: '<a href="https://www.naturalearthdata.com/" target="_blank" rel="noopener noreferrer">Natural Earth</a>' },
            areas: { type: 'geojson', data: { type: 'FeatureCollection', features: regions.map((r) => ({ type: 'Feature', geometry: r.geometry, properties: { id: r.id } })) } },
            hotspots: { type: 'geojson', data: empty },
          },
          layers: [
            { id: 'ocean', type: 'background', paint: { 'background-color': '#0b1e29' } },
            { id: 'land', type: 'fill', source: 'countries', paint: { 'fill-color': '#223336' } },
            { id: 'borders', type: 'line', source: 'countries', paint: { 'line-color': '#496063', 'line-opacity': 0.74, 'line-width': 1 } },
            { id: 'study-areas', type: 'fill', source: 'areas', paint: { 'fill-color': '#eda667', 'fill-opacity': 0.13 } },
            { id: 'study-outlines', type: 'line', source: 'areas', paint: { 'line-color': '#98775d', 'line-width': 1.3 } },
            { id: 'study-focus', type: 'line', source: 'areas', filter: ['==', ['get', 'id'], ''], paint: { 'line-color': '#ffb574', 'line-width': 2 } },
            { id: 'glow', type: 'circle', source: 'hotspots', paint: { 'circle-radius': 7, 'circle-color': ['get', 'color'], 'circle-opacity': 0.16, 'circle-blur': 0.85 } },
            { id: 'detections', type: 'circle', source: 'hotspots', paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 3, 2, 7, 3.2, 10, 5], 'circle-color': ['get', 'color'], 'circle-opacity': 0.86 } },
          ],
        },
      });
      instance.addControl(new AttributionControl({ compact: true }), 'bottom-right');
      instance.scrollZoom.disable();
      instance.on('load', () => { if (mounted) setReady(true); });
      instance.on('mouseenter', 'study-areas', () => { instance.getCanvas().style.cursor = 'pointer'; });
      instance.on('mouseleave', 'study-areas', () => { instance.getCanvas().style.cursor = ''; });
      instance.on('click', (event) => {
        const marker = instance.queryRenderedFeatures(event.point, { layers: ['detections'] })[0];
        if (marker?.properties) {
          const p = marker.properties;
          const content = document.createElement('div');
          const heading = document.createElement('strong');
          heading.textContent = platformLabels[p.platform] ?? p.platform;
          const detail = document.createElement('p');
          detail.textContent = `${p.day} · ${p.time.slice(0, 2)}:${p.time.slice(2)} UTC · ${p.daynight === 'D' ? 'Day' : 'Night'}`;
          const power = document.createElement('p');
          power.textContent = `Confidence ${p.confidence} · FRP ${p.frp == null ? 'unavailable' : `${p.frp} MW`}`;
          content.append(heading, detail, power);
          popup.current?.remove();
          popup.current = new Popup({ offset: 10 }).setLngLat((marker.geometry as Point).coordinates as [number, number]).setDOMContent(content).addTo(instance);
          return;
        }
        const area = instance.queryRenderedFeatures(event.point, { layers: ['study-areas'] })[0];
        if (area?.properties?.id) choose.current(area.properties.id);
      });
      map.current = instance;
    }).catch(() => { if (mounted) setUnavailable(true); });
    return () => { mounted = false; popup.current?.remove(); map.current?.remove(); map.current = null; };
  }, [regions]);

  function focus() {
    const [west, south, east, north] = selected.bounds;
    map.current?.fitBounds([[west, south], [east, north]], { padding: 44, maxZoom: 8, duration: 650 });
  }

  useEffect(() => {
    if (!ready || !map.current) return;
    const [west, south, east, north] = selected.bounds;
    popup.current?.remove();
    map.current.setFilter('study-focus', ['==', ['get', 'id'], selected.id]);
    map.current.fitBounds([[west, south], [east, north]], { padding: 44, maxZoom: 8, duration: 650 });
  }, [ready, selected]);

  useEffect(() => {
    if (!ready || !map.current) return;
    const collection: FeatureCollection<Point> = { type: 'FeatureCollection', features: points.map((point) => ({
      type: 'Feature', geometry: { type: 'Point', coordinates: [point.lon, point.lat] },
      properties: { ...point, color: colors[point.platform] ?? '#ffa362' },
    })) };
    popup.current?.remove();
    (map.current.getSource('hotspots') as GeoJSONSource).setData(collection);
  }, [ready, points]);

  return <div className="map-view">
    <div className="map-canvas" ref={host} />
    {unavailable && <div className="map-unavailable">WebGL is unavailable. Use the study area selector to explore the calendar and data.</div>}
    <div className="map-tag"><span /> {selected.name}</div>
    {ready && <div className="map-buttons">
      <button type="button" aria-label="Zoom in" onClick={() => map.current?.zoomIn()}><Plus size={16} /></button>
      <button type="button" aria-label="Zoom out" onClick={() => map.current?.zoomOut()}><Minus size={16} /></button>
      <button type="button" aria-label="Fit study area" onClick={focus}><Maximize2 size={14} /></button>
    </div>}
    <div className="map-legend">
      {Object.keys(colors).filter((id) => points.some((p) => p.platform === id)).map((id) =>
        <span key={id}><i style={{ background: colors[id] }} />{platformLabels[id].replace('VIIRS ', '').replace('MODIS ', '')}</span>)}
    </div>
  </div>;
}
