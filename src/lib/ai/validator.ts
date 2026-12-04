import type {
  AiFeatureName,
  BarrierSeverity,
  BarrierType,
  HardLimit,
  MobilityProfile,
  NumericFeatureKey,
} from "@/contracts";
import { ALL_NUMERIC_FEATURES } from "@/engine/fit";

const NUMERIC_FEATURE_SET = new Set<string>(ALL_NUMERIC_FEATURES);

export const BARRIER_TYPES: BarrierType[] = [
  "broken_pavement",
  "missing_ramp",
  "steep_slope",
  "obstruction",
  "no_crossing",
  "inaccessible_entrance",
  "no_seating",
  "no_footpath",
  "flooding_drain",
  "other",
];

export const BARRIER_SEVERITIES: BarrierSeverity[] = [
  "low",
  "medium",
  "high",
  "blocking",
];

export const BARRIER_AFFECT_OPTIONS = ["wheelchair", "pram", "older_adult", "vision", "walking"];

/**
 * Extracts all numeric tokens (including integers and decimals) from string/number values,
 * ignoring object keys such as `clinics_800m`, `pop65`, or `pm25`.
 */
export function extractNumericTokens(input: unknown): Set<string> {
  const tokens = new Set<string>();

  function addNumber(num: number) {
    if (!Number.isFinite(num)) return;
    tokens.add(String(num));
    tokens.add(num.toFixed(1));
    tokens.add(String(Math.round(num)));
  }

  function visit(val: unknown) {
    if (typeof val === "number") {
      addNumber(val);
    } else if (typeof val === "string") {
      const matches = val.match(/\d+(?:\.\d+)?/g) ?? [];
      for (const m of matches) {
        tokens.add(m);
        addNumber(Number(m));
      }
    } else if (Array.isArray(val)) {
      for (const item of val) visit(item);
    } else if (val && typeof val === "object") {
      for (const v of Object.values(val as Record<string, unknown>)) {
        visit(v);
      }
    }
  }

  visit(input);
  return tokens;
}

/**
 * Rejects any AI explanation text that introduces numeric digits not present in the engine input.
 */
export function validateNoNewDigits(
  explanationText: string,
  allowedInput: unknown
): { valid: boolean; unexpectedNumbers: string[] } {
  const allowed = extractNumericTokens(allowedInput);
  const outputMatches = explanationText.match(/\d+(?:\.\d+)?/g) ?? [];
  const unexpectedNumbers: string[] = [];

  for (const tok of outputMatches) {
    const normalized = Number.isFinite(Number(tok)) ? String(Number(tok)) : tok;
    if (!allowed.has(tok) && !allowed.has(normalized)) {
      unexpectedNumbers.push(tok);
    }
  }

  return {
    valid: unexpectedNumbers.length === 0,
    unexpectedNumbers,
  };
}

export interface LifeWeightsAiOutput {
  weights: Partial<Record<NumericFeatureKey, number>>;
  hardLimits: HardLimit[];
  followUps: string[];
  unscored?: string[];
}

function isShortText(value: unknown, maxLength: number): value is string {
  return typeof value === "string" && !!value.trim() && value.length <= maxLength;
}

function isHardLimit(value: unknown): value is HardLimit {
  if (!value || typeof value !== "object") return false;
  const limit = value as Partial<HardLimit>;
  return typeof limit.feature === "string" && NUMERIC_FEATURE_SET.has(limit.feature)
    && (limit.op === "require_non_null" || (
      (limit.op === "min" || limit.op === "max") && Number.isFinite(limit.value)
    ))
    && (limit.mode === "exclude" || limit.mode === "penalty")
    && (limit.penalty === undefined || (typeof limit.penalty === "number"
      && Number.isFinite(limit.penalty) && limit.penalty >= 0 && limit.penalty <= 100))
    && isShortText(limit.label, 160);
}

export interface TradeoffExplainAiOutput {
  summary: string;
}

