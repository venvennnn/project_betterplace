import type { RegionConfig } from "./contracts";

export const REGIONS: RegionConfig[] = [
  {
    id: "klang-valley",
    name: "Klang Valley",
    bbox: [101.45, 2.85, 101.85, 3.30],
    centre: [101.69, 3.14],
    zoom: 12,
    h3Res: 8,
  },
];

export const DEFAULT_REGION: RegionConfig = REGIONS[0]!;

export function getRegion(regionId?: string | null): RegionConfig {
  if (!regionId) return DEFAULT_REGION;
  return REGIONS.find((r) => r.id === regionId) ?? DEFAULT_REGION;
}
