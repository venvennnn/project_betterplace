"use client";

import React, { useEffect, useRef, useState } from "react";
import type { GeoJSONSource, Map as MapLibreMap, Marker } from "maplibre-gl";
import type { CityMapProps } from "@/contracts";
import { DEFAULT_REGION } from "@/regions";
import {
  buildCellsGeoJson,
  buildRoutesGeoJson,
  buildSelectedCellGeoJson,
  CELLS_FILL_LAYER_ID,
  CELLS_SOURCE_ID,
  ensureCityMapLayers,
  updateJourneyLayers,
  LIBERTY_STYLE_URL,
  ROUTES_SOURCE_ID,
  SELECTED_CELL_SOURCE_ID,
} from "./cityMapLayers";

export default function CityMap({
  cells,
  palette,
  valueKey,
  showColumns,
  selectedCellId,
  onSelectCell,
  routes = [],
  pins = [],
  onPick,
  is3d,
  onToggle3d,
  centre = DEFAULT_REGION.centre,
  zoom = DEFAULT_REGION.zoom,
  flyTo,
  overlay,
  className = "",
  interactive = true,
  showControls = true,
  showAttribution = true,
  onReady,
  journeyFeatures,
}: CityMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const markersRef = useRef<Marker[]>([]);
  const [mapLoaded, setMapLoaded] = useState(false);
  const [internal3d, setInternal3d] = useState(is3d);

  // Keep latest callbacks in refs so map event handlers never go stale
  const onSelectCellRef = useRef(onSelectCell);
  onSelectCellRef.current = onSelectCell;
  const onPickRef = useRef(onPick);
  onPickRef.current = onPick;
  const onReadyRef = useRef(onReady);
  onReadyRef.current = onReady;

  useEffect(() => {
    setInternal3d(is3d);
  }, [is3d]);

  // Mount MapLibre GL JS client-side only and clean up on unmount
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let cancelled = false;
    let mapInstance: MapLibreMap | null = null;

    import("maplibre-gl").then((mod) => {
      if (cancelled || !containerRef.current) return;

      mod.setWorkerUrl(
        new URL("maplibre-gl/dist/maplibre-gl-worker.mjs", import.meta.url).href,
      );
      const map = new mod.Map({
        container: containerRef.current,
        interactive,
        style: LIBERTY_STYLE_URL,
        center: centre,
        zoom,
        pitch: is3d ? 55 : 0,
        bearing: is3d ? -20 : 0,
        attributionControl: showAttribution && {
          compact: true,
          customAttribution:
            "OpenStreetMap contributors · OpenFreeMap",
        },
      });

      mapInstance = map;
      mapRef.current = map;

      map.on("load", () => {
        if (cancelled) return;
        const cellsGeo = buildCellsGeoJson(cells, valueKey);
        const selectedGeo = buildSelectedCellGeoJson(cells, selectedCellId);
        const routesGeo = buildRoutesGeoJson(routes);

        ensureCityMapLayers(map as unknown as Parameters<typeof ensureCityMapLayers>[0], {
          palette,
          showColumns,
          cellsGeoJson: cellsGeo,
          selectedGeoJson: selectedGeo,
          routesGeoJson: routesGeo,
        });

        setMapLoaded(true);
        onReadyRef.current?.(map);
      });

      map.on("click", (e) => {
        if (onPickRef.current) {
          onPickRef.current(e.lngLat.lng, e.lngLat.lat);
        }
        if (map.getLayer(CELLS_FILL_LAYER_ID)) {
          const features = map.queryRenderedFeatures(e.point, {
            layers: [CELLS_FILL_LAYER_ID],
          });
          const hit = features[0];
          const h3 = hit?.properties?.h3;
          if (typeof h3 === "string" && onSelectCellRef.current) {
            onSelectCellRef.current(h3);
          }
        }
      });

      map.on("mouseenter", CELLS_FILL_LAYER_ID, () => {
        map.getCanvas().style.cursor = "pointer";
      });
      map.on("mouseleave", CELLS_FILL_LAYER_ID, () => {
        map.getCanvas().style.cursor = "";
      });
    });

    return () => {
      cancelled = true;
      for (const m of markersRef.current) {
        m.remove();
      }
      markersRef.current = [];
      if (mapInstance) {
        onReadyRef.current?.(null);
        mapInstance.remove();
      }
      mapRef.current = null;
      setMapLoaded(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapLoaded) return;
    const handlers = [map.boxZoom, map.doubleClickZoom, map.dragPan, map.dragRotate, map.keyboard, map.scrollZoom, map.touchZoomRotate, map.touchPitch];
    for (const handler of handlers) {
      if (interactive) handler.enable();
      else handler.disable();
    }
  }, [interactive, mapLoaded]);

  useEffect(() => {
    if (mapLoaded && mapRef.current && journeyFeatures) {
      updateJourneyLayers(mapRef.current, journeyFeatures);
    }
  }, [journeyFeatures, mapLoaded]);

  // Sync cells, palette, columns, selectedCellId, routes
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapLoaded) return;

    const cellsGeo = buildCellsGeoJson(cells, valueKey);
    const selectedGeo = buildSelectedCellGeoJson(cells, selectedCellId);
    const routesGeo = buildRoutesGeoJson(routes);

    ensureCityMapLayers(map as unknown as Parameters<typeof ensureCityMapLayers>[0], {
      palette,
      showColumns,
      cellsGeoJson: cellsGeo,
      selectedGeoJson: selectedGeo,
      routesGeoJson: routesGeo,
    });

    const cellsSrc = map.getSource(CELLS_SOURCE_ID) as GeoJSONSource | undefined;
    cellsSrc?.setData(cellsGeo);

    const selectedSrc = map.getSource(SELECTED_CELL_SOURCE_ID) as
      | GeoJSONSource
      | undefined;
    selectedSrc?.setData(selectedGeo);

    const routesSrc = map.getSource(ROUTES_SOURCE_ID) as
      | GeoJSONSource
      | undefined;
    routesSrc?.setData(routesGeo);
  }, [cells, palette, valueKey, showColumns, selectedCellId, routes, mapLoaded]);

  // Sync 3D pitch/bearing
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    map.easeTo({
      pitch: internal3d ? 55 : 0,
      bearing: internal3d ? -20 : 0,
      duration: 450,
    });
  }, [internal3d]);

  // Sync flyTo
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !flyTo) return;
    map.flyTo({
      center: [flyTo.lng, flyTo.lat],
      zoom: flyTo.zoom ?? Math.max(map.getZoom(), 14),
      duration: 650,
    });
  }, [flyTo]);

  // Sync DOM markers for pins
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapLoaded) return;

    let cancelled = false;
    for (const m of markersRef.current) {
      m.remove();
    }
    markersRef.current = [];

    if (pins.length === 0) return;

    import("maplibre-gl").then((mod) => {
      if (cancelled || !mapRef.current) return;
      const nextMarkers: Marker[] = [];

      for (const pin of pins) {
        const el = document.createElement("div");
        el.className = "bp-pin";
        el.setAttribute("role", "img");
        el.setAttribute("aria-label", pin.label ?? pin.kind);
        if (pin.label) {
          el.title = pin.label;
        }

        if (pin.kind === "barrier") {
          el.classList.add("bp-pin-barrier");
        } else if (pin.kind === "care") {
          el.classList.add("bp-pin-care");
        } else if (pin.kind === "proposed_care") {
          el.classList.add("bp-pin-proposed-care");
          el.textContent = pin.label ?? "+";
        } else if (pin.kind === "shop") {
          el.classList.add("bp-pin-shop");
          el.textContent = pin.label ?? "S";
        }

        const marker = new mod.Marker({ element: el })
          .setLngLat([pin.lng, pin.lat])
          .addTo(mapRef.current);
        nextMarkers.push(marker);
      }

      markersRef.current = nextMarkers;
    });

    return () => {
      cancelled = true;
    };
  }, [pins, mapLoaded]);

  function handleToggle3d() {
    const next = !internal3d;
    setInternal3d(next);
    onToggle3d?.(next);
  }

  function handleResetNorth() {
    const map = mapRef.current;
    if (!map) return;
    map.easeTo({ bearing: 0, duration: 350 });
  }

  return (
    <div className={`city-map-root ${className}`}>
      <div
        ref={containerRef}
        className="city-map-canvas-host"
        data-testid="city-map-canvas-host"
      />

      {showControls && <div className="map-controls-tr">
        <button
          type="button"
          className="icon-btn"
          onClick={handleToggle3d}
          aria-label={internal3d ? "Switch to 2D map view" : "Switch to 3D map view"}
          title={internal3d ? "2D" : "3D"}
          style={{ fontSize: 12, fontWeight: 700 }}
        >
          {internal3d ? "2D" : "3D"}
        </button>
        <button
          type="button"
          className="icon-btn"
          onClick={handleResetNorth}
          aria-label="Reset north"
          title="Reset north"
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            aria-hidden="true"
          >
            <polygon points="12,3 16,13 12,11 8,13" fill="currentColor" />
            <polygon points="12,21 16,13 12,15 8,13" />
          </svg>
        </button>
      </div>}

      {overlay}
    </div>
  );
}
