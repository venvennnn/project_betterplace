"use client";

import React, { useEffect, useMemo, useState } from "react";
import AppShell from "@/components/AppShell";
import CityMap from "@/components/CityMap";
import InferenceBadge from "@/components/InferenceBadge";
import type {
  BarrierReport,
  InferenceSource,
  MapCellDatum,
  MapPin,
  PedestrianGraph,
  RegionCells,
} from "@/contracts";
import {
  CARE_POI_KINDS,
  estimateReachedResidents,
  placeFacilitiesWhatIf,
  resolveCarePopulationFeed,
} from "@/engine/care";
import {
  optimiseBudget,
  topBlockingBarriers,
  type BlockingBarrierImpact,
} from "@/engine/routing/planning";
import { MOBILITY_PRESETS } from "@/engine/routing/profiles";
import { invokeAiFeature } from "@/lib/ai/client";
import type {
  CareAskAiOutput,
  CareWorkOrderAiOutput,
} from "@/lib/ai/validator";
import { fetchRegionCells, fetchRegionGraph } from "@/lib/regionData";
import { fetchBarrierReports } from "@/lib/reportsStore";
import { CARE_PALETTE, UNAVAILABLE_FILL } from "@/palettes";
import { DEFAULT_REGION } from "@/regions";

const MAX_CARE_WALK_COST = 800;

