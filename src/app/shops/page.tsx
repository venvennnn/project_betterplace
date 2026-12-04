"use client";

import React, { useEffect, useMemo, useState } from "react";
import AppShell from "@/components/AppShell";
import CityMap from "@/components/CityMap";
import InferenceBadge from "@/components/InferenceBadge";
import type {
  InferenceSource,
  MapCellDatum,
  MapPin,
  RegionCells,
} from "@/contracts";
import { rankShopSites } from "@/engine/shops";
import { invokeAiFeature } from "@/lib/ai/client";
import type { ShopTagsAiOutput } from "@/lib/ai/validator";
import { fetchRegionCells } from "@/lib/regionData";
import { SHOPS_PALETTE, UNAVAILABLE_FILL } from "@/palettes";
import { DEFAULT_REGION } from "@/regions";

const QUICK_SHOP_TAGS = ["cafe", "bakery", "pharmacy", "convenience", "laundry"];

export default function ShopsPage() {
  const [regionData, setRegionData] = useState<RegionCells | null>(null);
  const [dataReason, setDataReason] = useState<string | null>(null);

  const [shopPrompt, setShopPrompt] = useState("Specialty coffee and pastry cafe");
  const [proposedTags, setProposedTags] = useState<string[] | null>(null);
  const [confirmedTags, setConfirmedTags] = useState<string[]>(["cafe"]);
  const [customTagInput, setCustomTagInput] = useState("cafe");
  const [nearTransit, setNearTransit] = useState(true);
  const [forOlderCustomers, setForOlderCustomers] = useState(false);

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

  useEffect(() => {
    fetchRegionCells(DEFAULT_REGION.id).then(({ data, reason }) => {
      setRegionData(data);
      setDataReason(reason);
    });
  }, []);

  async function handleMapShopTags() {
    if (!shopPrompt.trim()) return;
    setAiLoading(true);
    setAiMessage(null);
    const res = await invokeAiFeature<ShopTagsAiOutput>("shop_tags", {
      input: { description: shopPrompt },
    });
    setAiLoading(false);

    if (res.data && res.validationPassed) {
      setProposedTags(res.data.tags);
      setAiSource(res.inferenceSource);
    } else {
      setAiSource(null);
      setAiMessage(
        res.error ||
          "Tag suggestion unavailable. Pick or enter OpenStreetMap shop tags directly below."
      );
    }
  }

  function confirmProposedTags() {
    if (!proposedTags) return;
    setConfirmedTags(proposedTags);
    setCustomTagInput(proposedTags.join(", "));
    setProposedTags(null);
  }

  function applyManualTags(val: string) {
    setCustomTagInput(val);
    const parsed = val
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    setConfirmedTags(parsed);
  }

  const rankedSites = useMemo(() => {
    if (!regionData) return [];
    return rankShopSites(regionData.cells, {
      tags: confirmedTags,
      nearTransit,
      forOlderCustomers,
    });
  }, [regionData, confirmedTags, nearTransit, forOlderCustomers]);

  const mapCells: MapCellDatum[] = useMemo(() => {
    return rankedSites.map((site) => ({
      h3: site.cell.h3,
      centre: site.cell.centre,
      values: { shopScore: site.score },
    }));
  }, [rankedSites]);

  const topPins: MapPin[] = useMemo(() => {
    return rankedSites
      .filter((s) => s.score !== null)
      .slice(0, 10)
      .map((site) => ({
        id: `shop-${site.cell.h3}`,
        kind: "shop",
        lng: site.cell.centre[0],
        lat: site.cell.centre[1],
        label: site.letter,
      }));
  }, [rankedSites]);

  const missingFeedBanner = useMemo(() => {
    if (!regionData || regionData.cells.length === 0) {
      return "Footfall and rent: data unavailable here.";
    }
    const missing: string[] = [];
    const hasFootfall = regionData.cells.some((c) => c.features.footfall !== null);
    const hasRent = regionData.cells.some((c) => c.features.rent !== null);
    const hasPop = regionData.cells.some((c) => c.features.population !== null);
    const hasPop65 = regionData.cells.some((c) => c.features.pop65 !== null);
    if (!hasFootfall) missing.push("footfall");
    if (!hasRent) missing.push("rent");
    if (!hasPop) missing.push("population");
    if (forOlderCustomers && !hasPop65) missing.push("65+ resident count");
    if (missing.length === 0) return null;
    const formatted =
      missing[0]!.charAt(0).toUpperCase() + missing[0]!.slice(1);
    const rest = missing.slice(1);
    const listText =
      rest.length > 0 ? `${formatted} and ${rest.join(", ")}` : formatted;
    return `${listText}: data unavailable here`;
  }, [regionData, forOlderCustomers]);

  return (
    <AppShell activeProduct="shops">
      <div className="map-workspace">
        <CityMap
          cells={mapCells}
          palette={SHOPS_PALETTE}
          valueKey="shopScore"
          showColumns={showColumns}
          selectedCellId={selectedCellId}
          onSelectCell={setSelectedCellId}
          pins={topPins}
          is3d={is3d}
          onToggle3d={setIs3d}
          centre={DEFAULT_REGION.centre}
          zoom={DEFAULT_REGION.zoom}
          flyTo={flyTo}
          overlay={
            <>
              <div className="map-overlay-layer">
                {/* LEFT PANEL: Input */}
                <section
                  className="glass-panel panel-left"
                  aria-label="BetterPlace Shops input"
                >
                  <div>
                    <p className="label-xs">
                      BetterPlace Shops · {DEFAULT_REGION.name}
                    </p>
                    <h1 style={{ fontSize: 22, marginTop: 4 }}>
                      Where should I open a shop?
                    </h1>
                  </div>

                  {dataReason && (
                    <div className="card-soft" style={{ padding: 12, fontSize: 13 }}>
                      <span className="unavailable-text">Data unavailable: </span>
                      {dataReason}
                    </div>
                  )}

                  {missingFeedBanner && (
                    <div
                      className="card-soft"
                      role="status"
                      style={{ padding: 10, fontSize: 12 }}
                    >
                      <span className="unavailable-text">{missingFeedBanner}</span>
                    </div>
                  )}

                  <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                      }}
                    >
                      <label htmlFor="shop-kind" className="label-xs">
                        What kind of shop?
                      </label>
                      <InferenceBadge source={aiSource} manualLabel="OSM tags" />
                    </div>
                    <input
                      id="shop-kind"
                      type="text"
                      value={shopPrompt}
                      onChange={(e) => setShopPrompt(e.target.value)}
                      placeholder="e.g. Neighbourhood pharmacy or coffee roaster"
                      style={{
                        width: "100%",
                        padding: "10px 12px",
                        borderRadius: 12,
                        border: "1px solid var(--line)",
                        background: "#FFFFFF",
                        fontSize: 14,
                      }}
                    />
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={handleMapShopTags}
                      disabled={aiLoading}
                    >
                      {aiLoading ? "Mapping to OSM tags..." : "Map to OSM tags"}
                    </button>

                    {proposedTags && (
                      <div className="card-soft" style={{ padding: 10, fontSize: 13 }}>
                        <p style={{ marginBottom: 6 }}>
                          Proposed OSM tags:{" "}
                          <strong>{proposedTags.join(", ")}</strong>
                        </p>
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={confirmProposedTags}
                        >
                          Confirm tags
                        </button>
                      </div>
                    )}

                    {aiMessage && (
                      <p className="unavailable-text" role="status">
                        {aiMessage}
                      </p>
                    )}
                  </div>

                  <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                    <label htmlFor="confirmed-tags" className="label-xs">
                      Confirmed OSM tags (comma-separated)
                    </label>
                    <input
                      id="confirmed-tags"
                      type="text"
                      value={customTagInput}
                      onChange={(e) => applyManualTags(e.target.value)}
                      style={{
                        width: "100%",
                        padding: "8px 12px",
                        borderRadius: 12,
                        border: "1px solid var(--line)",
                        background: "#FFFFFF",
                        fontSize: 13,
                      }}
                    />
                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                      {QUICK_SHOP_TAGS.map((tag) => (
                        <button
                          key={tag}
                          type="button"
                          className={`btn btn-sm ${
                            confirmedTags.includes(tag)
                              ? "btn-primary"
                              : "btn-secondary"
                          }`}
                          onClick={() => applyManualTags(tag)}
                        >
                          {tag}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                    <p className="label-xs">Priorities</p>
                    <label
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 8,
                        fontSize: 14,
                        cursor: "pointer",
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={nearTransit}
                        onChange={(e) => setNearTransit(e.target.checked)}
                      />
                      Near transit (rail &amp; bus)
                    </label>
                    <label
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 8,
                        fontSize: 14,
                        cursor: "pointer",
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={forOlderCustomers}
                        onChange={(e) => setForOlderCustomers(e.target.checked)}
                      />
                      For older customers (uses 65+ count if available)
                    </label>
                  </div>
                </section>

                {/* RIGHT PANEL: Ranked Sites */}
                <aside
                  className="glass-panel panel-right"
                  aria-label="Ranked candidate shop sites"
                >
                  <div>
                    <p className="label-xs">Ranked candidate sites</p>
                    <h2 style={{ fontSize: 18, marginTop: 2 }}>
                      {rankedSites.length > 0
                        ? `Top sites for ${confirmedTags.join(", ") || "shop"}`
                        : "No cell data loaded"}
                    </h2>
                  </div>

                  {rankedSites.length === 0 ? (
                    <p style={{ fontSize: 13, color: "var(--muted)" }}>
                      Load region cells for {DEFAULT_REGION.name} to rank candidate
                      locations.
                    </p>
                  ) : (
                    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                      {rankedSites.slice(0, 12).map((site) => (
                        <button
                          key={site.cell.h3}
                          type="button"
                          onClick={() => {
                            setSelectedCellId(site.cell.h3);
                            setFlyTo({
                              lng: site.cell.centre[0],
                              lat: site.cell.centre[1],
                              zoom: 14,
                            });
                          }}
                          style={{
                            textAlign: "left",
                            background:
                              selectedCellId === site.cell.h3
                                ? "#FFF8E8"
                                : "#FFFFFF",
                            border: "1px solid var(--line)",
                            borderRadius: 14,
                            padding: 12,
                            cursor: "pointer",
                            display: "flex",
                            flexDirection: "column",
                            gap: 4,
                          }}
                        >
                          <div
                            style={{
                              display: "flex",
                              justifyContent: "space-between",
                              alignItems: "center",
                            }}
                          >
                            <strong style={{ color: "#8A5608" }}>
                              Site {site.letter} · {site.cell.h3.slice(0, 10)}
                            </strong>
                            <span style={{ fontWeight: 700 }}>
                              {site.score !== null ? `${Math.round(site.score)}/100` : "—"}
                            </span>
                          </div>
                          <p style={{ fontSize: 13, color: "var(--body)" }}>
                            {site.reason}
                          </p>
                          <span className="source-tag" style={{ alignSelf: "flex-start" }}>
                            OpenStreetMap · point → cell
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </aside>
              </div>

              <div className="glass-panel map-bottom-center">
                <span className="label-xs">Site score</span>
                <div style={{ display: "flex", gap: 4, alignItems: "center" }}>
                  {SHOPS_PALETTE.map((hex) => (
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
