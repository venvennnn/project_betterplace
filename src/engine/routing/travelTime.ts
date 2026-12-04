import type { MobilityProfile } from "@/contracts";
import { haversineMeters, type RouteResult } from "./dijkstra";

export interface TravelTimeEstimate {
  seconds: number;
  minutes: number;
  distanceM: number;
  estimated: boolean;
  label: string;
  speedMps: number;
}

export const STRAIGHT_LINE_DETOUR_FACTOR = 1.35;

export function estimateTravelTime(
  from: [number, number],
  to: [number, number],
  profile: MobilityProfile,
  graphRoute?: RouteResult | null
): TravelTimeEstimate {
  const speed = Math.max(0.2, profile.speedMps);

  if (graphRoute && graphRoute.found) {
    const seconds = Math.round(graphRoute.totalDistanceM / speed);
    return {
      seconds,
      minutes: Math.max(1, Math.round(seconds / 60)),
      distanceM: graphRoute.totalDistanceM,
      estimated: false,
      label: "Walking graph",
      speedMps: speed,
    };
  }

  const straightM = haversineMeters(from[0], from[1], to[0], to[1]);
  const distanceM = Math.round(straightM * STRAIGHT_LINE_DETOUR_FACTOR * 10) / 10;
  const seconds = Math.round(distanceM / speed);

  return {
    seconds,
    minutes: Math.max(1, Math.round(seconds / 60)),
    distanceM,
    estimated: true,
    label: "Estimated",
    speedMps: speed,
  };
}
