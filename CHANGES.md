# BetterPlace Change Log

## Phase 1: App Skeleton
- Created `CONTRACTS.md` and `src/contracts.ts` as the single source of truth for all data shapes, map contracts, engine types, barrier reports, and AI endpoints.
- Created `src/regions.ts` seeded with Klang Valley (`bbox: [101.45, 2.85, 101.85, 3.30]`, `centre: [101.69, 3.14]`, `zoom: 12`, `h3Res: 8`).
- Implemented design system tokens (`src/styles/tokens.css`), global CSS (`src/app/globals.css`), Google Fonts (`Bricolage Grotesque`, `Plus Jakarta Sans`), and product palettes (`src/palettes.ts`).
- Built shared `<AppShell>` with logo, product switcher pills, Report a barrier CTA, and anonymous Supabase sign-in helper (`src/lib/supabase.ts`).
- Built shared `<CityMap>` (`src/components/CityMap.tsx` + `src/components/cityMapLayers.ts`) using OpenFreeMap `liberty` style, 3D white buildings with pale-blue hospitals, `#EEF2F1` background, `#D6ECD2` parks, 55-degree pitch, 3D/2D toggle, reset-north control, and cell/route layers inserted below `building-3d`.
- Created routes `/`, `/home`, `/shops`, `/care`, `/access`, `/methodology`, and `/report`.
- Verified `npm run typecheck`, `npm test`, and `npm run build` pass.

## Phase 2: Data Pipeline
- Created `pipeline/requirements.txt`, `pipeline/regions.py`, `pipeline/build_graph.py`, `pipeline/build_cells.py`, and fixture-based tests in `pipeline/tests/test_pipeline.py`.
- Preserved missing OSM tags as `null` (never guessed `"paved"`), computed `grade` and `flood_proxy` only when `--dem` is supplied, and populated `population`/`pop65` only when `--worldpop`/`--worldpop65` GeoTIFFs are supplied.
- Recorded full provenance (`source`, `grain`, `date`, `estimated`) in `meta.sources` for every feature key.
- Overpass API timed out from this sandbox during live fetch testing; per Rule 6, no generated `public/data/klang-valley/*.json` files were committed or faked.

### Commands to build Klang Valley data locally
```bash
pip install -r pipeline/requirements.txt
python -m pipeline.build_graph --region klang-valley
python -m pipeline.build_cells --region klang-valley --graph public/data/klang-valley/graph.json
# Optional rasters:
# python -m pipeline.build_graph --region klang-valley --dem path/to/dem.tif
# python -m pipeline.build_cells --region klang-valley --graph public/data/klang-valley/graph.json --worldpop path/to/pop.tif --worldpop65 path/to/pop65.tif --dem path/to/dem.tif
```
- Verified `python -m pytest -v`, `npm run typecheck`, `npm test`, and `npm run build` pass.

## Phase 3: Shared Engine (`src/engine/`)
- Implemented `src/engine/scoring.ts` with documented monotone 0–100 scoring functions for all numeric features (`null` -> `null`), wired into `/methodology`.
- Implemented `src/engine/fit.ts` (`Fit(u, a)` with `s' = 100*(s/100)^0.85`, null exclusion, all-null -> `null`, and hard limits with exclusion/penalty tracking).
- Implemented `src/engine/pareto.ts` (`findSomewhereBetter`).
- Implemented `src/engine/routing/` (`heap.ts`, `barriers.ts` with Beta(2,1) posterior and reviewed-only filtering, `profiles.ts`, `cost.ts` with unknown-surface/grade penalties & uncertainty flags, `dijkstra.ts` with `findRoute` and `multiSourceCost`, `planning.ts` with `coverage`, `simulateFixes`, `topBlockingBarriers`, `optimiseBudget`, `travelTime.ts` with 1.35x straight-line fallback labelled "Estimated", and Web Worker `worker.ts` + `client.ts`).
- Added unit tests in `tests/unit/engine.test.ts` and verified `npm run typecheck`, `npm test`, and `npm run build` pass.

## Phase 4: AI Layer & BetterPlace Home (`/home`)
- Created `src/lib/ai/validator.ts`, `src/lib/ai/prompts.ts`, `src/lib/ai/client.ts` (Chrome Prompt API on-device first with Gemini cloud fallback and 20-call audit log), and `/api/ai/[feature]` (`src/app/api/ai/[feature]/route.ts`).
- Created `src/lib/regionData.ts`, `src/engine/homePresets.ts`, `src/components/FitRing.tsx`, `src/components/InferenceBadge.tsx`, and `src/components/ProvenanceTable.tsx`.
- Implemented `/home` (`src/app/home/page.tsx`) with AI life-to-weights onboarding (voice/text, max 2 follow-ups, slider review before save), three distinct household presets, source-tagged weights ("Data unavailable" in orange when missing), Fit ring, grounded trade-off explanation, provenance table, Pareto "Find somewhere better", 2–4 cell side-by-side comparison, disabled "Greenery data unavailable" button when greenery is null, and Columns toggle.
- Added unit tests in `tests/unit/aiValidator.test.ts` and verified `npm run typecheck`, `npm test`, and `npm run build` pass.

## Phase 5: BetterPlace Shops (`/shops`)
- Created `src/engine/shops.ts` scoring candidate locations from real features only (`shops_800m`, `rail_dist_m`, `bus_dist_m`, `population`/`pop65` when non-null; `footfall` and `rent` omitted when null), with deterministic template reasons and Site A/B/C ranking.
- Implemented `/shops` (`src/app/shops/page.tsx`) with amber palette, AI shop-to-OSM-tag mapping and confirmation, "Near transit" and "For older customers" options, missing-inputs banner, interactive ranked site cards that fly the map to the site, and amber A/B/C map pins.
- Added unit tests in `tests/unit/shops.test.ts` and verified `npm run typecheck`, `npm test`, and `npm run build` pass.

