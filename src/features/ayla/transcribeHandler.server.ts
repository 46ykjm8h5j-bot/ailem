import { GoogleGenAI } from "@google/genai";
import { z } from "zod";
import { formatAylaUsageLog, type AylaUsageMetadata } from "./chatHandler.server";
import {
  AYLA_VOICE_MAX_BYTES,
  AYLA_VOICE_MAX_SECONDS,
  getAylaGeminiApiKey,
  getAylaGeminiModel,
  getAylaTranscribeModel,
  isAylaYouthEnabled,
} from "./config";
import {
  loadPermittedAylaContext,
  verifyAndConsumeAylaRateLimit,
  type AylaUserContext,
} from "./context.server";
import { verifyFirebaseBearerToken } from "./firestoreRest.server";
import { isYouthRole } from "./safety";

const ALLOWED_AUDIO_MIME_BASES = new Set([
  "audio/webm",
  "audio/mp4",
  "audio/m4a",
  "audio/x-m4a",
  "audio/mpeg",
  "audio/mp3",
  "audio/ogg",
  "audio/wav",
  "audio/aac",
  "audio/flac",
  "audio/3gpp",
]);

const MAX_BASE64_CHARS = Math.ceil((AYLA_VOICE_MAX_BYTES * 4) / 3) + 64;

const transcribeRequestSchema = z.object({
  audioBase64: z.string().min(1),
  mimeType: z.string().trim().min(3).max(160),
  durationMs: z.number().finite().positive(),
});

export function buildTranscriptionPrompt(): string {
  return [
    "Transcribe this voice recording verbatim.",
    "The speaker may freely mix Azerbaijani, Russian, English, and some Turkish inside a single sentence.",
    "Keep every word in the exact language it was spoken in using its natural script (Cyrillic for Russian, Latin for Azerbaijani, English, and Turkish).",
    "Do NOT translate, do NOT answer questions, do NOT rewrite, and do NOT summarise.",
    "Return plain text only with no quotes, labels, or markdown.",
    "If there is no intelligible speech, only silence, or only background noise, return literally: [SILENCE]",
  ].join(" ");
}

export function normalizeAudioMimeType(rawMime: string): string | null {
  const base = rawMime.split(";")[0]?.trim().toLowerCase() ?? "";
  if (!ALLOWED_AUDIO_MIME_BASES.has(base)) return null;
  if (base === "audio/m4a" || base === "audio/x-m4a") return "audio/mp4";
  if (base === "audio/mp3") return "audio/mpeg";
  return base;
}

export function decodeValidatedAudioBase64(rawBase64: string): { byteLength: number } | null {
  const clean = rawBase64.replace(/\s+/g, "");
  if (!clean || !/^[A-Za-z0-9+/]+={0,2}$/.test(clean) || clean.length % 4 !== 0) {
    return null;
  }
  const bytes = Buffer.from(clean, "base64");
  if (bytes.byteLength === 0) return null;
  return { byteLength: bytes.byteLength };
}

export function cleanTranscriptOutput(raw: string): { transcript: string; silent: boolean } {
  const trimmed = raw.trim();
  if (!trimmed || /^\[?silence\]?\.?$/i.test(trimmed)) {
    return { transcript: "", silent: true };
  }
  return { transcript: trimmed, silent: false };
}

function jsonResponse(status: number, payload: unknown): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

function isModelUnavailableError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? "");
  return /\b(404|NOT_FOUND|model.*not found|not supported for generateContent)\b/i.test(msg);
}

export type AylaTranscribeResult =
  string | { text: string; usageMetadata?: AylaUsageMetadata | null };

export interface AylaTranscribeDeps {
  getApiKey?: () => string | undefined;
  getModel?: () => string;
  getFallbackModel?: () => string;
  isYouthEnabled?: () => boolean;
  verifyToken?: typeof verifyFirebaseBearerToken;
  loadContext?: typeof loadPermittedAylaContext;
  consumeRateLimit?: typeof verifyAndConsumeAylaRateLimit;
  logUsage?: (jsonLine: string) => void;
  transcribeAudio?: (params: {
    apiKey: string;
    model: string;
    mimeType: string;
    audioBase64: string;
    prompt: string;
  }) => Promise<AylaTranscribeResult>;
}

async function defaultTranscribeAudio(params: {
  apiKey: string;
  model: string;
  mimeType: string;
  audioBase64: string;
  prompt: string;
}): Promise<{ text: string; usageMetadata?: AylaUsageMetadata }> {
  const ai = new GoogleGenAI({
    apiKey: params.apiKey,
    httpOptions: { headers: { "User-Agent": "aistudio-build" } },
  });
  const response = await ai.models.generateContent({
    model: params.model,
    contents: {
      parts: [
        {
          inlineData: {
            mimeType: params.mimeType,
            data: params.audioBase64,
          },
        },
        { text: params.prompt },
      ],
    },
  });
  return {
    text: response.text ?? "",
    ...(response.usageMetadata ? { usageMetadata: response.usageMetadata } : {}),
  };
}

