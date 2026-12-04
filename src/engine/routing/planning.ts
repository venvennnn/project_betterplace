import type {
  BarrierReport,
  MobilityProfile,
  PedestrianGraph,
  PoiKind,
} from "@/contracts";
import { activeRoutingBarriers } from "./barriers";
import { multiSourceCost } from "./dijkstra";

export interface CoverageResult {
  reachedNodeIndices: number[];
  totalNodes: number;
  reachedCount: number;
  reachedShare: number;
  nodeCosts: number[];
}

export interface SimulateFixesResult {
  beforeCount: number;
  afterCount: number;
  unlockedNodes: number;
  unlockedNodeIndices: number[];
  beforeShare: number;
  afterShare: number;
}

export interface BlockingBarrierImpact {
  barrier: BarrierReport;
  unlockedNodes: number;
  unlockedNodeIndices: number[];
}

export interface BudgetOptimisationResult {
  selectedFixes: BlockingBarrierImpact[];
  totalRepairCost: number;
  beforeCount: number;
  afterCount: number;
  totalUnlockedNodes: number;
}

export function getPoiSourceNodes(
  graph: PedestrianGraph,
  poiKinds: PoiKind | PoiKind[],
  extraSourceNodes: number[] = []
): number[] {
  const kindSet = new Set(Array.isArray(poiKinds) ? poiKinds : [poiKinds]);
  const nodeSet = new Set<number>(extraSourceNodes);
  for (const poi of graph.pois) {
    if (kindSet.has(poi.kind)) {
      nodeSet.add(poi.node);
    }
  }
  return Array.from(nodeSet);
}

export function coverage(
  graph: PedestrianGraph,
  poiKinds: PoiKind | PoiKind[],
  profile: MobilityProfile,
  maxCost: number,
  barriers: BarrierReport[] = [],
  extraSourceNodes: number[] = [],
  ignoredBarrierIds?: ReadonlySet<string>
): CoverageResult {
  const sources = getPoiSourceNodes(graph, poiKinds, extraSourceNodes);
  const nodeCosts = multiSourceCost(
    graph,
    sources,
    profile,
    barriers,
    ignoredBarrierIds,
    maxCost
  );

  const reachedNodeIndices: number[] = [];
  for (let i = 0; i < nodeCosts.length; i++) {
    if (nodeCosts[i]! <= maxCost) {
      reachedNodeIndices.push(i);
    }
  }

  const totalNodes = graph.nodes.length;
  const reachedCount = reachedNodeIndices.length;
  const reachedShare = totalNodes > 0 ? reachedCount / totalNodes : 0;

  return {
    reachedNodeIndices,
    totalNodes,
    reachedCount,
    reachedShare,
    nodeCosts,
  };
}

export function simulateFixes(
  graph: PedestrianGraph,
  poiKinds: PoiKind | PoiKind[],
  profile: MobilityProfile,
  maxCost: number,
  barriers: BarrierReport[],
  fixBarrierIds: string[],
  extraSourceNodes: number[] = []
): SimulateFixesResult {
  const before = coverage(
    graph,
    poiKinds,
    profile,
    maxCost,
    barriers,
    extraSourceNodes
  );
  const ignored = new Set(fixBarrierIds);
  const after = coverage(
    graph,
    poiKinds,
    profile,
    maxCost,
    barriers,
    extraSourceNodes,
    ignored
  );

  const beforeSet = new Set(before.reachedNodeIndices);
  const unlockedNodeIndices = after.reachedNodeIndices.filter(
    (idx) => !beforeSet.has(idx)
  );

  return {
    beforeCount: before.reachedCount,
    afterCount: after.reachedCount,
    unlockedNodes: unlockedNodeIndices.length,
    unlockedNodeIndices,
    beforeShare: before.reachedShare,
    afterShare: after.reachedShare,
  };
}

