"use client";

import { useEffect, useMemo, useState } from "react";
import type { RegionCells } from "@/contracts";
import ProvenanceTable from "@/components/ProvenanceTable";
import { computeFit } from "@/engine/fit";
import { scoreFeature } from "@/engine/scoring";
import type { LifeWeightsAiOutput } from "@/lib/ai/validator";

const LAYERS = {
  street: "Street map",
  clinics_800m: "Clinics",
  schools_800m: "Schools",
  parks_800m: "Parks",
  rail_dist_m: "Rail access",
  fit: "My fit",
} as const;
export type PreviewLayer = keyof typeof LAYERS;

const NUMBER = new Intl.NumberFormat("en", { maximumFractionDigits: 1 });

export interface FitMapOverlay {
  features: GeoJSON.Feature<GeoJSON.Point>[];
  centre?: [number, number];
}

export default function FitPreview({ region, layer, applied, onLayerChange, onMapChange }: {
  region?: RegionCells | null;
  layer: PreviewLayer;
  applied: LifeWeightsAiOutput | null;
  onLayerChange: (layer: PreviewLayer) => void;
  onMapChange: (overlay: FitMapOverlay) => void;
}) {
  const [selection, setSelection] = useState<{ id: string; criteria: LifeWeightsAiOutput | null } | null>(null);
  const fits = useMemo(() => {
    if (!region || !applied) return null;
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
    if (!region || layer === "street") return [];
    return region.cells.flatMap(cell => {
      const score = layer === "fit" ? fits?.get(cell.h3)?.score : scoreFeature(layer, cell.features[layer]);
      if (score == null || score <= 0) return [];
      return [{
        type: "Feature",
        properties: { fitIntensity: score / 100 },
        geometry: { type: "Point", coordinates: cell.centre },
      }];
    });
  }, [fits, layer, region]);

  useEffect(() => {
    if (layer === "fit" && selected) {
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
  }, [heatPoints, layer, onMapChange, selected]);

  return <div className="fit-preview" id="fit-map" role="region" aria-label="Neighbourhood map layers and results">
    <div className="fit-map-space">
      <div className="fit-map-controls">
        <div className="fit-chips" role="group" aria-label="Map layer">
          {(Object.keys(LAYERS) as PreviewLayer[]).filter(key => key !== "fit" || applied).map(key =>
            <button key={key} type="button" className="fit-chip" aria-pressed={layer === key}
              disabled={key !== "street" && !region?.cells.length} onClick={() => onLayerChange(key)}>{LAYERS[key]}</button>
          )}
        </div>
        {layer !== "street" && <div className="fit-legend"><span>Lower {layer === "fit" ? "fit" : "access"}</span><span aria-hidden="true" /><span>Higher {layer === "fit" ? "fit" : "access"}</span></div>}
        {layer !== "street" && layer !== "fit" && region?.meta.sources[layer] && <small>
          {region.meta.sources[layer]?.source} · {region.meta.sources[layer]?.date}
        </small>}
      </div>
    </div>
    {!region?.cells.length && <p className="fit-coverage fit-note" role="status">{region === undefined ? "Loading neighbourhood data…" : "Neighbourhood data could not load."}</p>}
    {layer === "fit" && applied && <div className="fit-results" aria-live="polite">
      <h2>Your best matches</h2>
      {selected && region ? <>
        <div className="fit-chips" role="group" aria-label="Best matching areas">
          {matches.map((match, index) => <button key={match.cell.h3} type="button" className="fit-chip"
            aria-pressed={selected.cell.h3 === match.cell.h3} onClick={() => setSelection({ id: match.cell.h3, criteria: applied })}>
            Area {index + 1} · {NUMBER.format(match.score)}%
          </button>)}
        </div>
        <p className="fit-note">Map cell {selected.cell.h3} · {selected.cell.centre[1].toFixed(4)}°N, {selected.cell.centre[0].toFixed(4)}°E</p>
        <ProvenanceTable cell={selected.cell} meta={region.meta} highlightKeys={selected.fit.usedFeatures} hideMissing />
        {!!selected.fit.penaltiesApplied.length && <p className="fit-note">Score adjustments: {selected.fit.penaltiesApplied
          .map(({ label, amount }) => `${label} (−${amount})`).join(", ")}.</p>}
      </> : <p className="fit-note">No mapped areas meet these priorities and limits. Review them and try again.</p>}
    </div>}
  </div>;
}
