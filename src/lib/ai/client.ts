import type { AiCallLog, AiEnvelope, AiFeatureName } from "@/contracts";
import { AI_FEATURE_PROMPTS } from "./prompts";
import { validateAiFeaturePayload } from "./validator";

const LOG_STORAGE_KEY = "betterplace_ai_call_logs_v1";
const inMemoryLogs: AiCallLog[] = [];

function recordAiLog(entry: AiCallLog): void {
  inMemoryLogs.unshift(entry);
  if (inMemoryLogs.length > 20) inMemoryLogs.length = 20;

  if (typeof window !== "undefined") {
    try {
      const existingRaw = window.localStorage.getItem(LOG_STORAGE_KEY);
      const existing: AiCallLog[] = existingRaw ? JSON.parse(existingRaw) : [];
      const next = [entry, ...existing].slice(0, 20);
      window.localStorage.setItem(LOG_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota errors
    }
  }
}

export function getAiCallLogs(): AiCallLog[] {
  if (typeof window !== "undefined") {
    try {
      const raw = window.localStorage.getItem(LOG_STORAGE_KEY);
      if (raw) return JSON.parse(raw) as AiCallLog[];
    } catch {
      // fallback to memory
    }
  }
  return [...inMemoryLogs];
}

interface PromptApiSession {
  prompt: (text: string) => Promise<string>;
  destroy?: () => void;
}

interface PromptApiFactory {
  availability?: () => Promise<string>;
  capabilities?: () => Promise<{ available: string }>;
  create: (opts?: { systemPrompt?: string }) => Promise<PromptApiSession>;
}

function getOnDeviceFactory(): PromptApiFactory | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    ai?: { languageModel?: PromptApiFactory };
    LanguageModel?: PromptApiFactory;
  };
  return w.ai?.languageModel ?? w.LanguageModel ?? null;
}

async function tryOnDeviceInference<T>(
  feature: AiFeatureName,
  input: unknown,
  groundingInput?: unknown
): Promise<{ ok: true; data: T } | { ok: false }> {
  const factory = getOnDeviceFactory();
  if (!factory) return { ok: false };

  try {
    if (factory.availability) {
      const status = await factory.availability();
      if (status === "unavailable" || status === "no") return { ok: false };
    } else if (factory.capabilities) {
      const caps = await factory.capabilities();
      if (caps.available === "no") return { ok: false };
    }

    const session = await factory.create({
      systemPrompt: AI_FEATURE_PROMPTS[feature],
    });

    try {
      const textInput =
        typeof input === "string" ? input : JSON.stringify(input ?? {});
      const rawReply = await session.prompt(textInput);
      const cleaned = rawReply
        .replace(/^```json\s*/i, "")
        .replace(/```$/i, "")
        .trim();
      const parsed = JSON.parse(cleaned) as T;
      const check = validateAiFeaturePayload(
        feature,
        parsed,
        groundingInput ?? input
      );
      if (check.valid) {
        return { ok: true, data: parsed };
      }
      return { ok: false };
    } finally {
      session.destroy?.();
    }
  } catch {
    return { ok: false };
  }
}

export async function invokeAiFeature<T>(
  feature: AiFeatureName,
  options: {
    input: unknown;
    groundingInput?: unknown;
    imageBase64?: string;
    imageMimeType?: string;
    cloudOnly?: boolean;
  }
): Promise<AiEnvelope<T | null>> {
  const started = Date.now();

  // Try on-device Prompt API first when no image binary is needed
  if (!options.imageBase64 && !options.cloudOnly) {
    const local = await tryOnDeviceInference<T>(
      feature,
      options.input,
      options.groundingInput
    );
    if (local.ok) {
      const latencyMs = Date.now() - started;
      recordAiLog({
        id: `ai_${started}_${Math.random().toString(36).slice(2, 6)}`,
        timestamp: new Date().toISOString(),
        feature,
        inferenceSource: "on_device",
        latencyMs,
        validationPassed: true,
      });
      return {
        data: local.data,
        inferenceSource: "on_device",
        latencyMs,
        validationPassed: true,
      };
    }
  }

  // Fallback to cloud route
  try {
    const res = await fetch(`/api/ai/${feature}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        input: options.input,
        groundingInput: options.groundingInput,
        imageBase64: options.imageBase64,
        imageMimeType: options.imageMimeType,
      }),
    });

    const json = (await res.json()) as AiEnvelope<T | null>;
    const latencyMs = Date.now() - started;
    const inferenceSource = res.ok ? json.inferenceSource ?? "cloud" : null;
    const validationPassed = Boolean(res.ok && json.validationPassed);

    recordAiLog({
      id: `ai_${started}_${Math.random().toString(36).slice(2, 6)}`,
      timestamp: new Date().toISOString(),
      feature,
      inferenceSource,
      latencyMs,
      validationPassed,
    });

    return {
      data: json.data ?? null,
      inferenceSource,
      latencyMs,
      validationPassed,
      error: json.error,
    };
  } catch (err) {
    const latencyMs = Date.now() - started;
    recordAiLog({
      id: `ai_${started}_${Math.random().toString(36).slice(2, 6)}`,
      timestamp: new Date().toISOString(),
      feature,
      inferenceSource: null,
      latencyMs,
      validationPassed: false,
    });
    return {
      data: null,
      inferenceSource: null,
      latencyMs,
      validationPassed: false,
      error: err instanceof Error ? err.message : "Network error",
    };
  }
}
