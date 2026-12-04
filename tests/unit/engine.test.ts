import { describe, expect, it } from "vitest";
import type {
  BarrierReport,
  CellFeatures,
  H3Cell,
  PedestrianGraph,
} from "@/contracts";
import { computeFit, diminishingReturn } from "@/engine/fit";
import { findSomewhereBetter } from "@/engine/pareto";
import {
  activeRoutingBarriers,
  barrierPresenceProbability,
} from "@/engine/routing/barriers";
import { evaluateEdgeCost } from "@/engine/routing/cost";
import { findRoute, multiSourceCost } from "@/engine/routing/dijkstra";
import { MinHeap } from "@/engine/routing/heap";
import {
  coverage,
  optimiseBudget,
  simulateFixes,
  topBlockingBarriers,
} from "@/engine/routing/planning";
import { MOBILITY_PRESETS } from "@/engine/routing/profiles";
import { estimateTravelTime } from "@/engine/routing/travelTime";
import { ALL_NUMERIC_FEATURES } from "@/engine/fit";
import { SCORING_SPECS, scoreFeature } from "@/engine/scoring";

function emptyFeatures(overrides: Partial<CellFeatures> = {}): CellFeatures {
  return {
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
  };
}

describe("Phase 3: Scoring, Fit, and Pareto", () => {
  it("scores every numeric feature monotonically and returns null for null", () => {
    for (const key of ALL_NUMERIC_FEATURES) {
      expect(scoreFeature(key, null)).toBeNull();
      const spec = SCORING_SPECS[key];
      const low = scoreFeature(key, 5)!;
      const high = scoreFeature(key, 50)!;
      expect(low).toBeGreaterThanOrEqual(0);
      expect(low).toBeLessThanOrEqual(100);
      expect(high).toBeGreaterThanOrEqual(0);
      expect(high).toBeLessThanOrEqual(100);
      if (spec.direction === "higher_better") {
        expect(high).toBeGreaterThanOrEqual(low);
      } else {
        expect(low).toBeGreaterThanOrEqual(high);
      }
    }
  });

  it("computes Fit with diminishing returns, null exclusion, all-null -> null, and hard limits", () => {
    // All-null -> null
    const allNull = computeFit(emptyFeatures(), { clinics_800m: 1, rent: 1 });
    expect(allNull.score).toBeNull();
    expect(allNull.usedFeatures).toHaveLength(0);

    // Diminishing returns: s'=100*(s/100)^0.85
    expect(diminishingReturn(50)).toBeCloseTo(100 * Math.pow(0.5, 0.85), 5);

    // Null feature excluded from denominator
    const partial = computeFit(
      emptyFeatures({ clinics_800m: 3, rent: null }),
      { clinics_800m: 0.6, rent: 0.4 }
    );
    expect(partial.usedFeatures).toEqual(["clinics_800m"]);
    expect(partial.score).toBeCloseTo(
      diminishingReturn(scoreFeature("clinics_800m", 3)!),
      2
    );

    // Hard limit: exclude
    const excluded = computeFit(
      emptyFeatures({ rail_dist_m: 1500 }),
      { rail_dist_m: 1 },
      [
        {
          feature: "rail_dist_m",
          op: "max",
          value: 1000,
          mode: "exclude",
          label: "Rail within 1km",
        },
      ]
    );
    expect(excluded.score).toBeNull();
    expect(excluded.excludedBy).toEqual(["Rail within 1km"]);

    // Hard limit: penalty
    const penalized = computeFit(
      emptyFeatures({ rail_dist_m: 1500 }),
      { rail_dist_m: 1 },
      [
        {
          feature: "rail_dist_m",
          op: "max",
          value: 1000,
          mode: "penalty",
          penalty: 10,
          label: "Far from rail",
        },
      ]
    );
    expect(penalized.penaltiesApplied).toEqual([
      { label: "Far from rail", amount: 10 },
    ]);
    expect(penalized.score).toBeCloseTo(
      Math.max(0, penalized.rawWeightedScore! - 10),
      2
    );
  });

  it("finds Pareto-better cells across non-null weighted sub-scores", () => {
    const target: H3Cell = {
      h3: "c0",
      centre: [101.69, 3.14],
      features: emptyFeatures({ clinics_800m: 1, parks_800m: 2 }),
    };
    const dominated: H3Cell = {
      h3: "c1",
      centre: [101.691, 3.141],
      features: emptyFeatures({ clinics_800m: 0, parks_800m: 5 }), // worse clinics
    };
    const strictlyBetter: H3Cell = {
      h3: "c2",
      centre: [101.692, 3.142],
      features: emptyFeatures({ clinics_800m: 3, parks_800m: 2 }), // better clinics, equal parks
    };

    const res = findSomewhereBetter(target, [dominated, strictlyBetter], {
      clinics_800m: 1,
      parks_800m: 1,
    });
    expect(res.map((r) => r.cell.h3)).toEqual(["c2"]);
    expect(res[0]!.improvedFeatures).toEqual(["clinics_800m"]);
  });
});

