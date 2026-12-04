import type {
  BarrierReport,
  GraphEdge,
  MobilityProfile,
  PedestrianGraph,
} from "@/contracts";
import { indexBarriersByEdge } from "./barriers";
import { evaluateEdgeCost } from "./cost";
import { MinHeap } from "./heap";

export interface AdjEntry {
  to: number;
  edge: GraphEdge;
  reverse: boolean;
}

export interface RouteStep {
  edgeId: string;
  highway: string | null;
  distanceM: number;
  uncertain: boolean;
  steps: boolean;
}

export interface RouteResult {
  found: boolean;
  nodeIndices: number[];
  edgeIds: string[];
  coordinates: [number, number][];
  uncertainSegments: [number, number][][];
  totalCost: number;
  totalDistanceM: number;
  travelTimeSec: number;
  hasUncertainEdges: boolean;
  steps: RouteStep[];
}

export function haversineMeters(
  lng1: number,
  lat1: number,
  lng2: number,
  lat2: number
): number {
  const r = 6371000;
  const p1 = (lat1 * Math.PI) / 180;
  const p2 = (lat2 * Math.PI) / 180;
  const dp = ((lat2 - lat1) * Math.PI) / 180;
  const dl = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dp / 2) * Math.sin(dp / 2) +
    Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) * Math.sin(dl / 2);
  return 2 * r * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
}

export function buildAdjacency(graph: PedestrianGraph): AdjEntry[][] {
  const n = graph.nodes.length;
  const adj: AdjEntry[][] = Array.from({ length: n }, () => []);
  const directedPairs = new Set<string>();

  for (const e of graph.edges) {
    if (e.u < 0 || e.u >= n || e.v < 0 || e.v >= n) continue;
    adj[e.u]!.push({ to: e.v, edge: e, reverse: false });
    directedPairs.add(`${e.u}->${e.v}`);
  }

  // Pedestrian ways are walkable in both directions if reverse edge wasn't explicitly listed
  for (const e of graph.edges) {
    if (e.u < 0 || e.u >= n || e.v < 0 || e.v >= n) continue;
    if (!directedPairs.has(`${e.v}->${e.u}`)) {
      adj[e.v]!.push({ to: e.u, edge: e, reverse: true });
    }
  }

  return adj;
}

export function findNearestNode(
  graph: PedestrianGraph,
  lng: number,
  lat: number
): number | null {
  if (graph.nodes.length === 0) return null;
  let bestIdx = 0;
  let bestDist = Infinity;
  for (let i = 0; i < graph.nodes.length; i++) {
    const [nlng, nlat] = graph.nodes[i]!;
    const d = haversineMeters(lng, lat, nlng, nlat);
    if (d < bestDist) {
      bestDist = d;
      bestIdx = i;
    }
  }
  return bestIdx;
}

export function snapToNearestEdge(
  graph: PedestrianGraph,
  lng: number,
  lat: number
): { edgeId: string; distanceM: number; lng: number; lat: number } | null {
  let bestEdge: GraphEdge | null = null;
  let bestDist = Infinity;
  let bestPt: [number, number] = [lng, lat];

  for (const edge of graph.edges) {
    const geom =
      edge.geometry.length >= 2
        ? edge.geometry
        : [graph.nodes[edge.u]!, graph.nodes[edge.v]!];
    for (let i = 0; i < geom.length - 1; i++) {
      const a = geom[i]!;
      const b = geom[i + 1]!;
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const lenSq = dx * dx + dy * dy;
      const t =
        lenSq > 0
          ? Math.max(0, Math.min(1, ((lng - a[0]) * dx + (lat - a[1]) * dy) / lenSq))
          : 0;
      const projLng = a[0] + t * dx;
      const projLat = a[1] + t * dy;
      const d = haversineMeters(lng, lat, projLng, projLat);
      if (d < bestDist) {
        bestDist = d;
        bestEdge = edge;
        bestPt = [projLng, projLat];
      }
    }
  }

  if (!bestEdge) return null;
  return {
    edgeId: bestEdge.id,
    distanceM: Math.round(bestDist * 10) / 10,
    lng: bestPt[0],
    lat: bestPt[1],
  };
}

