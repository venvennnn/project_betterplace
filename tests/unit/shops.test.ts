import { describe, expect, it } from "vitest";
import type { CellFeatures, H3Cell } from "@/contracts";
import { rankShopSites, scoreShopCell } from "@/engine/shops";

function cellWith(h3: string, overrides: Partial<CellFeatures> = {}): H3Cell {
  return {
    h3,
    centre: [101.69, 3.14],
    features: {
      population: null,
      pop65: null,
      clinics_800m: null,
      schools_800m: null,
      parks_800m: null,
      shops_800m: {},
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

describe("Phase 5: Shop site scoring and deterministic reason templates", () => {
  it("penalizes same-kind competition and omits null population, footfall, and rent", () => {
    const quiet = cellWith("c1", {
      shops_800m: { cafe: 0, pharmacy: 2 },
      rail_dist_m: 540,
    });
    const crowded = cellWith("c2", {
      shops_800m: { cafe: 6 },
      rail_dist_m: 540,
    });

    const opts = { tags: ["cafe"], nearTransit: true, forOlderCustomers: false };
    const sQuiet = scoreShopCell(quiet, opts);
    const sCrowded = scoreShopCell(crowded, opts);

    expect(sQuiet.score!).toBeGreaterThan(sCrowded.score!);
    expect(sQuiet.missingInputs).toContain("footfall");
    expect(sQuiet.missingInputs).toContain("rent");
    expect(sQuiet.missingInputs).toContain("population");
    expect(sQuiet.reason).toBe(
      "No same-kind shop within 800 m · rail station 540 m"
    );
    expect(sCrowded.reason).toBe(
      "6 same-kind shops within 800 m · rail station 540 m"
    );
  });

  it("ranks sites and assigns letters A, B, C", () => {
    const cells = [
      cellWith("c1", { shops_800m: { bakery: 5 }, rail_dist_m: 1200 }),
      cellWith("c2", { shops_800m: { bakery: 0 }, rail_dist_m: 300 }),
      cellWith("c3", { shops_800m: null, rail_dist_m: null }),
    ];

    const ranked = rankShopSites(cells, {
      tags: ["bakery"],
      nearTransit: true,
      forOlderCustomers: false,
    });

    expect(ranked[0]!.cell.h3).toBe("c2");
    expect(ranked[0]!.letter).toBe("A");
    expect(ranked[1]!.letter).toBe("B");
    expect(ranked[2]!.score).toBeNull();
    expect(ranked[2]!.letter).toBe("C");
  });
});
