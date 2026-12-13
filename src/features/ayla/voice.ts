import { auth } from "@/integrations/firebase/firebase";

export const VOICE_MAX_SECONDS = 60;
export const VOICE_MAX_BYTES = 5 * 1024 * 1024;
export const VOICE_MIN_DURATION_MS = 300;

export type VoicePhase = "idle" | "explain" | "requesting" | "listening" | "thinking";

export type VoiceErrorCode =
  | "permission_denied"
  | "permission_blocked"
  | "preview_blocked"
  | "no_microphone"
  | "unsupported"
  | "silent"
  | "offline"
  | "rate_limit"
  | "too_long"
  | "too_large"
  | "forbidden"
  | "ayla_unavailable_for_role"
  | "unauthorized"
  | "server_error";

export type MicPermissionState = "granted" | "denied" | "prompt" | "unknown";

const AUDIO_MIME_CANDIDATES = [
  "audio/webm;codecs=opus",
  "audio/webm",
  "audio/mp4;codecs=mp4a.40.2",
  "audio/mp4",
  "audio/ogg;codecs=opus",
  "audio/ogg",
] as const;

export function isVoiceRecordingSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof MediaRecorder !== "undefined" &&
    typeof navigator !== "undefined" &&
    Boolean(navigator.mediaDevices?.getUserMedia)
  );
}

export function pickSupportedAudioMimeType(): string {
  if (typeof MediaRecorder === "undefined" || typeof MediaRecorder.isTypeSupported !== "function") {
    return "";
  }
  for (const mime of AUDIO_MIME_CANDIDATES) {
    try {
      if (MediaRecorder.isTypeSupported(mime)) return mime;
    } catch {
      // Ignore MIME probes on older WebKit builds
    }
  }
  return "";
}

export function isEmbeddedPreviewFrame(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

export function isMicFeaturePolicyBlocked(): boolean {
  if (typeof document === "undefined") return false;
  const docAny = document as unknown as {
    featurePolicy?: { allowsFeature?: (name: string) => boolean };
    permissionsPolicy?: { allowsFeature?: (name: string) => boolean };
  };
  try {
    if (docAny.permissionsPolicy?.allowsFeature?.("microphone") === false) return true;
    if (docAny.featurePolicy?.allowsFeature?.("microphone") === false) return true;
  } catch {
    // Ignore unsupported policy APIs
  }
  return false;
}

export async function queryMicPermissionState(): Promise<MicPermissionState> {
  if (typeof navigator === "undefined" || typeof navigator.permissions?.query !== "function") {
    return "unknown";
  }
  try {
    const status = await navigator.permissions.query({
      name: "microphone" as PermissionName,
    });
    if (status.state === "granted" || status.state === "denied" || status.state === "prompt") {
      return status.state;
    }
  } catch {
    // Safari <16 and some mobile browsers reject "microphone" permission query
  }
  return "unknown";
}

export function classifyMicAccessError(
  err: unknown,
  opts: {
    inFrame: boolean;
    policyBlocked: boolean;
    permissionState: MicPermissionState;
    elapsedMs?: number;
  },
): VoiceErrorCode {
  if (opts.policyBlocked) return "preview_blocked";

  const name = err instanceof Error ? err.name : "";
  const msg = err instanceof Error ? err.message : String(err ?? "");

  if (name === "NotFoundError" || name === "DevicesNotFoundError") {
    return "no_microphone";
  }
  if (name === "NotSupportedError" || name === "TypeError") {
    return "unsupported";
  }
  if (
    name === "NotAllowedError" ||
    name === "PermissionDeniedError" ||
    name === "SecurityError" ||
    name === "AbortError"
  ) {
    if (/policy|permissions policy|feature policy|not allowed in this document/i.test(msg)) {
      return "preview_blocked";
    }
    if (opts.inFrame && (opts.elapsedMs ?? 9999) < 180) {
      return "preview_blocked";
    }
    if (opts.permissionState === "denied") {
      return opts.inFrame ? "preview_blocked" : "permission_blocked";
    }
    return opts.inFrame && name === "SecurityError" ? "preview_blocked" : "permission_denied";
  }

  return "server_error";
}

export function formatTimerSeconds(totalSeconds: number): string {
  const clamped = Math.max(0, Math.min(VOICE_MAX_SECONDS, Math.floor(totalSeconds)));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

export function computeRmsLevel(timeDomainBytes: Uint8Array): number {
  if (timeDomainBytes.length === 0) return 0;
  let sumSq = 0;
  for (let i = 0; i < timeDomainBytes.length; i++) {
    const centered = ((timeDomainBytes[i] ?? 128) - 128) / 128;
    sumSq += centered * centered;
  }
  const rms = Math.sqrt(sumSq / timeDomainBytes.length);
  return Math.min(1, Math.max(0, rms * 3.2));
}

export async function blobToBase64(blob: Blob): Promise<string> {
  if (typeof blob.arrayBuffer === "function") {
    const buf = await blob.arrayBuffer();
    const bytes = new Uint8Array(buf);
    let binary = "";
    const chunkSize = 0x8000;
    for (let i = 0; i < bytes.length; i += chunkSize) {
      const slice = bytes.subarray(i, i + chunkSize);
      binary += String.fromCharCode(...slice);
    }
    return btoa(binary);
  }
  return await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      const comma = result.indexOf(",");
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(new Error("read_failed"));
    reader.readAsDataURL(blob);
  });
}

