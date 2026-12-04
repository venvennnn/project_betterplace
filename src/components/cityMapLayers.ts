import { cellToBoundary } from "h3-js";
import type * as GeoJSON from "geojson";
import type { MapCellDatum, Palette5, RouteLine } from "@/contracts";
import { ROUTE_BLUE, UNAVAILABLE_FILL } from "@/palettes";

export const LIBERTY_STYLE_URL = "https://tiles.openfreemap.org/styles/liberty";

export const CELLS_SOURCE_ID = "bp-cells";
export const SELECTED_CELL_SOURCE_ID = "bp-selected-cell";
export const ROUTES_SOURCE_ID = "bp-routes";

export const CELLS_FILL_LAYER_ID = "cells-fill";
export const CELLS_COLUMNS_LAYER_ID = "cells-columns";
export const CELLS_SELECTED_LAYER_ID = "cells-selected";
export const ROUTES_CASING_LAYER_ID = "routes-casing";
export const ROUTES_LINE_LAYER_ID = "routes-line";
export const ROUTES_UNCERTAIN_LAYER_ID = "routes-uncertain";
export const BUILDING_3D_LAYER_ID = "building-3d";

export interface MinimalMapStyleLayer {
  id: string;
  type: string;
  source?: string;
  "source-layer"?: string;
  layout?: Record<string, unknown>;
}

export interface MinimalMapLike {
  getStyle?: () => { layers?: MinimalMapStyleLayer[] } | undefined;
  getLayer: (id: string) => MinimalMapStyleLayer | undefined;
  getSource: (id: string) => unknown;
  addSource: (id: string, source: unknown) => void;
  addLayer: (layer: Record<string, unknown>, beforeId?: string) => void;
  setPaintProperty: (layerId: string, name: string, value: unknown) => void;
  setLayoutProperty: (layerId: string, name: string, value: unknown) => void;
}

/**
 * Normalizes cell values into [0, 1] for both the 5-stop palette and column height (value * 300 m).
 * Scores in [0, 100] map linearly over 0..100 unless values exceed 100 (e.g. population counts),
 * in which case values map over 0..max.
 */
export function buildCellsGeoJson(
  cells: MapCellDatum[],
  valueKey: string
): GeoJSON.FeatureCollection<GeoJSON.Polygon> {
  const numericVals: number[] = [];
  for (const c of cells) {
    const v = c.values[valueKey];
    if (typeof v === "number" && Number.isFinite(v)) {
      numericVals.push(v);
    }
  }
  const maxVal = numericVals.length > 0 ? Math.max(...numericVals) : 1;
  const scaleMax =
    maxVal <= 1 ? 1 : maxVal <= 100 ? 100 : maxVal;

  const features: GeoJSON.Feature<GeoJSON.Polygon>[] = [];
  for (const cell of cells) {
    const raw = cell.values[valueKey] ?? null;
    const isValid = typeof raw === "number" && Number.isFinite(raw);
    const norm = isValid ? Math.max(0, Math.min(1, raw / scaleMax)) : null;

    // h3-js cellToBoundary returns [lat, lng] pairs by default; geoJson=true returns [lng, lat] closed ring
    let ring: [number, number][];
    try {
      ring = cellToBoundary(cell.h3, true) as [number, number][];
    } catch {
      // Fallback small hexagon around centre if an invalid test ID is passed
      const [lng, lat] = cell.centre;
      const d = 0.004;
      ring = [
        [lng - d, lat],
        [lng - d / 2, lat + d],
        [lng + d / 2, lat + d],
        [lng + d, lat],
        [lng + d / 2, lat - d],
        [lng - d / 2, lat - d],
        [lng - d, lat],
      ];
    }

    features.push({
      type: "Feature",
      id: cell.h3,
      properties: {
        h3: cell.h3,
        value: isValid ? raw : null,
        norm,
        isNull: !isValid,
      },
      geometry: {
        type: "Polygon",
        coordinates: [ring],
      },
    });
  }

  return {
    type: "FeatureCollection",
    features,
  };
}

export function buildSelectedCellGeoJson(
  cells: MapCellDatum[],
  selectedCellId: string | null
): GeoJSON.FeatureCollection<GeoJSON.Polygon> {
  if (!selectedCellId) {
    return { type: "FeatureCollection", features: [] };
  }
  const cell = cells.find((c) => c.h3 === selectedCellId);
  if (!cell) {
    return { type: "FeatureCollection", features: [] };
  }
  return buildCellsGeoJson([cell], "__selected__");
}

