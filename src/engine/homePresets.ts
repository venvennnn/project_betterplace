import type { FeatureWeights, HardLimit } from "@/contracts";

export interface HomePreset {
  id: "family" | "wheelchair" | "retired";
  label: string;
  sentence: string;
  weights: FeatureWeights;
  hardLimits: HardLimit[];
}

export const HOME_PRESETS: HomePreset[] = [
  {
    id: "family",
    label: "A family",
    sentence:
      "Two school-age kids, daily parks nearby, quick rail commute, and clean air.",
    weights: {
      schools_800m: 1.0,
      parks_800m: 0.9,
      rail_dist_m: 0.8,
      clinics_800m: 0.6,
      pm25: 0.6,
      flood_proxy: 0.5,
      rent: 0.7,
    },
    hardLimits: [
      {
        feature: "schools_800m",
        op: "min",
        value: 1,
        mode: "penalty",
        penalty: 15,
        label: "At least 1 school within 800 m",
      },
    ],
  },
  {
    id: "wheelchair",
    label: "A wheelchair user",
    sentence:
      "Mapped street surfaces, close clinics, step-free transit within walking reach, and low flood risk.",
    weights: {
      known_surface_pct: 1.0,
      clinics_800m: 0.95,
      bus_dist_m: 0.9,
      rail_dist_m: 0.85,
      air_temp_c: 0.5,
      flood_proxy: 0.8,
    },
    hardLimits: [
      {
        feature: "known_surface_pct",
        op: "min",
        value: 40,
        mode: "penalty",
        penalty: 20,
        label: "At least 40% mapped street surfaces",
      },
    ],
  },
  {
    id: "retired",
    label: "A retired couple",
    sentence:
      "Quiet parks, nearby clinics and buses, cooler air, and low air pollution.",
    weights: {
      clinics_800m: 1.0,
      parks_800m: 0.9,
      bus_dist_m: 0.85,
      pm25: 0.8,
      air_temp_c: 0.75,
      greenery: 0.7,
    },
    hardLimits: [
      {
        feature: "clinics_800m",
        op: "min",
        value: 1,
        mode: "penalty",
        penalty: 20,
        label: "Clinic within 800 m",
      },
    ],
  },
];
