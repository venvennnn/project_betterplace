"use client";

import { useEffect, useMemo, useState } from "react";
import type { RegionCells } from "@/contracts";
import ProvenanceTable from "@/components/ProvenanceTable";
import { computeFit } from "@/engine/fit";
import type { LifeWeightsAiOutput } from "@/lib/ai/validator";
import { cellSource } from "./journeyData";

const NUMBER = new Intl.NumberFormat("en", { maximumFractionDigits: 1 });

export interface FitMapOverlay {
  features: GeoJSON.Feature<GeoJSON.Point>[];
  centre?: [number, number];
}

export default function FitPreview({ region, applied, onMapChange }: {
  region?: RegionCells | null;
  applied: LifeWeightsAiOutput;
  onMapChange: (overlay: FitMapOverlay) => void;
}) {
  const [selection, setSelection] = useState<{ id: string; criteria: LifeWeightsAiOutput } | null>(null);
  const fits = useMemo(() => {
    if (!region) return null;
    const limits = applied.hardLimits.flatMap(limit => limit.mode === "exclude" && limit.op !== "require_non_null"
      ? [limit, { ...limit, op: "require_non_null" as const }]
      : [limit]);
    return new Map(region.cells.map(cell => [cell.h3, computeFit(cell.features, applied.weights, limits)]));
  }, [region, applied]);
  const matches = useMemo(() => {
    if (!region || !fits) return [];
    return region.cells.flatMap(cell => {
      const fit = fits.get(cell.h3);
      return fit?.score != null ? [{ cell, fit, score: fit.score }] : [];
    }).sort((a, b) => b.score - a.score).slice(0, 3);
  }, [fits, region]);
  const selected = matches.find(match => selection?.criteria === applied && match.cell.h3 === selection.id) ?? matches[0];

  const heatPoints = useMemo((): GeoJSON.Feature<GeoJSON.Point>[] => {
    if (!region || !fits) return [];
    return region.cells.flatMap(cell => {
      const score = fits.get(cell.h3)?.score;
      if (score == null || score <= 0) return [];
      return [{
        type: "Feature",
        properties: { fitIntensity: score / 100 },
        geometry: { type: "Point", coordinates: cell.centre },
      }];
    });
  }, [fits, region]);

  useEffect(() => {
    if (selected) {
      onMapChange({
        features: [...heatPoints, {
          type: "Feature",
          properties: { color: "#127c6c", name: `${NUMBER.format(selected.score)}% fit` },
          geometry: { type: "Point", coordinates: selected.cell.centre },
        }],
        centre: selected.cell.centre,
      });
    } else {
      onMapChange({ features: heatPoints });
    }
  }, [heatPoints, onMapChange, selected]);

  return <div className="fit-preview" id="fit-map">
    <section className="fit-results" aria-labelledby="fit-results-title" aria-live="polite">
      <h2 id="fit-results-title">Your best matches</h2>
      {selected && region ? <>
        <div className="fit-legend"><span>Lower fit</span><span aria-hidden="true" /><span>Higher fit</span></div>
        <div className="fit-chips" role="group" aria-label="Best matching areas">
          {matches.map((match, index) => <button key={match.cell.h3} type="button" className="fit-chip"
            aria-pressed={selected.cell.h3 === match.cell.h3} onClick={() => setSelection({ id: match.cell.h3, criteria: applied })}>
            Area {index + 1} · {NUMBER.format(match.score)}%
          </button>)}
        </div>
        <p className="fit-note">{cellSource(region, selected.fit.usedFeatures, "Regional open data")}</p>
        <details>
          <summary>See source data</summary>
          <ProvenanceTable cell={selected.cell} meta={region.meta} highlightKeys={selected.fit.usedFeatures} hideMissing />
        </details>
        {!!selected.fit.penaltiesApplied.length && <p className="fit-note">Score adjustments: {selected.fit.penaltiesApplied
          .map(({ label, amount }) => `${label} (−${amount})`).join(", ")}.</p>}
      </> : <p className="fit-note">No mapped areas meet these priorities and limits. Review them and try again.</p>}
    </section>
  </div>;
}
