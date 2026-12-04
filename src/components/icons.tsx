const paths = {
  down: "M12 4v15m-6-6 6 6 6-6",
  map: "m3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3zm6-3v15m6-12v15",
  home: "m3 10 9-7 9 7M5 9v11h5v-6h4v6h5V9",
  shop: "M4 10v10h16V10M3 10l2-6h14l2 6M3 10q3 4 6 0 3 4 6 0 3 4 6 0M9 20v-5h6v5",
  care: "M12 20 4.5 13a5 5 0 0 1 7.5-6.5A5 5 0 0 1 19.5 13zM9 12h6m-3-3v6",
  walk: "M14 4a1.5 1.5 0 1 0 .01 0M7 13l4-3 2-2 3 4h3m-6-3-2 6 4 5m-4-5-4 5",
  data: "M5 5h14v14H5zM8 9h8m-8 3h8m-8 3h5",
  grip: "M4 9h16M4 15h16",
  arrow: "M4 12h15m-6-6 6 6-6 6",
  microphone: "M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3Zm-6 7v1a6 6 0 0 0 12 0v-1m-6 7v4m-3 0h6",
  replay: "M4 10a8 8 0 1 1 1 7M4 5v5h5",
} as const;

export function JourneyIcon({ kind }: {kind: keyof typeof paths}) {
  return (
    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d={paths[kind]} />
    </svg>
  );
}
