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

type StoryTargets = Readonly<Record<StoryScreen, StoryTarget | undefined>>;
type CameraView = { center: Coordinate; zoom: number; bearing: number; pitch: number };
const SCROLL_STOPS = ["city", "home", "shops", "care"] as const;

function getCameraView(map: MapLibreMap, screen: StoryScreen, target?: StoryTarget) {
  const chapter = CHAPTERS.find(entry => entry.id === screen);
  const viewport = map.getContainer().getBoundingClientRect();
  const mobile = viewport.width < 900;
  const card = document.querySelector(`#chapter-${screen} .glass`)?.getBoundingClientRect();
  const padding = {
    left: mobile ? 24 : Math.min((card?.width ?? 0) + 120, viewport.width * .7),
    right: mobile ? 24 : chapter ? 168 : 48,
    top: mobile && chapter ? 126 : 98,
    bottom: mobile && card ? Math.min(card.height + 34, viewport.height * (chapter ? .57 : .62)) : 48,
  };
  const view: CameraView = {
    center: DEFAULT_REGION.centre,
    zoom: 11.6,
    bearing: 0,
    pitch: 0,
  };
  if (!target) return { view };
  const bounds: Bounds = isBounds(target) ? target : [target, target];
  const framing = { padding, maxZoom: chapter?.zoom ?? 11.6, bearing: chapter?.bearing ?? 0 };
  const result = map.cameraForBounds(bounds, framing);
  const center = result?.center;
  return {
    bounds,
    framing,
    view: {
      center: center && "toArray" in center ? center.toArray() : bounds[0],
      zoom: result?.zoom ?? framing.maxZoom,
      bearing: framing.bearing,
      pitch: chapter?.pitch ?? 0,
    } satisfies CameraView,
  };
}

function blendViews(from: CameraView, to: CameraView, progress: number): CameraView {
  // Hold each view near the center of its chapter, as in the original scroll animation.
  const dwell = Math.max(0, Math.min(1, (progress - .2) / .6));
  const fraction = dwell * dwell * (3 - 2 * dwell);
  const mix = (start: number, end: number) => start + (end - start) * fraction;
  return {
    center: [mix(from.center[0], to.center[0]), mix(from.center[1], to.center[1])],
    zoom: mix(from.zoom, to.zoom),
    bearing: mix(from.bearing, to.bearing),
    pitch: mix(from.pitch, to.pitch),
  };
}

export function useJourneyCamera(map: MapLibreMap | null, screen: StoryScreen | null, targets: StoryTargets) {
  useEffect(() => {
    if (!map || !screen) return;
    const activeScreen = screen;
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const followsScroll = screen === "home" || screen === "shops";
    const scrollSections = followsScroll ? SCROLL_STOPS.flatMap(section => {
      const element = document.getElementById(`chapter-${section}`);
      return element ? [{ section, element }] : [];
    }) : [];
    let views: CameraView[] = [];
    let frame = 0;

    if (map.getLayer(BUILDING_3D_LAYER_ID)) {
      map.setLayoutProperty(BUILDING_3D_LAYER_ID, "visibility", screen === "accesslens" ? "none" : "visible");
    }

    function seek(duration: number) {
      if (!map || motion.matches || !views.length) return;
      const focus = window.innerHeight * .5;
      const centers = scrollSections.map(({ element }) => {
        const rect = element.getBoundingClientRect();
        return rect.top + rect.height * .5;
      });
      const next = centers.findIndex(center => center >= focus);
      const after = next === -1 ? centers.length - 1 : next;
      const before = next === -1 ? after : Math.max(0, after - 1);
      const progress = before === after ? 0 : (focus - centers[before]!) / (centers[after]! - centers[before]!);
      const view = blendViews(views[before]!, views[after]!, progress);
      map.easeTo({ ...view, duration, essential: true });
    }

    function onScroll() {
      if (motion.matches || frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        seek(220);
      });
    }

    function move() {
      if (!map) return;
      const { view, bounds, framing } = getCameraView(map, activeScreen, targets[activeScreen]);
      if (motion.matches) {
        map.jumpTo(view);
      } else if (followsScroll && scrollSections.length) {
        views = scrollSections.map(({ section }) => getCameraView(map, section, targets[section]).view);
        seek(850);
      } else if (screen === "accesslens" && bounds && framing) {
        map.fitBounds(bounds, { ...framing, pitch: view.pitch, duration: 1600, essential: true });
      } else {
        map.flyTo({ ...view, duration: 1600, essential: true });
      }
    }

    move();
    if (followsScroll) window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", move);
    motion.addEventListener("change", move);
    return () => {
      cancelAnimationFrame(frame);
      if (followsScroll) window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", move);
      motion.removeEventListener("change", move);
      map.stop();
    };
  }, [map, screen, targets]);
}
