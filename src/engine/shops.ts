import type { H3Cell } from "@/contracts";
import { diminishingReturn } from "./fit";
import { scoreFeature } from "./scoring";

export interface ShopQueryOptions {
  tags: string[];
  nearTransit: boolean;
  forOlderCustomers: boolean;
}

export interface ShopSiteScore {
  cell: H3Cell;
  rank: number;
  letter: string;
  score: number | null;
  competitorCount: number | null;
  reason: string;
  usedInputs: string[];
  missingInputs: string[];
}

export function scoreCompetition(count: number): number {
  if (count <= 0) return 100;
  return Math.round(100 * Math.exp(-count / 4) * 100) / 100;
}

export function buildShopReason(params: {
  competitorCount: number | null;
  railDistM: number | null;
  busDistM: number | null;
  population: number | null;
  pop65: number | null;
  forOlderCustomers: boolean;
}): string {
  const parts: string[] = [];

  if (params.competitorCount !== null) {
    if (params.competitorCount === 0) {
      parts.push("No same-kind shop within 800 m");
    } else if (params.competitorCount === 1) {
      parts.push("1 same-kind shop within 800 m");
    } else {
      parts.push(`${params.competitorCount} same-kind shops within 800 m`);
    }
  }

  if (params.railDistM !== null) {
    parts.push(`rail station ${Math.round(params.railDistM)} m`);
  } else if (params.busDistM !== null) {
    parts.push(`bus stop ${Math.round(params.busDistM)} m`);
  }

  if (params.forOlderCustomers && params.pop65 !== null) {
    parts.push(`${Math.round(params.pop65)} older residents`);
  } else if (params.population !== null) {
    parts.push(`${Math.round(params.population)} residents`);
  }

  return parts.length > 0
    ? parts.join(" · ")
    : "Insufficient open data for this cell";
}

function rankLetter(index: number): string {
  if (index < 26) return String.fromCharCode(65 + index);
  return `S${index + 1}`;
}

export function scoreShopCell(
  cell: H3Cell,
  options: ShopQueryOptions
): Omit<ShopSiteScore, "rank" | "letter"> {
  const f = cell.features;
  const normalizedTags = options.tags
    .map((t) => t.trim().toLowerCase())
    .filter(Boolean);

  let competitorCount: number | null = null;
  if (f.shops_800m !== null && normalizedTags.length > 0) {
    competitorCount = normalizedTags.reduce(
      (sum, tag) => sum + (f.shops_800m?.[tag] ?? 0),
      0
    );
  }

  const weightedParts: { name: string; weight: number; subScore: number }[] = [];
  const missingInputs: string[] = [];

  if (competitorCount !== null) {
    weightedParts.push({
      name: "competition",
      weight: 0.9,
      subScore: scoreCompetition(competitorCount),
    });
  } else {
    missingInputs.push("shops_800m");
  }

  const railSub = scoreFeature("rail_dist_m", f.rail_dist_m);
  if (railSub !== null) {
    weightedParts.push({
      name: "rail_dist_m",
      weight: options.nearTransit ? 1.0 : 0.45,
      subScore: railSub,
    });
  } else {
    missingInputs.push("rail_dist_m");
  }

  const busSub = scoreFeature("bus_dist_m", f.bus_dist_m);
  if (busSub !== null) {
    weightedParts.push({
      name: "bus_dist_m",
      weight: options.nearTransit ? 0.7 : 0.3,
      subScore: busSub,
    });
  } else {
    missingInputs.push("bus_dist_m");
  }

  if (options.forOlderCustomers) {
    const pop65Sub = scoreFeature("pop65", f.pop65);
    if (pop65Sub !== null) {
      weightedParts.push({ name: "pop65", weight: 1.0, subScore: pop65Sub });
    } else {
      missingInputs.push("pop65");
      const popSub = scoreFeature("population", f.population);
      if (popSub !== null) {
        weightedParts.push({
          name: "population",
          weight: 0.6,
          subScore: popSub,
        });
      } else {
        missingInputs.push("population");
      }
    }
  } else {
    const popSub = scoreFeature("population", f.population);
    if (popSub !== null) {
      weightedParts.push({ name: "population", weight: 0.8, subScore: popSub });
    } else {
      missingInputs.push("population");
    }
  }

  const footfallSub = scoreFeature("footfall", f.footfall);
  if (footfallSub !== null) {
    weightedParts.push({ name: "footfall", weight: 0.7, subScore: footfallSub });
  } else {
    missingInputs.push("footfall");
  }

  const rentSub = scoreFeature("rent", f.rent);
  if (rentSub !== null) {
    weightedParts.push({ name: "rent", weight: 0.6, subScore: rentSub });
  } else {
    missingInputs.push("rent");
  }

  let score: number | null = null;
  if (weightedParts.length > 0) {
    const wSum = weightedParts.reduce((a, p) => a + p.weight, 0);
    const valSum = weightedParts.reduce(
      (a, p) => a + p.weight * diminishingReturn(p.subScore),
      0
    );
    score = Math.round((valSum / wSum) * 100) / 100;
  }

  const reason = buildShopReason({
    competitorCount,
    railDistM: f.rail_dist_m,
    busDistM: f.bus_dist_m,
    population: f.population,
    pop65: f.pop65,
    forOlderCustomers: options.forOlderCustomers,
  });

  return {
    cell,
    score,
    competitorCount,
    reason,
    usedInputs: weightedParts.map((p) => p.name),
    missingInputs,
  };
}

export function rankShopSites(
  cells: H3Cell[],
  options: ShopQueryOptions
): ShopSiteScore[] {
  const scored = cells.map((c) => scoreShopCell(c, options));
  scored.sort((a, b) => {
    if (a.score === null && b.score === null) return 0;
    if (a.score === null) return 1;
    if (b.score === null) return -1;
    return b.score - a.score;
  });

  return scored.map((item, idx) => ({
    ...item,
    rank: idx + 1,
    letter: rankLetter(idx),
  }));
}
