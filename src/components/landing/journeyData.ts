import { cellToBoundary } from "h3-js";
import type { FeatureKey, H3Cell, PedestrianGraph, RegionCells } from "@/contracts";
import { CARE_POI_KINDS } from "@/engine/care";
import { haversineMeters } from "@/engine/routing/dijkstra";
import { rankShopSites } from "@/engine/shops";

export type Coordinate = [number, number];
export type Bounds = [Coordinate, Coordinate];

export const formatMetric = new Intl.NumberFormat("en", { maximumFractionDigits: 1 });

export function withBuildDate(source: string, built?: string) {
  return built ? `${source} · built ${built.slice(0, 10)}` : source;
}

export function cellSource(data: RegionCells | null | undefined, keys: FeatureKey[], fallback: string) {
  const sources = new Set(keys.flatMap(key => {
    const source = data?.meta.sources[key];
    return source && source.grain !== "unavailable" ? [source.source] : [];
  }));
  return withBuildDate(Array.from(sources).join(" · ") || fallback, data?.meta.built);
}

export function nearestBlock(cells: H3Cell[], centre: Coordinate) {
  let closest: H3Cell | undefined;
  let distance = Infinity;
  for (const cell of cells) {
    const candidate = haversineMeters(...centre, ...cell.centre);
    if (candidate < distance || (candidate === distance && cell.h3 < (closest?.h3 ?? ""))) {
      closest = cell;
      distance = candidate;
    }
  }
  return closest;
}

export function shopData(cells: H3Cell[]) {
  const site = rankShopSites(cells, { tags: ["cafe"], nearTransit: true, forOlderCustomers: false })
    .find(result => result.score !== null)?.cell;
  const caféCells = cells.flatMap(cell => cell.features.shops_800m == null ? [] : [{
    cell,
    count: cell.features.shops_800m.cafe ?? 0,
  }]);
  const peak = caféCells.length ? Math.max(...caféCells.map(({ count }) => count)) : null;
  return { site, caféCells, peak };
}

export function nearestRailStation(graph: PedestrianGraph | null | undefined, centre: Coordinate | undefined) {
  if (!graph || !centre) return undefined;
  let nearest: string | null | undefined;
  let distance = Infinity;
  for (const poi of graph.pois) {
    if (poi.kind !== "rail_station") continue;
    const coordinates = graph.nodes[poi.node];
    if (!coordinates) continue;
    const candidate = haversineMeters(...centre, ...coordinates);
    if (candidate < distance) {
      nearest = poi.name;
      distance = candidate;
    }
  }
  return nearest;
}

export function careData(graph: PedestrianGraph | null | undefined) {
  const sites = graph?.pois.filter(poi => CARE_POI_KINDS.includes(poi.kind));
  return {
    count: sites?.filter(poi => poi.kind === "clinic" || poi.kind === "doctors").length ?? null,
    coordinates: sites?.flatMap(poi => graph?.nodes[poi.node] ? [graph.nodes[poi.node]!] : []) ?? [],
  };
}

export function boundsOf(points: Coordinate[]): Bounds | undefined {
  if (!points.length) return undefined;
  let [west, south] = points[0]!;
  let [east, north] = points[0]!;
  for (const [lng, lat] of points) {
    west = Math.min(west, lng);
    south = Math.min(south, lat);
    east = Math.max(east, lng);
    north = Math.max(north, lat);
  }
  return [[west, south], [east, north]];
}

export function blockPolygon(h3: string, properties: GeoJSON.GeoJsonProperties): GeoJSON.Feature<GeoJSON.Polygon> {
  const ring = cellToBoundary(h3, true);
  return { type: "Feature", properties, geometry: { type: "Polygon", coordinates: [ring] } };
}

export function mapPoint(coordinates: Coordinate, properties: GeoJSON.GeoJsonProperties): GeoJSON.Feature<GeoJSON.Point> {
  return { type: "Feature", properties, geometry: { type: "Point", coordinates } };
}
