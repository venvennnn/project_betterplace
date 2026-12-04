import type { PedestrianGraph, RegionCells } from "@/contracts";
import { getRegion } from "@/regions";

const bundledGraphRegions = new WeakMap<PedestrianGraph, string>();

export function getBundledGraphRegion(graph: PedestrianGraph): string | undefined {
  return bundledGraphRegions.get(graph);
}

export interface LoadedRegionData {
  cells: RegionCells | null;
  graph: PedestrianGraph | null;
  cellsUnavailableReason: string | null;
  graphUnavailableReason: string | null;
}

export async function fetchRegionCells(
  regionId: string
): Promise<{ data: RegionCells | null; reason: string | null }> {
  const region = getRegion(regionId);
  try {
    const res = await fetch(`/data/${encodeURIComponent(region.id)}/cells.json`, {
      cache: "no-store",
    });
    if (!res.ok) {
      return {
        data: null,
        reason: `No cell data found for ${region.name}. Run pipeline/build_cells.py locally to populate public/data/${region.id}/cells.json.`,
      };
    }
    const json = (await res.json()) as RegionCells;
    return { data: json, reason: null };
  } catch {
    return {
      data: null,
      reason: `Unable to load cell data for ${region.name}.`,
    };
  }
}

export async function fetchRegionGraph(
  regionId: string
): Promise<{ data: PedestrianGraph | null; reason: string | null }> {
  const region = getRegion(regionId);
  try {
    const path = `/data/${encodeURIComponent(region.id)}/graph.json`;
    if (typeof DecompressionStream !== "undefined") {
      const compressed = await fetch(`${path}.gz`);
      if (compressed.ok && compressed.body) {
        const stream = compressed.body.pipeThrough(new DecompressionStream("gzip"));
        const json = (await new Response(stream).json()) as PedestrianGraph;
        bundledGraphRegions.set(json, region.id);
        return { data: json, reason: null };
      }
    }
    const res = await fetch(path, { cache: "no-store" });
    if (!res.ok) {
      return {
        data: null,
        reason: `No pedestrian graph found for ${region.name}. Run pipeline/build_graph.py locally to populate public/data/${region.id}/graph.json.`,
      };
    }
    const json = (await res.json()) as PedestrianGraph;
    return { data: json, reason: null };
  } catch {
    return {
      data: null,
      reason: `Unable to load pedestrian graph for ${region.name}.`,
    };
  }
}

export interface RegionPoi {
  id: string;
  kind: string;
  name: string | null;
  lng: number;
  lat: number;
  h3: string;
}

export interface RegionPois {
  meta: { source: string; built: string; bbox: number[] };
  pois: RegionPoi[];
}

export async function fetchRegionPois(regionId: string): Promise<RegionPois | null> {
  try {
    const region = getRegion(regionId);
    const response = await fetch(`/data/${encodeURIComponent(region.id)}/pois.json`);
    return response.ok ? (await response.json()) as RegionPois : null;
  } catch {
    return null;
  }
}
