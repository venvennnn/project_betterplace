import { useEffect, useRef, useState, type RefObject } from "react";
import type { Map as MapLibreMap } from "maplibre-gl";
import { CHAPTERS } from "./chapters";

type Coordinate = [number, number];

export function useJourneyCamera(
  map: MapLibreMap | null,
  stage: RefObject<HTMLDivElement | null>,
  interactive: boolean,
  homeCentre?: Coordinate,
  routeBounds?: [Coordinate, Coordinate],
  shopCentre?: Coordinate,
  fitCentre?: Coordinate,
) {
  const [active, setActive] = useState(0);
  const focusRef = useRef({ homeCentre, routeBounds, shopCentre, fitCentre });
  focusRef.current = { homeCentre, routeBounds, shopCentre, fitCentre };
  useEffect(() => {
    const chapters = CHAPTERS.map(chapter => document.getElementById(`chapter-${chapter.id}`));
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    let visible = true;
    let frame = 0;
    let last = 0;
    let activeChapter = -1;
    const extrusionLayers = map?.getStyle().layers.filter(layer => layer.type === "fill-extrusion")
      .map(layer => ({ id: layer.id, visibility: layer.layout?.visibility })) ?? [];
    function displayBuildings(flat: boolean) {
      for (const { id, visibility } of extrusionLayers) {
        if (map?.getLayer(id)) map.setLayoutProperty(id, "visibility", flat ? "none" : visibility ?? "visible");
      }
    }
    let previousCentre: readonly [number, number] | undefined;
    type Target = { centre: readonly [number, number]; zoom: number };
    const framedTargets = new Map<number, { key: string; target: Target }>();
    function cameraTarget(index: number): Target {
      const chapter = CHAPTERS[index]!;
      const selection = focusRef.current;
      const fitFocused = index === 0 && !!selection.fitCentre;
      const centre = index === 0 ? selection.fitCentre : index === 1 ? selection.homeCentre : index === 2 ? selection.shopCentre : undefined;
      const zoom = fitFocused || (index === 2 && selection.shopCentre) ? 14.1 : chapter.zoom;
      const fallback = { centre: centre ?? chapter.centre, zoom };
      if (!map || (!fitFocused && index !== 2 && index !== 3)) return fallback;

      const card = chapters[index]?.querySelector(fitFocused ? ".fit-hero-content" : ".journey-card")?.getBoundingClientRect();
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
        bottom: mobile && fitFocused ? viewport.height * 0.72 : mobile && cardBelow ? verticalInset : 58,
        top: mobile && !cardBelow && !fitFocused ? verticalInset : margin,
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
    function tick(now: number) {
      frame = 0;
      if (!visible || document.hidden) return;
      const dt = last ? Math.min(0.05, (now - last) / 1000) : 0;
      last = now;
      const focus = window.innerHeight * 0.5;
      const centres = chapters.map((section, index) => {
        const rect = section?.getBoundingClientRect();
        if (!rect) return Infinity;
        // Hold the city camera until the end of the intro.
        return index === 0 ? rect.bottom - Math.min(rect.height / 2, window.innerHeight / 3) : rect.top + rect.height / 2;
      });
      const best = centres.reduce((closest, centre, index) =>
        Math.abs(centre - focus) < Math.abs(centres[closest]! - focus) ? index : closest, 0);
      const changed = activeChapter !== best;
      if (changed) {
        activeChapter = best;
        setActive(best);
        displayBuildings(best === 3);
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
