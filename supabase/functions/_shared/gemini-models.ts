// Centralized Gemini model fallback chain for all Edge Functions.
// Prioritizes active Flash / Flash-Lite models for both existing & new Google AI Studio accounts,
// including high-RPD free-tier models (gemini-3.1-flash-lite*) before legacy 2.5 fallbacks.
export const GEMINI_MODEL_CHAIN: readonly string[] = [
  "gemini-3.6-flash",
  "gemini-3.5-flash",
  "gemini-3-flash-preview",
  "gemini-3.1-flash-lite-preview",
  "gemini-3.1-flash-lite",
  "gemini-3.5-flash-lite",
  "gemini-2.5-flash",
  "gemini-2.5-flash-lite",
];

export const isVertexExpressKey = (key: string): boolean => key.trim().startsWith("AQ.");

/**
 * Calls Gemini generateContent with automatic fallback across GEMINI_MODEL_CHAIN on 404/429/503.
 */
export async function fetchGeminiWithFallback(apiKey: string, body: object): Promise<Response> {
  let lastResp: Response | null = null;
  for (const model of GEMINI_MODEL_CHAIN) {
    const resp = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }
    );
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
