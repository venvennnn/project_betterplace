"use client";

import React, { useEffect, useMemo, useState } from "react";
import AppShell from "@/components/AppShell";
import CityMap from "@/components/CityMap";
import FitRing from "@/components/FitRing";
import InferenceBadge from "@/components/InferenceBadge";
import ProvenanceTable, { formatFeatureValue } from "@/components/ProvenanceTable";
import type {
  FeatureWeights,
  FitResult,
  H3Cell,
  HardLimit,
  InferenceSource,
  MapCellDatum,
  NumericFeatureKey,
  RegionCells,
} from "@/contracts";
import { ALL_NUMERIC_FEATURES, computeFit } from "@/engine/fit";
import { HOME_PRESETS } from "@/engine/homePresets";
import { findSomewhereBetter, type ParetoCandidate } from "@/engine/pareto";
import { SCORING_SPECS } from "@/engine/scoring";
import { invokeAiFeature } from "@/lib/ai/client";
import type {
  LifeWeightsAiOutput,
  TradeoffExplainAiOutput,
} from "@/lib/ai/validator";
import { fetchRegionCells } from "@/lib/regionData";
import { HOME_PALETTE, UNAVAILABLE_FILL } from "@/palettes";
import { DEFAULT_REGION } from "@/regions";

const DEFAULT_PRESET = HOME_PRESETS[0]!;

