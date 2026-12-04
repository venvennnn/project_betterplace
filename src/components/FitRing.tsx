import React from "react";

interface FitRingProps {
  score: number | null;
  size?: number;
  accentColor?: string;
}

export default function FitRing({
  score,
  size = 68,
  accentColor = "#127C6C",
}: FitRingProps) {
  const stroke = 6;
  const radius = (size - stroke) / 2;
  const circ = 2 * Math.PI * radius;
  const pct = score !== null ? Math.max(0, Math.min(100, score)) : 0;
  const dashOffset = circ * (1 - pct / 100);

  return (
    <div
      style={{
        position: "relative",
        width: size,
        height: size,
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        flexShrink: 0,
      }}
      aria-label={
        score !== null ? `Fit score ${Math.round(score)} out of 100` : "Fit score unavailable"
      }
    >
      <svg width={size} height={size} style={{ transform: "rotate(-90deg)" }} aria-hidden="true">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="#E6E8EE"
          strokeWidth={stroke}
        />
        {score !== null && (
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke={accentColor}
            strokeWidth={stroke}
            strokeDasharray={circ}
            strokeDashoffset={dashOffset}
            strokeLinecap="round"
          />
        )}
      </svg>
      <span
        style={{
          position: "absolute",
          fontFamily: "var(--font-display)",
          fontWeight: 700,
          fontSize: size * 0.28,
          color: "var(--ink)",
        }}
      >
        {score !== null ? Math.round(score) : "—"}
      </span>
    </div>
  );
}
