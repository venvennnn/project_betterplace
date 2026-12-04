import type { BarrierReport, FeatureKey, H3Cell, PedestrianGraph, RegionCells } from "@/contracts";
import { computeFit } from "@/engine/fit";
import { HOME_PRESETS } from "@/engine/homePresets";
import { haversineMeters, type RouteResult } from "@/engine/routing/dijkstra";
import { rankShopSites } from "@/engine/shops";
import type { RegionPoi } from "@/lib/regionData";

/** Score bands the landing compares: a strong, a middling and a weak block. */
export const HOME_BANDS = [80, 70, 50] as const;

export function selectHomeCells(cells: H3Cell[], centre: readonly [number, number]) {
  const preset = HOME_PRESETS[0]!;
  const scored = cells
    .map(cell => ({ cell, fit: computeFit(cell.features, preset.weights, preset.hardLimits), distance: haversineMeters(...centre, ...cell.centre) }))
    .filter(item => item.distance <= 4000)
    .sort((a, b) => a.distance - b.distance || a.cell.h3.localeCompare(b.cell.h3));
  // The nearest cell whose fit falls in each band (80s, 70s, 50s).
  const banded = HOME_BANDS.map(band => scored.find(({ fit }) => fit.score != null && fit.score >= band && fit.score < band + 10));
  if (banded.every(item => item !== undefined)) return banded.map(({ cell, fit }) => ({ cell, fit }));
  return fallbackHomeCells(scored.filter(item => item.distance <= 1200));
}

function fallbackHomeCells(nearby: { cell: H3Cell; fit: ReturnType<typeof computeFit> }[]) {
  const ranked = nearby
    .map(({ cell, fit }) => ({ cell, fit }))
    .sort((a, b) => (b.fit.score ?? -1) - (a.fit.score ?? -1) || a.cell.h3.localeCompare(b.cell.h3));
  const [top, ...others] = ranked;
  if (!top) return [];
  const improvement = (item: typeof top) => Math.max(0, ...top.fit.usedFeatures.map(feature => {
    const a = item.fit.subScores[feature];
    const b = top.fit.subScores[feature];
    return a != null && b != null ? a - b : 0;
  }));
  const tradeoff = [...others].sort((a, b) => improvement(b) - improvement(a)
    || a.cell.h3.localeCompare(b.cell.h3))[0];
  const lower = others.find(item => item !== tradeoff && (item.fit.score ?? -1) < (top.fit.score ?? -1))
    ?? others.find(item => item !== tradeoff);
  return [top, tradeoff, lower].filter(item => item !== undefined);
}

/** Below 60 a block is a poor fit for the preset, shown in red. */
export const isPoorFit = (score: number | null) => score != null && score < 60;

export function selectShops(cells: H3Cell[]) {
  const ordered = [...cells].sort((a, b) => a.h3.localeCompare(b.h3));
  return {
    site: rankShopSites(ordered, { tags: ["cafe"], nearTransit: true, forOlderCustomers: false })
      .find(site => site.score !== null),
    clusters: ordered.filter(cell => (cell.features.shops_800m?.cafe ?? 0) > 0)
      .sort((a, b) => (b.features.shops_800m?.cafe ?? 0) - (a.features.shops_800m?.cafe ?? 0)).slice(0, 4),
  };
}

export function shopBadge(population: number | null) {
  return population == null ? "Fewest cafés near transit" : "Recommended site";
}

export function nearestPoi(pois: RegionPoi[], centre: [number, number], kinds: string[]) {
  let nearest: RegionPoi | undefined;
  let distance = Infinity;
  for (const poi of pois) {
    if (!kinds.includes(poi.kind)) continue;
    const candidate = haversineMeters(...centre, poi.lng, poi.lat);
    if (candidate < distance) {
      nearest = poi;
      distance = candidate;
    }
  }
  return nearest;
}

export function routeFacts(
  graph: PedestrianGraph,
  route: RouteResult,
  shortest: RouteResult | null,
  reports: BarrierReport[],
) {
  // Route steps are in the same order as the traversed graph edges.
  const routeIds = new Set(route.edgeIds);
  const routeEdges = graph.edges.filter(edge => routeIds.has(edge.id));
  const shortestIds = new Set(shortest?.edgeIds);
  const unknownDistance = routeEdges.reduce((sum, edge) => sum + (!edge.surface?.trim() ? edge.len : 0), 0);
  return {
    steps: route.steps.filter(step => step.steps).length,
    unknownSurfacePct: route.totalDistanceM ? Math.min(100, 100 * unknownDistance / route.totalDistanceM) : 0,
    barriersOnRoute: reports.filter(report => report.status === "reviewed" && report.edge_id && routeIds.has(report.edge_id)).length,
    avoided: reports.filter(report => report.status === "reviewed" && report.edge_id
      && shortestIds.has(report.edge_id) && !routeIds.has(report.edge_id)).length,
    routeEdges,
  };
}

export function connectedSources(data: RegionCells) {
  return (Object.entries(data.meta.sources) as [FeatureKey, NonNullable<RegionCells["meta"]["sources"][FeatureKey]>][])
    .map(([feature, provenance]) => ({
      feature, provenance,
      connected: data.cells.some(cell => {
        const value = cell.features[feature];
        return value != null && (typeof value !== "object" || Object.keys(value).length > 0);
      }),
    }));
}