export function multiSourceCost(
  graph: PedestrianGraph,
  sourceNodes: number[],
  profile: MobilityProfile,
  barriers: BarrierReport[] = [],
  ignoredBarrierIds?: ReadonlySet<string>,
  maxCost: number = Infinity
): number[] {
  const n = graph.nodes.length;
  const dist = new Array<number>(n).fill(Infinity);
  if (n === 0 || sourceNodes.length === 0) return dist;

  const adj = buildAdjacency(graph);
  const barriersByEdge = indexBarriersByEdge(barriers, ignoredBarrierIds);
  const heap = new MinHeap<number>();

  for (const s of sourceNodes) {
    if (s >= 0 && s < n && dist[s] !== 0) {
      dist[s] = 0;
      heap.push(0, s);
    }
  }

  while (heap.size > 0) {
    const top = heap.pop()!;
    const u = top.value;
    const d = top.key;
    if (d > dist[u]!) continue;
    if (d > maxCost) break;

    for (const entry of adj[u]!) {
      const edgeBarriers = barriersByEdge.get(entry.edge.id) ?? [];
      const evalRes = evaluateEdgeCost(entry.edge, profile, edgeBarriers);
      if (!Number.isFinite(evalRes.cost)) continue;

      const nextCost = d + evalRes.cost;
      if (nextCost <= maxCost && nextCost < dist[entry.to]!) {
        dist[entry.to] = nextCost;
        heap.push(nextCost, entry.to);
      }
    }
  }

  return dist;
}

