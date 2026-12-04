"use client";

import React, { useEffect, useState } from "react";
import AppShell from "@/components/AppShell";
import BarrierReportFlow from "@/components/BarrierReportFlow";
import type { BarrierReport } from "@/contracts";
import { loadOfflineReports, syncOfflineReports } from "@/lib/reportsStore";
import { DEFAULT_REGION } from "@/regions";

export default function ReportPage() {
  const [offlineQueue, setOfflineQueue] = useState<BarrierReport[]>([]);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);

  useEffect(() => {
    setOfflineQueue(loadOfflineReports());

    function handleOnline() {
      syncOfflineReports().then((count) => {
        if (count > 0) {
          setSyncMessage(`Synced ${count} queued report(s).`);
          setOfflineQueue(loadOfflineReports());
        }
      });
    }

    window.addEventListener("online", handleOnline);
    return () => window.removeEventListener("online", handleOnline);
  }, []);

  async function handleManualSync() {
    const count = await syncOfflineReports();
    setOfflineQueue(loadOfflineReports());
    setSyncMessage(
      count > 0
        ? `Synced ${count} queued report(s).`
        : "Offline reports remain queued until online & connected to Supabase."
    );
  }

  return (
    <AppShell activeProduct="access">
      <div style={{ maxWidth: 680, margin: "0 auto", padding: "28px 16px 80px" }}>
        <p className="label-xs">AccessLens · {DEFAULT_REGION.name}</p>
        <h1 style={{ fontSize: 32, marginTop: 6, marginBottom: 8 }}>
          Report a street barrier
        </h1>
        <p style={{ marginBottom: 20 }}>
          Tell us what blocks the footpath, crossing, or entrance. Reports count in
          routing after review, and other residents can verify whether a barrier is still
          there or fixed.
        </p>

        <BarrierReportFlow
          onSubmitted={() => {
            setOfflineQueue(loadOfflineReports());
          }}
        />

        {offlineQueue.length > 0 && (
          <section className="card-soft" style={{ marginTop: 20, padding: 14 }}>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                marginBottom: 8,
              }}
            >
              <span className="label-xs">
                Offline queue ({offlineQueue.length})
              </span>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={handleManualSync}
              >
                Sync now
              </button>
            </div>
            {syncMessage && (
              <p style={{ fontSize: 13, marginBottom: 8 }}>{syncMessage}</p>
            )}
            <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13 }}>
              {offlineQueue.map((item) => (
                <li key={item.id}>
                  <strong>{item.barrier_type}</strong> ({item.severity}) —{" "}
                  {item.description} ·{" "}
                  <span className="unavailable-text">Saved offline · will sync</span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </AppShell>
  );
}
