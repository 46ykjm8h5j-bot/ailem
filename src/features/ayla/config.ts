export const AYLA_GEMINI_MODEL = "gemini-4-hydrogen" as const;
export const AYLA_TRANSCRIBE_MODEL = "gemini-3.5-transcribe" as const;

export function getAylaGeminiModel(): string {
  const configured = process.env["CHAT_API_MODEL"]?.trim();
  if (!configured) return AYLA_GEMINI_MODEL;
  return configured.replace(/^models\//i, "");
}

export function getAylaTranscribeModel(): string {
  const configured = process.env["TRANSCRIBE_API_MODEL"]?.trim();
  if (configured) return configured.replace(/^models\//i, "");
  return AYLA_TRANSCRIBE_MODEL;
}

export function getAylaGeminiApiKey(): string | undefined {
  const chatKey = process.env["CHAT_API_KEY"]?.trim();
  if (chatKey) return chatKey;
  const fallback = process.env["GEMINI_API_KEY"]?.trim();
  return fallback || undefined;
}

export function isAylaYouthEnabled(): boolean {
  const configured = process.env["AYLA_YOUTH_ENABLED"]?.trim().toLowerCase();
  if (configured === "false" || configured === "0") return false;
  return true;
}

export const AYLA_USER_DAILY_LIMIT = 30;
export const AYLA_FAMILY_DAILY_LIMIT = 100;
export const AYLA_CONTEXT_EVENT_DAYS = 14;
export const AYLA_CONTEXT_MAX_EVENTS = 60;
export const AYLA_CONTEXT_MAX_TASKS = 50;
export const AYLA_CONTEXT_MAX_ITEMS = 80;
export const AYLA_CONTEXT_DESC_MAX_CHARS = 160;
export const AYLA_CONTEXT_LOC_MAX_CHARS = 80;
export const AYLA_CONTEXT_NOTES_MAX_CHARS = 160;
export const AYLA_MAX_HISTORY_TURNS = 6;
export const AYLA_VOICE_MAX_SECONDS = 60;
export const AYLA_VOICE_MAX_BYTES = 5 * 1024 * 1024;
