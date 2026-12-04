import { describe, expect, it } from "vitest";
import type { PedestrianGraph } from "@/contracts";
import { snapToNearestEdge } from "@/engine/routing/dijkstra";
import { blurFacesInBrowser } from "@/lib/faceBlur";
import { loadOfflineReports, submitBarrierReport } from "@/lib/reportsStore";

describe("Phase 7: AccessLens snapping, face-blur privacy, and offline report queue", () => {
  it("snaps report coordinates to the nearest graph edge", () => {
    const graph: PedestrianGraph = {
      meta: {
        region: "klang-valley",
        source: "fixture",
        built: "2026-12-03T00:00:00Z",
        hasPopulation: false,
        hasPop65: false,
        hasGrade: false,
      },
      nodes: [
        [101.69, 3.14],
        [101.692, 3.14],
        [101.69, 3.15],
      ],
      edges: [
        {
          id: "0_1_0",
          u: 0,
          v: 1,
          len: 200,
          highway: "footway",
          surface: "asphalt",
          steps: false,
          incline: null,
          width: null,
          kerb: null,
          wheelchair: null,
          lit: null,
          grade: null,
          geometry: [
            [101.69, 3.14],
            [101.692, 3.14],
          ],
        },
        {
          id: "0_2_0",
          u: 0,
          v: 2,
          len: 1100,
          highway: "footway",
          surface: null,
          steps: false,
          incline: null,
          width: null,
          kerb: null,
          wheelchair: null,
          lit: null,
          grade: null,
          geometry: [
            [101.69, 3.14],
            [101.69, 3.15],
          ],
        },
      ],
      pois: [],
    };

    const snapped = snapToNearestEdge(graph, 101.691, 3.1401);
    expect(snapped?.edgeId).toBe("0_1_0");
    expect(snapped?.distanceM).toBeLessThan(20);
  });

  it("fails closed when browser FaceDetector is unavailable so unblurred photos are never uploaded", async () => {
    const fakeFile = new File(["img"], "street.jpg", { type: "image/jpeg" });
    const res = await blurFacesInBrowser(fakeFile);
    expect(res.ok).toBe(false);
    expect(res.blob).toBeUndefined();
  });

  it("queues barrier reports offline when Supabase is unconfigured or offline", async () => {
    window.localStorage.clear();
    const res = await submitBarrierReport({
      region: "klang-valley",
      lng: 101.69,
      lat: 3.14,
      edge_id: "0_1_0",
      barrier_type: "missing_ramp",
      severity: "high",
      description: "High kerb without drop ramp",
      affects: ["wheelchair"],
      uncertain_fields: [],
      confidence: 0.9,
      photo_url: null,
    });

    expect(res.queuedOffline).toBe(true);
    expect(res.statusMessage).toContain("Saved offline");
    expect(loadOfflineReports()).toHaveLength(1);
  });
});
