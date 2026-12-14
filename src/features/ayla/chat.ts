import { AYLA_MAX_HISTORY_TURNS } from "./config";
import { auth } from "@/integrations/firebase/firebase";
import type { AylaProposal, Lang } from "@/integrations/firebase/types";

export type AylaClientErrorCode =
  | "offline"
  | "rate_limit"
  | "unauthorized"
  | "forbidden"
  | "ayla_unavailable_for_role"
  | "empty_reply"
  | "server_error";

export async function fetchAylaYouthEnabled(): Promise<boolean> {
  try {
    const res = await fetch("/api/ayla/config", { method: "GET" });
    if (!res.ok) return false;
    const json = (await res.json()) as { youthEnabled?: unknown };
    return json.youthEnabled === true;
  } catch {
    return false;
  }
}

export interface StreamAylaCallbacks {
  onDelta: (chunk: string) => void;
  onProposal: (proposal: AylaProposal) => void;
  onSafety: (notice: string) => void;
}

export async function sendAylaChatTurn(params: {
  message: string;
  language: Lang;
  history: Array<{ role: "user" | "assistant"; text: string }>;
  callbacks: StreamAylaCallbacks;
  signal?: AbortSignal;
}): Promise<{ ok: true } | { ok: false; code: AylaClientErrorCode }> {
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return { ok: false, code: "offline" };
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

  let res: Response;
  try {
    res = await fetch("/api/ayla/chat", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        message: params.message,
        language: params.language,
        history: params.history.slice(-AYLA_MAX_HISTORY_TURNS),
      }),
      ...(params.signal ? { signal: params.signal } : {}),
    });
  } catch {
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      return { ok: false, code: "offline" };
    }
    return { ok: false, code: "server_error" };
  }

  if (!res.ok) {
    let code = "";
    try {
      const json = (await res.json()) as { code?: unknown };
      if (typeof json.code === "string") code = json.code;
    } catch {
      // Ignore parse failures
    }
    if (res.status === 429 || code === "rate_limit") {
      return { ok: false, code: "rate_limit" };
    }
    if (res.status === 401 || code === "unauthorized") {
      return { ok: false, code: "unauthorized" };
    }
    if (code === "ayla_unavailable_for_role") {
      return { ok: false, code: "ayla_unavailable_for_role" };
    }
    if (res.status === 403 || code === "forbidden") {
      return { ok: false, code: "forbidden" };
    }
    return { ok: false, code: "server_error" };
  }

  if (!res.body) {
    return { ok: false, code: "empty_reply" };
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let streamError: AylaClientErrorCode | null = null;
  let receivedText = false;
  let receivedProposal = false;

  const processBlock = (block: string) => {
    const lines = block.split("\n");
    let eventName = "message";
    const dataLines: string[] = [];
    for (const line of lines) {
      if (line.startsWith("event:")) {
        eventName = line.slice(6).trim();
      } else if (line.startsWith("data:")) {
        dataLines.push(line.slice(5).trim());
      }
    }
    if (dataLines.length === 0) return;
    let payload: Record<string, unknown>;
    try {
      payload = JSON.parse(dataLines.join("\n")) as Record<string, unknown>;
    } catch {
      return;
    }

    if (eventName === "delta" && typeof payload["text"] === "string") {
      if (payload["text"].length > 0) receivedText = true;
      params.callbacks.onDelta(payload["text"]);
    } else if (eventName === "proposal" && payload["proposal"]) {
      receivedProposal = true;
      params.callbacks.onProposal(payload["proposal"] as AylaProposal);
    } else if (eventName === "safety" && typeof payload["notice"] === "string") {
      params.callbacks.onSafety(payload["notice"]);
    } else if (eventName === "error") {
      const code = payload["code"];
      if (code === "empty_reply") streamError = "empty_reply";
      else if (code === "rate_limit") streamError = "rate_limit";
      else streamError = "server_error";
    }
  };

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let sep = buffer.indexOf("\n\n");
      while (sep !== -1) {
        const block = buffer.slice(0, sep);
        buffer = buffer.slice(sep + 2);
        processBlock(block);
        sep = buffer.indexOf("\n\n");
      }
    }
    if (buffer.trim()) {
      processBlock(buffer);
    }
  } catch {
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      return { ok: false, code: "offline" };
    }
    return { ok: false, code: "server_error" };
  }

  if (streamError) {
    return { ok: false, code: streamError };
  }
  if (!receivedText && !receivedProposal) {
    return { ok: false, code: "empty_reply" };
  }
  return { ok: true };
}
