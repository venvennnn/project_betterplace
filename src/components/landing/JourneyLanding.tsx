"use client";

import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { cellToBoundary, gridDisk } from "h3-js";
import type { Map as MapLibreMap } from "maplibre-gl";
import type { BarrierReport, H3Cell, MobilityProfile, PedestrianGraph, RegionCells } from "@/contracts";
import Link from "next/link";
import { SiteHeader } from "@/components/AppShell";
import LazyCityMap from "@/components/LazyCityMap";
import ProvenanceTable, { formatFeatureValue } from "@/components/ProvenanceTable";
import DraggableJourneyCard from "./DraggableJourneyCard";
import { JourneyIcon } from "@/components/icons";
import { runRoutingWorker } from "@/engine/routing/client";
import { type RouteResult } from "@/engine/routing/dijkstra";
import { MOBILITY_PRESETS, SHORTEST_WALK_PROFILE } from "@/engine/routing/profiles";
import { fetchBarrierReports } from "@/lib/reportsStore";
import { fetchRegionCells, fetchRegionGraph, fetchRegionPois, type RegionPoi, type RegionPois } from "@/lib/regionData";
import { HOME_PALETTE, ROUTE_BLUE, BARRIER_ORANGE } from "@/palettes";
import { DEFAULT_REGION } from "@/regions";
import { CHAPTERS, ROUTE_ORIGINS, ROUTE_DESTINATION } from "./chapters";
import { connectedSources, nearestPoi, routeFacts, selectHomeCells, selectShops, shopBadge } from "./journeyData";
import { useJourneyCamera } from "./useJourneyCamera";
import "./journey.css";

const REGION = DEFAULT_REGION;
const CITY_NAME = "Kuala Lumpur";
const WAYPOINT_ICONS = ["map", "home", "shop", "walk", "data"] as const;
const PROFILES = [...Object.values(MOBILITY_PRESETS), SHORTEST_WALK_PROFILE];
const HOME_FEATURES = ["rail_dist_m", "clinics_800m", "parks_800m", "air_temp_c", "pm25"] as const;
const EMPTY_CELLS: H3Cell[] = [];
const EMPTY_POIS: RegionPoi[] = [];
const SITE_COLOR = "#b9740b";
const HOME_COLOR = "#127c6c";
const format = (value: number) => new Intl.NumberFormat("en", { maximumFractionDigits: 1 }).format(value);
type Coordinate = [number, number];
type GraphBundle = { graph: PedestrianGraph; reports: BarrierReport[]; reportsAvailable: boolean };
type JourneyResources = { cells: RegionCells | null; pois: RegionPois | null };

function Tabs({ id, options, selected, onChange, children }: {
  id: string; options: string[]; selected: number; onChange: (index: number) => void; children: ReactNode;
}) {
  const tabId = useId();
  if (!options.length) return null;
  return <>
    <div role="tablist" aria-label={id} className="journey-tabs">
      {options.map((option, index) => <button
        key={option} id={`${tabId}-tab-${index}`} type="button" role="tab"
        aria-selected={index === selected} aria-controls={`${tabId}-panel`} tabIndex={index === selected ? 0 : -1}
        onClick={() => onChange(index)}
        onKeyDown={event => {
          if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
          event.preventDefault();
          const next = event.key === "Home" ? 0 : event.key === "End" ? options.length - 1
            : (index + (event.key === "ArrowLeft" ? -1 : 1) + options.length) % options.length;
          onChange(next);
          document.getElementById(`${tabId}-tab-${next}`)?.focus();
        }}
      >{option}</button>)}
    </div>
    <div role="tabpanel" id={`${tabId}-panel`} aria-labelledby={`${tabId}-tab-${selected}`} aria-live="polite">{children}</div>
  </>;
}

function Loading() {
  return <p className="journey-skeleton" role="status">Loading map data…</p>;
}

function Source({ name, date }: {name?: string; date?: string}) {
  return name ? <p className="journey-source">{name}{date && ` · built ${date.slice(0, 10)}`}</p> : null;
}

function polygon(h3: string, color: string, highlight = false): GeoJSON.Feature {
  const ring = cellToBoundary(h3, true);
  return { type: "Feature", properties: { color, highlight }, geometry: { type: "Polygon", coordinates: [ring] } };
}

