import { NextRequest, NextResponse } from "next/server";
import { AI_FEATURE_PROMPTS, isAiFeatureName } from "@/lib/ai/prompts";
import { validateAiFeaturePayload } from "@/lib/ai/validator";

interface GeminiBody {
  candidates?: Array<{
    content?: {
      parts?: Array<{ text?: string }>;
    };
  }>;
}

async function callGemini(
  systemInstruction: string,
  userPayload: string,
  imageBase64?: string,
  imageMimeType?: string
): Promise<unknown> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY is not configured");
  }
  const model = process.env.GEMINI_MODEL || "gemini-2.5-flash";
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const parts: Array<Record<string, unknown>> = [{ text: userPayload }];
  if (imageBase64 && imageMimeType) {
    parts.push({
      inlineData: {
        mimeType: imageMimeType,
        data: imageBase64,
      },
    });
  }

  const res = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      systemInstruction: {
        parts: [{ text: systemInstruction }],
      },
      contents: [{ role: "user", parts }],
      generationConfig: {
        temperature: 0.2,
        responseMimeType: "application/json",
      },
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Gemini error ${res.status}: ${errText.slice(0, 200)}`);
  }

  const json = (await res.json()) as GeminiBody;
  const text = json.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
  return JSON.parse(text);
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ feature: string }> }
) {
  const started = Date.now();
  const { feature } = await context.params;

  if (!isAiFeatureName(feature)) {
    return NextResponse.json(
      {
        data: null,
        inferenceSource: null,
        latencyMs: Date.now() - started,
        validationPassed: false,
        error: `Unknown AI feature '${feature}'`,
      },
      { status: 400 }
    );
  }

  if (!process.env.GEMINI_API_KEY) {
    return NextResponse.json(
      {
        data: null,
        inferenceSource: null,
        latencyMs: Date.now() - started,
        validationPassed: false,
        error: "Cloud AI is not configured (missing GEMINI_API_KEY)",
      },
      { status: 503 }
    );
  }

  let body: { input?: unknown; groundingInput?: unknown; imageBase64?: string; imageMimeType?: string };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json(
      {
        data: null,
        inferenceSource: null,
        latencyMs: Date.now() - started,
        validationPassed: false,
        error: "Invalid JSON request body",
      },
      { status: 400 }
    );
  }

  const sysPrompt = AI_FEATURE_PROMPTS[feature];
  const serializedInput =
    typeof body.input === "string" ? body.input : JSON.stringify(body.input ?? {});

  let lastReason = "Validation failed";
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const promptInput =
        attempt === 0
          ? serializedInput
          : `${serializedInput}\n\nPrevious output failed validation (${lastReason}). Return strictly valid JSON adhering to all constraints.`;

      const parsed = await callGemini(
        sysPrompt,
        promptInput,
        body.imageBase64,
        body.imageMimeType
      );
      const check = validateAiFeaturePayload(
        feature,
        parsed,
        body.groundingInput ?? body.input
      );
      if (check.valid) {
        return NextResponse.json({
          data: parsed,
          inferenceSource: "cloud",
          latencyMs: Date.now() - started,
          validationPassed: true,
        });
      }
      lastReason = check.reason ?? "Schema validation failed";
    } catch (err) {
      lastReason = err instanceof Error ? err.message : String(err);
    }
  }

  return NextResponse.json(
    {
      data: null,
      inferenceSource: "cloud",
      latencyMs: Date.now() - started,
      validationPassed: false,
      error: lastReason,
    },
    { status: 422 }
  );
}
