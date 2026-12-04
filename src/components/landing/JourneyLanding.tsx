"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import type { Map as MapLibreMap, Marker } from "maplibre-gl";
import type { H3Cell, PedestrianGraph, RegionCells } from "@/contracts";
import LazyCityMap from "@/components/LazyCityMap";
import { BrandLogo } from "@/components/AppShell";
import { JourneyIcon } from "@/components/icons";
import { runRoutingWorker } from "@/engine/routing/client";
import type { RouteResult } from "@/engine/routing/dijkstra";
import { MOBILITY_PRESETS } from "@/engine/routing/profiles";
import { fetchBarrierReports } from "@/lib/reportsStore";
import { fetchRegionCells, fetchRegionGraph } from "@/lib/regionData";
import { HOME_PALETTE, ROUTE_BLUE } from "@/palettes";
import { DEFAULT_REGION } from "@/regions";
import Chapter, { NotConnected } from "./Chapter";
import { CHAPTERS, ROUTE_DESTINATION, ROUTE_ORIGIN, type ChapterConfig } from "./chapters";
import JourneyIntro from "./JourneyIntro";
import type { FitMapOverlay } from "./FitPreview";
import { blockPolygon, boundsOf, careData, cellSource, formatMetric, mapPoint, nearestBlock, nearestRailStation, shopData, withBuildDate } from "./journeyData";
import { useActiveStory, useJourneyCamera } from "./useJourneyCamera";
import { useJourneyRouteDots } from "./useJourneyRouteDots";
import "./journey.css";

const EMPTY_CELLS: H3Cell[] = [];
const PROFILES = [MOBILITY_PRESETS.walking, MOBILITY_PRESETS.older_adult];
const ROUTE_COLORS = [ROUTE_BLUE, "#C2410C"];
const STEPS = [
  ["You describe it", "Tell us what matters to you in your own words, or use your voice."],
  ["Check what AI understood", "Review your priorities and answer any follow-up questions."],
  ["The engine does the maths", "Compare neighbourhoods using the open data behind each fit score."],
];

function StoryNav() {
  return <header className="glass story-nav">
    <BrandLogo />
    <nav aria-label="Products">
      {CHAPTERS.map(chapter => <Link key={chapter.id} href={chapter.href}>{chapter.name}</Link>)}
      <Link href="/methodology">Data</Link>
    </nav>
    <Link className="story-report" href="/report">Report a barrier</Link>
  </header>;
}

function StoryEnd() {
  return <div className="story-end">
    <section className="story-how" aria-labelledby="story-how-title">
      <div className="story-container">
        <p className="story-eyebrow">How it works</p>
        <h2 id="story-how-title">AI that listens. An engine that counts.</h2>
        <ol className="story-steps">
          {STEPS.map(([title, body], index) => <li key={title}>
            <span aria-hidden="true">{index + 1}</span>
            <h3>{title}</h3>
            <p>{body}</p>
          </li>)}
        </ol>
        <p className="story-callout">Fit scores only use mapped features with a source and a date. Gaps stay out of the score.</p>
      </div>
    </section>

    <section className="story-container story-pricing" aria-label="Pricing">
      <article className="story-residents">
        <p className="story-eyebrow">For residents</p>
        <h2>Free for everyone</h2>
        <p>Personal map, area compare, step-free routes, barrier reports.</p>
        <Link className="story-button story-button-dark" href="#chapter-city">Start exploring</Link>
      </article>
      <article className="story-teams">
        <p className="story-eyebrow">For teams</p>
        <h2>Portals, retailers &amp; cities</h2>
        <p>Fit scores in listings, site selection, care access, ranked street repairs.</p>
        <a className="story-button story-button-light" href="https://github.com/venvennnn/project_betterplace/issues/new?title=BetterPlace%20for%20teams">Contact us</a>
      </article>
    </section>

    <footer className="story-container story-footer">
      <BrandLogo />
      <nav aria-label="Attribution">
        <a href="https://www.openstreetmap.org/copyright">OpenStreetMap (ODbL)</a>
        <a href="https://openfreemap.org">OpenFreeMap</a>
        <a href="https://open-meteo.com">Open-Meteo</a>
        <Link href="/methodology">Methodology</Link>
      </nav>
    </footer>
  </div>;
}

