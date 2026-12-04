import {
  executeRoutingTask,
  type RoutingWorkerMessage,
  type RoutingWorkerRequest,
  type RoutingWorkerResponse,
} from "./worker";
import { getBundledGraphRegion } from "@/lib/regionData";

let workerInstance: Worker | null = null;
let seq = 0;
const pending = new Map<
  string,
  { resolve: (val: unknown) => void; reject: (err: Error) => void }
>();

function getWorker(): Worker | null {
  if (typeof window === "undefined" || typeof Worker === "undefined") {
    return null;
  }
  if (!workerInstance) {
    try {
      workerInstance = new Worker(new URL("./worker.ts", import.meta.url), {
        type: "module",
      });
      workerInstance.onmessage = (e: MessageEvent<RoutingWorkerResponse>) => {
        const msg = e.data;
        const entry = pending.get(msg.id);
        if (!entry) return;
        pending.delete(msg.id);
        if (msg.ok) {
          entry.resolve(msg.result);
        } else {
          entry.reject(new Error(msg.error));
        }
      };
      workerInstance.onerror = (err) => {
        for (const [id, entry] of pending.entries()) {
          entry.reject(new Error(err.message || "Routing worker error"));
          pending.delete(id);
        }
      };
    } catch {
      return null;
    }
  }
  return workerInstance;
}

type DistributiveOmit<T, K extends keyof T> = T extends unknown ? Omit<T, K> : never;

export async function runRoutingWorker<T>(
  payload: DistributiveOmit<RoutingWorkerRequest, "id">
): Promise<T> {
  const id = `rt_${++seq}`;
  const req = { ...payload, id } as RoutingWorkerRequest;
  const worker = getWorker();
  if (!worker) {
    return executeRoutingTask(req) as T;
  }
  const { graph, ...task } = req;
  const graphRegion = getBundledGraphRegion(graph);
  // Let the worker load the full regional graph once instead of cloning it per request.
  const message: RoutingWorkerMessage = graphRegion
    ? { ...task, graphRegion } as RoutingWorkerMessage
    : req;
  return new Promise<T>((resolve, reject) => {
    pending.set(id, {
      resolve: (val) => resolve(val as T),
      reject,
    });
    try {
      worker.postMessage(message);
    } catch (error) {
      pending.delete(id);
      reject(error);
    }
  });
}
