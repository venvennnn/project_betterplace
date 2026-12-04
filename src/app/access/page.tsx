"use client";

import React, { useEffect, useMemo, useState } from "react";
import AppShell from "@/components/AppShell";
import BarrierReportFlow from "@/components/BarrierReportFlow";
import CityMap from "@/components/CityMap";
import InferenceBadge from "@/components/InferenceBadge";
import type {
  BarrierReport,
  InferenceSource,
  MapCellDatum,
  MapPin,
  MobilityPresetId,
  MobilityProfile,
  PedestrianGraph,
  RegionCells,
  RouteLine,
} from "@/contracts";
import { barrierPresenceProbability } from "@/engine/routing/barriers";
import { runRoutingWorker } from "@/engine/routing/client";
import { findNearestNode, type RouteResult } from "@/engine/routing/dijkstra";
import {
  MOBILITY_PRESETS,
  SHORTEST_WALK_PROFILE,
} from "@/engine/routing/profiles";
import { estimateTravelTime } from "@/engine/routing/travelTime";
import { invokeAiFeature } from "@/lib/ai/client";
import type {
  MobilityProfileAiOutput,
  RouteDirectionsAiOutput,
} from "@/lib/ai/validator";
import { fetchRegionCells, fetchRegionGraph } from "@/lib/regionData";
import {
  fetchBarrierReports,
  submitVerificationVote,
} from "@/lib/reportsStore";
import { signInAnonymously } from "@/lib/supabase";
import { ACCESS_PALETTE, UNAVAILABLE_FILL } from "@/palettes";
import { DEFAULT_REGION } from "@/regions";

type PickMode = "none" | "from" | "to" | "report";