export function buildRoutesGeoJson(
  routes: RouteLine[]
): GeoJSON.FeatureCollection<GeoJSON.LineString> {
  return {
    type: "FeatureCollection",
    features: routes
      .filter((r) => r.coordinates.length >= 2)
      .map((r) => ({
        type: "Feature",
        properties: {
          id: r.id,
          kind: r.kind,
          label: r.label ?? "",
        },
        geometry: {
          type: "LineString",
          coordinates: r.coordinates,
        },
      })),
  };
}

export function paletteFillExpression(palette: Palette5): unknown[] {
  return [
    "case",
    ["==", ["get", "isNull"], true],
    UNAVAILABLE_FILL,
    [
      "interpolate",
      ["linear"],
      ["coalesce", ["get", "norm"], 0],
      0,
      palette[0],
      0.25,
      palette[1],
      0.5,
      palette[2],
      0.75,
      palette[3],
      1,
      palette[4],
    ],
  ];
}

export function restyleBaseMap(map: MinimalMapLike): void {
  if (map.getLayer("background")) {
    map.setPaintProperty("background", "background-color", "#EEF2F1");
  }
  if (map.getLayer("park")) {
    map.setPaintProperty("park", "fill-color", "#D6ECD2");
  }

  // Ensure building-3d exists and has the clean white + pale blue hospital styling
  if (map.getLayer(BUILDING_3D_LAYER_ID)) {
    map.setPaintProperty(BUILDING_3D_LAYER_ID, "fill-extrusion-color", [
      "match",
      ["get", "class"],
      "hospital",
      "#C9DDF2",
      "#FFFFFF",
    ]);
    map.setPaintProperty(BUILDING_3D_LAYER_ID, "fill-extrusion-opacity", 0.95);
  } else {
    // Check if there is a vector source for buildings in liberty style
    const styleLayers = map.getStyle?.()?.layers ?? [];
    const buildingLayer = styleLayers.find(
      (l) => l.id === "building" || l["source-layer"] === "building"
    );
    const sourceName = buildingLayer?.source ?? "openmaptiles";
    map.addLayer({
      id: BUILDING_3D_LAYER_ID,
      type: "fill-extrusion",
      source: sourceName,
      "source-layer": "building",
      minzoom: 12,
      paint: {
        "fill-extrusion-color": [
          "match",
          ["get", "class"],
          "hospital",
          "#C9DDF2",
          "#FFFFFF",
        ],
        "fill-extrusion-height": ["coalesce", ["get", "render_height"], 10],
        "fill-extrusion-base": ["coalesce", ["get", "render_min_height"], 0],
        "fill-extrusion-opacity": 0.95,
      },
    });
  }
}

