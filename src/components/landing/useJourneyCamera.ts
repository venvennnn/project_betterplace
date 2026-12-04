import { useEffect, useState, type RefObject } from "react";
import type { Map as MapLibreMap } from "maplibre-gl";
import { BUILDING_3D_LAYER_ID } from "@/components/cityMapLayers";
import { DEFAULT_REGION } from "@/regions";
import { CHAPTERS, type StoryScreen } from "./chapters";
import type { Bounds, Coordinate } from "./journeyData";

export type StoryTarget = Bounds | Coordinate;

export function useActiveStory(root: RefObject<HTMLElement | null>) {
  const [active, setActive] = useState<StoryScreen | null>("city");

  useEffect(() => {
    const scenes = Array.from(root.current?.querySelectorAll<HTMLElement>("[data-story-screen]") ?? []);
    if (!scenes.length || !("IntersectionObserver" in window)) return;
    const visible = new Map<Element, number>();

    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) visible.set(entry.target, entry.intersectionRatio);
      const scene = scenes.find(element => (visible.get(element) ?? 0) >= .55)
        ?? scenes.find(element => {
          const { top, bottom, height } = element.getBoundingClientRect();
          return height >= window.innerHeight && top <= window.innerHeight * .5 && bottom >= window.innerHeight * .5;
        });
      if (scene) setActive(scene.dataset.storyScreen as StoryScreen);
      else if (scenes.every(element => visible.get(element) === 0)) setActive(null);
    }, { threshold: [0, .55] });

    for (const scene of scenes) observer.observe(scene);
    return () => observer.disconnect();
  }, [root]);

  return active;
}

function isBounds(target: StoryTarget): target is Bounds {
  return Array.isArray(target[0]);
}

export function useJourneyCamera(map: MapLibreMap | null, screen: StoryScreen | null, target: StoryTarget | undefined) {
  useEffect(() => {
    if (!map || !screen) return;
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const chapter = CHAPTERS.find(entry => entry.id === screen);

    function move() {
      if (!map) return;
      const reduced = motion.matches;
      const viewport = map.getContainer().getBoundingClientRect();
      const mobile = viewport.width < 900;
      const card = document.querySelector(`#chapter-${screen} .glass`)?.getBoundingClientRect();
      const padding = {
        left: mobile ? 24 : Math.min((card?.width ?? 0) + 120, viewport.width * .7),
        right: mobile ? 24 : chapter ? 168 : 48,
        top: mobile && chapter ? 126 : 98,
        bottom: mobile && card ? Math.min(card.height + 34, viewport.height * (chapter ? .57 : .62)) : 48,
      };
      const position = {
        center: DEFAULT_REGION.centre,
        zoom: chapter?.zoom ?? 11.6,
        bearing: chapter?.bearing ?? 0,
        pitch: chapter?.pitch ?? 0,
      };
      if (map.getLayer(BUILDING_3D_LAYER_ID)) {
        map.setLayoutProperty(BUILDING_3D_LAYER_ID, "visibility", screen === "accesslens" ? "none" : "visible");
      }

      if (target) {
        const bounds: Bounds = isBounds(target) ? target : [target, target];
        const framing = { padding, maxZoom: position.zoom, bearing: position.bearing };
        if (screen === "accesslens" && !reduced) {
          map.fitBounds(bounds, { ...framing, pitch: position.pitch, duration: 1600, essential: true });
          return;
        }
        const result = map.cameraForBounds(bounds, framing);
        const center = result?.center;
        position.center = center && "toArray" in center ? center.toArray() : isBounds(target) ? target[0] : target;
        position.zoom = result?.zoom ?? position.zoom;
      } else if (chapter) {
        position.zoom = 11.6;
        position.bearing = 0;
        position.pitch = 0;
      }

      if (reduced) map.jumpTo(position);
      else map.flyTo({ ...position, duration: 1600, essential: true });
    }

    move();
    window.addEventListener("resize", move);
    motion.addEventListener("change", move);
    return () => {
      window.removeEventListener("resize", move);
      motion.removeEventListener("change", move);
      map.stop();
    };
  }, [map, screen, target]);
}
