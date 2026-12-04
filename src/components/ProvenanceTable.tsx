import React from "react";
import type {
  CellsMeta,
  H3Cell,
  NumericFeatureKey,
} from "@/contracts";
import { ALL_NUMERIC_FEATURES } from "@/engine/fit";
import { SCORING_SPECS } from "@/engine/scoring";

interface ProvenanceTableProps {
  cell: H3Cell;
  meta: CellsMeta;
  highlightKeys?: NumericFeatureKey[];
  hideMissing?: boolean;
}

export function formatFeatureValue(
  key: NumericFeatureKey,
  val: number | null
): string {
  if (val === null || val === undefined || !Number.isFinite(val)) {
    return "Data unavailable";
  }
  if (key.endsWith("_dist_m")) return `${Math.round(val)} m`;
  if (key.endsWith("_pct")) return `${val.toFixed(1)}%`;
  if (key === "air_temp_c" || key === "surface_heat") return `${val.toFixed(1)} °C`;
  if (key === "pm25") return `${val.toFixed(1)} µg/m³`;
  return String(Math.round(val * 100) / 100);
}

export default function ProvenanceTable({
  cell,
  meta,
  highlightKeys,
  hideMissing = false,
}: ProvenanceTableProps) {
  const keysToShow =
    highlightKeys && highlightKeys.length > 0
      ? highlightKeys
      : ALL_NUMERIC_FEATURES;

  return (
    <div style={{ overflowX: "auto" }}>
      <table className="data-table">
        <thead>
          <tr>
            <th>Feature</th>
            <th>Value</th>
            <th>Source · Grain · Date</th>
          </tr>
        </thead>
        <tbody>
          {keysToShow.map((key) => {
            const spec = SCORING_SPECS[key];
            const val = cell.features[key];
            const prov = meta.sources[key];
            const isMissing = val === null || val === undefined;
            if (hideMissing && (isMissing || !Number.isFinite(val))) return null;

            return (
              <tr key={key}>
                <td>{spec.label}</td>
                <td>
                  {isMissing ? (
                    <span className="unavailable-text">Data unavailable</span>
                  ) : (
                    <strong>{formatFeatureValue(key, val)}</strong>
                  )}
                </td>
                <td style={{ fontSize: 12, color: "var(--muted)" }}>
                  {prov
                    ? `${prov.source} · ${prov.grain} · ${prov.date}${
                        prov.estimated ? " · Estimated" : ""
                      }`
                    : hideMissing ? null : "Data unavailable"}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
