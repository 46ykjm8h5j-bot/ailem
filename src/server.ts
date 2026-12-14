import firebaseConfig from "../firebase-applet-config.json";
import { consumeLastCapturedError } from "./lib/error-capture";
import { renderErrorPage } from "./lib/error-page";
import {
  handleAylaChatRequest,
  handleAylaConfigRequest,
} from "./features/ayla/chatHandler.server";
import { handleAylaTranscribeRequest } from "./features/ayla/transcribeHandler.server";
import { handleMoneyRequest } from "./features/money/moneyHandler.server";
import { handleSafetyRequest } from "./features/safety/safetyHandler.server";

type ServerEntry = {
  fetch: (request: Request, env: unknown, ctx: unknown) => Promise<Response> | Response;
};

let serverEntryPromise: Promise<ServerEntry> | undefined;

async function getServerEntry(): Promise<ServerEntry> {
  if (!serverEntryPromise) {
    serverEntryPromise = import("@tanstack/react-start/server-entry").then(
      (m) => (m.default ?? m) as ServerEntry,
    );
  }
  return serverEntryPromise;
}

function withMicrophonePermissionsPolicy(response: Response): Response {
  if (response.headers.has("Permissions-Policy")) return response;
  const headers = new Headers(response.headers);
  headers.set("Permissions-Policy", "microphone=(self)");
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

// h3 swallows in-handler throws into a normal 500 Response with body
// {"unhandled":true,"message":"HTTPError"} — try/catch alone never fires for those.
async function normalizeCatastrophicSsrResponse(response: Response): Promise<Response> {
  if (response.status < 500) return response;
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) return response;

  const body = await response.clone().text();
  if (!isH3SwallowedErrorBody(body)) return response;

  console.error(consumeLastCapturedError() ?? new Error(`h3 swallowed SSR error: ${body}`));
  return new Response(renderErrorPage(), {
    status: 500,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

function isH3SwallowedErrorBody(body: string): boolean {
  try {
    const payload = JSON.parse(body) as { unhandled?: unknown; message?: unknown };
    return payload.unhandled === true && payload.message === "HTTPError";
  } catch {
    return false;
  }
}

function isAssetOrFilePath(pathname: string): boolean {
  if (pathname.startsWith("/assets/") || pathname === "/assets") return true;
  const lastSegment = pathname.slice(pathname.lastIndexOf("/") + 1);
  return lastSegment.includes(".") && lastSegment.length > 1;
}

// Hosting compresses every response at the edge. Never compress a body (gzip, brotli,
// CompressionStream) or set content-encoding here or in a server route: the body gets encoded
// twice and renders garbled.
export default {
  async fetch(request: Request, env: unknown, ctx: unknown) {
    try {
      const url = new URL(request.url);
      if (url.pathname === "/healthz") {
        return new Response("ok", {
          status: 200,
          headers: { "content-type": "text/plain; charset=utf-8" },
        });
      }
      if (url.pathname === "/api/account/lifecycle") {
        const { lifecycleRequest, services } = await import("./features/account/lifecycle.server");
        return lifecycleRequest(request, () => services(firebaseConfig.projectId, firebaseConfig.firestoreDatabaseId));
      }
      if (url.pathname === "/api/ayla/config") {
        return await handleAylaConfigRequest(request);
      }
      if (url.pathname === "/api/ayla/chat") {
        return await handleAylaChatRequest(request);
      }
      if (url.pathname === "/api/ayla/transcribe") {
        return await handleAylaTranscribeRequest(request);
      }
      if (url.pathname.startsWith("/api/money/")) {
        return await handleMoneyRequest(request, url.pathname);
      }
      if (url.pathname.startsWith("/api/safety/")) {
        return await handleSafetyRequest(request, url.pathname);
      }
      if (url.pathname.startsWith("/api/")) {
        return new Response("Not found", {
          status: 404,
          headers: { "content-type": "text/plain; charset=utf-8" },
        });
      }
      if (isAssetOrFilePath(url.pathname)) {
        return new Response("Not found", {
          status: 404,
          headers: { "content-type": "text/plain; charset=utf-8" },
        });
      }
      const handler = await getServerEntry();
      const response = await handler.fetch(request, env, ctx);
      const normalized = await normalizeCatastrophicSsrResponse(response);
      return withMicrophonePermissionsPolicy(normalized);
    } catch (error) {
      console.error(consumeLastCapturedError() ?? error);
      return new Response(renderErrorPage(), {
        status: 500,
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    }
  },
};
