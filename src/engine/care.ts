import { latLngToCell } from "h3-js";
import type {
  BarrierReport,
  H3Cell,
  MobilityProfile,
  PedestrianGraph,
  PoiKind,
} from "@/contracts";
import { findNearestNode } from "./routing/dijkstra";
import { coverage } from "./routing/planning";

export const CARE_POI_KINDS: PoiKind[] = ["hospital", "clinic", "doctors"];

export type CarePopulationFeed = "pop65" | "population" | null;

export interface CareFeedSelection {
  feed: CarePopulationFeed;
  banner: string | null;
}

export function resolveCarePopulationFeed(cells: H3Cell[]): CareFeedSelection {
  if (cells.length === 0) {
    return {
      feed: null,
      banner: "Older-resident counts need a 65+ population raster.",
    };
  }
  const hasPop65 = cells.some(
    (c) => c.features.pop65 !== null && c.features.pop65 !== undefined
  );
  if (hasPop65) {
    return { feed: "pop65", banner: null };
  }
  const hasPop = cells.some(
    (c) =>
      c.features.population !== null && c.features.population !== undefined
  );
  if (hasPop) {
    return {
      feed: "population",
      banner:
        "Older-resident counts need a 65+ population raster. Showing total population instead.",
    };
  }
  return {
    feed: null,
    banner:
      "Older-resident counts need a 65+ population raster. Population rasters are currently unavailable.",
  };
}

/**
 * Estimates reached residents across H3 cells proportionally to the share of a cell's
 * street nodes reached. Returns null if no population raster exists.
 */
export function estimateReachedResidents(
  reachedNodeIndices: number[],
  graph: PedestrianGraph,
  cells: H3Cell[],
  feed: CarePopulationFeed
): { count: number | null; reason: string | null } {
  if (!feed) {
    return {
      count: null,
      reason: "Population raster unavailable",
    };
  }

  const cellMap = new Map<string, H3Cell>();
  for (const c of cells) cellMap.set(c.h3, c);

  const totalNodesByCell = new Map<string, number>();
  for (let i = 0; i < graph.nodes.length; i++) {
    const [lng, lat] = graph.nodes[i]!;
    const h3 = latLngToCell(lat, lng, 8);
    totalNodesByCell.set(h3, (totalNodesByCell.get(h3) ?? 0) + 1);
  }

  const reachedNodesByCell = new Map<string, number>();
  for (const idx of reachedNodeIndices) {
    const pt = graph.nodes[idx];
    if (!pt) continue;
    const h3 = latLngToCell(pt[1], pt[0], 8);
    reachedNodesByCell.set(h3, (reachedNodesByCell.get(h3) ?? 0) + 1);
  }

  let sum = 0;
  let sawAnyPop = false;
  for (const [h3, reachedCnt] of reachedNodesByCell.entries()) {
    const cell = cellMap.get(h3);
    if (!cell) continue;
    const popVal = cell.features[feed];
    if (popVal === null || popVal === undefined) continue;
    sawAnyPop = true;
    const tot = totalNodesByCell.get(h3) ?? 1;
    sum += popVal * Math.min(1, reachedCnt / Math.max(1, tot));
  }

  if (!sawAnyPop) {
    return {
      count: null,
      reason: "Population raster unavailable for reached cells",
    };
  }

  return { count: Math.round(sum), reason: null };
}

export interface FacilityWhatIfResult {
  proposedCount: number;
  beforeNodes: number;
  afterNodes: number;
  gainedNodes: number;
  totalNodes: number;
  beforeResidents: number | null;
  afterResidents: number | null;
  gainedResidents: number | null;
  residentReason: string | null;
}

export function placeFacilitiesWhatIf(
  graph: PedestrianGraph,
  cells: H3Cell[],
  profile: MobilityProfile,
  maxCost: number,
  barriers: BarrierReport[],
  proposedCoords: [number, number][]
): FacilityWhatIfResult {
  const feedInfo = resolveCarePopulationFeed(cells);
  const before = coverage(graph, CARE_POI_KINDS, profile, maxCost, barriers);

  const extraNodes: number[] = [];
  for (const [lng, lat] of proposedCoords) {
    const n = findNearestNode(graph, lng, lat);
    if (n !== null) extraNodes.push(n);
  }

  const after = coverage(
    graph,
    CARE_POI_KINDS,
    profile,
    maxCost,
    barriers,
    extraNodes
  );

  const beforeRes = estimateReachedResidents(
    before.reachedNodeIndices,
    graph,
    cells,
    feedInfo.feed
  );
  const afterRes = estimateReachedResidents(
    after.reachedNodeIndices,
    graph,
    cells,
    feedInfo.feed
  );

  const gainedResidents =
    beforeRes.count !== null && afterRes.count !== null
      ? Math.max(0, afterRes.count - beforeRes.count)
      : null;

  return {
    proposedCount: extraNodes.length,
    beforeNodes: before.reachedCount,
    afterNodes: after.reachedCount,
    gainedNodes: Math.max(0, after.reachedCount - before.reachedCount),
    totalNodes: after.totalNodes,
    beforeResidents: beforeRes.count,
    afterResidents: afterRes.count,
    gainedResidents,
    residentReason: afterRes.reason,
  };
}
