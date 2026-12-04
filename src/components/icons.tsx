export function JourneyIcon({ kind }: {kind: "down" | "map"}) {
  return <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
    {kind === "down" ? <path d="M12 4v15m-6-6 6 6 6-6"/> : <path d="m3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3zm6-3v15m6-12v15"/>}
  </svg>;
}
