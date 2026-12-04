import type { NumericFeatureKey } from "@/contracts";

export type ScoringDirection = "higher_better" | "lower_better";

export interface ScoringSpec {
  feature: NumericFeatureKey;
  label: string;
  unit: string;
  direction: ScoringDirection;
  formulaDescription: string;
  parameters: Record<string, number>;
  score: (value: number) => number;
}

function clamp01(x: number): number {
  return Math.max(0, Math.min(1, x));
}

function clamp100(x: number): number {
  return Math.max(0, Math.min(100, x));
}

/** Saturating count: 100 * (1 - exp(-x / scale)) */
function saturatingCount(x: number, scale: number): number {
  if (x <= 0) return 0;
  return clamp100(100 * (1 - Math.exp(-x / scale)));
}

/** Distance decay: 100 * exp(-d / scale) */
function distanceDecay(d: number, scale: number): number {
  if (d <= 0) return 100;
  return clamp100(100 * Math.exp(-d / scale));
}

export const SCORING_SPECS: Record<NumericFeatureKey, ScoringSpec> = {
  population: {
    feature: "population",
    label: "Total population",
    unit: "residents / cell",
    direction: "higher_better",
    formulaDescription: "100 * (1 - exp(-population / 4000))",
    parameters: { scale: 4000 },
    score: (v) => saturatingCount(v, 4000),
  },
  pop65: {
    feature: "pop65",
    label: "Older residents (65+)",
    unit: "residents / cell",
    direction: "higher_better",
    formulaDescription: "100 * (1 - exp(-pop65 / 600))",
    parameters: { scale: 600 },
    score: (v) => saturatingCount(v, 600),
  },
  clinics_800m: {
    feature: "clinics_800m",
    label: "Clinics within 800 m",
    unit: "count",
    direction: "higher_better",
    formulaDescription: "100 * (1 - exp(-count / 2.5))",
    parameters: { scale: 2.5 },
    score: (v) => saturatingCount(v, 2.5),
  },
  schools_800m: {
    feature: "schools_800m",
    label: "Schools within 800 m",
    unit: "count",
    direction: "higher_better",
    formulaDescription: "100 * (1 - exp(-count / 2.0))",
    parameters: { scale: 2.0 },
    score: (v) => saturatingCount(v, 2.0),
  },
  parks_800m: {
    feature: "parks_800m",
    label: "Parks within 800 m",
    unit: "count",
    direction: "higher_better",
    formulaDescription: "100 * (1 - exp(-count / 2.0))",
    parameters: { scale: 2.0 },
    score: (v) => saturatingCount(v, 2.0),
  },
  rail_dist_m: {
    feature: "rail_dist_m",
    label: "Distance to rail station",
    unit: "m",
    direction: "lower_better",
    formulaDescription: "100 * exp(-dist_m / 900)",
    parameters: { scale: 900 },
    score: (v) => distanceDecay(v, 900),
  },
  bus_dist_m: {
    feature: "bus_dist_m",
    label: "Distance to bus stop",
    unit: "m",
    direction: "lower_better",
    formulaDescription: "100 * exp(-dist_m / 400)",
    parameters: { scale: 400 },
    score: (v) => distanceDecay(v, 400),
  },
  air_temp_c: {
    feature: "air_temp_c",
    label: "Mean air temperature",
    unit: "deg C",
    direction: "lower_better",
    formulaDescription: "100 * (1 - clamp((temp_c - 22) / 14, 0, 1))",
    parameters: { comfortBaseC: 22, spanC: 14 },
    score: (v) => clamp100(100 * (1 - clamp01((v - 22) / 14))),
  },
  pm25: {
    feature: "pm25",
    label: "PM2.5 air pollution",
    unit: "ug/m3",
    direction: "lower_better",
    formulaDescription: "100 * exp(-max(0, pm25) / 25)",
    parameters: { scale: 25 },
    score: (v) => distanceDecay(Math.max(0, v), 25),
  },
  flood_proxy: {
    feature: "flood_proxy",
    label: "Relative flood proxy",
    unit: "index 0..1",
    direction: "lower_better",
    formulaDescription: "100 * (1 - clamp(flood_proxy, 0, 1))",
    parameters: { min: 0, max: 1 },
    score: (v) => clamp100(100 * (1 - clamp01(v))),
  },
  rent: {
    feature: "rent",
    label: "Monthly rent",
    unit: "local currency",
    direction: "lower_better",
    formulaDescription: "100 * exp(-max(0, rent) / 2500)",
    parameters: { scale: 2500 },
    score: (v) => distanceDecay(Math.max(0, v), 2500),
  },
  greenery: {
    feature: "greenery",
    label: "Tree & greenery cover",
    unit: "%",
    direction: "higher_better",
    formulaDescription: "clamp(greenery, 0, 100)",
    parameters: { min: 0, max: 100 },
    score: (v) => clamp100(v),
  },
  surface_heat: {
    feature: "surface_heat",
    label: "Land surface temperature",
    unit: "deg C",
    direction: "lower_better",
    formulaDescription: "100 * (1 - clamp((surface_heat - 24) / 20, 0, 1))",
    parameters: { comfortBaseC: 24, spanC: 20 },
    score: (v) => clamp100(100 * (1 - clamp01((v - 24) / 20))),
  },
  footfall: {
    feature: "footfall",
    label: "Pedestrian footfall",
    unit: "visits / day",
    direction: "higher_better",
    formulaDescription: "100 * (1 - exp(-footfall / 2000))",
    parameters: { scale: 2000 },
    score: (v) => saturatingCount(v, 2000),
  },
  known_surface_pct: {
    feature: "known_surface_pct",
    label: "Streets with known surface",
    unit: "%",
    direction: "higher_better",
    formulaDescription: "clamp(known_surface_pct, 0, 100)",
    parameters: { min: 0, max: 100 },
    score: (v) => clamp100(v),
  },
};

export function scoreFeature(
  feature: NumericFeatureKey,
  value: number | null | undefined
): number | null {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return null;
  }
  const raw = SCORING_SPECS[feature].score(value);
  return Math.round(raw * 100) / 100;
}
