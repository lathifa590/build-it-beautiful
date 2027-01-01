// Centralized Gemini model fallback chain for all Edge Functions.
// Prioritizes fastest high-RPD Free Tier models (gemini-3.1-flash-lite*: 15 RPM / 500 RPD)
// that work on both existing & new Google AI Studio accounts, before lower-RPD/legacy fallbacks.
export const GEMINI_MODEL_CHAIN: readonly string[] = [
  "gemini-3.1-flash-lite-preview",
  "gemini-3.1-flash-lite",
  "gemini-3-flash-preview",
  "gemini-3.6-flash",
  "gemini-3.5-flash",
  "gemini-3.5-flash-lite",
  "gemini-2.5-flash",
  "gemini-2.5-flash-lite",
];

export type ThinkingSpeedLevel = "MINIMAL" | "LOW";

/**
 * Injects per-model thinkingConfig to avoid Gemini 3's slow default HIGH thinking mode
 * (which causes 30–90s latency on simple JSON generation tasks).
 * - Gemini 3.x uses thinkingLevel ("MINIMAL" | "LOW")
 * - Gemini 2.5 uses thinkingBudget (0)
 */
export function withModelThinkingConfig(
  body: Record<string, any>,
  model: string,
  level: ThinkingSpeedLevel = "MINIMAL"
): Record<string, any> {
  const genCfg = { ...(body.generationConfig || {}) };
  if (model.startsWith("gemini-3")) {
    genCfg.thinkingConfig = { thinkingLevel: level };
  } else if (model.startsWith("gemini-2.5")) {
    genCfg.thinkingConfig = { thinkingBudget: 0 };
  } else {
    return body;
  }
  return { ...body, generationConfig: genCfg };
}

export const isVertexExpressKey = (key: string): boolean => key.trim().startsWith("AQ.");

/**
 * Resolves the appropriate Gemini REST generateContent endpoint based on API key format:
 * - `AQ.*` (Vertex AI Express Mode / modern Google AI auth key): uses global aiplatform endpoint
 * - `AIza*` (Google AI Studio standard key): uses generativelanguage v1beta endpoint
 */
export function getGeminiGenerateEndpoint(model: string, apiKey: string): string {
  const trimmed = apiKey.trim();
  if (isVertexExpressKey(trimmed)) {
    return `https://aiplatform.googleapis.com/v1/publishers/google/models/${model}:generateContent?key=${encodeURIComponent(trimmed)}`;
  }
  return `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(trimmed)}`;
}

/**
 * Calls Gemini generateContent with automatic fallback across GEMINI_MODEL_CHAIN on 404/429/503,
 * with minimal thinkingConfig for low latency and automatic 400 retry without thinkingConfig.
 */
export async function fetchGeminiWithFallback(
  apiKey: string,
  body: Record<string, any>,
  thinkingLevel: ThinkingSpeedLevel = "MINIMAL"
): Promise<Response> {
  let lastResp: Response | null = null;
  for (const model of GEMINI_MODEL_CHAIN) {
    const url = getGeminiGenerateEndpoint(model, apiKey);
    const bodyWithThinking = withModelThinkingConfig(body, model, thinkingLevel);
    let resp = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(bodyWithThinking),
    });
    if (resp.status === 400 && bodyWithThinking !== body) {
      resp = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
    }
    lastResp = resp;
    if (resp.ok || (resp.status !== 404 && resp.status !== 429 && resp.status !== 503)) {
      return resp;
    }
  }
  return lastResp!;
}

/**
 * Fallback model discovery via GET /v1beta/models when all hardcoded models return 404.
 * Returns candidate text-generation Flash models available on the given API key.
 */
export async function discoverAvailableGeminiModels(apiKey: string): Promise<string[]> {
  if (isVertexExpressKey(apiKey)) return [];
  try {
    const resp = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}`,
      { method: "GET" }
    );
    if (!resp.ok) return [];
    const data = await resp.json();
    const models: Array<{ name?: string; supportedGenerationMethods?: string[] }> = data?.models || [];
    const excluded = /(embedding|tts|image|audio|live|video|veo|imagen|lyria|robotics|computer-use|deep-research|aqa)/i;

    const candidates = models
      .filter(
        (m) =>
          typeof m.name === "string" &&
          Array.isArray(m.supportedGenerationMethods) &&
          m.supportedGenerationMethods.includes("generateContent") &&
          /gemini/i.test(m.name) &&
          !excluded.test(m.name)
      )
      .map((m) => m.name!.replace(/^models\//, ""));

    // Prefer newer flash / flash-lite models first
    return candidates.sort((a, b) => {
      const aFlash = /flash/i.test(a) ? 0 : 1;
      const bFlash = /flash/i.test(b) ? 0 : 1;
      if (aFlash !== bFlash) return aFlash - bFlash;
      return b.localeCompare(a);
    });
  } catch {
    return [];
  }
}
