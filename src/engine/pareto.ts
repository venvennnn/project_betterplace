import type {
  FeatureWeights,
  FitResult,
  H3Cell,
  HardLimit,
  NumericFeatureKey,
} from "@/contracts";
import { ALL_NUMERIC_FEATURES, computeFit } from "./fit";

export interface ParetoCandidate {
  cell: H3Cell;
  fit: FitResult;
  improvedFeatures: NumericFeatureKey[];
}

export function findSomewhereBetter(
  targetCell: H3Cell,
  candidates: H3Cell[],
  weights: FeatureWeights,
  hardLimits: HardLimit[] = []
): ParetoCandidate[] {
  const targetFit = computeFit(targetCell.features, weights, hardLimits);
  const activeKeys = ALL_NUMERIC_FEATURES.filter((k) => (weights[k] ?? 0) > 0);

  // Dimensions where target has a real (non-null) sub-score
  const comparableKeys = activeKeys.filter(
    (k) =>
      targetFit.subScores[k] !== null &&
      targetFit.subScores[k] !== undefined
  );

  if (comparableKeys.length === 0) {
    return [];
  }

  const better: ParetoCandidate[] = [];

  for (const candidate of candidates) {
    if (candidate.h3 === targetCell.h3) continue;
    const candFit = computeFit(candidate.features, weights, hardLimits);
    if (candFit.excludedBy.length > 0) continue;

    let allAtLeastAsGood = true;
    const improvedFeatures: NumericFeatureKey[] = [];

    for (const k of comparableKeys) {
      const tVal = targetFit.subScores[k]!;
      const cVal = candFit.subScores[k];
      if (cVal === null || cVal === undefined) {
        allAtLeastAsGood = false;
        break;
      }
      if (cVal < tVal - 1e-6) {
        allAtLeastAsGood = false;
        break;
      }
      if (cVal > tVal + 1e-6) {
        improvedFeatures.push(k);
      }
    }

    if (allAtLeastAsGood && improvedFeatures.length > 0) {
      better.push({ cell: candidate, fit: candFit, improvedFeatures });
    }
  }

  return better.sort((a, b) => (b.fit.score ?? -1) - (a.fit.score ?? -1));
}