function point(coordinates: Coordinate, color: string, name?: string | null): GeoJSON.Feature {
  return { type: "Feature", properties: { color, ...(name ? { name } : {}) }, geometry: { type: "Point", coordinates } };
}

export function RouteCard({ profile, route, shortest, graph, reports, reportsAvailable }: {
  profile: MobilityProfile; route: RouteResult; shortest: RouteResult | null; graph: PedestrianGraph;
  reports: BarrierReport[]; reportsAvailable: boolean;
}) {
  if (!route.found) return <p role="status">{profile.avoidSteps ? "Try another start or walking profile for this trip." : "Try another start for this trip."}</p>;
  const facts = routeFacts(graph, route, shortest, reports);
  return <>
    <dl className="journey-metrics">
      <div><dt>Length</dt><dd>{format(route.totalDistanceM)} m</dd></div>
      <div><dt>Travel time</dt><dd>{format(route.totalDistanceM / profile.speedMps / 60)} min at {profile.speedMps} m/s</dd></div>
      <div><dt>Edges with stairs</dt><dd>{facts.steps}</dd></div>
      {reportsAvailable && shortest?.found && <div><dt>Reviewed barriers avoided</dt><dd>{facts.avoided}</dd></div>}
    </dl>
    <Source name={graph.meta.source} date={graph.meta.built} />
    {reportsAvailable && <Source name="Supabase · reviewed community reports" />}
  </>;
}

