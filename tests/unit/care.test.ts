import { latLngToCell } from "h3-js";
import { describe, expect, it } from "vitest";
import type { CellFeatures, H3Cell, PedestrianGraph } from "@/contracts";
import { placeFacilitiesWhatIf, resolveCarePopulationFeed } from "@/engine/care";
import { MOBILITY_PRESETS } from "@/engine/routing/profiles";

function makeCell(h3: string, overrides: Partial<CellFeatures> = {}): H3Cell {
  return {
    h3,
    centre: [101.69, 3.14],
    features: {
      population: null,
      pop65: null,
      clinics_800m: null,
      schools_800m: null,
      parks_800m: null,
      shops_800m: null,
      rail_dist_m: null,
      bus_dist_m: null,
      air_temp_c: null,
      pm25: null,
      flood_proxy: null,
      rent: null,
      greenery: null,
      surface_heat: null,
      footfall: null,
      known_surface_pct: null,
      ...overrides,
    },
  };
}

describe("Phase 6: Care population fallback and facility what-if", () => {
  it("falls back pop65 -> population -> null with required banner", () => {
    const with65 = resolveCarePopulationFeed([makeCell("a", { pop65: 120, population: 1000 })]);
    expect(with65.feed).toBe("pop65");
    expect(with65.banner).toBeNull();

    const withPopOnly = resolveCarePopulationFeed([makeCell("a", { pop65: null, population: 1000 })]);
    expect(withPopOnly.feed).toBe("population");
    expect(withPopOnly.banner).toContain("Older-resident counts need a 65+ population raster");

    const withNeither = resolveCarePopulationFeed([makeCell("a", { pop65: null, population: null })]);
    expect(withNeither.feed).toBeNull();
    expect(withNeither.banner).toContain("Older-resident counts need a 65+ population raster");
  });

  it("evaluates facility what-if node and resident coverage accurately", () => {
    // Two disconnected 2-node clusters; clinic is only in cluster 1 (nodes 0-1)
    const h3Cluster2 = latLngToCell(3.18, 101.72, 8);
    const graph: PedestrianGraph = {
      meta: {
        region: "klang-valley",
        source: "fixture",
        built: "2026-12-03T00:00:00Z",
        hasPopulation: true,
        hasPop65: true,
        hasGrade: true,
      },
      nodes: [
        [101.69, 3.14],
        [101.691, 3.14],
        [101.72, 3.18],
        [101.721, 3.18],
      ],
      edges: [
        {
          id: "0_1_0",
          u: 0,
          v: 1,
          len: 100,
          highway: "footway",
          surface: "asphalt",
          steps: false,
          incline: 0,
          width: 2,
          kerb: null,
          wheelchair: null,
          lit: true,
          grade: 0,
          geometry: [[101.69, 3.14], [101.691, 3.14]],
        },
        {
          id: "2_3_0",
          u: 2,
          v: 3,
          len: 100,
          highway: "footway",
          surface: "asphalt",
          steps: false,
          incline: 0,
          width: 2,
          kerb: null,
          wheelchair: null,
          lit: true,
          grade: 0,
          geometry: [[101.72, 3.18], [101.721, 3.18]],
        },
      ],
      pois: [{ id: "c1", kind: "clinic", name: "Existing", node: 0 }],
    };

    // Without population raster: residents stay null, nodes increase 2 -> 4
    const resNoPop = placeFacilitiesWhatIf(
      graph,
      [makeCell(h3Cluster2, { pop65: null, population: null })],
      MOBILITY_PRESETS.older_adult,
      500,
      [],
      [[101.72, 3.18]]
    );
    expect(resNoPop.beforeNodes).toBe(2);
    expect(resNoPop.afterNodes).toBe(4);
    expect(resNoPop.gainedNodes).toBe(2);
    expect(resNoPop.afterResidents).toBeNull();

    // With pop65 raster: residents increase 0 -> 200
    const resWithPop = placeFacilitiesWhatIf(
      graph,
      [makeCell(h3Cluster2, { pop65: 200 })],
      MOBILITY_PRESETS.older_adult,
      500,
      [],
      [[101.72, 3.18]]
    );
    expect(resWithPop.beforeResidents).toBeNull();
    expect(resWithPop.afterResidents).toBe(200);
  });
});
