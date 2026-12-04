# BetterPlace

**One map of the city. Every question about where.**

BetterPlace answers four location questions from one shared 3D map engine, deterministic scoring library, and resident street-barrier network:

| Product | Route | Question it answers | Who uses it |
|---|---|---|---|
| **BetterPlace Home** | `/home` | Where should we live? | Households, property portals, employers relocating staff |
| **BetterPlace Shops** | `/shops` | Where should I open a shop? | Shop owners, developers, franchises |
| **BetterPlace Care** | `/care` | Where do older people struggle to reach care? | Aged-care operators, insurers, cities |
| **AccessLens** | `/access` & `/report` | What blocks people on the street? | Wheelchair users, parents with prams, cities |

Core principles:
- **No invented numbers:** Missing values stay `null` in data files and display `"—"` or `"Data unavailable"` in the UI. Missing scores are omitted from weighted averages, never imputed.
- **AI never computes a number:** Gemini (or Chrome's on-device Prompt API when available) translates natural language into structured preferences/reports and explains engine-computed results. Digit validators reject ungrounded numbers.
- **Full provenance:** Every metric shows its source, grain, date, and whether it is estimated.

---

## Running the Web App

```bash
npm install
cp .env.example .env.local
npm run dev
```

Verify types, unit tests, production build, and Playwright smoke tests:

```bash
npm run typecheck
npm test
npm run build
npx playwright test
```

Append `?debug=1` to any URL to inspect the last 20 AI calls (`feature`, `inferenceSource`, latency, and validation status).

---

## Running the Data Pipeline

The Python 3.11+ pipeline builds `public/data/<region>/graph.json` and `public/data/<region>/cells.json` at H3 resolution 8.

```bash
pip install -r pipeline/requirements.txt

# 1. Pedestrian walking graph from OpenStreetMap
python -m pipeline.build_graph --region klang-valley

# 2. H3 res-8 cell features from OpenStreetMap + Open-Meteo
python -m pipeline.build_cells --region klang-valley --graph public/data/klang-valley/graph.json
```

Optional elevation and population rasters:

```bash
python -m pipeline.build_graph --region klang-valley --dem path/to/dem.tif
python -m pipeline.build_cells \
  --region klang-valley \
  --graph public/data/klang-valley/graph.json \
  --worldpop path/to/population.tif \
  --worldpop65 path/to/population_65plus.tif \
  --dem path/to/dem.tif
```

Run pipeline tests (fixture-based, no network required):

```bash
python -m pytest -v
```

---

## Environment Variables

Copy `.env.example` to `.env.local` (never commit real keys):

| Variable | Purpose |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase project URL for barrier reports, verifications, and anonymous auth |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase anon public key |
| `SUPABASE_SERVICE_ROLE_KEY` | Optional server-side Supabase key |
| `GEMINI_API_KEY` | Server-side Gemini API key used by `/api/ai/[feature]` |
| `GEMINI_MODEL` | Optional model for other AI tools (defaults to `gemini-2.5-flash`). Cloud neighbourhood intake and barrier analysis use `gemini-3.8-flash` and require access to that model. |
| `NEXT_PUBLIC_DEFAULT_REGION` | Default region ID (defaults to `klang-valley`) |

---

## Data Sources and Licences

The bundled Klang Valley assets use OpenStreetMap for walkways and amenities, including the 3 December 2026 Geofabrik extract for amenities, and Open-Meteo for temperature and PM2.5. [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) · [Geofabrik extract](https://download.geofabrik.de/asia/malaysia-singapore-brunei.html)

| Dataset | Use | Grain | Licence / Attribution |
|---|---|---|---|
| **OpenStreetMap** | Streets, sidewalks, steps, surfaces, clinics, schools, parks, shops, transit | Point / edge → H3 res 8 | ODbL — OpenStreetMap contributors |
| **OpenFreeMap (`liberty`)** | Vector base tiles and 3D building heights | Vector tiles | OpenFreeMap / OpenMapTiles / OSM |
| **Open-Meteo ERA5-Land** | Mean air temperature (`air_temp_c`) | ~9 km grid | CC BY 4.0 |
| **Open-Meteo CAMS** | Surface PM2.5 (`pm25`) | ~10 km grid | Copernicus Atmosphere Monitoring Service |
| **WorldPop** (optional) | Total population (`population`) and 65+ (`pop65`) | 100 m GeoTIFF → H3 cell | CC BY 4.0 |
| **Resident Barrier Reports** | Street-level obstacles & community verifications | Edge-snapped point | User-submitted (Supabase + PostGIS) |

---

## Known Limitations

Fields that remain `null` until an authoritative feed is supplied:
- **`rent`:** No open, machine-readable rental index is wired into the pipeline yet.
- **`greenery`:** Canopy / NDVI raster feed is not yet wired; the `"Similar but greener"` control stays disabled until populated.
- **`surface_heat`:** Satellite land surface temperature feed is not yet wired.
- **`footfall`:** Pedestrian count feed is not yet wired; BetterPlace Shops omits it from scoring and displays a missing-data banner.
- **`population` and `pop65`:** Remain `null` unless `--worldpop` and `--worldpop65` GeoTIFFs are passed; `pop65` is never derived from a guessed demographic share.
- **`grade` and `flood_proxy`:** Remain `null` unless a DEM GeoTIFF is passed via `--dem`. When computed, `flood_proxy` is flagged `estimated: true` and is not an official flood map.

---

## Deployment (Vercel + Supabase)

1. Generate the Klang Valley pedestrian graph and H3 cells using the pipeline commands above. Package the graph with `gzip -n -c public/data/klang-valley/graph.json > public/data/klang-valley/graph.json.gz`. Include `graph.json.gz` and `cells.json` in the deployed Git revision. Keep the uncompressed graph outside the deployment input.
2. Apply the SQL files in `supabase/migrations/` in order to your Supabase project and enable **Anonymous Sign-Ins**. The second migration creates the public `barrier-photos` bucket for new installations and restricts uploads to the signed-in reporter’s folder. If you already created the bucket, confirm its visibility is appropriate for the app’s public photo URLs and review its existing policies.
3. Import the repository root in Vercel with the **Next.js** preset and `npm run build`. Set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` before building. Set the server-side `GEMINI_API_KEY` to enable Gemini. Keep server keys out of `NEXT_PUBLIC_*` variables.
4. On the deployed site, confirm `/data/klang-valley/graph.json.gz` and `/data/klang-valley/cells.json` return HTTP 200 and that AccessLens computes a walking route. Verify an anonymous report and photo upload against the configured Supabase project, and check an AI request if Gemini is enabled.
