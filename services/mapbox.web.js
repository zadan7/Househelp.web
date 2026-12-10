// Web replacement for '@rnmapbox/maps' (see metro.config.js).
// The official package only ships a bare-bones web stub (no ShapeSource / LineLayer / StyleURL.Light),
// which crashes the map page as soon as a route is drawn. This version implements the parts the app uses
// directly on top of mapbox-gl.
import React, {
  createContext, forwardRef, isValidElement, useContext, useEffect, useImperativeHandle, useMemo, useRef, useState,
} from 'react';
import { createPortal } from 'react-dom';
import mapboxgl from 'mapbox-gl';
import 'mapbox-gl/dist/mapbox-gl.css';

const MapContext = createContext({ map: null });
const SourceContext = createContext(null);

export const StyleURL = {
  Street: 'mapbox://styles/mapbox/streets-v12',
  Light: 'mapbox://styles/mapbox/light-v11',
  Dark: 'mapbox://styles/mapbox/dark-v11',
  Satellite: 'mapbox://styles/mapbox/satellite-v9',
};

export const setAccessToken = (token) => {
  mapboxgl.accessToken = token || '';
};

// Free OpenStreetMap tiles, used whenever there is no Mapbox token.
const OSM_STYLE = {
  version: 8,
  sources: {
    osm: {
      type: 'raster',
      tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
      tileSize: 256,
      maxzoom: 19,
      attribution: '© OpenStreetMap contributors',
    },
  },
  layers: [{ id: 'osm', type: 'raster', source: 'osm' }],
};

const resolveStyle = (styleURL) => {
  const hasToken = !!mapboxgl.accessToken;
  if (typeof styleURL === 'string' && styleURL.startsWith('mapbox://')) return hasToken ? styleURL : OSM_STYLE;
  if (typeof styleURL === 'string' && styleURL) return styleURL;
  return hasToken ? StyleURL.Light : OSM_STYLE;
};

const toPadding = (padding) => {
  if (padding === undefined || padding === null) return undefined;
  if (typeof padding === 'number') return padding;
  if (Array.isArray(padding)) {
    if (padding.length === 1) return padding[0];
    if (padding.length === 2) return { top: padding[0], bottom: padding[0], left: padding[1], right: padding[1] };
    if (padding.length >= 4) return { top: padding[0], right: padding[1], bottom: padding[2], left: padding[3] };
  }
  return padding;
};

// Runs fn once the style is ready (sources/layers can only be added after that).
const whenStyleReady = (map, fn) => {
  if (map.isStyleLoaded()) {
    fn();
    return () => {};
  }
  const handler = () => {
    if (map.isStyleLoaded()) {
      map.off('styledata', handler);
      fn();
    }
  };
  map.on('styledata', handler);
  return () => map.off('styledata', handler);
};

export const MapView = ({ styleURL, onPress, children }) => {
  const containerRef = useRef(null);
  const onPressRef = useRef(onPress);
  onPressRef.current = onPress;
  const [map, setMap] = useState(null);

  useEffect(() => {
    if (!containerRef.current) return undefined;
    let instance;
    try {
      instance = new mapboxgl.Map({
        container: containerRef.current,
        style: resolveStyle(styleURL),
        center: [3.3792, 6.5244],
        zoom: 12,
        attributionControl: true,
      });
    } catch (error) {
      console.warn('Map could not start:', error?.message || error);
      return undefined;
    }
    instance.on('click', (event) => onPressRef.current?.(event));
    instance.on('error', (event) => console.warn('Map error:', event?.error?.message || event));
    const resizer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => instance.resize()) : null;
    resizer?.observe(containerRef.current);
    setMap(instance);
    return () => {
      resizer?.disconnect();
      instance.remove();
      setMap(null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 }}>
      <div ref={containerRef} style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 }} />
      {map ? <MapContext.Provider value={{ map }}>{children}</MapContext.Provider> : null}
    </div>
  );
};

