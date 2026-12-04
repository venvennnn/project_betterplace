export const CHAPTERS = [
  {
    id: "home", number: "01", name: "Home", color: "teal", href: "/home", previousAnchor: "chapter-stay",
    title: "Same park. Different blocks.",
    body: "Compare clinics, parks, transit and air for the life you described.",
    zoom: 16.3, pitch: 58, bearing: -24,
  },
  {
    id: "shops", number: "02", name: "Shops", color: "amber", href: "/shops", previousAnchor: "chapter-coffee",
    title: "Open where the gap is, not the hype.",
    body: "See where cafés crowd together, and where people live with nobody serving them.",
    zoom: 14.1, pitch: 12, bearing: 0,
  },
  {
    id: "care", number: "03", name: "Care", color: "purple", href: "/care",
    title: "Who can’t reach care?",
    body: "Map every clinic, see who is cut off, and test where a new one would help most.",
    zoom: 12.2, pitch: 0, bearing: 0,
  },
  {
    id: "accesslens", number: "04", name: "AccessLens", color: "orange", href: "/access", previousAnchor: "chapter-routes",
    title: "The same trip, for every body.",
    body: "Compare wheelchair, pram and older-adult routes around reported barriers.",
    zoom: 17.5, pitch: 0, bearing: 0,
  },
] as const;

export type ChapterConfig = typeof CHAPTERS[number];
export type StoryScreen = "city" | ChapterConfig["id"];
export const ROUTE_ORIGIN = "osm:node/5391966854";
export const ROUTE_DESTINATION = "osm:way/10590000";