## Phase 6: BetterPlace Care (`/care`)
- Created `src/lib/reportsStore.ts` (Supabase barrier report retrieval, offline report queue, and verification submission).
- Created `src/engine/care.ts` (`resolveCarePopulationFeed` falling back `pop65 -> population -> null`, `estimateReachedResidents`, and `placeFacilitiesWhatIf`).
- Implemented `/care` (`src/app/care/page.tsx`) with purple palette, care site blue pins, 1-or-3 hypothetical facility what-if placement, orange kerb-fix ranking (`topBlockingBarriers` & greedy `optimiseBudget`), tool-grounded "Ask the map" AI panel, and municipal repair work-order drafting.
- Added unit tests in `tests/unit/care.test.ts` and verified `npm run typecheck`, `npm test`, and `npm run build` pass.

## Phase 7: AccessLens (`/access` and `/report`)
- Created Supabase PostGIS & RLS migration in `supabase/migrations/001_accesslens.sql` (`reports` and `verifications` tables with anonymous-auth insert RLS and reviewer-only status updates).
- Created `src/lib/faceBlur.ts` failing closed when browser face detection is unavailable so unblurred photos are never uploaded.
- Extended `src/lib/reportsStore.ts` with `submitBarrierReport`, optional blurred photo upload, and automatic online syncing of queued offline reports.
- Created shared `<BarrierReportFlow>` (`src/components/BarrierReportFlow.tsx`) used by both `/report` and `/access`, supporting photo/voice/text, AI structuring with retry + manual fallback (`"Filled in by you"`), graph edge snapping, and offline queuing (`"Saved offline · will sync"`).
- Implemented `/access` (`src/app/access/page.tsx`) with From/To map picking, mobility profile presets & AI profile parsing, shortest vs. accessible Dijkstra route comparison via Web Worker, uncertain-edge warning & dashed grey overlay, spoken directions (`window.speechSynthesis`), and `"Still there"` / `"Fixed"` verification votes.
- Added unit tests in `tests/unit/access.test.ts` and verified `npm run typecheck`, `npm test`, and `npm run build` pass.

## Phase 8: Marketing Site (`/`)
- Built the 8-section landing page (`src/components/LandingInteractive.tsx` and `src/app/page.tsx`):
  1. Hero with nav, headline, subline, four interactive question tabs (`Live · Open a shop · Age well · Walk freely`) switching the live lazy-loaded `<CityMap>` palette and legend pill, and top white fade.
  2. Products alternating blocks with real-component previews (`FitRing`, `InferenceBadge`).
  3. Trust ("No guesses, ever") 4-layer stack alongside live `cells.json` `meta.sources` provenance table tagging missing feeds `"Data unavailable"`.
  4. Community loop ("Every question makes the streets more truthful").
  5. For teams (6 buyer question cards + Talk to us CTA).
  6. Pricing ("Free for everyone" + "Custom for teams" on ink, no prices).
  7. Final CTA on ink linking to all four products.
  8. Footer with link columns and OpenStreetMap, OpenFreeMap, Open-Meteo, and WorldPop attributions.
- Verified `npm run typecheck`, `npm test`, and `npm run build` pass.

## Phase 9: Quality, Docs, and Deploy Readiness
- Created `src/components/AiDebugPanel.tsx` mounted in `src/app/layout.tsx` (`?debug=1` displays the last 20 AI calls with feature, `on_device`/`cloud`/`null`, latency, and validation status).
- Created Playwright smoke tests (`playwright.config.ts` and `tests/e2e/smoke.spec.ts`) verifying all routes load, map canvases mount, hero and product tabs switch, `?debug=1` renders the AI call log, and `/report` can be filled and submitted by hand.
- Wrote `README.md` covering products, local web & pipeline instructions, `.env.example` variables, data sources/licences, known `null` field limitations, and Vercel + Supabase deployment.
- Verified `python -m pytest -v`, `npm run typecheck`, `npm test`, `npm run build`, and `npx playwright test` all pass.









## Data-backed City Journey

- Added an OSM POI builder, including English-name preference, unnamed POIs, H3 indexing, and classification fixtures. The builder was verified against the Geofabrik-derived Klang Valley XML extract from onboarding. Overpass returned HTTP 503 during verification, so the generated POI file is excluded from the commit.
- Refresh with `python -m pipeline.build_pois --region klang-valley --osm-file path/to/extract.osm`, or omit `--osm-file` to query Overpass.

- Replaced the standalone HTML at `/` with the Next.js JourneyLanding and retained the former product overview at `/explore`. The original HTML is an archived design reference only.
- Added shared map journey layers and scroll camera, accessible chapter tabs and mobile sheets, and routed the Care shortcut to the existing `/care` product.
- Connected Home and Shops cards to the existing scoring engines and data provenance. The walking chapter loads the graph on approach and computes routes with the shared worker. Removed the landing page's OSRM calls, illustrative figures, and CDN scripts.
- Added tests for deterministic ranking, missing sources, route facts and number provenance, and journey layer order. Browser checks cover reduced motion, waypoints, keyboard tabs and navigation. Also checked the mobile layout and real walking and wheelchair routes with the local verified POI data supplied only to the test browser.