export const Camera = forwardRef(({ defaultSettings }, ref) => {
  const { map } = useContext(MapContext);
  const settings = useRef(defaultSettings);

  useEffect(() => {
    const s = settings.current;
    if (!map || !s) return;
    map.jumpTo({
      ...(s.centerCoordinate ? { center: s.centerCoordinate.slice(0, 2) } : {}),
      ...(s.zoomLevel !== undefined ? { zoom: s.zoomLevel } : {}),
    });
  }, [map]);

  useImperativeHandle(ref, () => ({
    setCamera: ({ centerCoordinate, zoomLevel, heading, pitch, animationDuration = 0 } = {}) => {
      if (!map) return;
      map.easeTo({
        ...(centerCoordinate ? { center: centerCoordinate.slice(0, 2) } : {}),
        ...(zoomLevel !== undefined ? { zoom: zoomLevel } : {}),
        ...(heading !== undefined ? { bearing: heading } : {}),
        ...(pitch !== undefined ? { pitch } : {}),
        duration: animationDuration,
      });
    },
    fitBounds: (ne, sw, padding = 0, animationDuration = 0) => {
      if (!map) return;
      try {
        map.fitBounds([sw.slice(0, 2), ne.slice(0, 2)], { padding: toPadding(padding), duration: animationDuration, maxZoom: 17 });
      } catch (error) {
        map.fitBounds([sw.slice(0, 2), ne.slice(0, 2)], { padding: 40, duration: animationDuration, maxZoom: 17 });
      }
    },
    flyTo: (center, duration = 1000) => map?.flyTo({ center: center.slice(0, 2), duration }),
    moveTo: (center, duration = 0) => map?.easeTo({ center: center.slice(0, 2), duration }),
    zoomTo: (zoom, duration = 500) => map?.easeTo({ zoom, duration }),
  }), [map]);

  return null;
});

const toAnchorName = (anchor) => {
  if (!anchor) return 'center';
  if (anchor.y >= 0.75) return 'bottom';
  if (anchor.y <= 0.25) return 'top';
  return 'center';
};

export const MarkerView = ({ coordinate, anchor, children }) => {
  const { map } = useContext(MapContext);
  const marker = useMemo(() => {
    const element = document.createElement('div');
    return new mapboxgl.Marker({ element, anchor: toAnchorName(anchor) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!map) return undefined;
    marker.setLngLat([coordinate[0], coordinate[1]]).addTo(map);
    return () => marker.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map]);

  useEffect(() => {
    marker.setLngLat([coordinate[0], coordinate[1]]);
  }, [marker, coordinate[0], coordinate[1]]);

  return createPortal(isValidElement(children) ? children : null, marker.getElement());
};

export const ShapeSource = ({ id, shape, children }) => {
  const { map } = useContext(MapContext);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!map) return undefined;
    let cancelled = false;
    const stop = whenStyleReady(map, () => {
      if (cancelled) return;
      if (!map.getSource(id)) map.addSource(id, { type: 'geojson', data: shape });
      setReady(true);
    });
    return () => {
      cancelled = true;
      stop();
      setReady(false);
      try {
        (map.getStyle()?.layers || []).filter((layer) => layer.source === id).forEach((layer) => map.removeLayer(layer.id));
        if (map.getSource(id)) map.removeSource(id);
      } catch (error) {}
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, id]);

  useEffect(() => {
    const source = map?.getSource?.(id);
    if (ready && source) source.setData(shape);
  }, [map, id, shape, ready]);

  return ready ? <SourceContext.Provider value={id}>{children}</SourceContext.Provider> : null;
};

const LAYOUT_KEYS = new Set(['lineCap', 'lineJoin', 'lineMiterLimit', 'lineRoundLimit']);
const kebab = (key) => key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

export const LineLayer = ({ id, style = {} }) => {
  const { map } = useContext(MapContext);
  const sourceId = useContext(SourceContext);

  useEffect(() => {
    if (!map || !sourceId) return undefined;
    const paint = {};
    const layout = {};
    Object.entries(style).forEach(([key, value]) => {
      (LAYOUT_KEYS.has(key) ? layout : paint)[kebab(key)] = value;
    });
    if (!map.getLayer(id)) map.addLayer({ id, type: 'line', source: sourceId, layout, paint });
    return () => {
      try {
        if (map.getLayer(id)) map.removeLayer(id);
      } catch (error) {}
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, sourceId, id, JSON.stringify(style)]);

  return null;
};

const Mapbox = { MapView, Camera, MarkerView, ShapeSource, LineLayer, StyleURL, setAccessToken };
export default Mapbox;
