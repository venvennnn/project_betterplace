import type { Palette5, ProductId } from "./contracts";

export const HOME_PALETTE: Palette5 = [
  "#D4EEE6",
  "#86D3BC",
  "#2AAA8C",
  "#127C6C",
  "#0B4F57",
];

export const SHOPS_PALETTE: Palette5 = [
  "#FDEFC7",
  "#F9CF6E",
  "#E8A317",
  "#B9740B",
  "#7A4705",
];

export const CARE_PALETTE: Palette5 = [
  "#ECE6FA",
  "#C4B3F0",
  "#9376E0",
  "#6645C4",
  "#3F248C",
];

export const ACCESS_PALETTE: Palette5 = [
  "#FFF1E8",
  "#F8C3A4",
  "#EC8C56",
  "#D9560F",
  "#B4480F",
];

export const UNAVAILABLE_FILL = "rgba(110,116,132,0.3)";
export const ROUTE_BLUE = "#3B4CE0";
export const BARRIER_ORANGE = "#D9560F";

export const PRODUCT_PALETTES: Record<ProductId, Palette5> = {
  home: HOME_PALETTE,
  shops: SHOPS_PALETTE,
  care: CARE_PALETTE,
  access: ACCESS_PALETTE,
};

export interface ProductMeta {
  id: ProductId;
  name: string;
  shortName: string;
  href: string;
  question: string;
  tabLabel: string;
  textColor: string;
}

export const PRODUCTS: ProductMeta[] = [
  {
    id: "home",
    name: "BetterPlace Home",
    shortName: "Home",
    href: "/home",
    question: "Where should we live?",
    tabLabel: "Live",
    textColor: "#0B4F57",
  },
  {
    id: "shops",
    name: "BetterPlace Shops",
    shortName: "Shops",
    href: "/shops",
    question: "Where should I open a shop?",
    tabLabel: "Open a shop",
    textColor: "#8A5608",
  },
  {
    id: "care",
    name: "BetterPlace Care",
    shortName: "Care",
    href: "/care",
    question: "Where do older people struggle to reach care?",
    tabLabel: "Age well",
    textColor: "#5536B0",
  },
  {
    id: "access",
    name: "AccessLens",
    shortName: "AccessLens",
    href: "/access",
    question: "What blocks people on the street?",
    tabLabel: "Walk freely",
    textColor: "#B4480F",
  },
];