export function ensureCityMapLayers(
  map: MinimalMapLike,
  options: {
    palette: Palette5;
    showColumns: boolean;
    cellsGeoJson?: GeoJSON.FeatureCollection;
    selectedGeoJson?: GeoJSON.FeatureCollection;
    routesGeoJson?: GeoJSON.FeatureCollection;
  }
): void {
  restyleBaseMap(map);

  const beforeBuildingId = map.getLayer(BUILDING_3D_LAYER_ID)
    ? BUILDING_3D_LAYER_ID
    : undefined;

  if (!map.getSource(CELLS_SOURCE_ID)) {
    map.addSource(CELLS_SOURCE_ID, {
      type: "geojson",
      data: options.cellsGeoJson ?? { type: "FeatureCollection", features: [] },
    });
  }

  if (!map.getSource(SELECTED_CELL_SOURCE_ID)) {
    map.addSource(SELECTED_CELL_SOURCE_ID, {
      type: "geojson",
      data: options.selectedGeoJson ?? {
        type: "FeatureCollection",
        features: [],
      },
    });
  }

  if (!map.getSource(ROUTES_SOURCE_ID)) {
    map.addSource(ROUTES_SOURCE_ID, {
      type: "geojson",
      data: options.routesGeoJson ?? { type: "FeatureCollection", features: [] },
    });
  }

  const fillColorExpr = paletteFillExpression(options.palette);

  if (!map.getLayer(CELLS_FILL_LAYER_ID)) {
    map.addLayer(
      {
        id: CELLS_FILL_LAYER_ID,
        type: "fill",
        source: CELLS_SOURCE_ID,
        paint: {
          "fill-color": fillColorExpr,
          "fill-opacity": 0.45,
          "fill-outline-color": "rgba(18, 22, 31, 0.14)",
        },
      },
      beforeBuildingId
    );
  } else {
    map.setPaintProperty(CELLS_FILL_LAYER_ID, "fill-color", fillColorExpr);
  }

  if (!map.getLayer(CELLS_COLUMNS_LAYER_ID)) {
    map.addLayer(
      {
        id: CELLS_COLUMNS_LAYER_ID,
        type: "fill-extrusion",
        source: CELLS_SOURCE_ID,
        filter: ["==", ["get", "isNull"], false],
        layout: {
          visibility: options.showColumns ? "visible" : "none",
        },
        paint: {
          "fill-extrusion-color": fillColorExpr,
          "fill-extrusion-height": ["*", ["coalesce", ["get", "norm"], 0], 300],
          "fill-extrusion-base": 0,
          "fill-extrusion-opacity": 0.75,
        },
      },
      beforeBuildingId
    );
  } else {
    map.setPaintProperty(
      CELLS_COLUMNS_LAYER_ID,
      "fill-extrusion-color",
      fillColorExpr
    );
    map.setLayoutProperty(
      CELLS_COLUMNS_LAYER_ID,
      "visibility",
      options.showColumns ? "visible" : "none"
    );
  }

  if (!map.getLayer(CELLS_SELECTED_LAYER_ID)) {
    map.addLayer(
      {
        id: CELLS_SELECTED_LAYER_ID,
        type: "line",
        source: SELECTED_CELL_SOURCE_ID,
        paint: {
          "line-color": "#12161F",
          "line-width": 3,
        },
      },
      beforeBuildingId
    );
  }

  // Routes layers (above cells, white casing + coloured line)
  if (!map.getLayer(ROUTES_CASING_LAYER_ID)) {
    map.addLayer({
      id: ROUTES_CASING_LAYER_ID,
      type: "line",
      source: ROUTES_SOURCE_ID,
      filter: ["!=", ["get", "kind"], "uncertain"],
      layout: {
        "line-join": "round",
        "line-cap": "round",
      },
      paint: {
        "line-color": "#FFFFFF",
        "line-width": 10,
      },
    });
  }

  if (!map.getLayer(ROUTES_LINE_LAYER_ID)) {
    map.addLayer({
      id: ROUTES_LINE_LAYER_ID,
      type: "line",
      source: ROUTES_SOURCE_ID,
      filter: ["==", ["get", "kind"], "accessible"],
      layout: {
        "line-join": "round",
        "line-cap": "round",
      },
      paint: {
        "line-color": ROUTE_BLUE,
        "line-width": 4,
      },
    });
  }

  if (!map.getLayer("routes-shortest")) {
    map.addLayer({
      id: "routes-shortest",
      type: "line",
      source: ROUTES_SOURCE_ID,
      filter: ["==", ["get", "kind"], "shortest"],
      layout: {
        "line-join": "round",
        "line-cap": "round",
      },
      paint: {
        "line-color": "#5B6273",
        "line-width": 4,
        "line-dasharray": [2, 2],
      },
    });
  }

  if (!map.getLayer(ROUTES_UNCERTAIN_LAYER_ID)) {
    map.addLayer({
      id: ROUTES_UNCERTAIN_LAYER_ID,
      type: "line",
      source: ROUTES_SOURCE_ID,
      filter: ["==", ["get", "kind"], "uncertain"],
      layout: {
        "line-join": "round",
        "line-cap": "round",
      },
      paint: {
        "line-color": "#6E7484",
        "line-width": 4,
        "line-dasharray": [1.5, 1.5],
      },
    });
  }
}

export const JOURNEY_SOURCE_ID = "bp-journey";
const JOURNEY_SITE_ARROW_IMAGE = "journey-site-arrow-image";

function firstBaseLabel(layers: MinimalMapStyleLayer[] = []) {
  const symbols = layers.filter(layer => layer.type === "symbol" && layer.id !== "journey-point-names");
  return (symbols.find(layer => layer.layout?.["text-field"]) ?? symbols[0])?.id;
}

