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
export const JOURNEY_PROGRESS_ID = "bp-journey-progress";

function firstBaseLabel(layers: MinimalMapStyleLayer[] = []) {
  const symbols = layers.filter(layer => layer.type === "symbol" && layer.id !== "journey-point-names");
  return (symbols.find(layer => layer.layout?.["text-field"]) ?? symbols[0])?.id;
}

export function ensureJourneyLayers(map: MinimalMapLike, data: GeoJSON.FeatureCollection) {
  if (map.getSource(JOURNEY_SOURCE_ID)) return;
  const labels = firstBaseLabel(map.getStyle?.()?.layers);
  map.addSource(JOURNEY_SOURCE_ID, { type: "geojson", data });
  map.addSource(JOURNEY_PROGRESS_ID, { type: "geojson", data: { type: "FeatureCollection", features: [] } });
  const color = ["coalesce", ["get", "color"], ROUTE_BLUE];
  map.addLayer({
    id: "journey-cafe-heat", source: JOURNEY_SOURCE_ID, type: "fill",
    filter: ["has", "density"],
    paint: {
      "fill-color": ["interpolate", ["linear"], ["get", "density"], 0, "#fff4cf", 0.35, "#f8b545", 0.7, "#d54c22", 1, "#82162a"],
      "fill-opacity": 0.67,
    },
  }, labels);
  map.addLayer({
    id: "journey-zone", source: JOURNEY_SOURCE_ID, type: "fill",
    filter: ["all", ["==", ["geometry-type"], "Polygon"], ["!", ["has", "density"]]],
    paint: { "fill-color": color, "fill-opacity": 0.36 },
  }, labels);
  map.addLayer({
    id: "journey-outline", source: JOURNEY_SOURCE_ID, type: "line",
    filter: ["all", ["==", ["geometry-type"], "Polygon"], ["!", ["has", "density"]]],
    paint: { "line-color": color, "line-width": 2 },
  }, labels);
  map.addLayer({
    id: "journey-cell-highlight", source: JOURNEY_SOURCE_ID, type: "fill-extrusion",
    filter: ["==", ["get", "highlight"], true],
    paint: { "fill-extrusion-color": color, "fill-extrusion-height": 12, "fill-extrusion-opacity": 0.45 },
  }, labels);
  map.addLayer({
    id: "journey-route-comparison", source: JOURNEY_SOURCE_ID, type: "line",
    filter: ["==", ["get", "comparison"], true],
    paint: { "line-color": "#5b6273", "line-width": 4, "line-dasharray": [2, 2] },
  }, labels);
  const selectedRoute = ["all", ["==", ["geometry-type"], "LineString"], ["!", ["has", "comparison"]]];
  map.addLayer({
    id: "journey-route-casing", source: JOURNEY_SOURCE_ID, type: "line",
    filter: selectedRoute,
    layout: { "line-cap": "round", "line-join": "round" },
    paint: { "line-color": "#ffffff", "line-width": 9 },
  }, labels);
  map.addLayer({
    id: "journey-route", source: JOURNEY_SOURCE_ID, type: "line",
    filter: selectedRoute,
    layout: { "line-cap": "round", "line-join": "round" },
    paint: { "line-color": color, "line-width": 5 },
  }, labels);
  map.addLayer({
    id: "journey-trail", source: JOURNEY_PROGRESS_ID, type: "line",
    filter: ["==", ["geometry-type"], "LineString"],
    layout: { "line-cap": "round", "line-join": "round" },
    paint: { "line-color": "#006d5c", "line-width": 7 },
  }, labels);
  for (const [id, source] of [["journey-points", JOURNEY_SOURCE_ID], ["journey-walker", JOURNEY_PROGRESS_ID]] as const) {
    const walker = source === JOURNEY_PROGRESS_ID;
    map.addLayer({
      id, source, type: "circle", filter: ["all", ["==", ["geometry-type"], "Point"], ["!", ["has", "recommended"]]],
      paint: {
        "circle-color": walker ? "#006d5c" : color,
        "circle-radius": walker ? 10 : 6,
        "circle-stroke-color": "#FFFFFF",
        "circle-stroke-width": walker ? 3 : 2,
      },
    }, labels);
  }
  map.addLayer({
    id: "journey-point-names", source: JOURNEY_SOURCE_ID, type: "symbol",
    filter: ["all", ["==", ["geometry-type"], "Point"], ["has", "name"], ["!", ["has", "recommended"]]],
    layout: { "text-field": ["get", "name"], "text-offset": [0, 1.1], "text-size": 12 },
    paint: { "text-color": "#12161F", "text-halo-color": "#FFFFFF", "text-halo-width": 1.5 },
  }, labels);
  const recommended = ["==", ["get", "recommended"], true];
  map.addLayer({
    id: "journey-site-glow", source: JOURNEY_SOURCE_ID, type: "circle", filter: recommended,
    paint: { "circle-radius": 24, "circle-color": "#ffba54", "circle-blur": 0.55, "circle-opacity": 0.9 },
  });
  map.addLayer({
    id: "journey-site-pin", source: JOURNEY_SOURCE_ID, type: "circle", filter: recommended,
    paint: { "circle-radius": 9, "circle-color": "#8d2418", "circle-stroke-color": "#fff", "circle-stroke-width": 3 },
  });
  map.addLayer({
    id: "journey-site-label", source: JOURNEY_SOURCE_ID, type: "symbol", filter: recommended,
    layout: {
      "text-field": ["get", "name"], "text-anchor": "bottom", "text-offset": [0, -1.15],
      "text-size": 14, "text-allow-overlap": true,
    },
    paint: { "text-color": "#752014", "text-halo-color": "#fff", "text-halo-width": 2 },
  });
}

export function updateJourneyLayers(map: import("maplibre-gl").Map, data: GeoJSON.FeatureCollection) {
  ensureJourneyLayers(map as unknown as MinimalMapLike, data);
  map.getSource<import("maplibre-gl").GeoJSONSource>(JOURNEY_SOURCE_ID)?.setData(data);

  const building = map.getStyle().layers.find(layer => layer.id === BUILDING_3D_LAYER_ID);
  if (building?.type !== "fill-extrusion" || !building["source-layer"]) return;
  const highlight = data.features.find(feature => feature.properties?.highlight && feature.geometry.type === "Polygon");
  const id = "journey-building-highlight";
  if (highlight?.geometry.type !== "Polygon") {
    if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", "none");
    return;
  }
  const filter: import("maplibre-gl").FilterSpecification = ["within", highlight.geometry];
  if (map.getLayer(id)) {
    map.setFilter(id, filter);
    map.setLayoutProperty(id, "visibility", "visible");
  } else {
    const labels = firstBaseLabel(map.getStyle().layers as MinimalMapStyleLayer[]);
    map.addLayer({
      id, type: "fill-extrusion", source: building.source, "source-layer": building["source-layer"],
      filter,
      paint: {
        "fill-extrusion-color": "#127c6c",
        "fill-extrusion-base": ["coalesce", ["get", "render_height"], 0],
        "fill-extrusion-height": ["+", ["coalesce", ["get", "render_height"], 0], 8],
        "fill-extrusion-opacity": 0.85,
      },
    }, labels);
  }
}
