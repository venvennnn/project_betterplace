"use client";

import React, { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import type { AiCallLog } from "@/contracts";
import { getAiCallLogs } from "@/lib/ai/client";

function AiDebugPanelInner() {
  const searchParams = useSearchParams();
  const isDebug = searchParams.get("debug") === "1";
  const [logs, setLogs] = useState<AiCallLog[]>([]);

  useEffect(() => {
    if (!isDebug) return;
    setLogs(getAiCallLogs());
    const id = window.setInterval(() => {
      setLogs(getAiCallLogs());
    }, 1000);
    return () => window.clearInterval(id);
  }, [isDebug]);

  if (!isDebug) return null;

  return (
    <aside
      aria-label="AI inference debug panel"
      className="glass-panel"
      style={{
        position: "fixed",
        right: 16,
        bottom: 16,
        zIndex: 100,
        width: "min(440px, calc(100vw - 32px))",
        maxHeight: 340,
        overflow: "auto",
        padding: 14,
        fontSize: 12,
      }}
    >
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          marginBottom: 8,
        }}
      >
        <strong>AI Call Log (last 20)</strong>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={() => setLogs(getAiCallLogs())}
        >
          Refresh
        </button>
      </div>
      {logs.length === 0 ? (
        <p style={{ color: "var(--muted)" }}>No AI calls recorded yet.</p>
      ) : (
        <table className="data-table">
          <thead>
            <tr>
              <th>Feature</th>
              <th>Source</th>
              <th>Latency</th>
              <th>Valid</th>
            </tr>
          </thead>
          <tbody>
            {logs.map((log) => (
              <tr key={log.id}>
                <td>
                  <code>{log.feature}</code>
                </td>
                <td>{log.inferenceSource ?? "null"}</td>
                <td>{log.latencyMs} ms</td>
                <td>{log.validationPassed ? "yes" : "no"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </aside>
  );
}

export default function AiDebugPanel() {
  return (
    <Suspense fallback={null}>
      <AiDebugPanelInner />
    </Suspense>
  );
}
