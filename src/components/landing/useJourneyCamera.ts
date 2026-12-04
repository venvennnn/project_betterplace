import { useEffect, useRef, useState, type RefObject } from "react";
import type { GeoJSONSource, Map } from "maplibre-gl";
import { JOURNEY_PROGRESS_ID } from "@/components/cityMapLayers";
import { haversineMeters } from "@/engine/routing/dijkstra";
import { CHAPTERS } from "./chapters";

type Coordinate = [number, number];
type Walker = { coordinates: Coordinate[]; speed: number; pauses: Coordinate[] };

export function useJourneyCamera(
  map: Map | null,
  stage: RefObject<HTMLDivElement | null>,
  interactive: boolean,
  walker: Walker | null,
  homeCentre?: Coordinate,
  routeCentre?: Coordinate,
  shopCentre?: Coordinate,
) {
  const [active, setActive] = useState(0);
  const walkerRef = useRef(walker);
  walkerRef.current = walker;
  const focusRef = useRef({ homeCentre, routeCentre, shopCentre });
  focusRef.current = { homeCentre, routeCentre, shopCentre };
  useEffect(() => {
    const chapters = CHAPTERS.map(chapter => document.getElementById(`chapter-${chapter.id}`));
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    let visible = true;
    let frame = 0;
    let last = 0;
    let activeChapter = -1;
    let previousCentre: readonly [number, number] | undefined;
    const cameraCentre = (index: number) => (
      index === 1 ? focusRef.current.homeCentre : index === 2 ? focusRef.current.shopCentre : index === 3 ? focusRef.current.routeCentre : undefined
    ) ?? CHAPTERS[index]!.centre;
    const cameraZoom = (index: number) => index === 2 && focusRef.current.shopCentre ? 14.1 : CHAPTERS[index]!.zoom;
    let segment = 1;
    let travelled = 0;
    let pausedUntil = 0;
    let drawn = 0;
    let previousWalker: Walker | null = null;
    map?.getSource<GeoJSONSource>(JOURNEY_PROGRESS_ID)?.setData({ type: "FeatureCollection", features: [] });

    function tick(now: number) {
      frame = 0;
      if (!visible || document.hidden) return;
      const dt = last ? Math.min(0.05, (now - last) / 1000) : 0;
      last = now;
      const focus = window.innerHeight * 0.5;
      const centres = chapters.map(section => {
        const rect = section?.getBoundingClientRect();
        return rect ? rect.top + rect.height / 2 : Infinity;
      });
      const best = centres.reduce((closest, centre, index) =>
        Math.abs(centre - focus) < Math.abs(centres[closest]! - focus) ? index : closest, 0);
      const changed = activeChapter !== best;
      if (changed) {
        activeChapter = best;
        setActive(best);
      }
      if (map && !interactive) {
        if (reduced.matches) {
          const centre = cameraCentre(best);
          if (changed || previousCentre !== centre) {
            previousCentre = centre;
            const target = CHAPTERS[best]!;
            map.jumpTo({ center: [...centre], zoom: cameraZoom(best), pitch: target.pitch, bearing: target.bearing });
          }
        } else {
          const right = centres.findIndex(centre => centre >= focus);
          const before = right < 0 ? CHAPTERS.length - 1 : Math.max(0, right - 1);
          const after = right < 0 ? before : right;
          const start = CHAPTERS[before]!;
          const end = CHAPTERS[after]!;
          const startCentre = cameraCentre(before);
          const endCentre = cameraCentre(after);
          const progress = before === after ? 0 : (focus - centres[before]!) / (centres[after]! - centres[before]!);
          const dwell = Math.max(0, Math.min(1, (progress - 0.2) / 0.6));
          const blend = dwell * dwell * (3 - 2 * dwell);
          const damping = 1 - Math.exp(-dt * 9);
          const damp = (current: number, from: number, to: number) => current + (from + (to - from) * blend - current) * damping;
          const { lng, lat } = map.getCenter();
          map.jumpTo({
            center: [damp(lng, startCentre[0], endCentre[0]), damp(lat, startCentre[1], endCentre[1])],
            zoom: damp(map.getZoom(), cameraZoom(before), cameraZoom(after)),
            pitch: damp(map.getPitch(), start.pitch, end.pitch),
            bearing: damp(map.getBearing(), start.bearing, end.bearing),
          });
        }
      }

      const currentWalker = best === 3 && !reduced.matches ? walkerRef.current : null;
      const progressSource = map?.getSource<GeoJSONSource>(JOURNEY_PROGRESS_ID);
      if (currentWalker !== previousWalker) {
        previousWalker = currentWalker;
        segment = 1;
        travelled = 0;
        pausedUntil = 0;
        drawn = 0;
        progressSource?.setData({ type: "FeatureCollection", features: [] });
      }
      if (currentWalker && progressSource && now - drawn > 35 && now >= pausedUntil) {
        const { coordinates, speed, pauses } = currentWalker;
        const elapsed = drawn ? Math.min(0.1, (now - drawn) / 1000) : dt;
        travelled += elapsed * speed * 24;
        let from = coordinates[segment - 1];
        let to = coordinates[segment];
        while (from && to && segment < coordinates.length - 1) {
          const length = haversineMeters(...from, ...to);
          if (travelled < length) break;
          travelled -= length;
          segment++;
          if (pauses.some(point => haversineMeters(...point, ...to!) < 3)) {
            travelled = 0;
            pausedUntil = now + 650;
            from = coordinates[segment - 1];
            to = coordinates[segment];
            break;
          }
          from = coordinates[segment - 1];
          to = coordinates[segment];
        }
        if (from && to) {
          const length = haversineMeters(...from, ...to);
          const t = length ? Math.min(1, travelled / length) : 1;
          const position: Coordinate = [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t];
          progressSource.setData({
            type: "FeatureCollection",
            features: [
              { type: "Feature", properties: {}, geometry: { type: "Point", coordinates: position } },
              { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: [...coordinates.slice(0, segment), position] } },
            ],
          });
          if (t === 1) segment = coordinates.length;
          drawn = now;
        }
      }
      frame = requestAnimationFrame(tick);
    }

    function sync() {
      if (frame) cancelAnimationFrame(frame);
      frame = visible && !document.hidden ? requestAnimationFrame(tick) : 0;
      last = 0;
      activeChapter = -1;
    }
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry?.isIntersecting ?? false;
      sync();
    });
    if (stage.current) observer.observe(stage.current);
    document.addEventListener("visibilitychange", sync);
    reduced.addEventListener("change", sync);
    sync();
    return () => {
      observer.disconnect();
      document.removeEventListener("visibilitychange", sync);
      reduced.removeEventListener("change", sync);
      cancelAnimationFrame(frame);
    };
  }, [interactive, map, stage]);

  return active;
}
