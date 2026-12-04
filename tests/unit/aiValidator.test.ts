import { describe, expect, it } from "vitest";
import { HOME_PRESETS } from "@/engine/homePresets";
import { computeFit } from "@/engine/fit";
import {
  validateAiFeaturePayload,
  validateNoNewDigits,
} from "@/lib/ai/validator";
import type { CellFeatures } from "@/contracts";

describe("Phase 4: AI validator and Home presets", () => {
  it("rejects AI explanation containing digits not present in engine input", () => {
    const input = { score: 74, clinics_800m: 3, rail_dist_m: 540 };
    const good = validateNoNewDigits(
      "Fit is 74 with 3 clinics within 800m? Wait: rail is 540m.",
      input
    );
    // 800 is NOT in input!
    expect(good.valid).toBe(false);
    expect(good.unexpectedNumbers).toContain("800");

    const clean = validateNoNewDigits(
      "Fit score 74 with 3 clinics nearby and rail 540 m away.",
      input
    );
    expect(clean.valid).toBe(true);
  });

  it("validates life_weights schema and caps followUps at 2", () => {
    const valid = validateAiFeaturePayload("life_weights", {
      weights: { clinics_800m: 0.9, schools_800m: 0.8 },
      hardLimits: [],
      followUps: ["How far from transit?"],
    });
    expect(valid.valid).toBe(true);

    const tooManyFollowUps = validateAiFeaturePayload("life_weights", {
      weights: { clinics_800m: 0.9 },
      hardLimits: [],
      followUps: ["Q1", "Q2", "Q3"],
    });
    expect(tooManyFollowUps.valid).toBe(false);

    const badFeature = validateAiFeaturePayload("life_weights", {
      weights: { invented_metric: 0.5 },
      hardLimits: [],
      followUps: [],
    });
    expect(badFeature.valid).toBe(false);
  });

  it("produces distinct Fit scores across the three Home presets", () => {
    const sampleCell: CellFeatures = {
      population: null,
      pop65: null,
      clinics_800m: 1,
      schools_800m: 4,
      parks_800m: 3,
      shops_800m: {},
      rail_dist_m: 450,
      bus_dist_m: 200,
      air_temp_c: 31,
      pm25: 18,
      flood_proxy: null,
      rent: null,
      greenery: null,
      surface_heat: null,
      footfall: null,
      known_surface_pct: 20,
    };

    const scores = HOME_PRESETS.map((p) =>
      computeFit(sampleCell, p.weights, p.hardLimits).score
    );
    expect(new Set(scores).size).toBe(3);
  });
});
