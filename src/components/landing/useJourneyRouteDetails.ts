import { useEffect } from "react";
import type { Map as MapLibreMap, MapMouseEvent, Marker } from "maplibre-gl";
import type { BarrierReport, MobilityProfile } from "@/contracts";
import type { RouteResult } from "@/engine/routing/dijkstra";

export const ROUTE_COLORS = ["#2545c8", "#087960", "#a7420e", "#812e9c"] as const;
type ComparisonRoute = { route: RouteResult; profile: MobilityProfile; color: string };

export function useJourneyRouteDetails(
  map: MapLibreMap | null,
  active: boolean,
  routes: ComparisonRoute[],
  reports?: BarrierReport[],
) {
  useEffect(() => {
    if (!map || !active || !routes.length) return;
    let cancelled = false;
    let dispose: (() => void) | undefined;

    void import("maplibre-gl").then(({ Marker, Popup }) => {
      if (cancelled) return;
      const popup = new Popup({ closeButton: false, maxWidth: "260px", className: "journey-map-popup" });
      let currentProfile: string | undefined;
      const clear = () => {
        currentProfile = undefined;
        map.getCanvas().style.cursor = "";
        popup.remove();
      };
      const show = (event: MapMouseEvent) => {
        const id = map.getLayer("journey-route")
          ? map.queryRenderedFeatures(event.point, { layers: ["journey-route"] })[0]?.properties?.profile
          : undefined;
        const selected = routes.find(({ profile }) => profile.id === id);
        if (!selected) { clear(); return; }
        const { profile, route } = selected;
        if (id !== currentProfile) {
          const detail = document.createElement("div");
          const name = document.createElement("strong");
          name.textContent = profile.label ?? "Walking";
          const metrics = document.createElement("div");
          const minutes = route.totalDistanceM / profile.speedMps / 60;
          metrics.textContent = `${minutes.toFixed(1)} min · ${Math.round(route.totalDistanceM)} m · ${profile.speedMps} m/s`;
          const steps = document.createElement("div");
          steps.textContent = `Edges with stairs: ${route.steps.filter(step => step.steps).length}`;
          detail.append(name, metrics, steps);
          popup.setDOMContent(detail);
          currentProfile = id;
        }
        map.getCanvas().style.cursor = "pointer";
        popup.setLngLat(event.lngLat);
        if (!popup.isOpen()) popup.addTo(map);
      };

      const markers: Marker[] = [];
      const edgeIds = new Set(routes.flatMap(({ route }) => route.edgeIds));
      const nearbyReports = reports?.filter(report => report.edge_id && edgeIds.has(report.edge_id)) ?? [];
      const addMarker = (lngLat: [number, number], label: string, report?: BarrierReport) => {
        const button = document.createElement("button");
        button.className = "journey-report-marker";
        button.type = "button";
        button.textContent = report ? "⚠️" : "📍";
        button.setAttribute("aria-label", label);
        const details = document.createElement("div");
        const heading = document.createElement("strong");
        heading.textContent = label;
        const description = document.createElement("p");
        description.textContent = report?.description ?? "Notice a hole, broken pavement, or another obstacle? Share it with AccessLens.";
        details.append(heading, description);
        if (!report) {
          const link = document.createElement("a");
          link.href = "/report";
          link.textContent = "Report a barrier";
          details.append(link);
        }
        const marker = new Marker({ element: button }).setLngLat(lngLat);
        marker.setPopup(new Popup({ offset: 22, className: "journey-map-popup" }).setDOMContent(details));
        markers.push(marker.addTo(map));
      };
      for (const report of nearbyReports) {
        addMarker([report.lng, report.lat], `Resident report: ${report.barrier_type.replaceAll("_", " ")}`, report);
      }
      if (!nearbyReports.length) {
        const path = routes[0]!.route.coordinates;
        const midpoint = path[Math.floor(path.length / 2)]!;
        addMarker(midpoint, "Report an issue on this route");
      }
      map.on("mousemove", show);
      map.on("click", show);
      map.getCanvas().addEventListener("mouseleave", clear);
      dispose = () => {
        map.off("mousemove", show);
        map.off("click", show);
        map.getCanvas().removeEventListener("mouseleave", clear);
        clear();
        markers.forEach(marker => marker.remove());
      };
    });
    return () => { cancelled = true; dispose?.(); };
  }, [active, map, reports, routes]);
}
