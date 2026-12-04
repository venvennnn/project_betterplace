"use client";

import { useMemo, useState } from "react";
import { cellToBoundary, cellToLatLng } from "h3-js";
import type { H3Cell, RegionCells } from "@/contracts";
import ProvenanceTable from "@/components/ProvenanceTable";
import { computeFit } from "@/engine/fit";
import { scoreFeature } from "@/engine/scoring";
import type { LifeWeightsAiOutput } from "@/lib/ai/validator";

const LAYERS = {
  clinics_800m: "Clinics",
  schools_800m: "Schools",
  parks_800m: "Parks",
  rail_dist_m: "Rail access",
  fit: "My fit",
} as const;
export type PreviewLayer = keyof typeof LAYERS;

const COLORS = ["#e0e9e6", "#c9e9df", "#7bcdb4", "#25a98f", "#127c6c", "#0b4f57"];
const NO_SCORE = "#ebeae7";
const NUMBER = new Intl.NumberFormat("en", { maximumFractionDigits: 1 });

function project(lng: number, lat: number) {
  return [(lng - 101) * 2000, (4 - lat) * 2000] as const;
}

function buildGeometry(cells: H3Cell[]) {
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  const paths = cells.map(cell => {
    const points = cellToBoundary(cell.h3, true).map(([lng, lat]) => {
      const [x, y] = project(lng!, lat!);
      left = Math.min(x, left);
      right = Math.max(x, right);
      top = Math.min(y, top);
      bottom = Math.max(y, bottom);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    });
    return { cell, path: `M${points.join("L")}Z` };
  });
  return { paths, box: `${left - 8} ${top - 8} ${right - left + 16} ${bottom - top + 16}` };
}

export default function FitPreview({ region, layer, applied, onLayerChange }: {
  region?: RegionCells | null;
  layer: PreviewLayer;
  applied: LifeWeightsAiOutput | null;
  onLayerChange: (layer: PreviewLayer) => void;
}) {
  const [selection, setSelection] = useState<{ id: string; criteria: LifeWeightsAiOutput | null } | null>(null);
  const geometry = useMemo(() => region?.cells.length ? buildGeometry(region.cells) : null, [region]);
  const fits = useMemo(() => {
    if (!region || !applied) return null;
    const limits = applied.hardLimits.flatMap(limit => limit.mode === "exclude" && limit.op !== "require_non_null"
      ? [limit, { ...limit, op: "require_non_null" as const }]
      : [limit]);
    return new Map(region.cells.map(cell => [cell.h3, computeFit(cell.features, applied.weights, limits)]));
  }, [region, applied]);
  const matches = useMemo(() => {
    if (!geometry || !fits) return [];
    return geometry.paths.flatMap(({ cell, path }) => {
      const fit = fits.get(cell.h3);
      return fit?.score != null ? [{ cell, path, fit, score: fit.score }] : [];
    }).sort((a, b) => b.score - a.score).slice(0, 3);
  }, [fits, geometry]);
  const selected = matches.find(match => selection?.criteria === applied && match.cell.h3 === selection.id) ?? matches[0];
  const location = selected ? cellToLatLng(selected.cell.h3) : null;
  const marker = location ? project(location[1], location[0]) : null;

  const fills = useMemo(() => {
    const byColor = new Map<string, string[]>();
    for (const { cell, path } of geometry?.paths ?? []) {
      const score = layer === "fit" ? fits?.get(cell.h3)?.score : scoreFeature(layer, cell.features[layer]);
      const color = score == null ? NO_SCORE : COLORS[Math.min(COLORS.length - 1, Math.floor(score / 17))]!;
      const group = byColor.get(color) ?? [];
      group.push(path);
      byColor.set(color, group);
    }
    return Array.from(byColor, ([color, paths]) => ({ color, path: paths.join("") }));
  }, [fits, geometry, layer]);

  return <div className="fit-preview" id="fit-map" aria-label="Kuala Lumpur neighbourhood map">
    <div className="fit-preview-surface">
      {geometry && <svg viewBox={geometry.box} className="fit-hex-map" role="img"
        aria-label={`${LAYERS[layer]} by neighbourhood in Kuala Lumpur`}>
        <g key={layer} className="fit-hex-layer">
          {fills.map(({ color, path }) => <path key={color} d={path} fill={color} stroke="#f4f8f6" strokeWidth=".85" />)}
        </g>
        {layer === "fit" && selected && marker && <g key={selected.cell.h3} className="fit-location">
          <path d={selected.path} fill="none" stroke="#102124" strokeWidth="2.8" />
          <circle cx={marker[0]} cy={marker[1]} r="9" fill="none" stroke="#fff" strokeWidth="2" />
          <circle cx={marker[0]} cy={marker[1]} r="4" fill="#102124" stroke="#fff" strokeWidth="1.5" />
        </g>}
      </svg>}
      <div className="fit-city-label"><span aria-hidden="true" /> Kuala Lumpur</div>
      <div className="fit-map-controls">
        <div className="fit-chips" role="group" aria-label="Map layer">
          {(Object.keys(LAYERS) as PreviewLayer[]).filter(key => key !== "fit" || applied).map(key =>
            <button key={key} type="button" className="fit-chip" aria-pressed={layer === key}
              disabled={!geometry} onClick={() => onLayerChange(key)}>{LAYERS[key]}</button>
          )}
        </div>
        <div className="fit-legend"><span>Lower {layer === "fit" ? "fit" : "access"}</span><span aria-hidden="true" /><span>Higher {layer === "fit" ? "fit" : "access"}</span></div>
        {layer !== "fit" && region?.meta.sources[layer] && <small>
          {region.meta.sources[layer]?.source} · {region.meta.sources[layer]?.date}
        </small>}
      </div>
    </div>
    {!geometry && <p className="fit-note" role="status">{region === undefined ? "Loading the Kuala Lumpur map…" : "The Kuala Lumpur map could not load."}</p>}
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
