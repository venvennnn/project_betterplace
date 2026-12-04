"use client";

import dynamic from "next/dynamic";
import type { CityMapProps } from "@/contracts";

const DynamicCityMap = dynamic(() => import("./CityMap"), {
  ssr: false,
  loading: () => (
    <div
      style={{
        width: "100%",
        height: "100%",
        minHeight: 420,
        background: "var(--map-bg)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        color: "var(--muted)",
        fontSize: 14,
      }}
    >
      Loading city map...
    </div>
  ),
});

export default function LazyCityMap(props: CityMapProps) {
  return <DynamicCityMap {...props} />;
}