describe("Phase 3: Heap, Edge Costs, Beta Posterior, Dijkstra, and Planning", () => {
  it("orders elements with MinHeap", () => {
    const heap = new MinHeap<string>();
    heap.push(5, "e");
    heap.push(1, "a");
    heap.push(3, "c");
    heap.push(2, "b");
    expect([
      heap.pop()?.value,
      heap.pop()?.value,
      heap.pop()?.value,
      heap.pop()?.value,
    ]).toEqual(["a", "b", "c", "e"]);
  });

  it("computes Beta(2,1) barrier posterior and ignores unreviewed barriers", () => {
    expect(barrierPresenceProbability(0, 0)).toBeCloseTo(2 / 3, 5);
    expect(barrierPresenceProbability(2, 0)).toBeCloseTo(4 / 5, 5);
    expect(barrierPresenceProbability(0, 3)).toBeCloseTo(2 / 6, 5);

    const openReport: BarrierReport = {
      id: "b_open",
      region: "klang-valley",
      lng: 101.69,
      lat: 3.14,
      edge_id: "0_1_0",
      barrier_type: "missing_ramp",
      severity: "blocking",
      description: "No ramp",
      affects: ["wheelchair"],
      uncertain_fields: [],
      confidence: 0.9,
      status: "open",
      photo_url: null,
      still_there_count: 0,
      fixed_count: 0,
      created_at: "2026-12-03T00:00:00Z",
    };
    const reviewedReport: BarrierReport = { ...openReport, id: "b_rev", status: "reviewed" };
    expect(activeRoutingBarriers([openReport, reviewedReport]).map((b) => b.id)).toEqual([
      "b_rev",
    ]);
  });

  it("penalizes unknown surface and grade as uncertain, and blocks steps for wheelchair", () => {
    const unknownEdge = {
      id: "0_1_0",
      u: 0,
      v: 1,
      len: 100,
      highway: "footway",
      surface: null,
      steps: false,
      incline: null,
      width: null,
      kerb: null,
      wheelchair: null,
      lit: null,
      grade: null,
      geometry: [
        [101.69, 3.14],
        [101.691, 3.14],
      ] as [number, number][],
    };
    const resUnknown = evaluateEdgeCost(unknownEdge, MOBILITY_PRESETS.wheelchair);
    expect(resUnknown.uncertain).toBe(true);
    expect(resUnknown.cost).toBeGreaterThan(100);

    const knownSmooth = { ...unknownEdge, surface: "asphalt", grade: 0 };
    const resKnown = evaluateEdgeCost(knownSmooth, MOBILITY_PRESETS.wheelchair);
    expect(resKnown.uncertain).toBe(false);
    expect(resKnown.cost).toBe(100);

    const stepsEdge = { ...knownSmooth, steps: true };
    const resSteps = evaluateEdgeCost(stepsEdge, MOBILITY_PRESETS.wheelchair);
    expect(resSteps.cost).toBe(Infinity);
  });

  it("runs Dijkstra routing, coverage, simulateFixes, topBlockingBarriers, and optimiseBudget", () => {
    // Node 0 (clinic) --(e0: blocked)--> Node 1 --(e1)--> Node 2
    // Node 0 --(e2: clear)--> Node 3
    const graph: PedestrianGraph = {
      meta: {
        region: "klang-valley",
        source: "fixture",
        built: "2026-12-03T00:00:00Z",
        hasPopulation: false,
        hasPop65: false,
        hasGrade: true,
      },
      nodes: [
        [101.69, 3.14],
        [101.691, 3.14],
        [101.692, 3.14],
        [101.69, 3.141],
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
          geometry: [
            [101.69, 3.14],
            [101.691, 3.14],
          ],
        },
        {
          id: "1_2_0",
          u: 1,
          v: 2,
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
          geometry: [
            [101.691, 3.14],
            [101.692, 3.14],
          ],
        },
        {
          id: "0_3_0",
          u: 0,
          v: 3,
          len: 120,
          highway: "footway",
          surface: "asphalt",
          steps: false,
          incline: 0,
          width: 2,
          kerb: null,
          wheelchair: null,
          lit: true,
          grade: 0,
          geometry: [
            [101.69, 3.14],
            [101.69, 3.141],
          ],
        },
      ],
      pois: [{ id: "poi1", kind: "clinic", name: "Clinic", node: 0 }],
    };

    const barriers: BarrierReport[] = [
      {
        id: "b1",
        region: "klang-valley",
        lng: 101.6905,
        lat: 3.14,
        edge_id: "0_1_0",
        barrier_type: "missing_ramp",
        severity: "blocking",
        description: "Missing kerb ramp",
        affects: ["wheelchair"],
        uncertain_fields: [],
        confidence: 0.95,
        status: "reviewed",
        photo_url: null,
        still_there_count: 1,
        fixed_count: 0,
        created_at: "2026-12-03T00:00:00Z",
      },
    ];

    // Wheelchair blocked from node 2 while b1 is active
    const blockedRoute = findRoute(graph, 0, 2, MOBILITY_PRESETS.wheelchair, barriers);
    expect(blockedRoute.found).toBe(false);

    // Multi-source coverage before fix: nodes 0 and 3 reached (2 nodes)
    const covBefore = coverage(graph, "clinic", MOBILITY_PRESETS.wheelchair, 500, barriers);
    expect(covBefore.reachedCount).toBe(2);

    // Top blocking barrier ranks b1 unlocking 2 nodes (nodes 1 & 2)
    const ranked = topBlockingBarriers(graph, "clinic", MOBILITY_PRESETS.wheelchair, 500, barriers);
    expect(ranked).toHaveLength(1);
    expect(ranked[0]!.barrier.id).toBe("b1");
    expect(ranked[0]!.unlockedNodes).toBe(2);

    // Simulate fix unlocks nodes 1 & 2 -> 4 nodes reached
    const sim = simulateFixes(graph, "clinic", MOBILITY_PRESETS.wheelchair, 500, barriers, ["b1"]);
    expect(sim.beforeCount).toBe(2);
    expect(sim.afterCount).toBe(4);
    expect(sim.unlockedNodes).toBe(2);

    // Budget optimisation picks b1
    const opt = optimiseBudget(graph, "clinic", MOBILITY_PRESETS.wheelchair, 500, barriers, 3);
    expect(opt.selectedFixes).toHaveLength(1);
    expect(opt.totalUnlockedNodes).toBe(2);

    // multiSourceCost without barrier reaches node 2 at cost 200
    const costs = multiSourceCost(graph, [0], MOBILITY_PRESETS.wheelchair, []);
    expect(costs[2]).toBe(200);
  });

  it("estimates travel time from straight-line x 1.35 when graph route is unavailable", () => {
    const est = estimateTravelTime(
      [101.69, 3.14],
      [101.699, 3.14],
      MOBILITY_PRESETS.walking,
      null
    );
    expect(est.estimated).toBe(true);
    expect(est.label).toBe("Estimated");
    expect(est.distanceM).toBeGreaterThan(1300);
  });
});
