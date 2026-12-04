import React from "react";
import type { InferenceSource } from "@/contracts";

interface InferenceBadgeProps {
  source: InferenceSource;
  manualLabel?: string;
}

export default function InferenceBadge({
  source,
  manualLabel = "Filled in by you",
}: InferenceBadgeProps) {
  const label =
    source === "on_device"
      ? "On-device AI"
      : source === "cloud"
        ? "Cloud AI"
        : manualLabel;

  return (
    <span className="badge-ai" data-inference-source={source ?? "null"}>
      {label}
    </span>
  );
}
