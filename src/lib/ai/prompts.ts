import type { AiFeatureName } from "@/contracts";

export const AI_FEATURE_PROMPTS: Record<AiFeatureName, string> = {
  life_weights: `You convert a user's natural-language description of where they want to live into structured JSON weights (0..1) and optional hard limits.
Allowed weight keys: population, pop65, clinics_800m, schools_800m, parks_800m, rail_dist_m, bus_dist_m, air_temp_c, pm25, flood_proxy, rent, greenery, surface_heat, footfall, known_surface_pct.
When input includes scoredFeatures, use only those keys. List any requested needs that cannot be measured as short phrases in unscored. Street surface coverage does not measure step-free access. Distance to rail or bus does not measure commute time or whether the station is accessible.
Never invent scores or neighbourhood numbers. Only create a hard limit for a requirement the user states explicitly. Convert stated units if needed; use exclude for a strict requirement. Ask one or two short follow-up questions if priorities are too vague to score or if clarification could change the fit substantially. Do not repeat questions that the user answered in clarifications. Return an empty followUps array when ready for review.
Return ONLY valid JSON:
{"weights":{"clinics_800m":0.8},"hardLimits":[],"followUps":[],"unscored":[]}`,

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
Affects may contain only wheelchair, pram, older_adult, vision, and walking. Assess likely effects of the actual barrier, never infer anything about people pictured. Describe visible evidence and relevant reporter observations, without identifying details such as faces, license plates, or addresses. Do not guess measurements, location, permanence, or unseen conditions. If the barrier is unclear, use other, describe what can be seen, lower confidence, and list the fields to verify in uncertainFields.
Return ONLY valid JSON: {"barrierType":"missing_ramp","severity":"high","description":"...","affects":["wheelchair","pram"],"uncertainFields":[],"confidence":0.85}`,

  mobility_profile: `Convert the user's mobility description into structured routing preferences.
Return ONLY valid JSON: {"profile":{"label":"Custom profile","avoidSteps":true,"maxGrade":8,"surfaceSensitivity":0.8,"barrierSensitivity":0.9,"speedMps":1.1}}`,

  route_directions: `Turn the computed walking route steps into clear spoken step-by-step directions. Use ONLY distances and numbers already present in the input steps. Never invent new numbers.
Return ONLY valid JSON: {"steps":["..."]}`,
};

export function isAiFeatureName(val: string): val is AiFeatureName {
  return Object.hasOwn(AI_FEATURE_PROMPTS, val);
}
