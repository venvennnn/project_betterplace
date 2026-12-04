import type {
  BarrierReport,
  MobilityProfile,
  PedestrianGraph,
  PoiKind,
} from "@/contracts";
import { fetchRegionGraph } from "@/lib/regionData";
import { compareRouteProfiles, findRoute, multiSourceCost, type RouteResult } from "./dijkstra";
import {
  coverage,
  optimiseBudget,
  simulateFixes,
  topBlockingBarriers,
} from "./planning";

export type RoutingWorkerRequest =
  | {
      id: string;
      type: "route";
      graph: PedestrianGraph;
      startNode: number;
      endNode: number;
      profile: MobilityProfile;
      barriers: BarrierReport[];
    }
  | {
      id: string;
      type: "compareRoutes";
      graph: PedestrianGraph;
      startNode: number;
      endNode: number;
      profiles: MobilityProfile[];
      barriers: BarrierReport[];
    }
  | {
      id: string;
      type: "coverage";
      graph: PedestrianGraph;
      poiKinds: PoiKind | PoiKind[];
      profile: MobilityProfile;
      maxCost: number;
      barriers: BarrierReport[];
      extraSourceNodes?: number[];
    }
  | {
      id: string;
      type: "multiSourceCost";
      graph: PedestrianGraph;
      sourceNodes: number[];
      profile: MobilityProfile;
      barriers: BarrierReport[];
      maxCost?: number;
    }
  | {
      id: string;
      type: "simulateFixes";
      graph: PedestrianGraph;
      poiKinds: PoiKind | PoiKind[];
      profile: MobilityProfile;
      maxCost: number;
      barriers: BarrierReport[];
      fixBarrierIds: string[];
      extraSourceNodes?: number[];
    }
  | {
      id: string;
      type: "topBlockingBarriers";
      graph: PedestrianGraph;
      poiKinds: PoiKind | PoiKind[];
      profile: MobilityProfile;
      maxCost: number;
      barriers: BarrierReport[];
      topN?: number;
      extraSourceNodes?: number[];
    }
  | {
      id: string;
      type: "optimiseBudget";
      graph: PedestrianGraph;
      poiKinds: PoiKind | PoiKind[];
      profile: MobilityProfile;
      maxCost: number;
      barriers: BarrierReport[];
      budget: number;
      extraSourceNodes?: number[];
    };

export type RoutingWorkerResponse =
  | { id: string; ok: true; result: unknown }
  | { id: string; ok: false; error: string };

type RoutingTask<T = RoutingWorkerRequest> = T extends RoutingWorkerRequest
  ? Omit<T, "graph"> & { graphRegion: string }
  : never;

export type RoutingWorkerMessage = RoutingWorkerRequest | RoutingTask;

const regionalGraphs = new Map<string, Promise<PedestrianGraph>>();

function loadRegionalGraph(region: string): Promise<PedestrianGraph> {
  const existing = regionalGraphs.get(region);
  if (existing) return existing;

  const pending = fetchRegionGraph(region).then(({ data, reason }) => {
    if (data) return data;
    regionalGraphs.delete(region);
    throw new Error(reason ?? "Unable to load the walking graph.");
  });
  regionalGraphs.set(region, pending);
  return pending;
}

export function executeRoutingTask(req: RoutingWorkerRequest): unknown {
  switch (req.type) {
    case "route": {
      const res: RouteResult = findRoute(
        req.graph,
        req.startNode,
        req.endNode,
        req.profile,
        req.barriers
      );
      return res;
    }
    case "compareRoutes":
      return compareRouteProfiles(req.graph, req.startNode, req.endNode, req.profiles, req.barriers);
    case "coverage":
      return coverage(
        req.graph,
        req.poiKinds,
        req.profile,
        req.maxCost,
        req.barriers,
        req.extraSourceNodes ?? []
      );
    case "multiSourceCost":
      return multiSourceCost(
        req.graph,
        req.sourceNodes,
        req.profile,
        req.barriers,
        undefined,
        req.maxCost ?? Infinity
      );
    case "simulateFixes":
      return simulateFixes(
        req.graph,
        req.poiKinds,
        req.profile,
        req.maxCost,
        req.barriers,
        req.fixBarrierIds,
        req.extraSourceNodes ?? []
      );
    case "topBlockingBarriers":
      return topBlockingBarriers(
        req.graph,
        req.poiKinds,
        req.profile,
        req.maxCost,
        req.barriers,
        req.topN ?? 10,
        req.extraSourceNodes ?? []
      );
    case "optimiseBudget":
      return optimiseBudget(
        req.graph,
        req.poiKinds,
        req.profile,
        req.maxCost,
        req.barriers,
        req.budget,
        undefined,
        req.extraSourceNodes ?? []
      );
  }
}

if (typeof self !== "undefined" && "importScripts" in self) {
  self.onmessage = async (event: MessageEvent<RoutingWorkerMessage>) => {
    const task = event.data;
    try {
      const req = "graphRegion" in task
        ? { ...task, graph: await loadRegionalGraph(task.graphRegion) }
        : task;
      const result = executeRoutingTask(req);
      const response: RoutingWorkerResponse = { id: req.id, ok: true, result };
      self.postMessage(response);
    } catch (err) {
      const response: RoutingWorkerResponse = {
        id: task.id,
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      };
      self.postMessage(response);
    }
  };
}
