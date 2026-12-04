import type { Metadata } from "next";
import "@fontsource/bricolage-grotesque/latin-600.css";
import "@fontsource/bricolage-grotesque/latin-700.css";
import "@fontsource/plus-jakarta-sans/latin-400.css";
import "@fontsource/plus-jakarta-sans/latin-500.css";
import "@fontsource/plus-jakarta-sans/latin-600.css";
import "@fontsource/plus-jakarta-sans/latin-700.css";
import "maplibre-gl/dist/maplibre-gl.css";
import AiDebugPanel from "@/components/AiDebugPanel";
import "./globals.css";

export const metadata: Metadata = {
  title: "BetterPlace — One map of the city. Every question about where.",
  description:
    "Where to live. Where to open a shop. Where older people are cut off. What blocks the street. Built on real open data and resident reports.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>
        {children}
        <AiDebugPanel />
      </body>
    </html>
  );
}