type Snapshot = { metric: string | null | undefined; context?: ReactNode; source: string };

export default function JourneyLanding({ fontClassName = "" }: { fontClassName?: string }) {
  const story = useRef<HTMLDivElement>(null);
  const [showMap, setShowMap] = useState(false);
  const [map, setMap] = useState<MapLibreMap | null>(null);
  const [cells, setCells] = useState<RegionCells | null>();
  const [graph, setGraph] = useState<PedestrianGraph | null>();
  const [graphNeeded, setGraphNeeded] = useState(false);
  const [routesNeeded, setRoutesNeeded] = useState(false);
  const [routes, setRoutes] = useState<RouteResult[] | null>();
  const [fitMap, setFitMap] = useState<FitMapOverlay | null>(null);
  const active = useActiveStory(story);

  useEffect(() => {
    const frame = requestAnimationFrame(() => setShowMap(true));
    return () => cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    let live = true;
    fetchRegionCells(DEFAULT_REGION.id).then(({ data }) => {
      if (live) setCells(data);
    });
    return () => { live = false; };
  }, []);

  useEffect(() => {
    if (!story.current || !("IntersectionObserver" in window)) return;
    const first = story.current.querySelector("#chapter-home");
    const last = story.current.querySelector("#chapter-accesslens");
    const preload = new IntersectionObserver(entries => {
      for (const { intersectionRatio, target } of entries) {
        if (intersectionRatio < .01) continue;
        setGraphNeeded(true);
        if (target === last) setRoutesNeeded(true);
        preload.unobserve(target);
      }
    }, { threshold: .01 });
    if (first) preload.observe(first);
    if (last) preload.observe(last);
    return () => preload.disconnect();
  }, []);

  // Also supports landing directly on a chapter via its anchor.
  useEffect(() => {
    if (active && active !== "city") setGraphNeeded(true);
    if (active === "accesslens") setRoutesNeeded(true);
  }, [active]);

  useEffect(() => {
    if (!graphNeeded) return;
    let live = true;
    fetchRegionGraph(DEFAULT_REGION.id).then(({ data }) => {
      if (live) setGraph(data);
    });
    return () => { live = false; };
  }, [graphNeeded]);

  const park = graph?.pois.find(poi => poi.id === ROUTE_DESTINATION);
  const origin = graph?.pois.find(poi => poi.id === ROUTE_ORIGIN);

  useEffect(() => {
    if (!routesNeeded || graph === undefined) return;
    if (!graph || !origin || !park) {
      setRoutes(null);
      return;
    }
    let live = true;
    fetchBarrierReports(DEFAULT_REGION.id).then(({ reports }) => runRoutingWorker<RouteResult[]>({
      type: "compareRoutes", graph, startNode: origin.node, endNode: park.node,
      profiles: PROFILES, barriers: reports.filter(report => report.status === "reviewed" && !report.offline_queued),
    })).then(result => {
      if (live) setRoutes(result);
    }).catch(() => {
      if (live) setRoutes(null);
    });
    return () => { live = false; };
  }, [graph, origin, park, routesNeeded]);

  const mappedCells = cells?.cells ?? EMPTY_CELLS;
  const home = useMemo(() => nearestBlock(mappedCells, graph && park ? graph.nodes[park.node] ?? DEFAULT_REGION.centre : DEFAULT_REGION.centre), [mappedCells, graph, park]);
  const shops = useMemo(() => shopData(mappedCells), [mappedCells]);
  const railStation = useMemo(() => nearestRailStation(graph, shops.site?.centre), [graph, shops.site]);
  const siteCentre = shops.site?.centre;
  useEffect(() => {
    if (!map || active !== "shops" || !siteCentre) return;
    let live = true;
    let marker: Marker | undefined;
    import("maplibre-gl").then(({ Marker }) => {
      if (!live) return;
      const element = document.createElement("div");
      element.className = "story-site-tag";
      element.textContent = "Recommended site";
      marker = new Marker({ element, anchor: "top", offset: [0, 14] }).setLngLat(siteCentre).addTo(map);
    });
    return () => {
      live = false;
      marker?.remove();
    };
  }, [active, map, siteCentre]);
  const care = useMemo(() => careData(graph), [graph]);
  const careBounds = useMemo(() => boundsOf(care.coordinates), [care]);
  const comparison = useMemo(() => routes?.flatMap((route, index) => route.found && route.coordinates.length > 1
    ? [{ route, profile: PROFILES[index]!, color: ROUTE_COLORS[index]! }]
    : []) ?? [], [routes]);
  const routeBounds = useMemo(() => boundsOf(comparison.flatMap(({ route }) => route.coordinates)), [comparison]);
  const targets = useMemo(() => ({
    city: fitMap?.centre ?? DEFAULT_REGION.centre, home: home?.centre, shops: siteCentre, care: careBounds, accesslens: routeBounds,
  }), [fitMap?.centre, home?.centre, siteCentre, careBounds, routeBounds]);
  useJourneyCamera(map, active, targets);
  useJourneyRouteDots(map, active === "accesslens", comparison);

  const features = useMemo((): GeoJSON.FeatureCollection => {
    const items: GeoJSON.Feature[] = [];
    if (active === "city" && fitMap) items.push(...fitMap.features);
    if (active === "home" && home) {
      items.push(blockPolygon(home.h3, { color: "#127C6C", highlight: true }));
    }
    if (active === "shops" && shops.peak != null && shops.peak > 0) {
      for (const { cell, count } of shops.caféCells) {
        if (count > 0) items.push(blockPolygon(cell.h3, { cafeIntensity: Math.sqrt(count / shops.peak) }));
      }
    }
    if (active === "shops" && siteCentre) items.push(mapPoint(siteCentre, { recommended: true }));
    if (active === "care") {
      for (const coordinates of care.coordinates) items.push(mapPoint(coordinates, { color: "#5536B0", pointRadius: 4 }));
    }
    if (active === "accesslens") {
      comparison.forEach(({ route, profile, color }, index) => items.push({
        type: "Feature",
        geometry: { type: "LineString", coordinates: route.coordinates },
        properties: { profile: profile.id, color, offset: (index - (comparison.length - 1) / 2) * 7 },
      }));
      if (graph && park && graph.nodes[park.node]) {
        items.push(mapPoint(graph.nodes[park.node]!, { name: park.name, color: "#C2410C" }));
      }
    }
    return { type: "FeatureCollection", features: items };
  }, [active, fitMap, home, shops, siteCentre, care, graph, park, comparison]);

  const homeFeatures = home?.features;
  const clinics = homeFeatures?.clinics_800m;
  const parks = homeFeatures?.parks_800m;
  const railM = homeFeatures?.rail_dist_m;
  const rentConnected = mappedCells.some(cell => cell.features.rent != null);
  const footfallConnected = mappedCells.some(cell => cell.features.footfall != null);
  const recommendedCounts = shops.site?.features.shops_800m;
  const cafés = recommendedCounts == null ? null : recommendedCounts.cafe ?? 0;
  const shopRailM = shops.site?.features.rail_dist_m;
  const [walk, older] = routes ?? [];
  const graphSource = graph?.meta.source ?? "OpenStreetMap";
  const accessSource = graphSource.startsWith("OpenStreetMap") ? "OpenStreetMap walking network" : graphSource;
  const homeMetric = clinics != null && parks != null && railM != null;
  const shopMetric = cafés != null && shopRailM != null && shops.peak != null && !!railStation;
  const snapshots: Record<ChapterConfig["id"], Snapshot> = {
    home: {
      metric: cells === undefined || (cells !== null && graph === undefined) ? undefined : homeMetric
        ? `${formatMetric.format(clinics)} ${clinics === 1 ? "clinic" : "clinics"} · ${formatMetric.format(parks)} ${parks === 1 ? "park" : "parks"}` : null,
      context: <>
        {homeMetric && <>Within 800 m of the {park?.name ?? "central Kuala Lumpur"} block · rail {formatMetric.format(railM)} m</>}
        {!rentConnected && <span className="story-feed">Rent · <NotConnected /></span>}
      </>,
      source: cellSource(cells, ["clinics_800m", "parks_800m", "rail_dist_m"], "OpenStreetMap"),
    },
    shops: {
      metric: cells === undefined || (cells !== null && graph === undefined) ? undefined : shopMetric
        ? `${formatMetric.format(cafés)} ${cafés === 1 ? "café" : "cafés"} within 800 m` : null,
      context: <>
        {shopMetric && <>Near {railStation} · rail {formatMetric.format(shopRailM)} m · busiest block has {formatMetric.format(shops.peak!)}</>}
        {!footfallConnected && <span className="story-feed">Footfall · <NotConnected /></span>}
      </>,
      source: cellSource(cells, ["shops_800m", "rail_dist_m"], "OpenStreetMap"),
    },
    care: {
      metric: graph === undefined ? undefined : care.count == null ? null : `${formatMetric.format(care.count)} clinics & doctors`,
      context: graph?.meta.hasPop65 ? "Clinics and doctors mapped on the regional walking network." : <>65+ population · <NotConnected /></>,
      source: withBuildDate(graphSource.startsWith("OpenStreetMap") ? "OpenStreetMap" : graphSource, graph?.meta.built),
    },
    accesslens: {
      metric: routes === undefined ? undefined : walk?.found && older?.found && park?.name
        ? `${formatMetric.format(walk.totalDistanceM)} m → ${formatMetric.format(older.totalDistanceM)} m` : null,
      context: walk?.found && older?.found && park?.name && `Walking vs older adult, same trip to ${park.name}`,
      source: withBuildDate(accessSource, graph?.meta.built),
    },
  };

  return <div className={`landing-story ${fontClassName}`}>
    <StoryNav />
    <div className="story-map" role="region" aria-label="Kuala Lumpur street map">
      {showMap && <LazyCityMap cells={[]} valueKey="fit" palette={HOME_PALETTE} showColumns={false}
        selectedCellId={null} is3d={false} centre={DEFAULT_REGION.centre} zoom={11.6}
        interactive={false} showControls={false} showAttribution={false} onReady={setMap} journeyFeatures={features} />}
    </div>
    <main>
      <div className="story-scenes" ref={story}>
        <JourneyIntro region={cells} onMapChange={setFitMap} />
        {CHAPTERS.map(chapter => <Chapter key={chapter.id} chapter={chapter} {...snapshots[chapter.id]} />)}
        <small className="story-map-credit">
          <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap</a> · <a href="https://openmaptiles.org">© OpenMapTiles</a> · <a href="https://openfreemap.org">OpenFreeMap</a>
        </small>
        {active && active !== "city" && <nav className="glass story-rail" aria-label="Chapters">
          {CHAPTERS.map(chapter => <a key={chapter.id} className={`story-theme-${chapter.color}`}
            href={`#chapter-${chapter.id}`} aria-current={active === chapter.id ? "location" : undefined}>
            <span aria-hidden="true" />{chapter.name}
          </a>)}
        </nav>}
      </div>
      <StoryEnd />
    </main>
  </div>;
}
