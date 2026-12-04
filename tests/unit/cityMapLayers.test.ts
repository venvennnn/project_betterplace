import { describe, expect, it } from "vitest";
import {
  BUILDING_3D_LAYER_ID,
  buildCellsGeoJson,
  CELLS_COLUMNS_LAYER_ID,
  CELLS_FILL_LAYER_ID,
  CELLS_SELECTED_LAYER_ID,
  ensureCityMapLayers,
  ensureJourneyLayers,
  type MinimalMapLike,
  type MinimalMapStyleLayer,
} from "@/components/cityMapLayers";
import { HOME_PALETTE } from "@/palettes";
import { DEFAULT_REGION, getRegion } from "@/regions";

function createFakeMap(hasBuilding3d = true): {
  map: MinimalMapLike;
  layerOrder: string[];
  paintCalls: Array<{ layer: string; prop: string; value: unknown }>;
} {
  const layers: MinimalMapStyleLayer[] = [
    { id: "background", type: "background" },
    { id: "park", type: "fill" },
  ];
  if (hasBuilding3d) {
    layers.push({ id: BUILDING_3D_LAYER_ID, type: "fill-extrusion" });
  }
  const sources = new Map<string, unknown>();
  const paintCalls: Array<{ layer: string; prop: string; value: unknown }> = [];

  const map: MinimalMapLike = {
    getStyle: () => ({ layers }),
    getLayer: (id: string) => layers.find((l) => l.id === id),
    getSource: (id: string) => sources.get(id),
    addSource: (id: string, src: unknown) => {
      sources.set(id, src);
    },
    addLayer: (layer: Record<string, unknown>, beforeId?: string) => {
      const entry: MinimalMapStyleLayer = {
        id: String(layer.id),
        type: String(layer.type),
      };
      if (beforeId) {
        const idx = layers.findIndex((l) => l.id === beforeId);
        if (idx >= 0) {
          layers.splice(idx, 0, entry);
          return;
        }
      }
      layers.push(entry);
    },
    setPaintProperty: (layer: string, prop: string, value: unknown) => {
      paintCalls.push({ layer, prop, value });
    },
    setLayoutProperty: () => {},
  };

  return {
    map,
    get layerOrder() {
      return layers.map((l) => l.id);
    },
    paintCalls,
  };
}

describe("Phase 1: Regions and CityMap layer ordering", () => {
  it("inserts journey highlights and routes after buildings and below base labels", () => {
    const fake = createFakeMap();
    fake.map.addLayer({ id: "map-label", type: "symbol" });
    ensureJourneyLayers(fake.map, { type: "FeatureCollection", features: [] });
    const order = fake.layerOrder;
    for (const id of ["journey-zone", "journey-route", "journey-point-names", "journey-route-casing"]) {
      expect(order.indexOf(id)).toBeGreaterThan(order.indexOf(BUILDING_3D_LAYER_ID));
      expect(order.indexOf(id)).toBeLessThan(order.indexOf("map-label"));
    }
  });
  it("seeds Klang Valley region config accurately", () => {
    expect(DEFAULT_REGION).toEqual({
      id: "klang-valley",
      name: "Klang Valley",
      bbox: [101.45, 2.85, 101.85, 3.3],
      centre: [101.69, 3.14],
      zoom: 12,
      h3Res: 8,
    });
    expect(getRegion("klang-valley").name).toBe("Klang Valley");
    expect(getRegion("unknown").id).toBe("klang-valley");
  });

  it("inserts cells-fill, cells-columns, and cells-selected below building-3d", () => {
    const fake = createFakeMap(true);
    ensureCityMapLayers(fake.map, {
      palette: HOME_PALETTE,
      showColumns: true,
    });

    const order = fake.layerOrder;
    const buildingIdx = order.indexOf(BUILDING_3D_LAYER_ID);
    expect(buildingIdx).toBeGreaterThan(-1);
    expect(order.indexOf(CELLS_FILL_LAYER_ID)).toBeLessThan(buildingIdx);
    expect(order.indexOf(CELLS_COLUMNS_LAYER_ID)).toBeLessThan(buildingIdx);
    expect(order.indexOf(CELLS_SELECTED_LAYER_ID)).toBeLessThan(buildingIdx);
  });

  it("restyles background, park, and building-3d with pale-blue hospitals", () => {
    const fake = createFakeMap(true);
    ensureCityMapLayers(fake.map, {
      palette: HOME_PALETTE,
      showColumns: false,
    });

    expect(fake.paintCalls).toContainEqual({
      layer: "background",
      prop: "background-color",
      value: "#EEF2F1",
    });
    expect(fake.paintCalls).toContainEqual({
      layer: "park",
      prop: "fill-color",
      value: "#D6ECD2",
    });
    expect(fake.paintCalls).toContainEqual({
      layer: BUILDING_3D_LAYER_ID,
      prop: "fill-extrusion-color",
      value: ["match", ["get", "class"], "hospital", "#C9DDF2", "#FFFFFF"],
    });
    expect(fake.paintCalls).toContainEqual({
      layer: BUILDING_3D_LAYER_ID,
      prop: "fill-extrusion-opacity",
      value: 0.95,
    });
  });

  it("preserves null cell values as isNull=true without guessing", () => {
    const geo = buildCellsGeoJson(
      [
        { h3: "886526a6d1fffff", centre: [101.69, 3.14], values: { fit: 80 } },
        { h3: "886526a6d3fffff", centre: [101.7, 3.15], values: { fit: null } },
      ],
      "fit"
    );
    expect(geo.features).toHaveLength(2);
    expect(geo.features[0]?.properties?.isNull).toBe(false);
    expect(geo.features[0]?.properties?.norm).toBe(0.8);
    expect(geo.features[1]?.properties?.isNull).toBe(true);
    expect(geo.features[1]?.properties?.value).toBeNull();
  });
});
