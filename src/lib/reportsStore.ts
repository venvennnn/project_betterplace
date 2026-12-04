import type { BarrierReport, VerificationVote } from "@/contracts";
import { getSupabaseClient, signInAnonymously } from "./supabase";

const OFFLINE_QUEUE_KEY = "betterplace_offline_reports_v1";

export function loadOfflineReports(): BarrierReport[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(OFFLINE_QUEUE_KEY);
    if (!raw) return [];
    return JSON.parse(raw) as BarrierReport[];
  } catch {
    return [];
  }
}

export function saveOfflineReport(report: BarrierReport): void {
  if (typeof window === "undefined") return;
  try {
    const current = loadOfflineReports();
    const next = [
      { ...report, offline_queued: true },
      ...current.filter((r) => r.id !== report.id),
    ];
    window.localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(next));
  } catch {
    // Ignore quota errors
  }
}

export function clearOfflineReport(id: string): void {
  if (typeof window === "undefined") return;
  try {
    const current = loadOfflineReports();
    window.localStorage.setItem(
      OFFLINE_QUEUE_KEY,
      JSON.stringify(current.filter((r) => r.id !== id))
    );
  } catch {
    // Ignore
  }
}

export async function fetchBarrierReports(
  regionId: string
): Promise<{ reports: BarrierReport[]; source: "supabase" | "unavailable" }> {
  const client = getSupabaseClient();
  const offline = loadOfflineReports().filter((r) => r.region === regionId);

  if (!client) {
    return { reports: offline, source: "unavailable" };
  }

  try {
    const { data, error } = await client
      .from("reports")
      .select("*")
      .eq("region", regionId)
      .order("created_at", { ascending: false });

    if (error || !data) {
      return { reports: offline, source: "unavailable" };
    }

    const remote = data as BarrierReport[];
    const seen = new Set(remote.map((r) => r.id));
    const merged = [...remote, ...offline.filter((o) => !seen.has(o.id))];
    return { reports: merged, source: "supabase" };
  } catch {
    return { reports: offline, source: "unavailable" };
  }
}

export async function submitBarrierReport(
  draft: Omit<
    BarrierReport,
    "id" | "status" | "still_there_count" | "fixed_count" | "created_at"
  >,
  blurredPhotoBlob?: Blob | null
): Promise<{
  report: BarrierReport;
  statusMessage: string;
  queuedOffline: boolean;
}> {
  const reportId =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : `rep_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  const fullReport: BarrierReport = {
    ...draft,
    id: reportId,
    status: "open",
    still_there_count: 0,
    fixed_count: 0,
    created_at: new Date().toISOString(),
  };

  const isOnline = typeof navigator === "undefined" ? true : navigator.onLine;
  const client = getSupabaseClient();

  if (!isOnline || !client) {
    saveOfflineReport(fullReport);
    return {
      report: { ...fullReport, offline_queued: true },
      statusMessage: "Saved offline · will sync",
      queuedOffline: true,
    };
  }

  try {
    const auth = await signInAnonymously();
    if (!auth.userId) {
      saveOfflineReport(fullReport);
      return {
        report: { ...fullReport, offline_queued: true },
        statusMessage: "Saved offline · will sync",
        queuedOffline: true,
      };
    }

    let photoUrl: string | null = null;
    if (blurredPhotoBlob) {
      const path = `${auth.userId}/${reportId}.jpg`;
      const { error: uploadErr } = await client.storage
        .from("barrier-photos")
        .upload(path, blurredPhotoBlob, { contentType: "image/jpeg" });
      if (!uploadErr) {
        const { data: pub } = client.storage
          .from("barrier-photos")
          .getPublicUrl(path);
        photoUrl = pub.publicUrl;
      }
    }

    const row = {
      id: fullReport.id,
      region: fullReport.region,
      lng: fullReport.lng,
      lat: fullReport.lat,
      edge_id: fullReport.edge_id,
      barrier_type: fullReport.barrier_type,
      severity: fullReport.severity,
      description: fullReport.description,
      affects: fullReport.affects,
      uncertain_fields: fullReport.uncertain_fields,
      confidence: fullReport.confidence,
      status: "open",
      photo_url: photoUrl,
      user_id: auth.userId,
    };

    const { error } = await client.from("reports").insert(row);
    if (error) {
      saveOfflineReport(fullReport);
      return {
        report: { ...fullReport, offline_queued: true },
        statusMessage: `Saved offline · will sync (${error.message})`,
        queuedOffline: true,
      };
    }

    return {
      report: { ...fullReport, photo_url: photoUrl, user_id: auth.userId },
      statusMessage: "Submitted for review",
      queuedOffline: false,
    };
  } catch {
    saveOfflineReport(fullReport);
    return {
      report: { ...fullReport, offline_queued: true },
      statusMessage: "Saved offline · will sync",
      queuedOffline: true,
    };
  }
}

export async function syncOfflineReports(): Promise<number> {
  const client = getSupabaseClient();
  if (!client || (typeof navigator !== "undefined" && !navigator.onLine)) {
    return 0;
  }
  const queued = loadOfflineReports();
  if (queued.length === 0) return 0;

  const auth = await signInAnonymously();
  if (!auth.userId) return 0;

  let synced = 0;
  for (const item of queued) {
    const row = {
      id: item.id,
      region: item.region,
      lng: item.lng,
      lat: item.lat,
      edge_id: item.edge_id,
      barrier_type: item.barrier_type,
      severity: item.severity,
      description: item.description,
      affects: item.affects,
      uncertain_fields: item.uncertain_fields,
      confidence: item.confidence,
      status: "open",
      photo_url: item.photo_url,
      user_id: auth.userId,
    };
    const { error } = await client.from("reports").insert(row);
    if (!error) {
      clearOfflineReport(item.id);
      synced += 1;
    }
  }
  return synced;
}

export async function submitVerificationVote(
  reportId: string,
  userId: string,
  vote: VerificationVote["vote"]
): Promise<{ ok: boolean; error?: string }> {
  const client = getSupabaseClient();
  if (!client) {
    return { ok: false, error: "Supabase is not configured" };
  }
  const { error } = await client.from("verifications").insert({
    report_id: reportId,
    user_id: userId,
    vote,
  });
  if (error) {
    return { ok: false, error: error.message };
  }
  return { ok: true };
}