export function ensureJourneyLayers(map: MinimalMapLike, data: GeoJSON.FeatureCollection) {
  if (map.getSource(JOURNEY_SOURCE_ID)) return;
  const labels = firstBaseLabel(map.getStyle?.()?.layers);
  map.addSource(JOURNEY_SOURCE_ID, { type: "geojson", data });
  const color = ["coalesce", ["get", "color"], ROUTE_BLUE];
  map.addLayer({
    id: "journey-fit-heat", source: JOURNEY_SOURCE_ID, type: "heatmap",
    filter: ["has", "fitIntensity"],
    paint: {
      "heatmap-weight": ["get", "fitIntensity"],
      "heatmap-radius": ["interpolate", ["exponential", 1.6], ["zoom"], 9, 6, 12, 19, 15, 55],
      "heatmap-color": ["interpolate", ["linear"], ["heatmap-density"],
        0, "rgba(18,124,108,0)", 0.25, "#a7e3d4", 0.55, "#35b3a1", 1, "#075957"],
      "heatmap-opacity": 0.52,
    },
  }, labels);
  map.addLayer({
    id: "journey-cafe-heat", source: JOURNEY_SOURCE_ID, type: "fill",
    filter: ["has", "cafeIntensity"],
    paint: {
      "fill-color": ["interpolate", ["linear"], ["get", "cafeIntensity"], 0, "#fff4cf", 0.35, "#f8b545", 0.7, "#d54c22", 1, "#82162a"],
      "fill-opacity": 0.67,
    },
  }, labels);
  map.addLayer({
    id: "journey-zone", source: JOURNEY_SOURCE_ID, type: "fill",
    filter: ["all", ["==", ["geometry-type"], "Polygon"], ["!", ["has", "cafeIntensity"]], ["!=", ["get", "highlight"], true]],
    paint: { "fill-color": color, "fill-opacity": 0.36 },
  }, labels);
  map.addLayer({
    id: "journey-outline", source: JOURNEY_SOURCE_ID, type: "line",
    filter: ["all", ["==", ["geometry-type"], "Polygon"], ["!", ["has", "cafeIntensity"]], ["!=", ["get", "highlight"], true]],
    paint: { "line-color": color, "line-width": 2 },
  }, labels);
  // Selected cell: border only, with a soft pulsing halo (see animateJourneyHighlight).
  const highlighted = ["==", ["get", "highlight"], true];
  map.addLayer({
    id: JOURNEY_HIGHLIGHT_GLOW, source: JOURNEY_SOURCE_ID, type: "line", filter: highlighted,
    layout: { "line-join": "round" },
    paint: { "line-color": color, "line-width": 10, "line-blur": 6, "line-opacity": 0.35 },
  });
  map.addLayer({
    id: "journey-cell-highlight", source: JOURNEY_SOURCE_ID, type: "line", filter: highlighted,
    layout: { "line-join": "round" },
    paint: { "line-color": color, "line-width": 4 },
  });
  const selectedRoute = ["has", "profile"];
  const routeOffset = ["coalesce", ["get", "offset"], 0];
  map.addLayer({
    id: "journey-route-casing", source: JOURNEY_SOURCE_ID, type: "line",
    filter: selectedRoute,
    layout: { "line-cap": "round", "line-join": "round" },
    paint: { "line-color": "#ffffff", "line-width": 7, "line-offset": routeOffset },
  }, labels);
  map.addLayer({
    id: "journey-route", source: JOURNEY_SOURCE_ID, type: "line",
    filter: selectedRoute,
    layout: { "line-cap": "round", "line-join": "round" },
    paint: { "line-color": color, "line-width": 5, "line-offset": routeOffset },
  }, labels);
  map.addLayer({
    id: "journey-points", source: JOURNEY_SOURCE_ID, type: "circle",
    filter: ["all", ["==", ["geometry-type"], "Point"], ["!", ["has", "fitIntensity"]], ["!", ["has", "recommended"]]],
    paint: { "circle-color": color, "circle-radius": ["coalesce", ["get", "pointRadius"], 6], "circle-stroke-color": "#FFFFFF", "circle-stroke-width": 2 },
  }, labels);
  map.addLayer({
    id: "journey-point-names", source: JOURNEY_SOURCE_ID, type: "symbol",
    filter: ["all", ["==", ["geometry-type"], "Point"], ["has", "name"]],
    layout: { "text-field": ["get", "name"], "text-offset": [0, 1.1], "text-size": 12 },
    paint: { "text-color": "#12161F", "text-halo-color": "#FFFFFF", "text-halo-width": 1.5 },
  }, labels);
  const recommended = ["==", ["get", "recommended"], true];
  map.addLayer({
    id: "journey-site-glow", source: JOURNEY_SOURCE_ID, type: "circle", filter: recommended,
    paint: { "circle-radius": 24, "circle-color": "#75d7ff", "circle-blur": 0.55, "circle-opacity": 0.9 },
  });
  map.addLayer({
    id: "journey-site-pin", source: JOURNEY_SOURCE_ID, type: "circle", filter: recommended,
    paint: { "circle-radius": 9, "circle-color": "#29a7e5", "circle-stroke-color": "#fff", "circle-stroke-width": 3 },
  });
  map.addLayer({
    id: "journey-site-arrows", source: JOURNEY_SOURCE_ID, type: "symbol", filter: recommended,
    layout: {
      "icon-image": JOURNEY_SITE_ARROW_IMAGE,
      "icon-size": 1.35,
      "icon-anchor": "bottom",
      "icon-offset": [0, -10],
      "icon-allow-overlap": true,
      "icon-ignore-placement": true,
    },
  });
}