export function topBlockingBarriers(
  graph: PedestrianGraph,
  poiKinds: PoiKind | PoiKind[],
  profile: MobilityProfile,
  maxCost: number,
  barriers: BarrierReport[],
  topN = 10,
  extraSourceNodes: number[] = []
): BlockingBarrierImpact[] {
  const active = activeRoutingBarriers(barriers);
  const before = coverage(
    graph,
    poiKinds,
    profile,
    maxCost,
    active,
    extraSourceNodes
  );
  const beforeSet = new Set(before.reachedNodeIndices);

  const impacts: BlockingBarrierImpact[] = [];
  for (const b of active) {
    const after = coverage(
      graph,
      poiKinds,
      profile,
      maxCost,
      active,
      extraSourceNodes,
      new Set([b.id])
    );
    const unlocked = after.reachedNodeIndices.filter((i) => !beforeSet.has(i));
    if (unlocked.length > 0) {
      impacts.push({
        barrier: b,
        unlockedNodes: unlocked.length,
        unlockedNodeIndices: unlocked,
      });
    }
  }

  return impacts
    .sort((a, b) => b.unlockedNodes - a.unlockedNodes)
    .slice(0, topN);
}

export function defaultRepairCost(barrier: BarrierReport): number {
  switch (barrier.barrier_type) {
    case "missing_ramp":
      return 2;
    case "obstruction":
      return 1;
    case "broken_pavement":
      return 2;
    case "no_crossing":
      return 3;
    case "steep_slope":
      return 4;
    default:
      return 2;
  }
}

export function optimiseBudget(
  graph: PedestrianGraph,
  poiKinds: PoiKind | PoiKind[],
  profile: MobilityProfile,
  maxCost: number,
  barriers: BarrierReport[],
  budget: number,
  getRepairCost: (b: BarrierReport) => number = defaultRepairCost,
  extraSourceNodes: number[] = []
): BudgetOptimisationResult {
  const active = activeRoutingBarriers(barriers);
  const initialCov = coverage(
    graph,
    poiKinds,
    profile,
    maxCost,
    active,
    extraSourceNodes
  );

  let currentReached = new Set(initialCov.reachedNodeIndices);
  const fixedIds = new Set<string>();
  const selectedFixes: BlockingBarrierImpact[] = [];
  let remainingBudget = Math.max(0, budget);
  let totalRepairCost = 0;

  while (remainingBudget > 0) {
    let bestCandidate: BlockingBarrierImpact | null = null;
    let bestCost = 0;
    let bestRatio = 0;

    for (const b of active) {
      if (fixedIds.has(b.id)) continue;
      const cost = Math.max(1, getRepairCost(b));
      if (cost > remainingBudget) continue;

      const candidateSet = new Set(fixedIds);
      candidateSet.add(b.id);
      const after = coverage(
        graph,
        poiKinds,
        profile,
        maxCost,
        active,
        extraSourceNodes,
        candidateSet
      );
      const newlyUnlocked = after.reachedNodeIndices.filter(
        (idx) => !currentReached.has(idx)
      );
      if (newlyUnlocked.length === 0) continue;

      const ratio = newlyUnlocked.length / cost;
      if (
        !bestCandidate ||
        ratio > bestRatio ||
        (ratio === bestRatio && newlyUnlocked.length > bestCandidate.unlockedNodes)
      ) {
        bestRatio = ratio;
        bestCost = cost;
        bestCandidate = {
          barrier: b,
          unlockedNodes: newlyUnlocked.length,
          unlockedNodeIndices: newlyUnlocked,
        };
      }
    }

    if (!bestCandidate) break;

    fixedIds.add(bestCandidate.barrier.id);
    for (const idx of bestCandidate.unlockedNodeIndices) {
      currentReached.add(idx);
    }
    selectedFixes.push(bestCandidate);
    remainingBudget -= bestCost;
    totalRepairCost += bestCost;
  }

  return {
    selectedFixes,
    totalRepairCost,
    beforeCount: initialCov.reachedCount,
    afterCount: currentReached.size,
    totalUnlockedNodes: currentReached.size - initialCov.reachedCount,
  };
}