export default function CarePage() {
  const [regionData, setRegionData] = useState<RegionCells | null>(null);
  const [graphData, setGraphData] = useState<PedestrianGraph | null>(null);
  const [barriers, setBarriers] = useState<BarrierReport[]>([]);
  const [cellsReason, setCellsReason] = useState<string | null>(null);
  const [graphReason, setGraphReason] = useState<string | null>(null);

  const [placeLimit, setPlaceLimit] = useState<0 | 1 | 3>(0);
  const [proposedSites, setProposedSites] = useState<[number, number][]>([]);
  const [repairBudget, setRepairBudget] = useState(5);

  const [selectedBarrier, setSelectedBarrier] =
    useState<BlockingBarrierImpact | null>(null);
  const [workOrder, setWorkOrder] = useState<CareWorkOrderAiOutput | null>(
    null
  );
  const [workOrderSource, setWorkOrderSource] =
    useState<InferenceSource>(null);
  const [workOrderLoading, setWorkOrderLoading] = useState(false);

  const [askQuestion, setAskQuestion] = useState(
    "Which street repair unlocks the most nodes for older adults?"
  );
  const [askAnswer, setAskAnswer] = useState<string | null>(null);
  const [askToolUsed, setAskToolUsed] = useState<string | null>(null);
  const [askSource, setAskSource] = useState<InferenceSource>(null);
  const [askLoading, setAskLoading] = useState(false);

  const [showColumns, setShowColumns] = useState(false);
  const [is3d, setIs3d] = useState(true);
  const [selectedCellId, setSelectedCellId] = useState<string | null>(null);

  useEffect(() => {
    fetchRegionCells(DEFAULT_REGION.id).then(({ data, reason }) => {
      setRegionData(data);
      setCellsReason(reason);
    });
    fetchRegionGraph(DEFAULT_REGION.id).then(({ data, reason }) => {
      setGraphData(data);
      setGraphReason(reason);
    });
    fetchBarrierReports(DEFAULT_REGION.id).then(({ reports }) => {
      setBarriers(reports);
    });
  }, []);

  const feedInfo = useMemo(
    () => resolveCarePopulationFeed(regionData?.cells ?? []),
    [regionData]
  );

  const mapCells: MapCellDatum[] = useMemo(() => {
    if (!regionData) return [];
    return regionData.cells.map((c) => ({
      h3: c.h3,
      centre: c.centre,
      values: {
        careValue: feedInfo.feed ? c.features[feedInfo.feed] : null,
      },
    }));
  }, [regionData, feedInfo.feed]);

  const careSitePins: MapPin[] = useMemo(() => {
    const pins: MapPin[] = [];
    if (graphData) {
      for (const poi of graphData.pois) {
        if (!CARE_POI_KINDS.includes(poi.kind)) continue;
        const pt = graphData.nodes[poi.node];
        if (!pt) continue;
        pins.push({
          id: poi.id,
          kind: "care",
          lng: pt[0],
          lat: pt[1],
          label: poi.name ?? poi.kind,
        });
      }
    }
    proposedSites.forEach(([lng, lat], idx) => {
      pins.push({
        id: `proposed-care-${idx}`,
        kind: "proposed_care",
        lng,
        lat,
        label: String(idx + 1),
      });
    });
    for (const b of barriers) {
      if (b.status === "reviewed") {
        pins.push({
          id: `care-barrier-${b.id}`,
          kind: "barrier",
          lng: b.lng,
          lat: b.lat,
          label: b.barrier_type,
        });
      }
    }
    return pins;
  }, [graphData, proposedSites, barriers]);

  const whatIf = useMemo(() => {
    if (!graphData) return null;
    return placeFacilitiesWhatIf(
      graphData,
      regionData?.cells ?? [],
      MOBILITY_PRESETS.older_adult,
      MAX_CARE_WALK_COST,
      barriers,
      proposedSites
    );
  }, [graphData, regionData, barriers, proposedSites]);

  const kerbFixRanking = useMemo(() => {
    if (!graphData) return [];
    return topBlockingBarriers(
      graphData,
      CARE_POI_KINDS,
      MOBILITY_PRESETS.older_adult,
      MAX_CARE_WALK_COST,
      barriers,
      8
    );
  }, [graphData, barriers]);

  const budgetPlan = useMemo(() => {
    if (!graphData) return null;
    return optimiseBudget(
      graphData,
      CARE_POI_KINDS,
      MOBILITY_PRESETS.older_adult,
      MAX_CARE_WALK_COST,
      barriers,
      repairBudget
    );
  }, [graphData, barriers, repairBudget]);

  function handleMapPick(lng: number, lat: number) {
    if (placeLimit === 0) return;
    setProposedSites((prev) => {
      if (prev.length >= placeLimit) {
        return [...prev.slice(1), [lng, lat]];
      }
      return [...prev, [lng, lat]];
    });
  }

  async function handleAskMap() {
    if (!askQuestion.trim()) return;
    setAskLoading(true);

    // Compute real engine tool outputs first so the model can only ground on computed values
    const q = askQuestion.toLowerCase();
    let chosenTool: CareAskAiOutput["tool"] = "coverage";
    let toolOutput: Record<string, unknown> = {};

    if (q.includes("budget") || q.includes("optim")) {
      chosenTool = "optimiseBudget";
      toolOutput = budgetPlan
        ? {
            budget: repairBudget,
            beforeCount: budgetPlan.beforeCount,
            afterCount: budgetPlan.afterCount,
            totalUnlockedNodes: budgetPlan.totalUnlockedNodes,
            selectedFixesCount: budgetPlan.selectedFixes.length,
            residentsReached: whatIf?.beforeResidents ?? null,
          }
        : { status: "graph_unavailable", residentsReached: null };
    } else if (q.includes("facility") || q.includes("clinic") || q.includes("place")) {
      chosenTool = "placeFacilities";
      toolOutput = whatIf
        ? {
            proposedCount: whatIf.proposedCount,
            beforeNodes: whatIf.beforeNodes,
            afterNodes: whatIf.afterNodes,
            gainedNodes: whatIf.gainedNodes,
            beforeResidents: whatIf.beforeResidents,
            afterResidents: whatIf.afterResidents,
          }
        : { status: "graph_unavailable", beforeResidents: null };
    } else if (q.includes("fix") || q.includes("repair") || q.includes("block") || q.includes("kerb")) {
      chosenTool = "topBlockingBarriers";
      toolOutput = {
        topFix: kerbFixRanking[0]
          ? {
              barrierType: kerbFixRanking[0].barrier.barrier_type,
              unlockedNodes: kerbFixRanking[0].unlockedNodes,
            }
          : null,
        totalCandidates: kerbFixRanking.length,
        residentsReached: whatIf?.beforeResidents ?? null,
      };
    } else {
      chosenTool = "coverage";
      toolOutput = whatIf
        ? {
            reachedNodes: whatIf.beforeNodes,
            totalNodes: whatIf.totalNodes,
            reachedResidents: whatIf.beforeResidents,
          }
        : { status: "graph_unavailable", reachedResidents: null };
    }

    const res = await invokeAiFeature<CareAskAiOutput>("care_ask", {
      input: {
        question: askQuestion,
        tool: chosenTool,
        toolResult: toolOutput,
      },
      groundingInput: toolOutput,
    });

    setAskLoading(false);
    setAskToolUsed(chosenTool);

    if (res.data && res.validationPassed) {
      setAskAnswer(res.data.answer);
      setAskSource(res.inferenceSource);
    } else {
      setAskSource(null);
      if (!graphData) {
        setAskAnswer(
          "Pedestrian graph data is unavailable, so step-free coverage cannot be computed yet. Resident counts are also unknown without a population raster."
        );
      } else {
        setAskAnswer(
          `Tool ${chosenTool} computed: ${JSON.stringify(toolOutput)} (any null values are unknown).`
        );
      }
    }
  }

  async function handleDraftWorkOrder(item: BlockingBarrierImpact) {
    setSelectedBarrier(item);
    setWorkOrderLoading(true);

    const unlockedRes = estimateReachedResidents(
      item.unlockedNodeIndices,
      graphData!,
      regionData?.cells ?? [],
      feedInfo.feed
    );

    const grounding = {
      barrierType: item.barrier.barrier_type,
      severity: item.barrier.severity,
      description: item.barrier.description,
      unlockedStreetNodes: item.unlockedNodes,
      unlockedResidents: unlockedRes.count,
      region: DEFAULT_REGION.name,
    };

    const res = await invokeAiFeature<CareWorkOrderAiOutput>(
      "care_work_order",
      {
        input: grounding,
        groundingInput: grounding,
      }
    );

    setWorkOrderLoading(false);
    if (res.data && res.validationPassed) {
      setWorkOrder(res.data);
      setWorkOrderSource(res.inferenceSource);
    } else {
      setWorkOrderSource(null);
      const resNote =
        unlockedRes.count !== null
          ? `${unlockedRes.count} residents`
          : "an unknown number of residents (population raster unavailable)";
      setWorkOrder({
        subject: `Street accessibility repair request: ${item.barrier.barrier_type} (${DEFAULT_REGION.name})`,
        body: `Dear City Engineering Team,\n\nResidents reported a ${item.barrier.severity} ${item.barrier.barrier_type} barrier ("${item.barrier.description}"). Step-free network analysis indicates repairing this location would restore pedestrian access to ${item.unlockedNodes} street nodes, reaching ${resNote}.\n\nPlease schedule an inspection and repair.`,
      });
    }
  }

  return (
    <AppShell activeProduct="care">
      <div className="map-workspace">
        <CityMap
          cells={mapCells}
          palette={CARE_PALETTE}
          valueKey="careValue"
          showColumns={showColumns}
          selectedCellId={selectedCellId}
          onSelectCell={setSelectedCellId}
          pins={careSitePins}
          onPick={handleMapPick}
          is3d={is3d}
          onToggle3d={setIs3d}
          centre={DEFAULT_REGION.centre}
          zoom={DEFAULT_REGION.zoom}
          overlay={
            <>
              <div className="map-overlay-layer">
                {/* LEFT PANEL */}
                <section
                  className="glass-panel panel-left"
                  aria-label="BetterPlace Care analysis"
                >
                  <div>
                    <p className="label-xs">
                      BetterPlace Care · {DEFAULT_REGION.name}
                    </p>
                    <h1 style={{ fontSize: 22, marginTop: 4 }}>
                      Where do older people struggle to reach care?
                    </h1>
                  </div>

                  {feedInfo.banner && (
                    <div
                      className="card-soft"
                      role="status"
                      style={{ padding: 10, fontSize: 12 }}
                    >
                      <span className="unavailable-text">{feedInfo.banner}</span>
                    </div>
                  )}

                  {(cellsReason || graphReason) && (
                    <div className="card-soft" style={{ padding: 10, fontSize: 12 }}>
                      <span className="unavailable-text">Data unavailable: </span>
                      {graphReason || cellsReason}
                    </div>
                  )}

                  {/* Facility What-If */}
                  <div className="card-soft" style={{ padding: 12, display: "flex", flexDirection: "column", gap: 8 }}>
                    <p className="label-xs">Facility what-if (click map to place)</p>
                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                      {([0, 1, 3] as const).map((cnt) => (
                        <button
                          key={cnt}
                          type="button"
                          className={`btn btn-sm ${
                            placeLimit === cnt ? "btn-primary" : "btn-secondary"
                          }`}
                          onClick={() => {
                            setPlaceLimit(cnt);
                            if (cnt === 0) setProposedSites([]);
                          }}
                        >
                          {cnt === 0 ? "Off" : `Place ${cnt}`}
                        </button>
                      ))}
                      {proposedSites.length > 0 && (
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => setProposedSites([])}
                        >
                          Clear ({proposedSites.length})
                        </button>
                      )}
                    </div>

                    {whatIf ? (
                      <div style={{ fontSize: 13 }}>
                        <div>
                          Step-free street nodes reached:{" "}
                          <strong>
                            {whatIf.beforeNodes} → {whatIf.afterNodes}
                          </strong>{" "}
                          (+{whatIf.gainedNodes} of {whatIf.totalNodes})
                        </div>
                        <div>
                          Reached residents:{" "}
                          {whatIf.afterResidents !== null ? (
                            <strong>
                              {whatIf.beforeResidents} → {whatIf.afterResidents}
                            </strong>
                          ) : (
                            <span className="unavailable-text">
                              — ({whatIf.residentReason ?? "Population unavailable"})
                            </span>
                          )}
                        </div>
                      </div>
                    ) : (
                      <p style={{ fontSize: 12, color: "var(--muted)" }}>
                        Street coverage requires <code>graph.json</code> for{" "}
                        {DEFAULT_REGION.name}.
                      </p>
                    )}
                  </div>

                  {/* Ask the Map */}
                  <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                      }}
                    >
                      <label htmlFor="care-ask" className="label-xs">
                        Ask the map
                      </label>
                      <InferenceBadge source={askSource} manualLabel="Tool output" />
                    </div>
                    <input
                      id="care-ask"
                      type="text"
                      value={askQuestion}
                      onChange={(e) => setAskQuestion(e.target.value)}
                      style={{
                        width: "100%",
                        padding: "8px 12px",
                        borderRadius: 12,
                        border: "1px solid var(--line)",
                        background: "#FFFFFF",
                        fontSize: 13,
                      }}
                    />
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={handleAskMap}
                      disabled={askLoading}
                    >
                      {askLoading ? "Running engine tool..." : "Ask the map"}
                    </button>
                    {askAnswer && (
                      <div className="card-soft" style={{ padding: 10, fontSize: 13 }}>
                        {askToolUsed && (
                          <p className="label-xs" style={{ marginBottom: 4 }}>
                            Tool: {askToolUsed}
                          </p>
                        )}
                        <p>{askAnswer}</p>
                      </div>
                    )}
                  </div>
                </section>

                {/* RIGHT PANEL: Kerb Fix List & Work-Order */}
                <aside
                  className="glass-panel panel-right"
                  aria-label="Kerb fix priorities and work orders"
                >
                  <div>
                    <p className="label-xs">Kerb &amp; barrier fix ranking</p>
                    <h2 style={{ fontSize: 18, marginTop: 2 }}>
                      Repairs unlocking the most access
                    </h2>
                  </div>

                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <label htmlFor="repair-budget" className="label-xs">
                      Budget units:
                    </label>
                    <input
                      id="repair-budget"
                      type="range"
                      min={1}
                      max={15}
                      value={repairBudget}
                      onChange={(e) => setRepairBudget(Number(e.target.value))}
                      style={{ flex: 1, accentColor: "#6645C4" }}
                    />
                    <span style={{ fontSize: 13, fontWeight: 700 }}>
                      {repairBudget}
                    </span>
                  </div>

                  {budgetPlan && (
                    <div className="card-soft" style={{ padding: 10, fontSize: 12 }}>
                      Greedy budget plan selects{" "}
                      <strong>{budgetPlan.selectedFixes.length}</strong> repairs,
                      unlocking <strong>{budgetPlan.totalUnlockedNodes}</strong>{" "}
                      street nodes.
                    </div>
                  )}

                  {kerbFixRanking.length === 0 ? (
                    <p style={{ fontSize: 13, color: "var(--muted)" }}>
                      No active blocking barriers found in the pedestrian graph yet.
                    </p>
                  ) : (
                    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                      {kerbFixRanking.map((item, idx) => {
                        const resEst = graphData
                          ? estimateReachedResidents(
                              item.unlockedNodeIndices,
                              graphData,
                              regionData?.cells ?? [],
                              feedInfo.feed
                            )
                          : { count: null, reason: "No graph" };

                        return (
                          <div
                            key={item.barrier.id}
                            style={{
                              background: "#FFF1E8",
                              border: "1px solid #F4CFB8",
                              borderRadius: 12,
                              padding: 10,
                              display: "flex",
                              flexDirection: "column",
                              gap: 4,
                            }}
                          >
                            <div
                              style={{
                                display: "flex",
                                justifyContent: "space-between",
                                fontSize: 13,
                              }}
                            >
                              <strong style={{ color: "#B4480F" }}>
                                #{idx + 1} · {item.barrier.barrier_type}
                              </strong>
                              <span>+{item.unlockedNodes} nodes</span>
                            </div>
                            <p style={{ fontSize: 12 }}>
                              Residents unlocked:{" "}
                              {resEst.count !== null
                                ? resEst.count
                                : "— (population unavailable)"}
                            </p>
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              onClick={() => handleDraftWorkOrder(item)}
                            >
                              Draft repair request
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {selectedBarrier && (
                    <div className="card-soft" style={{ padding: 12 }}>
                      <div
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          marginBottom: 6,
                        }}
                      >
                        <span className="label-xs">Work-order draft</span>
                        <InferenceBadge
                          source={workOrderSource}
                          manualLabel="Template"
                        />
                      </div>
                      {workOrderLoading ? (
                        <p style={{ fontSize: 13 }}>Drafting letter...</p>
                      ) : (
                        workOrder && (
                          <div style={{ fontSize: 13 }}>
                            <p style={{ fontWeight: 700, marginBottom: 6 }}>
                              {workOrder.subject}
                            </p>
                            <pre
                              style={{
                                whiteSpace: "pre-wrap",
                                fontFamily: "inherit",
                                margin: 0,
                              }}
                            >
                              {workOrder.body}
                            </pre>
                          </div>
                        )
                      )}
                    </div>
                  )}
                </aside>
              </div>

              <div className="glass-panel map-bottom-center">
                <span className="label-xs">
                  {feedInfo.feed === "pop65"
                    ? "Residents 65+"
                    : feedInfo.feed === "population"
                      ? "Total residents"
                      : "Population unavailable"}
                </span>
                <div style={{ display: "flex", gap: 4, alignItems: "center" }}>
                  {CARE_PALETTE.map((hex) => (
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
