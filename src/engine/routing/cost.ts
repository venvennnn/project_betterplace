import type { BarrierReport, GraphEdge, MobilityProfile } from "@/contracts";
import { barrierPresenceProbability, severityWeight } from "./barriers";

const SMOOTH_SURFACES = new Set([
  "asphalt",
  "paved",
  "concrete",
  "concrete:lanes",
  "concrete:plates",
  "paving_stones",
  "metal",
  "wood",
]);

const MEDIUM_ROUGH_SURFACES = new Set([
  "compacted",
  "fine_gravel",
  "pebblestone",
  "brick",
  "bricks",
]);

const ROUGH_SURFACES = new Set([
  "cobblestone",
  "unhewn_cobblestone",
  "sett",
  "gravel",
  "unpaved",
  "dirt",
  "earth",
  "ground",
  "grass",
  "sand",
  "mud",
]);

export interface EdgeCostResult {
  cost: number;
  uncertain: boolean;
  blockedBy: string[];
}

export function surfacePenaltyMultiplier(
  surface: string | null,
  sensitivity: number
): { multiplier: number; uncertain: boolean } {
  if (surface === null || surface.trim() === "") {
    // Unknown surface gets a penalty + uncertain flag, never a free pass
    return {
      multiplier: 1 + 0.35 * Math.max(0.2, sensitivity),
      uncertain: true,
    };
  }
  const s = surface.toLowerCase().trim();
  if (SMOOTH_SURFACES.has(s)) {
    return { multiplier: 1.0, uncertain: false };
  }
  if (MEDIUM_ROUGH_SURFACES.has(s)) {
    return { multiplier: 1 + 0.45 * sensitivity, uncertain: false };
  }
  if (ROUGH_SURFACES.has(s)) {
    return { multiplier: 1 + 1.2 * sensitivity, uncertain: false };
  }
  return { multiplier: 1 + 0.5 * sensitivity, uncertain: false };
}

export function gradePenaltyMultiplier(
  edge: Pick<GraphEdge, "grade" | "incline">,
  profile: MobilityProfile
): { multiplier: number; uncertain: boolean; impassable: boolean } {
  const g = edge.grade ?? edge.incline;
  if (g === null || !Number.isFinite(g)) {
    // Unknown grade gets a penalty + uncertain flag, never a free pass
    return {
      multiplier:
        1 + 0.25 * Math.max(0.2, (profile.surfaceSensitivity + profile.barrierSensitivity) / 2),
      uncertain: true,
      impassable: false,
    };
  }
  const absGrade = Math.abs(g);
  if (profile.maxGrade !== null && absGrade > profile.maxGrade) {
    return { multiplier: Infinity, uncertain: false, impassable: true };
  }
  return {
    multiplier: 1 + absGrade * 0.04 * (1 + profile.surfaceSensitivity),
    uncertain: false,
    impassable: false,
  };
}

export function evaluateEdgeCost(
  edge: GraphEdge,
  profile: MobilityProfile,
  edgeBarriers: BarrierReport[] = []
): EdgeCostResult {
  if (edge.steps && profile.avoidSteps) {
    return { cost: Infinity, uncertain: false, blockedBy: ["steps"] };
  }

  const surf = surfacePenaltyMultiplier(edge.surface, profile.surfaceSensitivity);
  const grd = gradePenaltyMultiplier(edge, profile);
  if (grd.impassable) {
    return { cost: Infinity, uncertain: grd.uncertain, blockedBy: ["steep_grade"] };
  }

  let barrierMult = 1.0;
  const blockedBy: string[] = [];

  for (const b of edgeBarriers) {
    const prob = barrierPresenceProbability(b.still_there_count, b.fixed_count);
    if (
      b.severity === "blocking" &&
      profile.barrierSensitivity >= 0.7 &&
      prob >= 0.5
    ) {
      return {
        cost: Infinity,
        uncertain: surf.uncertain || grd.uncertain,
        blockedBy: [b.id],
      };
    }
    const added = profile.barrierSensitivity * severityWeight(b.severity) * prob;
    barrierMult += added;
    if (added > 0.2) {
      blockedBy.push(b.id);
    }
  }

  const baseLen = Math.max(0.1, edge.len);
  const cost = baseLen * surf.multiplier * grd.multiplier * barrierMult;

  return {
    cost,
    uncertain: surf.uncertain || grd.uncertain,
    blockedBy,
  };
}
