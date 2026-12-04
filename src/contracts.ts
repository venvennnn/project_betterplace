import type { ReactNode } from "react";

export type ProductId = "home" | "shops" | "care" | "access";

export interface RegionConfig {
  id: string;
  name: string;
  bbox: [number, number, number, number]; // [minLng, minLat, maxLng, maxLat]
  centre: [number, number]; // [lng, lat]
  zoom: number;
  h3Res: 8;
}

export type PoiKind =
  | "hospital"
  | "clinic"
  | "doctors"
  | "pharmacy"
  | "school"
  | "park"
  | "bench"
  | "toilet"
  | "bus_stop"
  | "rail_station";

export interface GraphMeta {
  region: string;
  source: string;
  built: string;
  hasPopulation: boolean;
  hasPop65: boolean;
  hasGrade: boolean;
}

export interface GraphEdge {
  id: string;
  u: number;
  v: number;
  len: number;
  highway: string | null;
  surface: string | null;
  steps: boolean;
  incline: number | null;
  width: number | null;
  kerb: string | null;
  wheelchair: string | null;
  lit: boolean | null;
  grade: number | null;
  geometry: [number, number][];
}

export interface GraphPoi {
  id: string;
  kind: PoiKind;
  name: string | null;
  node: number;
}

export interface PedestrianGraph {
  meta: GraphMeta;
  nodes: [number, number][];
  edges: GraphEdge[];
  pois: GraphPoi[];
}

export interface SourceProvenance {
  source: string;
  grain: string;
  date: string;
  estimated: boolean;
}

export type NumericFeatureKey =
  | "population"
  | "pop65"
  | "clinics_800m"
  | "schools_800m"
  | "parks_800m"
  | "rail_dist_m"
  | "bus_dist_m"
  | "air_temp_c"
  | "pm25"
  | "flood_proxy"
  | "rent"
  | "greenery"
  | "surface_heat"
  | "footfall"
  | "known_surface_pct";

export type FeatureKey = NumericFeatureKey | "shops_800m";

export interface CellFeatures {
  population: number | null;
  pop65: number | null;
  clinics_800m: number | null;
  schools_800m: number | null;
  parks_800m: number | null;
  shops_800m: Record<string, number> | null;
  rail_dist_m: number | null;
  bus_dist_m: number | null;
  air_temp_c: number | null;
  pm25: number | null;
  flood_proxy: number | null;
  rent: number | null;
  greenery: number | null;
  surface_heat: number | null;
  footfall: number | null;
  known_surface_pct: number | null;
}

export interface H3Cell {
  h3: string;
  centre: [number, number];
  features: CellFeatures;
}

export interface CellsMeta {
  region: string;
  built: string;
  h3Res: 8;
  sources: Partial<Record<FeatureKey, SourceProvenance>>;
}

export interface RegionCells {
  meta: CellsMeta;
  cells: H3Cell[];
}

export type Palette5 = [string, string, string, string, string];

export interface MapCellDatum {
  h3: string;
  centre: [number, number];
  values: Record<string, number | null>;
}

export interface RouteLine {
  id: string;
  kind: "accessible" | "shortest" | "uncertain";
  coordinates: [number, number][];
  label?: string;
}

export interface MapPin {
  id: string;
  kind: "barrier" | "care" | "shop" | "proposed_care";
  lng: number;
  lat: number;
  label?: string;
  meta?: Record<string, string | number | boolean | null>;
}

export interface CityMapProps {
  cells: MapCellDatum[];
  palette: Palette5;
  valueKey: string;
  showColumns: boolean;
  selectedCellId: string | null;
  onSelectCell?: (h3: string | null) => void;
  routes?: RouteLine[];
  pins?: MapPin[];
  onPick?: (lng: number, lat: number) => void;
  is3d: boolean;
  onToggle3d?: (next: boolean) => void;
  centre?: [number, number];
  zoom?: number;
  flyTo?: { lng: number; lat: number; zoom?: number } | null;
  overlay?: ReactNode;
  className?: string;
  interactive?: boolean;
  showControls?: boolean;
  showAttribution?: boolean;
  onReady?: (map: import("maplibre-gl").Map | null) => void;
  journeyFeatures?: GeoJSON.FeatureCollection;
}

// Engine & Fit contracts
export interface HardLimit {
  feature: NumericFeatureKey;
  op: "max" | "min" | "require_non_null";
  value?: number;
  mode: "exclude" | "penalty";
  penalty?: number; // 0..100 subtracted from fit when mode === "penalty"
  label: string;
}

export type FeatureWeights = Partial<Record<NumericFeatureKey, number>>;

export interface FitResult {
  score: number | null; // 0..100 or null if all weighted sub-scores are null or excluded
  rawWeightedScore: number | null;
  subScores: Partial<Record<NumericFeatureKey, number | null>>;
  usedFeatures: NumericFeatureKey[];
  excludedBy: string[];
  penaltiesApplied: { label: string; amount: number }[];
}

// Mobility & Routing contracts
export type MobilityPresetId = "walking" | "wheelchair" | "pram" | "older_adult";

export interface MobilityProfile {
  id?: MobilityPresetId;
  label?: string;
  avoidSteps: boolean;
  maxGrade: number | null; // percentage e.g. 8 means 8%
  surfaceSensitivity: number; // 0..1
  barrierSensitivity: number; // 0..1
  speedMps: number;
}

// Barriers & AccessLens contracts
export type BarrierType =
  | "broken_pavement"
  | "missing_ramp"
  | "steep_slope"
  | "obstruction"
  | "no_crossing"
  | "inaccessible_entrance"
  | "no_seating"
  | "no_footpath"
  | "flooding_drain"
  | "other";

export type BarrierSeverity = "low" | "medium" | "high" | "blocking";
export type BarrierStatus = "open" | "reviewed" | "fixed" | "rejected";

export interface BarrierReport {
  id: string;
  region: string;
  lng: number;
  lat: number;
  edge_id: string | null;
  barrier_type: BarrierType;
  severity: BarrierSeverity;
  description: string;
  affects: string[];
  uncertain_fields: string[];
  confidence: number | null;
  status: BarrierStatus;
  photo_url: string | null;
  still_there_count: number;
  fixed_count: number;
  created_at: string;
  user_id?: string | null;
  offline_queued?: boolean;
}

export interface VerificationVote {
  id: string;
  report_id: string;
  user_id: string;
  vote: "still_there" | "fixed";
  created_at: string;
}

// AI contracts
export type InferenceSource = "on_device" | "cloud" | null;

export type AiFeatureName =
  | "life_weights"
  | "tradeoff_explain"
  | "shop_tags"
  | "care_ask"
  | "care_work_order"
  | "barrier_parse"
  | "mobility_profile"
  | "route_directions";

export interface AiEnvelope<T> {
  data: T;
  inferenceSource: InferenceSource;
  latencyMs: number;
  validationPassed: boolean;
  error?: string;
}

export interface AiCallLog {
  id: string;
  timestamp: string;
  feature: AiFeatureName;
  inferenceSource: InferenceSource;
  latencyMs: number;
  validationPassed: boolean;
}
