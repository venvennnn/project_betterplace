# BetterPlace Data & API Contracts

This document and [`src/contracts.ts`](./src/contracts.ts) are the single source of truth for every data shape in BetterPlace. Any change to a data structure, API response, or engine output MUST be specified here and in `src/contracts.ts` before updating consuming code.

## Non-Negotiable Data Invariants

1. **Missing values are `null`**, never guessed, filled with defaults, or interpolated silently.
2. **Every feature key** in `cells.json` has a provenance entry in `meta.sources` containing `{ source, grain, date, estimated }`.
3. **Missing scores are omitted from weighted averages**, never imputed. If all weighted features are `null`, the composite score is `null`.
4. **AI never computes numbers**: AI endpoints return structured schemas (weights, tags, barrier classifications, or grounded explanations verified against engine outputs) and record `inferenceSource: "on_device" | "cloud" | null`.

---

## 1. Region Configuration (`src/regions.ts`)

```ts
interface RegionConfig {
  id: string;
  name: string;
  bbox: [number, number, number, number]; // [minLng, minLat, maxLng, maxLat]
  centre: [number, number];               // [lng, lat]
  zoom: number;
  h3Res: 8;
}
```

Seeded region:
- `id`: `"klang-valley"`
- `name`: `"Klang Valley"`
- `bbox`: `[101.45, 2.85, 101.85, 3.30]`
- `centre`: `[101.69, 3.14]`
- `zoom`: `12`
- `h3Res`: `8`

---

## 2. Pedestrian Graph (`public/data/<region>/graph.json`)

Built by `pipeline/build_graph.py` from OpenStreetMap (plus optional DEM for `grade`).

```jsonc
{
  "meta": {
    "region": "klang-valley",
    "source": "OpenStreetMap via osmnx",
    "built": "2026-12-03T00:00:00Z",
    "hasPopulation": false,
    "hasPop65": false,
    "hasGrade": false
  },
  "nodes": [[101.69, 3.14]],
  "edges": [
    {
      "id": "0_1_0",
      "u": 0,
      "v": 1,
      "len": 42.3,
      "highway": "footway",
      "surface": null,
      "steps": false,
      "incline": null,
      "width": null,
      "kerb": null,
      "wheelchair": null,
      "lit": null,
      "grade": null,
      "geometry": [[101.69, 3.14], [101.6904, 3.1401]]
    }
  ],
  "pois": [
    {
      "id": "osm:node/123",
      "kind": "hospital",
      "name": null,
      "node": 0
    }
  ]
}
```

Allowed `PoiKind` values:
`"hospital" | "clinic" | "doctors" | "pharmacy" | "school" | "park" | "bench" | "toilet" | "bus_stop" | "rail_station"`

---

## 3. H3 Cells (`public/data/<region>/cells.json`)

Built by `pipeline/build_cells.py` at H3 resolution 8.

```jsonc
{
  "meta": {
    "region": "klang-valley",
    "built": "2026-12-03T00:00:00Z",
    "h3Res": 8,
    "sources": {
      "clinics_800m": {
        "source": "OpenStreetMap",
        "grain": "point -> cell",
        "date": "2026-12-03",
        "estimated": false
      }
    }
  },
  "cells": [
    {
      "h3": "886526a6d1fffff",
      "centre": [101.69, 3.14],
      "features": {
        "population": null,
        "pop65": null,
        "clinics_800m": 3,
        "schools_800m": 1,
        "parks_800m": 2,
        "shops_800m": { "cafe": 4, "pharmacy": 1, "convenience_store": 2 },
        "rail_dist_m": 540,
        "bus_dist_m": 120,
        "air_temp_c": null,
        "pm25": null,
        "flood_proxy": null,
        "rent": null,
        "greenery": null,
        "surface_heat": null,
        "footfall": null,
        "known_surface_pct": null
      }
    }
  ]
}
```

---

## 4. Shared Map (`<CityMap>`) Contract

- **Products:** `"home" | "shops" | "care" | "access"`
- **Palettes:** 5-stop sequential color arrays (low → high)
  - Home: `["#D4EEE6", "#86D3BC", "#2AAA8C", "#127C6C", "#0B4F57"]`
  - Shops: `["#FDEFC7", "#F9CF6E", "#E8A317", "#B9740B", "#7A4705"]`
  - Care: `["#ECE6FA", "#C4B3F0", "#9376E0", "#6645C4", "#3F248C"]`
  - AccessLens: orange accent `#D9560F` for barrier pins & routes
  - Data unavailable: `"rgba(110,116,132,0.3)"`
- **Map layers:** `cells-fill` and `cells-columns` are always inserted **below** `building-3d`.
- **Props:**
  `{ cells, palette, valueKey, showColumns, selectedCellId, onSelectCell, routes, pins, onPick, is3d, overlay }`

---

## 5. Engine & Routing Contracts

- **Scoring:** `scoreFeature(feature, value) -> number | null` in `[0, 100]`. Returns `null` when input is `null`.
- **Fit:** `Fit(u, a) = sum(w_i * s'_i) / sum(w_i)` over non-null sub-scores with `s' = 100 * (s / 100)^0.85`. Returns `{ score: number | null, subScores, excludedBy, penaltiesApplied, usedFeatures }`.
- **Pareto:** `findSomewhereBetter(target, candidates, weights)` returns cells >= on all non-null weighted sub-scores and > on at least one.
- **MobilityProfile:** `{ id?, label?, avoidSteps: boolean, maxGrade: number | null, surfaceSensitivity: number, barrierSensitivity: number, speedMps: number }`.
- **Barrier presence:** Beta posterior `alpha / (alpha + beta)` starting at `Beta(2, 1)`.
- **Shop scoring:** Uses real features only (`population` when non-null, same-kind competition within 800m, `rail_dist_m`/`bus_dist_m`, optional `pop65` for older customers). `footfall` and `rent` are omitted when `null`.

---

## 6. Barrier Reports & Verification (Supabase)

- **BarrierType:** `"broken_pavement" | "missing_ramp" | "steep_slope" | "obstruction" | "no_crossing" | "inaccessible_entrance" | "no_seating" | "no_footpath" | "flooding_drain" | "other"`
- **BarrierSeverity:** `"low" | "medium" | "high" | "blocking"`
- **BarrierStatus:** `"open" | "reviewed" | "fixed" | "rejected"`
- Only `"reviewed"` reports affect routing; `"fixed"` or `"rejected"` do not penalize edges (or use Beta posterior from verifications).

---

## 7. AI Route (`/api/ai/[feature]`)

- `inferenceSource: "on_device" | "cloud" | null`
- Supported features: `"life_weights"`, `"tradeoff_explain"`, `"shop_tags"`, `"care_ask"`, `"care_work_order"`, `"barrier_parse"`, `"mobility_profile"`, `"route_directions"`.
- Numeric validator rejects any explanation introducing digits not present in the input payload.
