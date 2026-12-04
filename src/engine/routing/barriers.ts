import type { BarrierReport, BarrierSeverity } from "@/contracts";

export const BETA_PRIOR_ALPHA = 2;
export const BETA_PRIOR_BETA = 1;

export function barrierPresenceProbability(
  stillThereCount: number,
  fixedCount: number
): number {
  const alpha = BETA_PRIOR_ALPHA + Math.max(0, stillThereCount);
  const beta = BETA_PRIOR_BETA + Math.max(0, fixedCount);
  return alpha / (alpha + beta);
}

export function severityWeight(severity: BarrierSeverity): number {
  switch (severity) {
    case "low":
      return 0.35;
    case "medium":
      return 1.0;
    case "high":
      return 2.5;
    case "blocking":
      return 8.0;
  }
}

export function activeRoutingBarriers(
  reports: BarrierReport[],
  ignoredBarrierIds?: ReadonlySet<string>
): BarrierReport[] {
  return reports.filter((r) => {
    if (r.status !== "reviewed") return false;
    if (ignoredBarrierIds && ignoredBarrierIds.has(r.id)) return false;
    return true;
  });
}

export function indexBarriersByEdge(
  reports: BarrierReport[],
  ignoredBarrierIds?: ReadonlySet<string>
): Map<string, BarrierReport[]> {
  const byEdge = new Map<string, BarrierReport[]>();
  for (const r of activeRoutingBarriers(reports, ignoredBarrierIds)) {
    if (!r.edge_id) continue;
    const list = byEdge.get(r.edge_id);
    if (list) {
      list.push(r);
    } else {
      byEdge.set(r.edge_id, [r]);
    }
  }
  return byEdge;
}