export interface ShopTagsAiOutput {
  tags: string[];
  label: string;
}

export interface BarrierParseAiOutput {
  barrierType: BarrierType;
  severity: BarrierSeverity;
  description: string;
  affects: string[];
  uncertainFields: string[];
  confidence: number;
}

export interface MobilityProfileAiOutput {
  profile: MobilityProfile;
}

export interface CareWorkOrderAiOutput {
  subject: string;
  body: string;
}

export interface RouteDirectionsAiOutput {
  steps: string[];
}

export interface CareAskAiOutput {
  tool:
    | "coverage"
    | "topBlockingBarriers"
    | "simulateFixes"
    | "optimiseBudget"
    | "placeFacilities";
  args: Record<string, unknown>;
  answer: string;
}

export function validateAiFeaturePayload(
  feature: AiFeatureName,
  raw: unknown,
  groundingInput?: unknown
): { valid: boolean; reason?: string } {
  if (!raw || typeof raw !== "object") {
    return { valid: false, reason: "Payload must be a JSON object" };
  }
  const obj = raw as Record<string, unknown>;

  switch (feature) {
    case "life_weights": {
      if (!obj.weights || typeof obj.weights !== "object" || Array.isArray(obj.weights)) {
        return { valid: false, reason: "Missing weights object" };
      }
      for (const [k, v] of Object.entries(obj.weights as Record<string, unknown>)) {
        if (!NUMERIC_FEATURE_SET.has(k)) {
          return { valid: false, reason: `Unknown feature weight '${k}'` };
        }
        if (typeof v !== "number" || !Number.isFinite(v) || v < 0 || v > 1) {
          return { valid: false, reason: `Weight for '${k}' must be in 0..1` };
        }
      }
      if (!Array.isArray(obj.hardLimits) || !Array.isArray(obj.followUps)) {
        return { valid: false, reason: "hardLimits and followUps must be arrays" };
      }
      if (obj.followUps.length > 2) {
        return { valid: false, reason: "At most 2 follow-ups are allowed" };
      }
      if (!obj.followUps.every(question => isShortText(question, 300))) {
        return { valid: false, reason: "Follow-ups must be short questions" };
      }
      if (obj.hardLimits.length > 15 || !obj.hardLimits.every(isHardLimit)) {
        return { valid: false, reason: "Invalid hard limit" };
      }
      if (obj.unscored !== undefined && (!Array.isArray(obj.unscored)
        || obj.unscored.length > 12 || !obj.unscored.every(item => isShortText(item, 160)))) {
        return { valid: false, reason: "Invalid unscored needs" };
      }
      return { valid: true };
    }

    case "tradeoff_explain": {
      if (typeof obj.summary !== "string" || obj.summary.trim().length === 0) {
        return { valid: false, reason: "Missing trade-off summary" };
      }
      if (groundingInput !== undefined) {
        const digitCheck = validateNoNewDigits(obj.summary, groundingInput);
        if (!digitCheck.valid) {
          return {
            valid: false,
            reason: `Output contained ungrounded numbers: ${digitCheck.unexpectedNumbers.join(", ")}`,
          };
        }
      }
      return { valid: true };
    }

    case "shop_tags": {
      if (
        !Array.isArray(obj.tags) ||
        obj.tags.length === 0 ||
        !obj.tags.every((t) => typeof t === "string" && t.trim().length > 0)
      ) {
        return { valid: false, reason: "tags must be a non-empty string array" };
      }
      if (typeof obj.label !== "string" || !obj.label.trim()) {
        return { valid: false, reason: "label must be a non-empty string" };
      }
      return { valid: true };
    }

    case "barrier_parse": {
      if (
        typeof obj.barrierType !== "string" ||
        !BARRIER_TYPES.includes(obj.barrierType as BarrierType)
      ) {
        return { valid: false, reason: "Invalid barrierType" };
      }
      if (
        typeof obj.severity !== "string" ||
        !BARRIER_SEVERITIES.includes(obj.severity as BarrierSeverity)
      ) {
        return { valid: false, reason: "Invalid severity" };
      }
      if (typeof obj.description !== "string" || !obj.description.trim()) {
        return { valid: false, reason: "Missing description" };
      }
      if (!Array.isArray(obj.affects) || !obj.affects.every(item => BARRIER_AFFECT_OPTIONS.includes(item))
        || !Array.isArray(obj.uncertainFields) || !obj.uncertainFields.every(item => isShortText(item, 100))) {
        return { valid: false, reason: "Invalid affects or uncertainFields" };
      }
      if (
        typeof obj.confidence !== "number" ||
        !Number.isFinite(obj.confidence) ||
        obj.confidence < 0 ||
        obj.confidence > 1
      ) {
        return { valid: false, reason: "confidence must be between 0 and 1" };
      }
      return { valid: true };
    }

    case "mobility_profile": {
      const p = obj.profile as Record<string, unknown> | undefined;
      if (!p || typeof p !== "object") {
        return { valid: false, reason: "Missing profile object" };
      }
      if (typeof p.avoidSteps !== "boolean") {
        return { valid: false, reason: "avoidSteps must be boolean" };
      }
      if (
        p.maxGrade !== null &&
        (typeof p.maxGrade !== "number" || !Number.isFinite(p.maxGrade))
      ) {
        return { valid: false, reason: "maxGrade must be number or null" };
      }
      if (
        typeof p.surfaceSensitivity !== "number" ||
        p.surfaceSensitivity < 0 ||
        p.surfaceSensitivity > 1 ||
        typeof p.barrierSensitivity !== "number" ||
        p.barrierSensitivity < 0 ||
        p.barrierSensitivity > 1 ||
        typeof p.speedMps !== "number" ||
        p.speedMps <= 0
      ) {
        return { valid: false, reason: "Invalid mobility profile numeric bounds" };
      }
      return { valid: true };
    }

    case "care_ask": {
      const allowedTools = new Set([
        "coverage",
        "topBlockingBarriers",
        "simulateFixes",
        "optimiseBudget",
        "placeFacilities",
      ]);
      if (typeof obj.tool !== "string" || !allowedTools.has(obj.tool)) {
        return { valid: false, reason: "Invalid care tool selection" };
      }
      if (typeof obj.answer !== "string") {
        return { valid: false, reason: "Missing answer string" };
      }
      if (groundingInput !== undefined && obj.answer.trim().length > 0) {
        const digitCheck = validateNoNewDigits(obj.answer, groundingInput);
        if (!digitCheck.valid) {
          return {
            valid: false,
            reason: `Answer introduced ungrounded numbers: ${digitCheck.unexpectedNumbers.join(", ")}`,
          };
        }
      }
      return { valid: true };
    }

    case "care_work_order": {
      if (typeof obj.subject !== "string" || typeof obj.body !== "string") {
        return { valid: false, reason: "Missing subject or body" };
      }
      if (groundingInput !== undefined) {
        const digitCheck = validateNoNewDigits(
          `${obj.subject} ${obj.body}`,
          groundingInput
        );
        if (!digitCheck.valid) {
          return {
            valid: false,
            reason: `Letter introduced ungrounded numbers: ${digitCheck.unexpectedNumbers.join(", ")}`,
          };
        }
      }
      return { valid: true };
    }

    case "route_directions": {
      if (
        !Array.isArray(obj.steps) ||
        !obj.steps.every((s) => typeof s === "string")
      ) {
        return { valid: false, reason: "steps must be an array of strings" };
      }
      if (groundingInput !== undefined) {
        const digitCheck = validateNoNewDigits(
          obj.steps.join(" "),
          groundingInput
        );
        if (!digitCheck.valid) {
          return {
            valid: false,
            reason: `Directions introduced ungrounded numbers: ${digitCheck.unexpectedNumbers.join(", ")}`,
          };
        }
      }
      return { valid: true };
    }
  }
}
