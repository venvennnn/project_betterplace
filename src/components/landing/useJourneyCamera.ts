import { useEffect, useRef, useState, type RefObject } from "react";
import type { GeoJSONSource, Map as MapLibreMap } from "maplibre-gl";
import { JOURNEY_PROGRESS_ID } from "@/components/cityMapLayers";
import { haversineMeters } from "@/engine/routing/dijkstra";
import { CHAPTERS } from "./chapters";

type Coordinate = [number, number];
type Walker = { coordinates: Coordinate[]; speed: number; pauses: Coordinate[] };

export function useJourneyCamera(
  map: MapLibreMap | null,
  stage: RefObject<HTMLDivElement | null>,
  interactive: boolean,
  walker: Walker | null,
  homeCentre?: Coordinate,
  routeBounds?: [Coordinate, Coordinate],
  shopCentre?: Coordinate,
) {
  const [active, setActive] = useState(0);
  const walkerRef = useRef(walker);
  walkerRef.current = walker;
  const focusRef = useRef({ homeCentre, routeBounds, shopCentre });
  focusRef.current = { homeCentre, routeBounds, shopCentre };
  useEffect(() => {
    const chapters = CHAPTERS.map(chapter => document.getElementById(`chapter-${chapter.id}`));
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    let visible = true;
    let frame = 0;
    let last = 0;
    let activeChapter = -1;
    let previousCentre: readonly [number, number] | undefined;
    let restartAt = 0;
    type Target = { centre: readonly [number, number]; zoom: number };
    const framedTargets = new Map<number, { key: string; target: Target }>();
    function cameraTarget(index: number): Target {
      const chapter = CHAPTERS[index]!;
      const selection = focusRef.current;
      const centre = index === 1 ? selection.homeCentre : index === 2 ? selection.shopCentre : undefined;
      const zoom = index === 2 && selection.shopCentre ? 14.1 : chapter.zoom;
      const fallback = { centre: centre ?? chapter.centre, zoom };
      if (!map || (index !== 2 && index !== 3)) return fallback;

      const card = chapters[index]?.querySelector(".journey-card")?.getBoundingClientRect();
      const viewport = map.getContainer().getBoundingClientRect();
      const mobile = viewport.width <= 680;
      const margin = mobile ? 24 : 50;
      const cardOnLeft = !card || card.left + card.width / 2 <= viewport.left + viewport.width / 2;
      const cardBelow = !card || card.top + card.height / 2 >= viewport.top + viewport.height / 2;
      const horizontalInset = card ? Math.min(viewport.width * 0.7,
        (cardOnLeft ? card.right - viewport.left : viewport.right - card.left) + margin) : margin;
      const verticalInset = card ? Math.min(viewport.height * 0.7, card.height + 76) : margin;
      const padding = {
        left: !mobile && cardOnLeft ? horizontalInset : margin,
        right: !mobile && !cardOnLeft ? horizontalInset : margin,
        bottom: mobile && cardBelow ? verticalInset : 58,
        top: mobile && !cardBelow ? verticalInset : margin,
      };
      const [lng, lat] = fallback.centre;
      const bounds: [Coordinate, Coordinate] | undefined = index === 3 ? selection.routeBounds
        : [[lng - 0.001, lat - 0.001], [lng + 0.001, lat + 0.001]];
      if (!bounds) return fallback;
      const key = JSON.stringify([bounds, zoom, viewport.width, viewport.height, padding]);
      const cached = framedTargets.get(index);
      if (cached?.key === key) return cached.target;
      const camera = map.cameraForBounds(bounds, { padding, maxZoom: index === 3 ? 17.7 : zoom, bearing: 0 });
      const framedCentre = camera?.center;
      const target = {
        centre: framedCentre && "toArray" in framedCentre ? framedCentre.toArray() : fallback.centre,
        zoom: camera?.zoom ?? zoom,
      };
      framedTargets.set(index, { key, target });
      return target;
    }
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
          const { centre, zoom } = cameraTarget(best);
          if (changed || previousCentre !== centre) {
            previousCentre = centre;
            const target = CHAPTERS[best]!;
            map.jumpTo({ center: [...centre], zoom, pitch: target.pitch, bearing: target.bearing });
          }
        } else {
          const right = centres.findIndex(centre => centre >= focus);
          const before = right < 0 ? CHAPTERS.length - 1 : Math.max(0, right - 1);
          const after = right < 0 ? before : right;
          const start = CHAPTERS[before]!;
          const end = CHAPTERS[after]!;
          const routeFramed = best === 3 && !!focusRef.current.routeBounds;
          const startCamera = cameraTarget(routeFramed ? best : before);
          const endCamera = cameraTarget(routeFramed ? best : after);
          const startCentre = startCamera.centre;
          const endCentre = endCamera.centre;
          const progress = before === after ? 0 : (focus - centres[before]!) / (centres[after]! - centres[before]!);
          const dwell = Math.max(0, Math.min(1, (progress - 0.2) / 0.6));
          const blend = dwell * dwell * (3 - 2 * dwell);
          const damping = 1 - Math.exp(-dt * 9);
          const damp = (current: number, from: number, to: number) => current + (from + (to - from) * blend - current) * damping;
          const { lng, lat } = map.getCenter();
          map.jumpTo({
            center: [damp(lng, startCentre[0], endCentre[0]), damp(lat, startCentre[1], endCentre[1])],
            zoom: damp(map.getZoom(), startCamera.zoom, endCamera.zoom),
            pitch: damp(map.getPitch(), routeFramed ? 0 : start.pitch, routeFramed ? 0 : end.pitch),
            bearing: damp(map.getBearing(), routeFramed ? 0 : start.bearing, routeFramed ? 0 : end.bearing),
          });
        }
      }

      const currentWalker = best === 3 && !reduced.matches ? walkerRef.current : null;
      const progressSource = map?.getSource<GeoJSONSource>(JOURNEY_PROGRESS_ID);
      if (currentWalker !== previousWalker) {
        previousWalker = currentWalker;
        segment = 1;
        travelled = 0;
        pausedUntil = now + 450;
        restartAt = 0;
        drawn = 0;
        progressSource?.setData({ type: "FeatureCollection", features: [] });
      }
      if (currentWalker && progressSource && now - drawn > 35 && now >= pausedUntil) {
        const { coordinates, speed, pauses } = currentWalker;
        if (restartAt && now >= restartAt) {
          segment = 1;
          travelled = 0;
          restartAt = 0;
          drawn = 0;
        }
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
          if (t === 1) {
            segment = coordinates.length;
            restartAt = now + 1600;
          }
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
