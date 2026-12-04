export const CHAPTERS = [
  { id: "city", label: "City", centre: [101.705, 3.154], zoom: 11.6, pitch: 0, bearing: 0 },
  { id: "stay", label: "Where to stay", centre: [101.7176, 3.1563], zoom: 16.3, pitch: 58, bearing: -24 },
  { id: "coffee", label: "Open a shop", centre: [101.65, 3.075], zoom: 9.7, pitch: 20, bearing: 0 },
  { id: "routes", label: "Walk freely", centre: [101.7136, 3.1563], zoom: 16.4, pitch: 60, bearing: 22 },
  { id: "sources", label: "Data sources", centre: [101.7118, 3.1578], zoom: 14.2, pitch: 54, bearing: -16 },
] as const;

export const ROUTE_ORIGINS = ["osm:node/5391966854", "osm:way/1154972677"] as const;
export const ROUTE_DESTINATION = "osm:way/10590000";
