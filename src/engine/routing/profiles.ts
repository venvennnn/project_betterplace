import type { MobilityPresetId, MobilityProfile } from "@/contracts";

export const MOBILITY_PRESETS: Record<MobilityPresetId, MobilityProfile> = {
  walking: {
    id: "walking",
    label: "Walking",
    avoidSteps: false,
    maxGrade: null,
    surfaceSensitivity: 0.1,
    barrierSensitivity: 0.25,
    speedMps: 1.35,
  },
  wheelchair: {
    id: "wheelchair",
    label: "Wheelchair",
    avoidSteps: true,
    maxGrade: 8,
    surfaceSensitivity: 1.0,
    barrierSensitivity: 1.0,
    speedMps: 1.1,
  },
  pram: {
    id: "pram",
    label: "Pram / stroller",
    avoidSteps: true,
    maxGrade: 10,
    surfaceSensitivity: 0.75,
    barrierSensitivity: 0.85,
    speedMps: 1.15,
  },
  older_adult: {
    id: "older_adult",
    label: "Older adult",
    avoidSteps: true,
    maxGrade: 7,
    surfaceSensitivity: 0.7,
    barrierSensitivity: 0.9,
    speedMps: 0.9,
  },
};

export const SHORTEST_WALK_PROFILE: MobilityProfile = {
  id: "walking",
  label: "Shortest physical path",
  avoidSteps: false,
  maxGrade: null,
  surfaceSensitivity: 0,
  barrierSensitivity: 0,
  speedMps: 1.35,
};