export default function AccessPage() {
  const [regionData, setRegionData] = useState<RegionCells | null>(null);
  const [graphData, setGraphData] = useState<PedestrianGraph | null>(null);
  const [graphReason, setGraphReason] = useState<string | null>(null);
  const [barriers, setBarriers] = useState<BarrierReport[]>([]);
  const [votedIds, setVotedIds] = useState<Record<string, boolean>>({});

  const [pickMode, setPickMode] = useState<PickMode>("none");
  const [fromPt, setFromPt] = useState<[number, number]>(DEFAULT_REGION.centre);
  const [toPt, setToPt] = useState<[number, number]>([
    DEFAULT_REGION.centre[0] + 0.008,
    DEFAULT_REGION.centre[1] + 0.006,
  ]);
  const [reportPt, setReportPt] = useState<[number, number]>(
    DEFAULT_REGION.centre
  );

  const [presetId, setPresetId] = useState<MobilityPresetId>("wheelchair");
  const [profile, setProfile] = useState<MobilityProfile>(
    MOBILITY_PRESETS.wheelchair
  );
  const [profilePrompt, setProfilePrompt] = useState("");
  const [draftProfile, setDraftProfile] = useState<MobilityProfile | null>(null);
  const [profileSource, setProfileSource] = useState<InferenceSource>(null);
  const [profileMsg, setProfileMsg] = useState<string | null>(null);

  const [accessibleRoute, setAccessibleRoute] = useState<RouteResult | null>(
    null
  );
  const [shortestRoute, setShortestRoute] = useState<RouteResult | null>(null);
  const [spokenSteps, setSpokenSteps] = useState<string[]>([]);
  const [directionsSource, setDirectionsSource] =
    useState<InferenceSource>(null);

  const [rightTab, setRightTab] = useState<"barriers" | "report">("barriers");
  const [showColumns, setShowColumns] = useState(false);
  const [is3d, setIs3d] = useState(true);
  const [selectedCellId, setSelectedCellId] = useState<string | null>(null);
  const [voteFeedback, setVoteFeedback] = useState<string | null>(null);

  useEffect(() => {
    fetchRegionCells(DEFAULT_REGION.id).then(({ data }) => setRegionData(data));
    fetchRegionGraph(DEFAULT_REGION.id).then(({ data, reason }) => {
      setGraphData(data);
      setGraphReason(reason);
    });
    fetchBarrierReports(DEFAULT_REGION.id).then(({ reports }) =>
      setBarriers(reports)
    );
  }, []);

  // Recompute accessible vs shortest routes in Web Worker when inputs change
  useEffect(() => {
    if (!graphData) {
      setAccessibleRoute(null);
      setShortestRoute(null);
      return;
    }

    const startNode = findNearestNode(graphData, fromPt[0], fromPt[1]);
    const endNode = findNearestNode(graphData, toPt[0], toPt[1]);
    if (startNode === null || endNode === null) return;

    let cancelled = false;
    Promise.all([
      runRoutingWorker<RouteResult>({
        type: "route",
        graph: graphData,
        startNode,
        endNode,
        profile,
        barriers,
      }),
      runRoutingWorker<RouteResult>({
        type: "route",
        graph: graphData,
        startNode,
        endNode,
        profile: SHORTEST_WALK_PROFILE,
        barriers: [],
      }),
    ]).then(([acc, sh]) => {
      if (cancelled) return;
      setAccessibleRoute(acc);
      setShortestRoute(sh);
    });

    return () => {
      cancelled = true;
    };
  }, [graphData, fromPt, toPt, profile, barriers]);

  const travelEst = useMemo(
    () => estimateTravelTime(fromPt, toPt, profile, accessibleRoute),
    [fromPt, toPt, profile, accessibleRoute]
  );

  const shortestEst = useMemo(
    () =>
      estimateTravelTime(
        fromPt,
        toPt,
        SHORTEST_WALK_PROFILE,
        shortestRoute
      ),
    [fromPt, toPt, shortestRoute]
  );

  const routeLines: RouteLine[] = useMemo(() => {
    const lines: RouteLine[] = [];
    if (shortestRoute?.found) {
      lines.push({
        id: "shortest",
        kind: "shortest",
        coordinates: shortestRoute.coordinates,
        label: "Shortest route",
      });
    }
    if (accessibleRoute?.found) {
      lines.push({
        id: "accessible",
        kind: "accessible",
        coordinates: accessibleRoute.coordinates,
        label: "Accessible route",
      });
      accessibleRoute.uncertainSegments.forEach((seg, idx) => {
        lines.push({
          id: `uncertain-${idx}`,
          kind: "uncertain",
          coordinates: seg,
        });
      });
    }
    return lines;
  }, [accessibleRoute, shortestRoute]);

  const mapCells: MapCellDatum[] = useMemo(() => {
    if (!regionData) return [];
    return regionData.cells.map((c) => ({
      h3: c.h3,
      centre: c.centre,
      values: { known_surface_pct: c.features.known_surface_pct },
    }));
  }, [regionData]);

  const barrierPins: MapPin[] = useMemo(
    () =>
      barriers.map((b) => ({
        id: b.id,
        kind: "barrier",
        lng: b.lng,
        lat: b.lat,
        label: `${b.barrier_type} (${b.status})`,
      })),
    [barriers]
  );

  function handleMapPick(lng: number, lat: number) {
    const rLng = Math.round(lng * 1e6) / 1e6;
    const rLat = Math.round(lat * 1e6) / 1e6;
    if (pickMode === "from") {
      setFromPt([rLng, rLat]);
      setPickMode("none");
    } else if (pickMode === "to") {
      setToPt([rLng, rLat]);
      setPickMode("none");
    } else if (pickMode === "report") {
      setReportPt([rLng, rLat]);
      setRightTab("report");
      setPickMode("none");
    }
  }

  async function handleParseProfile() {
    if (!profilePrompt.trim()) return;
    setProfileMsg(null);
    const res = await invokeAiFeature<MobilityProfileAiOutput>(
      "mobility_profile",
      { input: { text: profilePrompt } }
    );
    if (res.data && res.validationPassed) {
      setDraftProfile(res.data.profile);
      setProfileSource(res.inferenceSource);
    } else {
      setProfileSource(null);
      setProfileMsg(
        res.error || "AI profile parsing unavailable. Select a preset above."
      );
    }
  }

  async function handleSpeakDirections() {
    const rawSteps = accessibleRoute?.found
      ? accessibleRoute.steps.map((s, idx) => ({
          step: idx + 1,
          highway: s.highway || "path",
          distanceM: Math.round(s.distanceM),
          uncertain: s.uncertain,
        }))
      : [
          {
            step: 1,
            highway: "estimated direct corridor",
            distanceM: Math.round(travelEst.distanceM),
            uncertain: true,
          },
        ];

    const res = await invokeAiFeature<RouteDirectionsAiOutput>(
      "route_directions",
      {
        input: { steps: rawSteps },
        groundingInput: { steps: rawSteps },
      }
    );

    const lines =
      res.data && res.validationPassed
        ? res.data.steps
        : rawSteps.map(
            (s) =>
              `Step ${s.step}: follow ${s.highway} for ${s.distanceM} metres${
                s.uncertain ? " (surface data uncertain)" : ""
              }.`
          );

    setDirectionsSource(res.data && res.validationPassed ? res.inferenceSource : null);
    setSpokenSteps(lines);

    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(lines.join(" "));
      window.speechSynthesis.speak(utter);
    }
  }

  async function handleVerify(report: BarrierReport, vote: "still_there" | "fixed") {
    if (votedIds[report.id]) return;
    setVoteFeedback(null);
    const auth = await signInAnonymously();
    if (!auth.userId) {
      setVoteFeedback(
        auth.error || "Sign in with Supabase to submit barrier verifications."
      );
      return;
    }

    const res = await submitVerificationVote(report.id, auth.userId, vote);
    if (res.ok) {
      setVotedIds((prev) => ({ ...prev, [report.id]: true }));
      setBarriers((prev) =>
        prev.map((b) =>
          b.id === report.id
            ? {
                ...b,
                still_there_count:
                  vote === "still_there"
                    ? b.still_there_count + 1
                    : b.still_there_count,
                fixed_count:
                  vote === "fixed" ? b.fixed_count + 1 : b.fixed_count,
              }
            : b
        )
      );
      setVoteFeedback("Verification recorded.");
    } else {
      setVoteFeedback(res.error || "Could not record verification.");
    }
  }

  return (
    <AppShell activeProduct="access">
      <div className="map-workspace">
        <CityMap
          cells={mapCells}
          palette={ACCESS_PALETTE}
          valueKey="known_surface_pct"
          showColumns={showColumns}
          selectedCellId={selectedCellId}
          onSelectCell={setSelectedCellId}
          routes={routeLines}
          pins={barrierPins}
          onPick={handleMapPick}
          is3d={is3d}
          onToggle3d={setIs3d}
          centre={DEFAULT_REGION.centre}
          zoom={DEFAULT_REGION.zoom}
          overlay={
            <>
              <div className="map-overlay-layer">
                {/* LEFT PANEL: Routing & Mobility Profile */}
                <section
                  className="glass-panel panel-left"
                  aria-label="AccessLens route planner"
                >
                  <div>
                    <p className="label-xs">AccessLens · {DEFAULT_REGION.name}</p>
                    <h1 style={{ fontSize: 22, marginTop: 4 }}>
                      What blocks people on the street?
                    </h1>
                  </div>

                  {graphReason && (
                    <div className="card-soft" style={{ padding: 10, fontSize: 12 }}>
                      <span className="unavailable-text">Data unavailable: </span>
                      {graphReason}
                    </div>
                  )}

                  {/* From / To pickers */}
                  <div className="card-soft" style={{ padding: 12, display: "flex", flexDirection: "column", gap: 8 }}>
                    <span className="label-xs">Route endpoints</span>
                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                      <button
                        type="button"
                        className={`btn btn-sm ${
                          pickMode === "from" ? "btn-primary" : "btn-secondary"
                        }`}
                        onClick={() =>
                          setPickMode(pickMode === "from" ? "none" : "from")
                        }
                      >
                        {pickMode === "from" ? "Click map for Start..." : "Pick Start"}
                      </button>
                      <button
                        type="button"
                        className={`btn btn-sm ${
                          pickMode === "to" ? "btn-primary" : "btn-secondary"
                        }`}
                        onClick={() =>
                          setPickMode(pickMode === "to" ? "none" : "to")
                        }
                      >
                        {pickMode === "to" ? "Click map for End..." : "Pick Destination"}
                      </button>
                    </div>
                    <div style={{ fontSize: 12, color: "var(--muted)" }}>
                      From: {fromPt[0].toFixed(4)}, {fromPt[1].toFixed(4)} → To:{" "}
                      {toPt[0].toFixed(4)}, {toPt[1].toFixed(4)}
                    </div>
                  </div>

                  {/* Mobility profile presets + AI */}
                  <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                    <span className="label-xs">Mobility profile</span>
                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                      {(
                        Object.keys(MOBILITY_PRESETS) as MobilityPresetId[]
                      ).map((id) => (
                        <button
                          key={id}
                          type="button"
                          className={`btn btn-sm ${
                            presetId === id ? "btn-primary" : "btn-secondary"
                          }`}
                          onClick={() => {
                            setPresetId(id);
                            setProfile(MOBILITY_PRESETS[id]);
                            setDraftProfile(null);
                            setProfileSource(null);
                          }}
                        >
                          {MOBILITY_PRESETS[id].label}
                        </button>
                      ))}
                    </div>

                    <div style={{ display: "flex", gap: 6 }}>
                      <input
                        type="text"
                        aria-label="Describe mobility needs"
                        value={profilePrompt}
                        onChange={(e) => setProfilePrompt(e.target.value)}
                        placeholder="e.g. Electric wheelchair, no steps, smooth pavement"
                        style={{
                          flex: 1,
                          padding: "8px 10px",
                          borderRadius: 10,
                          border: "1px solid var(--line)",
                          background: "#FFFFFF",
                          fontSize: 13,
                        }}
                      />
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={handleParseProfile}
                      >
                        Set
                      </button>
                    </div>

                    {draftProfile && (
                      <div className="card-soft" style={{ padding: 10, fontSize: 12 }}>
                        <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 4 }}>
                          <strong>Confirm custom profile</strong>
                          <InferenceBadge source={profileSource} />
                        </div>
                        <p style={{ marginBottom: 6 }}>
                          Avoid steps: {String(draftProfile.avoidSteps)} · Max grade:{" "}
                          {draftProfile.maxGrade ?? "any"}% · Speed:{" "}
                          {draftProfile.speedMps} m/s
                        </p>
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={() => {
                            setProfile(draftProfile);
                            setDraftProfile(null);
                          }}
                        >
                          Save profile
                        </button>
                      </div>
                    )}

                    {profileMsg && (
                      <p className="unavailable-text">{profileMsg}</p>
                    )}
                  </div>

                  {/* Route Comparison */}
                  <div className="card" style={{ padding: 12, display: "flex", flexDirection: "column", gap: 6 }}>
                    <span className="label-xs">Accessible vs shortest</span>
                    <div style={{ fontSize: 13 }}>
                      <strong style={{ color: "var(--route-blue)" }}>
                        Accessible ({profile.label ?? "Custom"}):
                      </strong>{" "}
                      {Math.round(travelEst.distanceM)} m · {travelEst.minutes} min{" "}
                      <span className="source-tag">{travelEst.label}</span>
                    </div>
                    <div style={{ fontSize: 13, color: "var(--muted)" }}>
                      <strong>Shortest:</strong>{" "}
                      {Math.round(shortestEst.distanceM)} m · {shortestEst.minutes} min{" "}
                      <span className="source-tag">{shortestEst.label}</span>
                    </div>

                    {accessibleRoute?.hasUncertainEdges && (
                      <p className="unavailable-text" role="status">
                        Some of this route has no accessibility data
                      </p>
                    )}
                    {accessibleRoute && !accessibleRoute.found && (
                      <p className="unavailable-text" role="status">
                        No step-free path found under current barrier &amp; slope limits.
                      </p>
                    )}

                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={handleSpeakDirections}
                    >
                      Speak directions
                    </button>

                    {spokenSteps.length > 0 && (
                      <div style={{ fontSize: 12, marginTop: 4 }}>
                        <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 4 }}>
                          <span className="label-xs">Step-by-step</span>
                          <InferenceBadge
                            source={directionsSource}
                            manualLabel="Engine steps"
                          />
                        </div>
                        <ol style={{ margin: 0, paddingLeft: 16 }}>
                          {spokenSteps.map((s, i) => (
                            <li key={i}>{s}</li>
                          ))}
                        </ol>
                      </div>
                    )}
                  </div>
                </section>

                {/* RIGHT PANEL: Barriers & In-Map Report */}
                <aside
                  className="glass-panel panel-right"
                  aria-label="Street barriers and reports"
                >
                  <div style={{ display: "flex", gap: 8 }}>
                    <button
                      type="button"
                      className={`btn btn-sm ${
                        rightTab === "barriers" ? "btn-primary" : "btn-secondary"
                      }`}
                      onClick={() => setRightTab("barriers")}
                    >
                      Barriers ({barriers.length})
                    </button>
                    <button
                      type="button"
                      className={`btn btn-sm ${
                        rightTab === "report" ? "btn-primary" : "btn-secondary"
                      }`}
                      onClick={() => setRightTab("report")}
                    >
                      Report a barrier
                    </button>
                    <button
                      type="button"
                      className={`btn btn-sm ${
                        pickMode === "report" ? "btn-barrier" : "btn-secondary"
                      }`}
                      onClick={() =>
                        setPickMode(pickMode === "report" ? "none" : "report")
                      }
                    >
                      {pickMode === "report" ? "Click map..." : "Pick on map"}
                    </button>
                  </div>

                  {rightTab === "report" ? (
                    <BarrierReportFlow
                      initialLng={reportPt[0]}
                      initialLat={reportPt[1]}
                      graph={graphData}
                      onSubmitted={(r) => {
                        setBarriers((prev) => [r, ...prev]);
                      }}
                    />
                  ) : (
                    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                      {voteFeedback && (
                        <p className="label-xs" role="status">
                          {voteFeedback}
                        </p>
                      )}
                      {barriers.length === 0 ? (
                        <p style={{ fontSize: 13, color: "var(--muted)" }}>
                          No barrier reports loaded for {DEFAULT_REGION.name}. Use
                          &ldquo;Report a barrier&rdquo; to submit one.
                        </p>
                      ) : (
                        barriers.map((b) => {
                          const prob = barrierPresenceProbability(
                            b.still_there_count,
                            b.fixed_count
                          );
                          return (
                            <div
                              key={b.id}
                              style={{
                                background: "#FFF1E8",
                                border: "1px solid #F4CFB8",
                                borderRadius: 12,
                                padding: 10,
                                display: "flex",
                                flexDirection: "column",
                                gap: 6,
                              }}
                            >
                              <div
                                style={{
                                  display: "flex",
                                  justifyContent: "space-between",
                                  alignItems: "center",
                                }}
                              >
                                <strong style={{ color: "#B4480F", fontSize: 13 }}>
                                  {b.barrier_type} · {b.severity}
                                </strong>
                                <span className="source-tag">{b.status}</span>
                              </div>
                              <p style={{ fontSize: 13 }}>{b.description}</p>
                              <div
                                style={{
                                  fontSize: 12,
                                  color: "var(--muted)",
                                  display: "flex",
                                  justifyContent: "space-between",
                                }}
                              >
                                <span>
                                  Presence prob: {Math.round(prob * 100)}% (
                                  {b.still_there_count} still there /{" "}
                                  {b.fixed_count} fixed)
                                </span>
                                {b.offline_queued && (
                                  <span className="unavailable-text">
                                    Saved offline · will sync
                                  </span>
                                )}
                              </div>
                              <div style={{ display: "flex", gap: 6 }}>
                                <button
                                  type="button"
                                  className="btn btn-secondary btn-sm"
                                  disabled={Boolean(votedIds[b.id])}
                                  onClick={() => handleVerify(b, "still_there")}
                                >
                                  Still there
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-secondary btn-sm"
                                  disabled={Boolean(votedIds[b.id])}
                                  onClick={() => handleVerify(b, "fixed")}
                                >
                                  Fixed
                                </button>
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>
                  )}
                </aside>
              </div>

              <div className="glass-panel map-bottom-center">
                <span className="label-xs">Known surface %</span>
                <div style={{ display: "flex", gap: 4, alignItems: "center" }}>
                  {ACCESS_PALETTE.map((hex) => (
                    <span
                      key={hex}
                      style={{
                        width: 16,
                        height: 10,
                        borderRadius: 4,
                        background: hex,
                        display: "inline-block",
                      }}
                    />
                  ))}
                  <span
                    style={{
                      width: 16,
                      height: 10,
                      borderRadius: 4,
                      background: UNAVAILABLE_FILL,
                      display: "inline-block",
                      marginLeft: 6,
                    }}
                  />
                </div>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setShowColumns((v) => !v)}
                >
                  {showColumns ? "Columns: On" : "Columns: Off"}
                </button>
              </div>
            </>
          }
        />
      </div>
    </AppShell>
  );
}