export default function HomeProductPage() {
  const [regionData, setRegionData] = useState<RegionCells | null>(null);
  const [dataReason, setDataReason] = useState<string | null>(null);

  const [activePresetId, setActivePresetId] = useState<string | null>(
    DEFAULT_PRESET.id
  );
  const [lifeSentence, setLifeSentence] = useState(DEFAULT_PRESET.sentence);
  const [weights, setWeights] = useState<FeatureWeights>(DEFAULT_PRESET.weights);
  const [draftWeights, setDraftWeights] = useState<FeatureWeights | null>(null);
  const [draftLimits, setDraftLimits] = useState<HardLimit[] | null>(null);
  const [hardLimits, setHardLimits] = useState<HardLimit[]>(
    DEFAULT_PRESET.hardLimits
  );
  const [followUps, setFollowUps] = useState<string[]>([]);
  const [aiSource, setAiSource] = useState<InferenceSource>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiMessage, setAiMessage] = useState<string | null>(null);

  const [showColumns, setShowColumns] = useState(false);
  const [is3d, setIs3d] = useState(true);
  const [selectedCellId, setSelectedCellId] = useState<string | null>(null);
  const [flyTo, setFlyTo] = useState<{
    lng: number;
    lat: number;
    zoom?: number;
  } | null>(null);

  const [tradeoffLine, setTradeoffLine] = useState<string | null>(null);
  const [tradeoffSource, setTradeoffSource] = useState<InferenceSource>(null);

  const [paretoResults, setParetoResults] = useState<ParetoCandidate[] | null>(
    null
  );
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [showCompare, setShowCompare] = useState(false);

  useEffect(() => {
    fetchRegionCells(DEFAULT_REGION.id).then(({ data, reason }) => {
      setRegionData(data);
      setDataReason(reason);
      if (data && data.cells.length > 0 && !selectedCellId) {
        setSelectedCellId(data.cells[0]!.h3);
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const activeWeights = draftWeights ?? weights;
  const activeLimits = draftLimits ?? hardLimits;

  const fitsByCell = useMemo(() => {
    const map = new Map<string, FitResult>();
    if (!regionData) return map;
    for (const cell of regionData.cells) {
      map.set(cell.h3, computeFit(cell.features, weights, hardLimits));
    }
    return map;
  }, [regionData, weights, hardLimits]);

  const mapCells: MapCellDatum[] = useMemo(() => {
    if (!regionData) return [];
    return regionData.cells.map((c) => ({
      h3: c.h3,
      centre: c.centre,
      values: {
        fit: fitsByCell.get(c.h3)?.score ?? null,
      },
    }));
  }, [regionData, fitsByCell]);

  const featureHasAnyData = useMemo(() => {
    const res: Partial<Record<NumericFeatureKey, boolean>> = {};
    if (!regionData || regionData.cells.length === 0) return res;
    for (const key of ALL_NUMERIC_FEATURES) {
      res[key] = regionData.cells.some(
        (c) => c.features[key] !== null && c.features[key] !== undefined
      );
    }
    return res;
  }, [regionData]);

  const selectedCell: H3Cell | null = useMemo(() => {
    if (!regionData || !selectedCellId) return null;
    return regionData.cells.find((c) => c.h3 === selectedCellId) ?? null;
  }, [regionData, selectedCellId]);

  const selectedFit: FitResult | null = useMemo(() => {
    if (!selectedCell) return null;
    return fitsByCell.get(selectedCell.h3) ?? null;
  }, [selectedCell, fitsByCell]);

  useEffect(() => {
    setParetoResults(null);
    if (!selectedCell || !selectedFit) {
      setTradeoffLine(null);
      setTradeoffSource(null);
      return;
    }

    const groundingPayload = {
      h3: selectedCell.h3,
      score: selectedFit.score,
      usedFeatures: selectedFit.usedFeatures.map((k) => ({
        feature: k,
        value: selectedCell.features[k],
        subScore: selectedFit.subScores[k],
      })),
      excludedBy: selectedFit.excludedBy,
      penaltiesApplied: selectedFit.penaltiesApplied,
    };

    let cancelled = false;
    invokeAiFeature<TradeoffExplainAiOutput>("tradeoff_explain", {
      input: groundingPayload,
      groundingInput: groundingPayload,
    }).then((res) => {
      if (cancelled) return;
      if (res.data && res.validationPassed) {
        setTradeoffLine(res.data.summary);
        setTradeoffSource(res.inferenceSource);
      } else {
        setTradeoffSource(null);
        if (selectedFit.score === null) {
          setTradeoffLine("No scored open-data features are available for this cell.");
        } else {
          const topUsed = selectedFit.usedFeatures
            .slice(0, 2)
            .map(
              (k) =>
                `${SCORING_SPECS[k].label}: ${formatFeatureValue(
                  k,
                  selectedCell.features[k]
                )}`
            )
            .join(" · ");
          setTradeoffLine(
            `Fit ${Math.round(selectedFit.score)}/100 based on ${topUsed || "available features"}.`
          );
        }
      }
    });

    return () => {
      cancelled = true;
    };
  }, [selectedCell, selectedFit]);

  function applyPreset(presetId: string) {
    const preset = HOME_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setActivePresetId(preset.id);
    setLifeSentence(preset.sentence);
    setWeights(preset.weights);
    setHardLimits(preset.hardLimits);
    setDraftWeights(null);
    setDraftLimits(null);
    setFollowUps([]);
    setAiSource(null);
    setAiMessage(null);
  }

  async function handleParseLife() {
    if (!lifeSentence.trim()) return;
    setAiLoading(true);
    setAiMessage(null);
    const res = await invokeAiFeature<LifeWeightsAiOutput>("life_weights", {
      input: { sentence: lifeSentence },
    });
    setAiLoading(false);

    if (res.data && res.validationPassed) {
      setDraftWeights(res.data.weights);
      setDraftLimits(res.data.hardLimits);
      setFollowUps(res.data.followUps.slice(0, 2));
      setAiSource(res.inferenceSource);
      setActivePresetId(null);
    } else {
      setAiSource(null);
      setAiMessage(
        res.error ||
          "AI weight parsing is unavailable right now. Adjust the sliders below manually."
      );
    }
  }

  function handleSaveDraft() {
    if (draftWeights) setWeights(draftWeights);
    if (draftLimits) setHardLimits(draftLimits);
    setDraftWeights(null);
    setDraftLimits(null);
  }

  function handleVoiceInput() {
    const w = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        start: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        start: () => void;
      };
    };
    const Speech = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (!Speech) {
      setAiMessage("Voice input is not supported in this browser.");
      return;
    }
    const rec = new Speech();
    rec.lang = "en-US";
    rec.onresult = (e) => {
      const text = e.results?.[0]?.[0]?.transcript;
      if (text) setLifeSentence(text);
    };
    rec.start();
  }

  function handleWeightSlider(key: NumericFeatureKey, val: number) {
    if (draftWeights) {
      setDraftWeights({ ...draftWeights, [key]: val });
    } else {
      setActivePresetId(null);
      setWeights((prev) => ({ ...prev, [key]: val }));
    }
  }

  function handleFindBetter() {
    if (!selectedCell || !regionData) return;
    const better = findSomewhereBetter(
      selectedCell,
      regionData.cells,
      weights,
      hardLimits
    );
    setParetoResults(better.slice(0, 5));
  }

  function toggleCompare(h3: string) {
    setCompareIds((prev) => {
      if (prev.includes(h3)) return prev.filter((id) => id !== h3);
      if (prev.length >= 4) return [...prev.slice(1), h3];
      return [...prev, h3];
    });
  }

  const compareCells = useMemo(() => {
    if (!regionData) return [];
    return compareIds
      .map((id) => regionData.cells.find((c) => c.h3 === id))
      .filter((c): c is H3Cell => Boolean(c));
  }, [compareIds, regionData]);

  const anyGreeneryData = Boolean(
    selectedCell && selectedCell.features.greenery !== null
  );

  const visibleWeightKeys = ALL_NUMERIC_FEATURES.filter(
    (k) => (activeWeights[k] ?? 0) > 0 || k === "clinics_800m" || k === "parks_800m" || k === "rail_dist_m" || k === "rent"
  );

  return (
    <AppShell activeProduct="home">
      <div className="map-workspace">
        <CityMap
          cells={mapCells}
          palette={HOME_PALETTE}
          valueKey="fit"
          showColumns={showColumns}
          selectedCellId={selectedCellId}
          onSelectCell={setSelectedCellId}
          is3d={is3d}
          onToggle3d={setIs3d}
          centre={DEFAULT_REGION.centre}
          zoom={DEFAULT_REGION.zoom}
          flyTo={flyTo}
          overlay={
            <>
              <div className="map-overlay-layer">
                {/* LEFT PANEL */}
                <section
                  className="glass-panel panel-left"
                  aria-label="BetterPlace Home preferences"
                >
                  <div>
                    <p className="label-xs">BetterPlace Home · {DEFAULT_REGION.name}</p>
                    <h1 style={{ fontSize: 22, marginTop: 4 }}>
                      Where should we live?
                    </h1>
                  </div>

                  {dataReason && (
                    <div
                      className="card-soft"
                      style={{ padding: 12, fontSize: 13 }}
                      role="status"
                    >
                      <span className="unavailable-text">Data unavailable: </span>
                      {dataReason}
                    </div>
                  )}

                  {/* Presets */}
                  <div>
                    <p className="label-xs" style={{ marginBottom: 6 }}>
                      Household presets
                    </p>
                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                      {HOME_PRESETS.map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          className={`btn btn-sm ${
                            activePresetId === p.id ? "btn-primary" : "btn-secondary"
                          }`}
                          onClick={() => applyPreset(p.id)}
                        >
                          {p.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* AI Life Sentence */}
                  <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                      }}
                    >
                      <label htmlFor="life-sentence" className="label-xs">
                        Your life
                      </label>
                      <InferenceBadge source={aiSource} manualLabel="Weights" />
                    </div>
                    <textarea
                      id="life-sentence"
                      rows={3}
                      value={lifeSentence}
                      onChange={(e) => setLifeSentence(e.target.value)}
                      placeholder="Two kids, one uses a wheelchair. Office near the city centre. A clinic we can reach without stairs."
                      style={{
                        width: "100%",
                        padding: 10,
                        borderRadius: 12,
                        border: "1px solid var(--line)",
                        background: "#FFFFFF",
                        fontSize: 13,
                      }}
                    />
                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={handleParseLife}
                        disabled={aiLoading}
                      >
                        {aiLoading ? "Thinking..." : "Turn into weights"}
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={handleVoiceInput}
                      >
                        Speak
                      </button>
                      {draftWeights && (
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={handleSaveDraft}
                        >
                          Save weights
                        </button>
                      )}
                    </div>

                    {followUps.length > 0 && (
                      <div className="card-soft" style={{ padding: 10, fontSize: 12 }}>
                        <p className="label-xs" style={{ marginBottom: 4 }}>
                          Follow-ups (max 2)
                        </p>
                        <ul style={{ margin: 0, paddingLeft: 16 }}>
                          {followUps.map((q) => (
                            <li key={q}>{q}</li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {aiMessage && (
                      <p className="unavailable-text" role="status">
                        {aiMessage}
                      </p>
                    )}
                  </div>

                  {/* Weight Sliders with source tags */}
                  <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                    <p className="label-xs">
                      {draftWeights ? "Review proposed weights" : "Priority weights"}
                    </p>
                    {visibleWeightKeys.map((key) => {
                      const spec = SCORING_SPECS[key];
                      const w = activeWeights[key] ?? 0;
                      const prov = regionData?.meta.sources[key];
                      const noData =
                        regionData !== null &&
                        (!featureHasAnyData[key] ||
                          Boolean(prov?.source.startsWith("Data unavailable")));

                      return (
                        <div key={key} style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                          <div
                            style={{
                              display: "flex",
                              justifyContent: "space-between",
                              alignItems: "center",
                              gap: 8,
                            }}
                          >
                            <label htmlFor={`w-${key}`} style={{ fontSize: 13, fontWeight: 600 }}>
                              {spec.label}
                            </label>
                            {noData ? (
                              <span className="unavailable-text">Data unavailable</span>
                            ) : (
                              <span className="source-tag">
                                {prov ? prov.source : "Open data"}
                              </span>
                            )}
                          </div>
                          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                            <input
                              id={`w-${key}`}
                              type="range"
                              min={0}
                              max={1}
                              step={0.05}
                              value={w}
                              onChange={(e) =>
                                handleWeightSlider(key, Number(e.target.value))
                              }
                              style={{ flex: 1, accentColor: "#127C6C" }}
                            />
                            <span style={{ fontSize: 12, width: 32, textAlign: "right" }}>
                              {Math.round(w * 100)}%
                            </span>
                          </div>
                        </div>
                      );
                    })}

                    {activeLimits.length > 0 && (
                      <div style={{ fontSize: 12, color: "var(--muted)" }}>
                        <span className="label-xs">Limits: </span>
                        {activeLimits.map((l) => l.label).join(" · ")}
                      </div>
                    )}
                  </div>
                </section>

                {/* RIGHT PANEL (SELECTED CELL) */}
                {selectedCell && selectedFit && regionData && (
                  <aside
                    className="glass-panel panel-right"
                    aria-label="Selected neighbourhood details"
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
                      <FitRing score={selectedFit.score} />
                      <div style={{ flex: 1 }}>
                        <p className="label-xs">Cell {selectedCell.h3}</p>
                        <h2 style={{ fontSize: 18, marginTop: 2 }}>
                          {selectedFit.score !== null
                            ? `Fit ${Math.round(selectedFit.score)} / 100`
                            : "Fit unavailable"}
                        </h2>
                        {selectedFit.excludedBy.length > 0 && (
                          <p className="unavailable-text">
                            Excluded by: {selectedFit.excludedBy.join(", ")}
                          </p>
                        )}
                        {selectedFit.penaltiesApplied.length > 0 && (
                          <p style={{ fontSize: 12, color: "var(--barrier-text)" }}>
                            Penalties:{" "}
                            {selectedFit.penaltiesApplied
                              .map((p) => `${p.label} (-${p.amount})`)
                              .join(", ")}
                          </p>
                        )}
                      </div>
                    </div>

                    {tradeoffLine && (
                      <div className="card-soft" style={{ padding: 12, fontSize: 13 }}>
                        <div
                          style={{
                            display: "flex",
                            justifyContent: "space-between",
                            marginBottom: 4,
                          }}
                        >
                          <span className="label-xs">Trade-off</span>
                          <InferenceBadge source={tradeoffSource} manualLabel="Engine" />
                        </div>
                        <p>{tradeoffLine}</p>
                      </div>
                    )}

                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={handleFindBetter}
                      >
                        Find somewhere better
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => toggleCompare(selectedCell.h3)}
                      >
                        {compareIds.includes(selectedCell.h3)
                          ? "In compare"
                          : `Compare (2–4)${compareIds.length ? ` · ${compareIds.length}` : ""}`}
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        disabled={!anyGreeneryData}
                        title={
                          anyGreeneryData
                            ? "Find a similar cell with higher greenery"
                            : "Greenery data unavailable"
                        }
                      >
                        {anyGreeneryData
                          ? "Similar but greener"
                          : "Greenery data unavailable"}
                      </button>
                    </div>

                    {compareIds.length >= 2 && (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => setShowCompare((v) => !v)}
                      >
                        {showCompare
                          ? "Hide side-by-side comparison"
                          : `Open comparison (${compareIds.length} cells)`}
                      </button>
                    )}

                    {paretoResults && (
                      <div className="card-soft" style={{ padding: 12 }}>
                        <p className="label-xs" style={{ marginBottom: 6 }}>
                          Better on at least one weighted score, no worse on others
                        </p>
                        {paretoResults.length === 0 ? (
                          <p style={{ fontSize: 13 }}>
                            No strictly dominating cell found for your active non-null weights.
                          </p>
                        ) : (
                          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                            {paretoResults.map((cand) => (
                              <button
                                key={cand.cell.h3}
                                type="button"
                                className="btn btn-secondary btn-sm"
                                style={{ justifyContent: "space-between" }}
                                onClick={() => {
                                  setSelectedCellId(cand.cell.h3);
                                  setFlyTo({
                                    lng: cand.cell.centre[0],
                                    lat: cand.cell.centre[1],
                                    zoom: 14,
                                  });
                                }}
                              >
                                <span>{cand.cell.h3.slice(0, 10)}</span>
                                <span>
                                  Fit{" "}
                                  {cand.fit.score !== null
                                    ? Math.round(cand.fit.score)
                                    : "—"}
                                </span>
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    <ProvenanceTable
                      cell={selectedCell}
                      meta={regionData.meta}
                    />
                  </aside>
                )}
              </div>

              {/* Side-by-side Compare Drawer */}
              {showCompare && compareCells.length >= 2 && regionData && (
                <div
                  className="glass-panel"
                  role="dialog"
                  aria-label="Compare neighbourhoods"
                  style={{
                    position: "absolute",
                    left: 16,
                    right: 16,
                    bottom: 68,
                    zIndex: 30,
                    padding: 18,
                    maxHeight: "60dvh",
                    overflow: "auto",
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      marginBottom: 12,
                    }}
                  >
                    <h2 style={{ fontSize: 18 }}>
                      Compare {compareCells.length} neighbourhoods
                    </h2>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => setShowCompare(false)}
                    >
                      Close
                    </button>
                  </div>
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Metric</th>
                        {compareCells.map((c) => (
                          <th key={c.h3}>{c.h3.slice(0, 10)}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      <tr>
                        <td>
                          <strong>Fit score</strong>
                        </td>
                        {compareCells.map((c) => {
                          const s = fitsByCell.get(c.h3)?.score ?? null;
                          return (
                            <td key={c.h3}>
                              <strong>{s !== null ? Math.round(s) : "—"}</strong>
                            </td>
                          );
                        })}
                      </tr>
                      {ALL_NUMERIC_FEATURES.map((key) => (
                        <tr key={key}>
                          <td>{SCORING_SPECS[key].label}</td>
                          {compareCells.map((c) => (
                            <td key={c.h3}>
                              {formatFeatureValue(key, c.features[key])}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {/* Bottom centre legend & Columns toggle */}
              <div className="glass-panel map-bottom-center">
                <span className="label-xs">Fit</span>
                <div style={{ display: "flex", gap: 4, alignItems: "center" }}>
                  <span className="label-xs">0</span>
                  {HOME_PALETTE.map((hex) => (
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
                  <span className="label-xs">100</span>
                  <span
                    title="Data unavailable"
                    style={{
                      width: 16,
                      height: 10,
                      borderRadius: 4,
                      background: UNAVAILABLE_FILL,
                      display: "inline-block",
                      marginLeft: 6,
                    }}
                  />
                  <span className="label-xs">Unavailable</span>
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