export default function JourneyLanding() {
  const [resources, setResources] = useState<JourneyResources | null>(null);
  const [bundle, setBundle] = useState<GraphBundle | null | undefined>(undefined);
  const [route, setRoute] = useState<RouteResult | null>(null);
  const [shortest, setShortest] = useState<RouteResult | null>(null);
  const shortestRequests = useRef(new Map<string, Promise<RouteResult>>());
  const [routeStart, setRouteStart] = useState<string>(ROUTE_ORIGINS[0]);
  const [replay, setReplay] = useState(0);
  const [routeFailed, setRouteFailed] = useState(false);
  const [homeTab, setHomeTab] = useState(0);
  const [shopTab, setShopTab] = useState(0);
  const [routeTab, setRouteTab] = useState(0);
  const [map, setMap] = useState<MapLibreMap | null>(null);
  const [interactive, setInteractive] = useState(false);
  const [routeNear, setRouteNear] = useState(false);
  const stage = useRef<HTMLDivElement>(null);
  const routeChapter = useRef<HTMLElement>(null);

  useEffect(() => {
    let cancelled = false;
    Promise.all([fetchRegionCells(REGION.id), fetchRegionPois(REGION.id)]).then(([cells, pois]) => {
      if (!cancelled) setResources({ cells: cells.data, pois });
    });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    const element = routeChapter.current;
    if (!element) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting) {
        setRouteNear(true);
        observer.disconnect();
      }
    }, { rootMargin: "45% 0px" });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!routeNear) return;
    let cancelled = false;
    Promise.all([fetchRegionGraph(REGION.id), fetchBarrierReports(REGION.id)]).then(([{ data }, reports]) => {
      if (!cancelled) setBundle(data ? {
        graph: data, reportsAvailable: reports.source === "supabase",
        reports: reports.reports.filter(report => report.status === "reviewed" && !report.offline_queued),
      } : null);
    });
    return () => { cancelled = true; };
  }, [routeNear]);

  const profile = PROFILES[routeTab]!;
  const origins = useMemo(() => bundle?.graph.pois.filter(poi => ROUTE_ORIGINS.some(id => id === poi.id) && poi.name) ?? [], [bundle]);
  const endpoints = useMemo(() => bundle ? [
    bundle.graph.pois.find(poi => poi.id === routeStart),
    bundle.graph.pois.find(poi => poi.id === ROUTE_DESTINATION),
  ] : [], [bundle, routeStart]);
  useEffect(() => {
    if (!bundle) return;
    const [from, to] = endpoints;
    if (!from || !to) return;
    let cancelled = false;
    setRoute(null);
    setRouteFailed(false);
    const task = { type: "route" as const, graph: bundle.graph, startNode: from.node, endNode: to.node };
    const baseline = shortestRequests.current.get(from.id)
      ?? runRoutingWorker<RouteResult>({ ...task, profile: SHORTEST_WALK_PROFILE, barriers: [] });
    shortestRequests.current.set(from.id, baseline);
    const selected = profile === SHORTEST_WALK_PROFILE ? baseline
      : runRoutingWorker<RouteResult>({ ...task, profile, barriers: bundle.reports });
    Promise.all([selected, baseline]).then(([nextRoute, comparison]) => {
      if (!cancelled) {
        setRoute(nextRoute);
        setShortest(comparison);
      }
    }).catch(() => {
      shortestRequests.current.delete(from.id);
      if (!cancelled) setRouteFailed(true);
    });
    return () => { cancelled = true; };
  }, [bundle, endpoints, profile]);

  const cells = resources?.cells?.cells ?? EMPTY_CELLS;
  const pois = resources?.pois?.pois ?? EMPTY_POIS;
  const home = useMemo(() => selectHomeCells(cells, CHAPTERS[1].centre), [cells]);
  const shops = useMemo(() => selectShops(cells), [cells]);
  const cafeHeat = useMemo(() => {
    const coverage = cells.flatMap(cell => cell.features.shops_800m
      ? [{ h3: cell.h3, count: cell.features.shops_800m.cafe ?? 0 }] : []);
    const peak = Math.max(1, ...coverage.map(cell => cell.count));
    return coverage.map(({ h3, count }) => {
      const feature = polygon(h3, SITE_COLOR);
      return { ...feature, properties: { density: Math.sqrt(count / peak) } };
    });
  }, [cells]);
  const cafePois = useMemo(() => pois.filter(poi => poi.kind === "cafe"), [pois]);
  const chosen = home[homeTab];
  const site = shops.site?.cell;
  const chosenRail = chosen && nearestPoi(pois, chosen.cell.centre, ["rail_station"]);
  const siteRail = site && nearestPoi(pois, site.centre, ["rail_station"]);
  const sources = useMemo(() => resources?.cells ? connectedSources(resources.cells) : [], [resources]);
  const facts = useMemo(() => route?.found && bundle ? routeFacts(bundle.graph, route, shortest, bundle.reports) : null, [bundle, route, shortest]);
  const routeBenches = useMemo(() => {
    if (!bundle || !route?.found) return [];
    const nodesOnRoute = new Set(route.nodeIndices);
    return bundle.graph.pois.filter(poi => poi.kind === "bench" && nodesOnRoute.has(poi.node));
  }, [bundle, route]);
  const stepPoints = useMemo(() => {
    if (!bundle || !route?.found || !facts) return [];
    const stepIds = new Set(route.steps.filter(step => step.steps).map(step => step.edgeId));
    return facts.routeEdges.filter(edge => stepIds.has(edge.id)).map(edge => edge.geometry[0] ?? bundle.graph.nodes[edge.u]!);
  }, [bundle, route, facts]);
  const walker = useMemo(() => route?.found ? {
    coordinates: route.coordinates, speed: profile.speedMps, replay,
    pauses: profile === SHORTEST_WALK_PROFILE ? stepPoints
      : profile.id === "older_adult" && bundle ? routeBenches.map(poi => bundle.graph.nodes[poi.node]!) : [],
  } : null, [route, profile, stepPoints, routeBenches, bundle, replay]);

  const routeBounds = useMemo((): [Coordinate, Coordinate] | undefined => {
    if (!route?.found || !route.coordinates.length) return;
    let west = Infinity, south = Infinity, east = -Infinity, north = -Infinity;
    for (const [lng, lat] of route.coordinates) {
      west = Math.min(west, lng);
      east = Math.max(east, lng);
      south = Math.min(south, lat);
      north = Math.max(north, lat);
    }
    return [[west, south], [east, north]];
  }, [route]);
  const active = useJourneyCamera(map, stage, interactive, walker, chosen?.cell.centre, routeBounds, shopTab === 2 ? site?.centre : undefined);
  const compareRoute = shortest?.found && route?.found
    && (shortest.edgeIds.length !== route.edgeIds.length || shortest.edgeIds.some((id, index) => route.edgeIds[index] !== id));
  const journeyFeatures = useMemo((): GeoJSON.FeatureCollection => {
    const features: GeoJSON.Feature[] = [];
    if (active === 1 && chosen) {
      features.push(polygon(chosen.cell.h3, HOME_COLOR, true));
      for (const kinds of [["clinic", "hospital", "doctors"], ["park"]]) {
        const poi = nearestPoi(pois, chosen.cell.centre, kinds);
        if (poi) features.push(point([poi.lng, poi.lat], HOME_COLOR, poi.name));
      }
    }
    if (active === 2) {
      const clusters = new Set(shops.clusters.map(cell => cell.h3));
      if (shopTab !== 2) {
        features.push(...cafeHeat);
        for (const poi of cafePois) if (shopTab === 1 && clusters.has(poi.h3)) features.push(point([poi.lng, poi.lat], SITE_COLOR, poi.name));
      }
      if (site) {
        if (shopTab !== 1) for (const h3 of gridDisk(site.h3, 1)) features.push(polygon(h3, SITE_COLOR));
        features.push({
          type: "Feature",
          properties: { recommended: true, name: "Recommended café site" },
          geometry: { type: "Point", coordinates: site.centre },
        });
      }
    }
    if (active === 3 && route?.found && bundle) {
      if (compareRoute && shortest) features.push({
        type: "Feature", properties: { comparison: true },
        geometry: { type: "LineString", coordinates: shortest.coordinates },
      });
      const start = route.coordinates[0];
      const end = route.coordinates.at(-1);
      if (start) features.push(point(start, "#127c6c", endpoints[0]?.name ?? "Start"));
      if (end) features.push(point(end, ROUTE_BLUE, endpoints[1]?.name ?? "Finish"));
      features.push({ type: "Feature", properties: { color: ROUTE_BLUE }, geometry: { type: "LineString", coordinates: route.coordinates } });
      for (const coords of stepPoints) features.push(point(coords, BARRIER_ORANGE, "Stairs"));
      const comparisonEdges = new Set(shortest?.edgeIds);
      for (const barrier of bundle.reports) if (barrier.edge_id && comparisonEdges.has(barrier.edge_id)) {
        features.push(point([barrier.lng, barrier.lat], BARRIER_ORANGE, "Reviewed barrier"));
      }
      for (const bench of routeBenches) features.push(point(bundle.graph.nodes[bench.node]!, HOME_COLOR, bench.name ?? "Bench"));
    }
    return { type: "FeatureCollection", features };
  }, [active, bundle, cafeHeat, cafePois, chosen, compareRoute, endpoints, pois, route, routeBenches, shopTab, shops, shortest, site, stepPoints]);

  const chapter = CHAPTERS[active]!;
  const place = active === 1 ? chosen?.cell.h3
    : active === 2 ? (shopTab === 2 ? site?.h3 : CITY_NAME) : active === 3 ? endpoints[0]?.name : CITY_NAME;
  const source = resources?.cells?.meta;
  const shopsSource = source?.sources.shops_800m;
  const hasMeteo = sources.some(item => item.connected && (item.feature === "air_temp_c" || item.feature === "pm25"));
  const hasWorldPop = sources.some(item => item.connected && (item.feature === "population" || item.feature === "pop65"));

  return <div className="journey">
    <SiteHeader />

    <main>
      <div className="journey-stage">
        <div ref={stage} className="journey-map">
          <LazyCityMap cells={[]} valueKey="fit" palette={HOME_PALETTE} showColumns={false}
            selectedCellId={null} is3d={false} centre={[...CHAPTERS[0].centre]} zoom={CHAPTERS[0].zoom}
            interactive={interactive} showControls={false} onReady={setMap} journeyFeatures={journeyFeatures} />
          <div className="journey-place">{place ?? chapter.label}</div>
          <nav className="journey-waypoints" aria-label="Journey waypoints">
            {CHAPTERS.map((section, index) => <a href={`#chapter-${section.id}`} key={section.id}
              aria-current={active === index ? "location" : undefined} aria-label={section.label} title={section.label}>
              <JourneyIcon kind={WAYPOINT_ICONS[index]!} />
            </a>)}
          </nav>
        </div>
        <div className="journey-chapters">
          <section id="chapter-city" className="journey-scene">
            <DraggableJourneyCard className="journey-hero">
              <p className="journey-kicker">BetterPlace · {CITY_NAME.toUpperCase()} · One living map</p>
              <h1>Where to live.<br/>Where to open a shop.<br/>How to get there.</h1>
              <p>Most maps only draw roads. BetterPlace brings together the data that shapes where we live, work, and move.</p>
              <a href="#chapter-stay" className="btn btn-primary">Explore {CITY_NAME} <JourneyIcon kind="down" /></a>
              <div className="journey-grid">
                {([
                  ["/home", "home", "Home", "Neighbourhood fit"],
                  ["/shops", "shop", "Shops", "Café opportunities"],
                  ["/care", "care", "Care", "Care access"],
                  ["/access", "walk", "AccessLens", "Step-free routes"],
                ] as const).map(([href, icon, label, description]) => (
                  <Link href={href} key={href} className={`journey-shortcut journey-shortcut-${icon}`}>
                    <span className="journey-shortcut-icon"><JourneyIcon kind={icon} /></span>
                    <span><strong>{label}</strong><small>{description}</small></span>
                    <JourneyIcon kind="arrow" />
                  </Link>
                ))}
              </div>
            </DraggableJourneyCard>
          </section>

          <section id="chapter-stay" className="journey-scene">
            <DraggableJourneyCard className="journey-home">
              <p className="journey-kicker">Where to stay</p>
              <h2>Same park. Different blocks. Very different lives.</h2>
              <p>Compare nearby blocks using the family fit preset, with access to parks, clinics and transit shown alongside air quality.</p>
              {!resources ? <Loading /> : !resources.cells || !chosen ? null :
                <Tabs id="Residential cells" options={home.map(({ fit }, index) => `Cell ${String.fromCharCode(65 + index)}${fit.score === null ? "" : ` · ${format(fit.score)}`}`)}
                  selected={homeTab} onChange={setHomeTab}>
                  <div className="journey-detail">
                    {chosenRail?.name && <p><strong>Nearest station</strong> · {chosenRail.name}</p>}
                    <ProvenanceTable cell={chosen.cell} meta={resources.cells.meta} highlightKeys={[...HOME_FEATURES]} hideMissing />
                    <Source name={resources.pois?.meta.source} date={resources.pois?.meta.built} />
                  </div>
                </Tabs>}
              <Link href="/home">Open BetterPlace Home</Link>
            </DraggableJourneyCard>
          </section>

          <section id="chapter-coffee" className="journey-scene">
            <DraggableJourneyCard className="journey-shops">
              <p className="journey-kicker">Open a shop</p>
              <h2>Don’t open where the hype is. Open where the gap is.</h2>
              <p>Compare mapped café clusters with a site selected for low competition and nearby transit.</p>
              {!resources ? <Loading /> : !resources.cells ? null :
                <Tabs id="Shop views" options={["Café heatmap", "Existing clusters", site ? shopBadge(site.features.population) : "Site recommendation"]} selected={shopTab} onChange={setShopTab}>
                  <div className="journey-detail">
                    {shopTab !== 2 && <>
                      {resources.pois && <p>{format(cafePois.length)} cafés mapped in {CITY_NAME}</p>}
                      <p className="journey-heat-legend"><span>Fewer cafés</span><span aria-hidden="true" /><span>More cafés</span></p>
                      {shopTab === 1 && <ul>{shops.clusters.map(cell => <li key={cell.h3}>{cell.h3} · {format(cell.features.shops_800m?.cafe ?? 0)} nearby cafés</li>)}</ul>}
                      <Source name={shopsSource?.source} date={shopsSource?.date} />
                      <Source name={resources.pois?.meta.source} date={resources.pois?.meta.built} />
                    </>}
                    {shopTab !== 1 && (site ? <>
                      <h3><span className="journey-site-key" aria-hidden="true" />Recommended café site</h3>
                      <p>{shops.site?.reason}</p>
                      <dl className="journey-metrics">
                        {site.features.rail_dist_m != null && <div><dt>Nearest rail</dt><dd>{formatFeatureValue("rail_dist_m", site.features.rail_dist_m)}{siteRail?.name && ` · ${siteRail.name}`}</dd></div>}
                        {site.features.population != null && <div><dt>Residents</dt><dd>{format(site.features.population)}</dd></div>}
                      </dl>
                      <Source name={shopsSource?.source} date={shopsSource?.date} />
                    </> : null)}
                  </div>
                </Tabs>}
              <Link href="/shops">Open BetterPlace Shops</Link>
            </DraggableJourneyCard>
          </section>

          <section id="chapter-routes" ref={routeChapter} className="journey-scene">
            <DraggableJourneyCard className="journey-routes">
              <p className="journey-kicker">Walk freely</p>
              <h2>The same trip can feel very different.</h2>
              <p>Switch profiles to see how mapped streets and reviewed barriers shape the route.</p>
              {origins.length > 1 && <label className="journey-route-start">Start from
                <select value={routeStart} onChange={event => { setRoute(null); setShortest(null); setRouteStart(event.target.value); }}>
                  {origins.map(origin => <option key={origin.id} value={origin.id}>{origin.name}</option>)}
                </select>
              </label>}
              {endpoints[0]?.name && endpoints[1]?.name && <p><strong>{endpoints[0].name} → {endpoints[1].name}</strong></p>}
              <Tabs id="Walking profiles" options={PROFILES.map(profile => profile.label ?? "Walking")} selected={routeTab}
                onChange={index => { if (index !== routeTab) { setRoute(null); setRouteTab(index); } }}>
                <div className="journey-detail">{bundle && route
                  ? <><RouteCard profile={profile} route={route} shortest={shortest} graph={bundle.graph} reports={bundle.reports} reportsAvailable={bundle.reportsAvailable} />
                    {routeBenches.length > 0 && <p>Mapped benches along the route · {routeBenches.length}</p>}
                    {compareRoute && <p className="journey-source">Blue · selected route. Dashed gray · shortest walk.</p>}
                    {route.found && <button type="button" className="btn btn-secondary journey-replay" aria-label="Replay route" title="Replay route" onClick={() => setReplay(value => value + 1)}><JourneyIcon kind="replay" /></button>}</>
                  : routeFailed || (bundle && endpoints.some(endpoint => !endpoint))
                    ? <Link href="/access">Plan a trip in AccessLens</Link> : bundle === null ? null : <Loading />}</div>
              </Tabs>
              <div className="journey-links"><Link href="/access">Open AccessLens</Link><Link href="/care">Open BetterPlace Care</Link><Link href="/report">Report a barrier</Link></div>
            </DraggableJourneyCard>
          </section>

          <section id="chapter-sources" className="journey-scene">
            <DraggableJourneyCard>
              <p className="journey-kicker">Data sources</p>
              <h2>Open data, clear limits.</h2>
              <p>If a number isn’t in the data, we mark it excluded.</p>
              {!resources ? <Loading /> : !resources.cells ? null : <ul className="journey-source-list">
                {sources.filter(source => source.connected).map(({ feature, provenance }) => <li key={feature}>
                  <strong>{feature === "shops_800m" ? "Nearby shops" : feature === "pop65" ? "Older residents" : feature.replaceAll("_", " ")}</strong>
                  <Source name={provenance.source} date={provenance.date} />
                </li>)}
                {bundle && <li><strong>Walking network</strong><Source name={bundle.graph.meta.source} date={bundle.graph.meta.built} /></li>}
                {resources.pois && <li><strong>Points of interest</strong><Source name={resources.pois.meta.source} date={resources.pois.meta.built} /></li>}
              </ul>}
              <div className="journey-links">
                <button type="button" className="btn btn-primary" aria-pressed={interactive} onClick={() => setInteractive(value => !value)}>
                  <JourneyIcon kind="map" /> {interactive ? "Resume guided map" : "Explore the map"}
                </button>
                <Link href="/methodology">Open methodology</Link>
              </div>
            </DraggableJourneyCard>
          </section>
        </div>
      </div>

      <section className="journey-pricing" aria-label="BetterPlace plans">
        <article><p className="journey-kicker">For residents</p><h2>Free for everyone</h2><p>Find a neighbourhood, compare blocks, plan a walk, and report barriers.</p><Link className="btn btn-primary" href="/home">Start exploring</Link></article>
        <article><p className="journey-kicker">For teams</p><h2>For portals, retailers and cities</h2><p>Explore site selection, care access, and street repairs.</p><a className="btn btn-primary" href="#contact">Contact</a></article>
      </section>
    </main>
    <footer id="contact" className="journey-footer">
      <div><strong>BetterPlace</strong><p>OpenStreetMap (ODbL) · OpenFreeMap{hasMeteo && " · Open-Meteo"}{hasWorldPop && " · WorldPop (CC BY 4.0)"}</p></div>
      <nav aria-label="BetterPlace tools">
        <Link href="/home">Home</Link><Link href="/shops">Shops</Link><Link href="/care">Care</Link><Link href="/access">AccessLens</Link>
        <Link href="/report">Report a barrier</Link><Link href="/methodology">Methodology</Link><Link href="/explore">Explore all products</Link>
      </nav>
    </footer>
  </div>;
}
