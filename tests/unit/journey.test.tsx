import { render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CellFeatures, H3Cell, PedestrianGraph, RegionCells } from "@/contracts";
import JourneyLanding from "@/components/landing/JourneyLanding";
import { nearestBlock, shopData } from "@/components/landing/journeyData";
import { ROUTE_DESTINATION, ROUTE_ORIGIN } from "@/components/landing/chapters";
import { rankShopSites } from "@/engine/shops";
import { fetchRegionCells, fetchRegionGraph } from "@/lib/regionData";

vi.mock("@/components/LazyCityMap", () => ({ default: () => null }));
vi.mock("@/lib/regionData", () => ({ fetchRegionCells: vi.fn(), fetchRegionGraph: vi.fn() }));
vi.mock("@/lib/reportsStore", () => ({ fetchBarrierReports: async () => ({ reports: [] }) }));

const centre: [number, number] = [101.69, 3.14];
const cell = (h3: string, changes: Partial<CellFeatures> = {}): H3Cell => ({
  h3, centre,
  features: {
    population: null, pop65: null, clinics_800m: 2, schools_800m: 6, parks_800m: 4,
    shops_800m: { cafe: 7 }, rail_dist_m: 211, bus_dist_m: 102, air_temp_c: 27.5, pm25: 18.1,
    flood_proxy: null, rent: null, greenery: null, surface_heat: null, footfall: null, known_surface_pct: null,
    ...changes,
  },
});
const cells = [
  cell("886526a6d1fffff"),
  { ...cell("886526a6d3fffff", { shops_800m: {}, clinics_800m: null }), centre: [101.691, 3.14] as [number, number] },
];
const data: RegionCells = {
  cells,
  meta: { region: "klang-valley", built: "2026-11-17", h3Res: 8, sources: {
    clinics_800m: { source: "OpenStreetMap", grain: "cell", date: "2026-11-17", estimated: false },
  } },
};
const graph: PedestrianGraph = {
  meta: { region: "klang-valley", source: "OpenStreetMap", built: "2026-11-16", hasPopulation: false, hasPop65: false, hasGrade: false },
  nodes: [centre, [101.691, 3.14]],
  edges: [{
    id: "walkway", u: 0, v: 1, len: 125, highway: "footway", surface: "paved", steps: false,
    incline: null, width: null, kerb: null, wheelchair: null, lit: null, grade: null,
    geometry: [centre, [101.691, 3.14]],
  }],
  pois: [
    { id: ROUTE_ORIGIN, kind: "rail_station", name: "Test station", node: 1 },
    { id: ROUTE_DESTINATION, kind: "park", name: "Test park", node: 0 },
    { id: "first", kind: "clinic", name: null, node: 1 },
    { id: "second", kind: "doctors", name: null, node: 1 },
    { id: "third", kind: "hospital", name: null, node: 0 },
  ],
};

describe("data-backed City Journey", () => {
  afterEach(() => vi.unstubAllGlobals());

  function observeAllChapters() {
    vi.stubGlobal("IntersectionObserver", class {
      constructor(private callback: IntersectionObserverCallback) {}
      observe(target: Element) {
        this.callback([{ target, isIntersecting: true, intersectionRatio: 1 } as IntersectionObserverEntry], this as unknown as IntersectionObserver);
      }
      unobserve() {}
      disconnect() {}
    });
  }

  it("selects the mapped block and uses the existing café ranker, including true zero counts", () => {
    expect(nearestBlock([...cells].reverse(), centre)).toBe(cells[0]);
    const [expected] = rankShopSites(cells, { tags: ["cafe"], nearTransit: true, forOlderCustomers: false });
    expect(shopData(cells).site?.h3).toBe(expected?.cell.h3);
    expect(shopData(cells).peak).toBe(7);
    expect(shopData(cells).caféCells[1]?.count).toBe(0);
    expect(shopData([cell("886526a6d1fffff", { shops_800m: null })]).peak).toBeNull();
  });

  it("renders the four metrics from their data and uses the file build dates", async () => {
    observeAllChapters();
    vi.mocked(fetchRegionCells).mockResolvedValue({ data, reason: null });
    vi.mocked(fetchRegionGraph).mockResolvedValue({ data: graph, reason: null });
    render(<JourneyLanding />);
    await screen.findByText("2 clinics · 4 parks");
    const home = screen.getByRole("region", { name: "Same park. Different blocks." });
    expect(within(home).getByText(/of the Test park block · rail 211 m/)).toBeVisible();
    expect(within(home).getByText("OpenStreetMap · built 2026-11-17")).toBeVisible();
    const shops = screen.getByRole("region", { name: "Open where the gap is, not the hype." });
    const { site } = shopData(cells);
    const count = site?.features.shops_800m?.cafe ?? 0;
    expect(within(shops).getByText(`${count} ${count === 1 ? "café" : "cafés"} within 800 m`)).toBeVisible();
    expect(within(shops).getByText(/busiest block has 7/)).toBeVisible();
    expect(screen.getByText("2 clinics & doctors")).toBeVisible();
    expect(screen.getByText(/65\+ population/)).toHaveTextContent("Not connected yet");
    expect(await screen.findByText("125 m → 125 m")).toBeVisible();
    expect(screen.getByText("OpenStreetMap walking network · built 2026-11-16")).toBeVisible();
  });

  it("shows missing metrics after the unavailable feeds finish loading", async () => {
    observeAllChapters();
    vi.mocked(fetchRegionCells).mockResolvedValue({ data: null, reason: "No cells" });
    vi.mocked(fetchRegionGraph).mockResolvedValue({ data: null, reason: "No graph" });
    render(<JourneyLanding />);
    const care = screen.getByRole("region", { name: "Who can’t reach care?" });
    await within(care).findByText("65+ population ·");
    const metric = care.querySelector(".story-metric-value");
    expect(metric).toHaveTextContent("Not connected yet");
    expect(metric?.textContent).not.toMatch(/\d/);
  });
});
