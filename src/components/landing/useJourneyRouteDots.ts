import { useEffect } from "react";
import type { GeoJSONSource, Map as MapLibreMap } from "maplibre-gl";
import type { MobilityProfile } from "@/contracts";
import { haversineMeters, type RouteResult } from "@/engine/routing/dijkstra";

type DotRoute = { route: RouteResult; profile: MobilityProfile; color: string };
const SOURCE = "journey-route-dots";
const LAYER = "journey-route-dots";
const DOTS_PER_ROUTE = 2;
/** Real walking time is compressed so a 500 m trip loops in a few seconds. */
const TIME_SCALE = 15;

/** Animates dots travelling along each comparison route, at each route's on-screen offset. */
export function useJourneyRouteDots(map: MapLibreMap | null, active: boolean, routes: DotRoute[]) {
  useEffect(() => {
    if (!map || !active || !routes.length) return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;

    const paths = routes.map(({ route, profile, color }, index) => {
      const cumulative = [0];
      for (let i = 1; i < route.coordinates.length; i++) {
        const [a, b] = [route.coordinates[i - 1]!, route.coordinates[i]!];
        cumulative.push(cumulative[i - 1]! + haversineMeters(a[0], a[1], b[0], b[1]));
      }
      return {
        coordinates: route.coordinates, cumulative, color,
        total: cumulative.at(-1)!,
        periodMs: Math.max(3000, (route.totalDistanceM / profile.speedMps) * TIME_SCALE),
        offset: (index - (routes.length - 1) / 2) * 7, // matches the route line-offset
      };
    });

    const empty: GeoJSON.FeatureCollection = { type: "FeatureCollection", features: [] };
    if (!map.getSource(SOURCE)) map.addSource(SOURCE, { type: "geojson", data: empty });
    if (!map.getLayer(LAYER)) {
      map.addLayer({
        id: LAYER, type: "circle", source: SOURCE,
        paint: {
          "circle-radius": 6, "circle-color": ["get", "color"],
          "circle-stroke-color": "#ffffff", "circle-stroke-width": 2.5,
        },
      }, map.getLayer("journey-points") ? "journey-points" : undefined);
    }

    const position = (path: (typeof paths)[number], fraction: number): [number, number] => {
      const target = fraction * path.total;
      let i = 1;
      while (i < path.cumulative.length - 1 && path.cumulative[i]! < target) i++;
      const a = path.coordinates[i - 1]!, b = path.coordinates[i]!;
      const span = path.cumulative[i]! - path.cumulative[i - 1]!;
      const t = span ? (target - path.cumulative[i - 1]!) / span : 0;
      const lngLat: [number, number] = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      if (!path.offset) return lngLat;
      // Shift to the right of travel by the line's pixel offset, in screen space.
      const pa = map.project(a), pb = map.project(b), p = map.project(lngLat);
      const length = Math.hypot(pb.x - pa.x, pb.y - pa.y) || 1;
      const shifted = map.unproject([p.x - ((pb.y - pa.y) / length) * path.offset, p.y + ((pb.x - pa.x) / length) * path.offset]);
      return [shifted.lng, shifted.lat];
    };

    let frame = requestAnimationFrame(function tick(now) {
      const features: GeoJSON.Feature[] = paths.flatMap(path => path.total > 0 && path.coordinates.length > 1
        ? Array.from({ length: DOTS_PER_ROUTE }, (_, dot) => ({
          type: "Feature" as const, properties: { color: path.color },
          geometry: { type: "Point" as const, coordinates: position(path, ((now / path.periodMs) + dot / DOTS_PER_ROUTE) % 1) },
        })) : []);
      map.getSource<GeoJSONSource>(SOURCE)?.setData({ type: "FeatureCollection", features });
      frame = requestAnimationFrame(tick);
    });

    return () => {
      cancelAnimationFrame(frame);
      map.getSource<GeoJSONSource>(SOURCE)?.setData(empty);
    };
  }, [active, map, routes]);
}
