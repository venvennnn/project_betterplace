import { render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CellFeatures, H3Cell, PedestrianGraph, RegionCells } from "@/contracts";
import JourneyLanding, { RouteCard } from "@/components/landing/JourneyLanding";
import { connectedSources, routeFacts, selectHomeCells, selectShops, shopBadge } from "@/components/landing/journeyData";
import { CHAPTERS } from "@/components/landing/chapters";
import { findRoute } from "@/engine/routing/dijkstra";
import { SHORTEST_WALK_PROFILE } from "@/engine/routing/profiles";
import { rankShopSites } from "@/engine/shops";
import { fetchRegionCells, fetchRegionPois } from "@/lib/regionData";

vi.mock("@/components/LazyCityMap", () => ({ default: () => null }));
vi.mock("@/lib/regionData", () => ({
  fetchRegionCells: vi.fn(), fetchRegionPois: vi.fn(), fetchRegionGraph: vi.fn(),
}));

const cell = (h3: string, changes: Partial<CellFeatures> = {}): H3Cell => ({
  h3, centre: [...CHAPTERS[1].centre],
  features: {
    population: null, pop65: null, clinics_800m: 2, schools_800m: 6, parks_800m: 4,
    shops_800m: { cafe: 7 }, rail_dist_m: 211, bus_dist_m: 102,
    air_temp_c: 27.5, pm25: 18.1, flood_proxy: null, rent: null, greenery: null,
    surface_heat: null, footfall: null, known_surface_pct: null, ...changes,
  },
});
const cells = [cell("a"), cell("b", { parks_800m: 8 }), cell("c", { clinics_800m: 1, schools_800m: 2, shops_800m: { cafe: 1 } })];
const data: RegionCells = {
  cells,
  meta: { region: "klang-valley", built: "2026-12-04", h3Res: 8, sources: {
    population: { source: "WorldPop", grain: "cell", date: "2026-12-04", estimated: false },
    clinics_800m: { source: "OpenStreetMap", grain: "cell", date: "2026-12-04", estimated: false },
  } },
};

describe("data-backed City Journey", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("selects home cells deterministically and ranks cafe sites through the shops engine", () => {
    const selected = selectHomeCells(cells, CHAPTERS[1].centre);
    expect(selected.map(item => item.cell.h3)).toEqual(selectHomeCells([...cells].reverse(), CHAPTERS[1].centre).map(item => item.cell.h3));
    expect(selected).toHaveLength(3);
    const [expected] = rankShopSites(cells, { tags: ["cafe"], nearTransit: true, forOlderCustomers: false });
    expect(selectShops(cells).site?.cell.h3).toBe(expected?.cell.h3);
    expect(shopBadge(null)).toBe("Fewest cafés near transit");
    expect(shopBadge(1)).toBe("Recommended site");
  });

  it("computes unknown distance and renders only route facts produced by the engine", () => {
    const nodes: PedestrianGraph["nodes"] = [[101.69, 3.14], [101.691, 3.14], [101.692, 3.14]];
    const graph: PedestrianGraph = {
      meta: { region: "klang-valley", source: "OpenStreetMap", built: "2026-12-04", hasPopulation: false, hasPop65: false, hasGrade: false },
      nodes, pois: [],
      edges: [100, 300].map((len, index) => ({
        id: String(index), u: index, v: index + 1, len, highway: "footway", surface: index ? "paved" : null,
        steps: !index, incline: null, width: null, kerb: null, wheelchair: null, lit: null, grade: null,
        geometry: [nodes[index]!, nodes[index + 1]!],
      })),
    };
    const route = findRoute(graph, 0, 2, SHORTEST_WALK_PROFILE, []);
    expect(routeFacts(graph, route, route, []).unknownSurfacePct).toBe(25);
    const { container } = render(<RouteCard profile={SHORTEST_WALK_PROFILE} route={route} shortest={route} graph={graph} reports={[]} reportsAvailable />);
    expect(screen.queryByText("Grade data unavailable")).not.toBeInTheDocument();
    const renderedMetrics = Array.from(container.querySelectorAll("dd"), node => node.textContent);
    const minutes = Number((route.totalDistanceM / SHORTEST_WALK_PROFILE.speedMps / 60).toFixed(1));
    expect(renderedMetrics).toEqual([`${route.totalDistanceM} m`, `${minutes} min at ${SHORTEST_WALK_PROFILE.speedMps} m/s`, "1", "0", "0"]);
  });

  it("hides null feeds and renders numbers from the fixture and its computed results", async () => {
    vi.stubGlobal("IntersectionObserver", class { observe() {} disconnect() {} });
    vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener() {}, removeEventListener() {} }));
    vi.mocked(fetchRegionCells).mockResolvedValue({ data, reason: null });
    vi.mocked(fetchRegionPois).mockResolvedValue(null);
    const { container } = render(<JourneyLanding />);
    await screen.findByText("OpenStreetMap · built 2026-12-04");
    expect(connectedSources(data).map(({ connected }) => connected)).toEqual([false, true]);
    expect(within(container.querySelector("#chapter-sources")! as HTMLElement).queryByText("WorldPop · built 2026-12-04")).not.toBeInTheDocument();
    expect(container).not.toHaveTextContent(/data unavailable|not yet connected|not supplied/i);
    const allowedNumbers = new Set([0, 1, 2, 3, 4, 800, 2026, 12, 6]);
    for (const item of cells) {
      for (const value of Object.values(item.features)) {
        if (typeof value === "number") allowedNumbers.add(value);
        if (value && typeof value === "object") for (const count of Object.values(value)) if (typeof count === "number") allowedNumbers.add(count);
      }
    }
    for (const { fit } of selectHomeCells(cells, CHAPTERS[1].centre)) {
      if (fit.score !== null) allowedNumbers.add(Number(fit.score.toFixed(1)));
    }
    const displayed = container.textContent?.replaceAll("PM2.5", "PM").match(/\d+(?:[.,]\d+)*/g) ?? [];
    expect(displayed.length).toBeGreaterThan(10);
    expect(displayed.map(value => Number(value.replaceAll(",", ""))).filter(value => !allowedNumbers.has(value))).toEqual([]);
  });
});