export type TranscribeResult =
  { ok: true; transcript: string } | { ok: false; code: VoiceErrorCode };

export async function transcribeAylaAudio(params: {
  blob: Blob;
  mimeType: string;
  durationMs: number;
  signal?: AbortSignal;
}): Promise<TranscribeResult> {
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return { ok: false, code: "offline" };
  }
  if (params.blob.size === 0 || params.durationMs < VOICE_MIN_DURATION_MS) {
    return { ok: false, code: "silent" };
  }
  if (params.durationMs > VOICE_MAX_SECONDS * 1000) {
    return { ok: false, code: "too_long" };
  }
  if (params.blob.size > VOICE_MAX_BYTES) {
    return { ok: false, code: "too_large" };
  }

  let token = "";
  try {
    await auth.authStateReady();
    token = (await auth.currentUser?.getIdToken()) ?? "";
  } catch {
    return { ok: false, code: "unauthorized" };
  }
  if (!token) {
    return { ok: false, code: "unauthorized" };
  }

  let audioBase64 = "";
  try {
    audioBase64 = await blobToBase64(params.blob);
  } catch {
    return { ok: false, code: "server_error" };
  }

  let res: Response;
  try {
    res = await fetch("/api/ayla/transcribe", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        audioBase64,
        mimeType: params.mimeType || params.blob.type || "audio/webm",
        durationMs: Math.round(params.durationMs),
      }),
      ...(params.signal ? { signal: params.signal } : {}),
    });
  } catch {
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      return { ok: false, code: "offline" };
    }
    return { ok: false, code: "server_error" };
  }

  let payload: { transcript?: unknown; silent?: unknown; code?: unknown } = {};
  try {
    payload = (await res.json()) as { transcript?: unknown; silent?: unknown; code?: unknown };
  } catch {
    payload = {};
  }

  if (!res.ok) {
    const code = typeof payload.code === "string" ? payload.code : "";
    if (res.status === 429 || code === "rate_limit") return { ok: false, code: "rate_limit" };
    if (res.status === 401 || code === "unauthorized") return { ok: false, code: "unauthorized" };
    if (code === "ayla_unavailable_for_role")
      return { ok: false, code: "ayla_unavailable_for_role" };
    if (res.status === 403 || code === "forbidden") return { ok: false, code: "forbidden" };
    if (res.status === 413 || code === "audio_too_large") return { ok: false, code: "too_large" };
    if (code === "audio_too_long") return { ok: false, code: "too_long" };
    if (code === "unsupported_audio") return { ok: false, code: "unsupported" };
    return { ok: false, code: "server_error" };
  }

  const transcript = typeof payload.transcript === "string" ? payload.transcript.trim() : "";
  if (payload.silent === true || !transcript) {
    return { ok: false, code: "silent" };
  }
  return { ok: true, transcript };
}
