import type { AiFeatureName } from "@/contracts";

export const AI_FEATURE_PROMPTS: Record<AiFeatureName, string> = {
  life_weights: `You convert a user's natural-language description of where they want to live into structured JSON weights (0..1) and optional hard limits.
Allowed weight keys: population, pop65, clinics_800m, schools_800m, parks_800m, rail_dist_m, bus_dist_m, air_temp_c, pm25, flood_proxy, rent, greenery, surface_heat, footfall, known_surface_pct.
Never invent scores or neighbourhood numbers. Ask at most 2 concise follow-up questions in followUps.
Return ONLY valid JSON:
{"weights":{"clinics_800m":0.8},"hardLimits":[{"feature":"rail_dist_m","op":"max","value":1000,"mode":"penalty","penalty":15,"label":"Within 1km of rail"}],"followUps":["..."]}`,

  tradeoff_explain: `Write a single plain-language trade-off sentence explaining the neighbourhood fit result using ONLY numbers already present in the input JSON. Do not invent or compute any new digits, percentages, or counts. Mention missing features as unavailable if relevant.
Return ONLY valid JSON: {"summary":"..."}`,

  shop_tags: `Map the user's shop description to OpenStreetMap shop or amenity tag keys (lowercase snake_case, e.g. "cafe", "bakery", "pharmacy", "convenience", "supermarket", "hairdresser", "laundry").
Return ONLY valid JSON: {"tags":["cafe"],"label":"Cafe"}`,

  care_ask: `You help answer questions about older-resident care access by choosing one engine tool: "coverage", "topBlockingBarriers", "simulateFixes", "optimiseBudget", or "placeFacilities", and explaining the already-computed tool result provided in input. Describe any null field as unknown. Never invent numbers not in the input.
Return ONLY valid JSON: {"tool":"coverage","args":{},"answer":"..."}`,

  care_work_order: `Draft a polite municipal street-repair work-order request letter for the selected barrier using ONLY the barrier details and computed node/resident impact in the input JSON. Never invent numbers not present in the input. If resident counts are null, describe resident impact as unknown.
Return ONLY valid JSON: {"subject":"...","body":"..."}`,

  barrier_parse: `Parse the user's barrier description (or image context) into a structured street barrier report.
barrierType must be one of: broken_pavement, missing_ramp, steep_slope, obstruction, no_crossing, inaccessible_entrance, no_seating, no_footpath, flooding_drain, other.
severity must be one of: low, medium, high, blocking.
Return ONLY valid JSON: {"barrierType":"missing_ramp","severity":"high","description":"...","affects":["wheelchair","pram"],"uncertainFields":[],"confidence":0.85}`,

  mobility_profile: `Convert the user's mobility description into structured routing preferences.
Return ONLY valid JSON: {"profile":{"label":"Custom profile","avoidSteps":true,"maxGrade":8,"surfaceSensitivity":0.8,"barrierSensitivity":0.9,"speedMps":1.1}}`,

  route_directions: `Turn the computed walking route steps into clear spoken step-by-step directions. Use ONLY distances and numbers already present in the input steps. Never invent new numbers.
Return ONLY valid JSON: {"steps":["..."]}`,
};

export function isAiFeatureName(val: string): val is AiFeatureName {
  return val in AI_FEATURE_PROMPTS;
}