export function findRoute(
  graph: PedestrianGraph,
  startNode: number,
  endNode: number,
  profile: MobilityProfile,
  barriers: BarrierReport[] = [],
  ignoredBarrierIds?: ReadonlySet<string>,
  options?: { adjacency: AdjEntry[][]; segmentUse: ReadonlyMap<string, number>; overlapPenalty?: number },
): RouteResult {
  const n = graph.nodes.length;
  const empty: RouteResult = {
    found: false,
    nodeIndices: [],
    edgeIds: [],
    coordinates: [],
    uncertainSegments: [],
    totalCost: Infinity,
    totalDistanceM: 0,
    travelTimeSec: Infinity,
    hasUncertainEdges: false,
    steps: [],
  };

  if (
    startNode < 0 ||
    startNode >= n ||
    endNode < 0 ||
    endNode >= n
  ) {
    return empty;
  }

  if (startNode === endNode) {
    return {
      found: true,
      nodeIndices: [startNode],
      edgeIds: [],
      coordinates: [graph.nodes[startNode]!],
      uncertainSegments: [],
      totalCost: 0,
      totalDistanceM: 0,
      travelTimeSec: 0,
      hasUncertainEdges: false,
      steps: [],
    };
  }

  const adj = options?.adjacency ?? buildAdjacency(graph);
  const barriersByEdge = indexBarriersByEdge(barriers, ignoredBarrierIds);
  const dist = new Array<number>(n).fill(Infinity);
  const prevNode = new Array<number>(n).fill(-1);
  const prevEntry = new Array<AdjEntry | null>(n).fill(null);
  const prevUncertain = new Array<boolean>(n).fill(false);

  const heap = new MinHeap<number>();
  dist[startNode] = 0;
  heap.push(0, startNode);

  while (heap.size > 0) {
    const top = heap.pop()!;
    const u = top.value;
    const d = top.key;
    if (d > dist[u]!) continue;
    if (u === endNode) break;

    for (const entry of adj[u]!) {
      const edgeBarriers = barriersByEdge.get(entry.edge.id) ?? [];
      const evalRes = evaluateEdgeCost(entry.edge, profile, edgeBarriers);
      if (!Number.isFinite(evalRes.cost)) continue;

      const overlap = options?.segmentUse.get(segmentKey(u, entry.to)) ?? 0;
      const nextCost = d + evalRes.cost * (1 + overlap * (options?.overlapPenalty ?? 5));
      if (nextCost < dist[entry.to]!) {
        dist[entry.to] = nextCost;
        prevNode[entry.to] = u;
        prevEntry[entry.to] = entry;
        prevUncertain[entry.to] = evalRes.uncertain;
        heap.push(nextCost, entry.to);
      }
    }
  }

  if (!Number.isFinite(dist[endNode]!)) {
    return empty;
  }

  const nodeIndices: number[] = [];
  const entries: { entry: AdjEntry; uncertain: boolean }[] = [];
  let cur = endNode;
  while (cur !== -1) {
    nodeIndices.push(cur);
    const e = prevEntry[cur];
    if (e) {
      entries.push({ entry: e, uncertain: prevUncertain[cur]! });
    }
    cur = prevNode[cur]!;
  }
  nodeIndices.reverse();
  entries.reverse();

  const coordinates: [number, number][] = [];
  const uncertainSegments: [number, number][][] = [];
  const edgeIds: string[] = [];
  const steps: RouteStep[] = [];
  let totalDistanceM = 0;
  let hasUncertainEdges = false;

  for (const item of entries) {
    const { entry, uncertain } = item;
    edgeIds.push(entry.edge.id);
    totalDistanceM += entry.edge.len;
    if (uncertain) hasUncertainEdges = true;

    steps.push({
      edgeId: entry.edge.id,
      highway: entry.edge.highway,
      distanceM: entry.edge.len,
      uncertain,
      steps: entry.edge.steps,
    });

    const rawCoords =
      entry.edge.geometry.length >= 2
        ? entry.edge.geometry
        : [graph.nodes[entry.edge.u]!, graph.nodes[entry.edge.v]!];
    const segCoords = entry.reverse ? [...rawCoords].reverse() : rawCoords;

    if (uncertain) {
      uncertainSegments.push(segCoords);
    }

    for (let i = 0; i < segCoords.length; i++) {
      if (coordinates.length > 0 && i === 0) continue;
      coordinates.push(segCoords[i]!);
    }
  }

  const speed = Math.max(0.2, profile.speedMps);
  const travelTimeSec = Math.round(totalDistanceM / speed);

  return {
    found: true,
    nodeIndices,
    edgeIds,
    coordinates,
    uncertainSegments,
    totalCost: Math.round(dist[endNode]! * 100) / 100,
    totalDistanceM: Math.round(totalDistanceM * 10) / 10,
    travelTimeSec,
    hasUncertainEdges,
    steps,
  };
}


function segmentKey(a: number, b: number): string {
  return a < b ? `${a}:${b}` : `${b}:${a}`;
}

export function compareRouteProfiles(
  graph: PedestrianGraph,
  start: number,
  end: number,
  profiles: MobilityProfile[],
  barriers: BarrierReport[],
): RouteResult[] {
  const adjacency = buildAdjacency(graph);
  const segmentUse = new Map<string, number>();
  const seen = new Set<string>();
  return profiles.map(profile => {
    let route = findRoute(graph, start, end, profile, barriers, undefined, { adjacency, segmentUse });
    const signature = () => route.nodeIndices.join(",");
    if (route.found && seen.has(signature())) {
      route = findRoute(graph, start, end, profile, barriers, undefined, {
        adjacency, segmentUse, overlapPenalty: 24,
      });
    }
    if (route.found) {
      seen.add(signature());
      for (let index = 1; index < route.nodeIndices.length; index++) {
        const key = segmentKey(route.nodeIndices[index - 1]!, route.nodeIndices[index]!);
        segmentUse.set(key, (segmentUse.get(key) ?? 0) + 1);
      }
    }
    return route;
  });
}