export function createAylaTranscribeHandler(deps: AylaTranscribeDeps = {}) {
  const getApiKey = deps.getApiKey ?? getAylaGeminiApiKey;
  const getModel = deps.getModel ?? getAylaTranscribeModel;
  const getFallbackModel = deps.getFallbackModel ?? getAylaGeminiModel;
  const youthEnabledFn = deps.isYouthEnabled ?? isAylaYouthEnabled;
  const verifyToken = deps.verifyToken ?? verifyFirebaseBearerToken;
  const loadContext = deps.loadContext ?? loadPermittedAylaContext;
  const consumeRateLimit = deps.consumeRateLimit ?? verifyAndConsumeAylaRateLimit;
  const transcribeAudio = deps.transcribeAudio ?? defaultTranscribeAudio;
  const logUsage = deps.logUsage ?? ((line: string) => console.info(line));

  return async function handleAylaTranscribeRequest(request: Request): Promise<Response> {
    if (request.method !== "POST") {
      return jsonResponse(405, { code: "method_not_allowed" });
    }

    let authUser: { uid: string; idToken: string };
    try {
      authUser = await verifyToken(request.headers.get("authorization"));
    } catch {
      return jsonResponse(401, { code: "unauthorized" });
    }

    let ctx: AylaUserContext;
    try {
      ctx = await loadContext({
        uid: authUser.uid,
        idToken: authUser.idToken,
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : "";
      if (msg === "unauthorized") return jsonResponse(401, { code: "unauthorized" });
      if (msg === "forbidden") return jsonResponse(403, { code: "forbidden" });
      return jsonResponse(500, { code: "server_error" });
    }

    if (isYouthRole(ctx.role) && !youthEnabledFn()) {
      return jsonResponse(403, { code: "ayla_unavailable_for_role" });
    }

    const contentLengthHeader = Number(request.headers.get("content-length") ?? "0");
    if (Number.isFinite(contentLengthHeader) && contentLengthHeader > MAX_BASE64_CHARS + 4096) {
      return jsonResponse(413, { code: "audio_too_large" });
    }

    let rawBody: unknown;
    try {
      rawBody = await request.json();
    } catch {
      return jsonResponse(400, { code: "invalid_request" });
    }

    const parsed = transcribeRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return jsonResponse(400, { code: "invalid_request" });
    }

    if (parsed.data.durationMs > AYLA_VOICE_MAX_SECONDS * 1000) {
      return jsonResponse(400, { code: "audio_too_long" });
    }

    if (parsed.data.audioBase64.length > MAX_BASE64_CHARS) {
      return jsonResponse(413, { code: "audio_too_large" });
    }

    const normalizedMime = normalizeAudioMimeType(parsed.data.mimeType);
    if (!normalizedMime) {
      return jsonResponse(400, { code: "unsupported_audio" });
    }

    const cleanBase64 = parsed.data.audioBase64.replace(/\s+/g, "");
    const decoded = decodeValidatedAudioBase64(cleanBase64);
    if (!decoded) {
      return jsonResponse(400, { code: "invalid_audio" });
    }
    if (decoded.byteLength > AYLA_VOICE_MAX_BYTES) {
      return jsonResponse(413, { code: "audio_too_large" });
    }

    try {
      await consumeRateLimit({
        familyId: ctx.familyId,
        uid: ctx.uid,
        date: ctx.todayIso,
        idToken: authUser.idToken,
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : "";
      if (msg === "rate_limit") return jsonResponse(429, { code: "rate_limit" });
      if (msg === "unauthorized") return jsonResponse(401, { code: "unauthorized" });
      if (msg === "forbidden") return jsonResponse(403, { code: "forbidden" });
      return jsonResponse(500, { code: "server_error" });
    }

    const apiKey = getApiKey();
    if (!apiKey) {
      return jsonResponse(503, { code: "ai_unavailable" });
    }

    const prompt = buildTranscriptionPrompt();
    const primaryModel = getModel();
    const fallbackModel = getFallbackModel();

    try {
      let usedModel = primaryModel;
      let rawOutput: AylaTranscribeResult;
      try {
        rawOutput = await transcribeAudio({
          apiKey,
          model: primaryModel,
          mimeType: normalizedMime,
          audioBase64: cleanBase64,
          prompt,
        });
      } catch (err) {
        if (fallbackModel && fallbackModel !== primaryModel && isModelUnavailableError(err)) {
          usedModel = fallbackModel;
          rawOutput = await transcribeAudio({
            apiKey,
            model: fallbackModel,
            mimeType: normalizedMime,
            audioBase64: cleanBase64,
            prompt,
          });
        } else {
          throw err;
        }
      }

      const rawText = typeof rawOutput === "string" ? rawOutput : rawOutput.text;
      const usageMetadata = typeof rawOutput === "string" ? undefined : rawOutput.usageMetadata;
      if (usageMetadata) {
        logUsage(
          formatAylaUsageLog({
            model: usedModel,
            role: ctx.role,
            usageMetadata,
          }),
        );
      }

      const result = cleanTranscriptOutput(rawText);
      return jsonResponse(200, result);
    } catch {
      console.error("Ayla transcribe error: upstream_failure");
      return jsonResponse(502, { code: "server_error" });
    }
  };
}

export const handleAylaTranscribeRequest = createAylaTranscribeHandler();
