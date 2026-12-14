import type { FamilyRole } from "@/integrations/firebase/types";
import type { AylaUsageMetadata } from "./provider.server";

// Only trusted server configuration can choose a model. No provider fallback.
export function routeChat(message: string, defaultModel: string) {
  const multiStep =
    /(?:compare|prioriti[sz]e|plan my week|müqayisə|həftəmi plan|сравни|спланируй|karşılaştır|haftamı plan)/iu.test(
      message,
    );
  const complex =
    message.length > 480 ||
    multiStep ||
    message.split(/\n|[?？]/u).filter((s) => s.trim()).length > 2;
  const tier = complex ? "complex" : "simple";
  const override = process.env[complex ? "AYLA_COMPLEX_MODEL" : "AYLA_SIMPLE_MODEL"]
    ?.trim()
    .replace(/^models\//i, "");
  const model = override && /^gemini-[a-z0-9.-]{1,90}$/i.test(override) ? override : defaultModel;
  return { provider: "gemini" as const, tier, model };
}

type Usage = { model: string; role: FamilyRole; usageMetadata?: AylaUsageMetadata | null };
function tokens(value?: number) {
  return value !== undefined && Number.isSafeInteger(value) && value >= 0 ? value : null;
}
function estimate(
  model: string,
  input: number | null,
  output: number | null,
  thinking: number | null,
) {
  if (input === null || output === null) return null;
  try {
    const rates = JSON.parse(process.env["AYLA_PRICES_USD_PER_MILLION"] ?? "{}")[model];
    if (!rates || ![rates.input, rates.output].every((n) => Number.isFinite(n) && n >= 0))
      return null;
    const cost = (input * rates.input + (output + (thinking ?? 0)) * rates.output) / 1_000_000;
    return Number.isFinite(cost) ? Number(cost.toFixed(10)) : null;
  } catch {
    return null;
  }
}
export function formatAylaUsageLog({ model, role, usageMetadata: meta }: Usage): string {
  const prompt_tokens = tokens(meta?.promptTokenCount);
  const candidates_tokens = tokens(meta?.candidatesTokenCount);
  const thinking_tokens = tokens(meta?.thoughtsTokenCount ?? meta?.thinkingTokenCount);
  return JSON.stringify({
    event: "ayla_gemini_usage",
    model: /^gemini-[a-z0-9.-]{1,90}$/i.test(model) ? model : "custom",
    role,
    prompt_tokens,
    candidates_tokens,
    thinking_tokens,
    estimated_usd: estimate(model, prompt_tokens, candidates_tokens, thinking_tokens),
  });
}
export function recordUsage(log: (line: string) => void, usage: Usage) {
  try {
    log(formatAylaUsageLog(usage));
  } catch {
    // Telemetry must not turn a completed response into a failed one.
  }
}