function registerJourneySiteArrows(map: import("maplibre-gl").Map) {
  // One big arrow pointing down at the recommended site.
  const canvas = document.createElement("canvas");
  canvas.width = 120;
  canvas.height = 150;
  const paint = canvas.getContext("2d");
  if (!paint) return;

  paint.scale(2, 2);
  paint.lineCap = "round";
  paint.lineJoin = "round";
  paint.beginPath();
  paint.moveTo(30, 8);
  paint.lineTo(30, 62);
  paint.moveTo(10, 42);
  paint.lineTo(30, 64);
  paint.lineTo(50, 42);
  paint.strokeStyle = "#ffffff";
  paint.lineWidth = 17;
  paint.stroke();
  paint.strokeStyle = "#087db5";
  paint.lineWidth = 10;
  paint.stroke();
  map.addImage(JOURNEY_SITE_ARROW_IMAGE, paint.getImageData(0, 0, canvas.width, canvas.height), { pixelRatio: 2 });
}

const JOURNEY_HIGHLIGHT_GLOW = "journey-cell-glow";
const highlightFrames = new WeakMap<object, number>();

function animateJourneyHighlight(map: import("maplibre-gl").Map, on: boolean) {
  const frame = highlightFrames.get(map);
  if (!on || typeof window === "undefined" || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
    if (frame !== undefined) cancelAnimationFrame(frame);
    highlightFrames.delete(map);
    return;
  }
  if (frame !== undefined) return;
  const start = performance.now();
  const tick = (now: number) => {
    if (!map.getLayer(JOURNEY_HIGHLIGHT_GLOW)) { highlightFrames.delete(map); return; }
    const wave = (Math.sin((now - start) / 450) + 1) / 2;
    map.setPaintProperty(JOURNEY_HIGHLIGHT_GLOW, "line-width", 6 + wave * 12);
    map.setPaintProperty(JOURNEY_HIGHLIGHT_GLOW, "line-opacity", 0.55 - wave * 0.4);
    highlightFrames.set(map, requestAnimationFrame(tick));
  };
  highlightFrames.set(map, requestAnimationFrame(tick));
}

const arrowFrames = new WeakMap<object, number>();

/** Bobs the recommended-site arrow up and down. */
function animateJourneySiteArrow(map: import("maplibre-gl").Map, on: boolean) {
  const frame = arrowFrames.get(map);
  if (!on || typeof window === "undefined" || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
    if (frame !== undefined) cancelAnimationFrame(frame);
    arrowFrames.delete(map);
    return;
  }
  if (frame !== undefined) return;
  const tick = (now: number) => {
    if (!map.getLayer("journey-site-arrows")) { arrowFrames.delete(map); return; }
    const bounce = Math.abs(Math.sin(now / 380));
    map.setLayoutProperty("journey-site-arrows", "icon-offset", [0, -10 - bounce * 14]);
    arrowFrames.set(map, requestAnimationFrame(tick));
  };
  arrowFrames.set(map, requestAnimationFrame(tick));
}

export function updateJourneyLayers(map: import("maplibre-gl").Map, data: GeoJSON.FeatureCollection) {
  if (!map.hasImage(JOURNEY_SITE_ARROW_IMAGE) && data.features.some(feature => feature.properties?.recommended)) {
    registerJourneySiteArrows(map);
  }
  ensureJourneyLayers(map as unknown as MinimalMapLike, data);
  map.getSource<import("maplibre-gl").GeoJSONSource>(JOURNEY_SOURCE_ID)?.setData(data);

  const highlighted = data.features.some(feature => feature.properties?.highlight);
  animateJourneyHighlight(map, highlighted);
  animateJourneySiteArrow(map, data.features.some(feature => feature.properties?.recommended));
}
