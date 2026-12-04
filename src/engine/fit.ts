import type {
  CellFeatures,
  FeatureWeights,
  FitResult,
  HardLimit,
  NumericFeatureKey,
} from "@/contracts";
import { SCORING_SPECS, scoreFeature } from "./scoring";

export const ALL_NUMERIC_FEATURES = Object.keys(
  SCORING_SPECS
) as NumericFeatureKey[];

export function diminishingReturn(subScore: number): number {
  const clamped = Math.max(0, Math.min(100, subScore));
  return 100 * Math.pow(clamped / 100, 0.85);
}

export function evaluateHardLimit(
  limit: HardLimit,
  features: CellFeatures
): boolean {
  const val = features[limit.feature];
  if (limit.op === "require_non_null") {
    return val === null || val === undefined || !Number.isFinite(val);
  }
  if (val === null || val === undefined || !Number.isFinite(val)) {
    return false;
  }
  if (limit.op === "max" && limit.value !== undefined) {
    return val > limit.value;
  }
  if (limit.op === "min" && limit.value !== undefined) {
    return val < limit.value;
  }
  return false;
}

export function computeFit(
  features: CellFeatures,
  weights: FeatureWeights,
  hardLimits: HardLimit[] = []
): FitResult {
  const subScores: Partial<Record<NumericFeatureKey, number | null>> = {};
  const usedFeatures: NumericFeatureKey[] = [];
  let weightedSum = 0;
  let weightTotal = 0;

  for (const key of ALL_NUMERIC_FEATURES) {
    const w = weights[key] ?? 0;
    const rawVal = features[key];
    const sub = scoreFeature(key, rawVal);
    subScores[key] = sub;

    if (w > 0 && sub !== null) {
      usedFeatures.push(key);
      weightedSum += w * diminishingReturn(sub);
      weightTotal += w;
    }
  }

  const excludedBy: string[] = [];
  const penaltiesApplied: { label: string; amount: number }[] = [];

  for (const limit of hardLimits) {
    if (evaluateHardLimit(limit, features)) {
      if (limit.mode === "exclude") {
        excludedBy.push(limit.label);
      } else {
        penaltiesApplied.push({
          label: limit.label,
          amount: Math.max(0, limit.penalty ?? 15),
        });
      }
    }
  }

  if (weightTotal <= 0) {
    return {
      score: null,
      rawWeightedScore: null,
      subScores,
      usedFeatures,
      excludedBy,
      penaltiesApplied,
    };
  }

  const rawWeightedScore = Math.round((weightedSum / weightTotal) * 100) / 100;

  if (excludedBy.length > 0) {
    return {
      score: null,
      rawWeightedScore,
      subScores,
      usedFeatures,
      excludedBy,
      penaltiesApplied,
    };
  }

  const totalPenalty = penaltiesApplied.reduce((acc, p) => acc + p.amount, 0);
  const finalScore = Math.max(
    0,
    Math.min(100, Math.round((rawWeightedScore - totalPenalty) * 100) / 100)
  );

  return {
    score: finalScore,
    rawWeightedScore,
    subScores,
    usedFeatures,
    excludedBy,
    penaltiesApplied,
  };
}
