import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, "..");
const PUBLIC_DIR = path.resolve(ROOT_DIR, ".output", "public");
const SERVER_ENTRY_URL = new URL("../.output/server/index.mjs", import.meta.url).href;

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".wasm": "application/wasm",
};

let serverEntryPromise;
function getServerEntry() {
  if (!serverEntryPromise) {
    serverEntryPromise = import(SERVER_ENTRY_URL).then((m) => m.default ?? m);
  }
  return serverEntryPromise;
}

function isAssetOrFilePath(pathname) {
  if (pathname === "/assets" || pathname.startsWith("/assets/")) return true;
  const lastSegment = pathname.slice(pathname.lastIndexOf("/") + 1);
  return lastSegment.includes(".") && lastSegment.length > 1;
}

function resolveStaticFile(pathname) {
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  const relative = decoded.replace(/^\/+/, "");
  if (!relative) return null;
  const resolved = path.resolve(PUBLIC_DIR, relative);
  if (resolved !== PUBLIC_DIR && !resolved.startsWith(PUBLIC_DIR + path.sep)) {
    return null;
  }
  if (!fs.existsSync(resolved)) return null;
  const stat = fs.statSync(resolved);
  if (!stat.isFile()) return null;
  return { filePath: resolved, size: stat.size };
}

function sendFile(res, filePath, method, isHashedAsset) {
  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || "application/octet-stream";
  const headers = {
    "Content-Type": contentType,
    "Permissions-Policy": "microphone=(self)",
  };
  if (isHashedAsset) {
    headers["Cache-Control"] = "public, max-age=31536000, immutable";
  }
  const buffer = fs.readFileSync(filePath);
  headers["Content-Length"] = String(buffer.length);
  res.writeHead(200, headers);
  if (method === "HEAD") {
    res.end();
    return;
  }
  res.end(buffer);
}

function resolveSpaShell() {
  const indexHtml = path.join(PUBLIC_DIR, "index.html");
  if (fs.existsSync(indexHtml)) return indexHtml;
  const shellHtml = path.join(PUBLIC_DIR, "_shell.html");
  if (fs.existsSync(shellHtml)) return shellHtml;
  return null;
}

async function handleDynamicRequest(req, res, fullUrl) {
  const chunks = [];
  if (req.method !== "GET" && req.method !== "HEAD") {
    for await (const chunk of req) {
      chunks.push(chunk);
    }
  }
  const body = chunks.length ? Buffer.concat(chunks) : undefined;

  const headers = new Headers();
  for (const [key, val] of Object.entries(req.headers)) {
    if (val === undefined) continue;
    if (Array.isArray(val)) {
      for (const v of val) headers.append(key, v);
    } else {
      headers.set(key, val);
    }
  }

  const webReq = new Request(fullUrl, {
    method: req.method || "GET",
    headers,
    body,
  });

  const entry = await getServerEntry();
  const webRes = await entry.fetch(webReq, {}, { waitUntil() {} });

  res.statusCode = webRes.status;
  webRes.headers.forEach((value, key) => {
    if (key.toLowerCase() === "transfer-encoding") return;
    res.setHeader(key, value);
  });
  if (!res.hasHeader("Permissions-Policy")) {
    res.setHeader("Permissions-Policy", "microphone=(self)");
  }

  if (req.method === "HEAD" || !webRes.body) {
    res.end();
    return;
  }

  const reader = webRes.body.getReader();
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    res.write(value);
  }
  res.end();
}

const port = Number(process.env.PORT || 3000);
const host = "0.0.0.0";

const server = http.createServer(async (req, res) => {
  try {
    const method = req.method || "GET";
    const reqHost = req.headers.host || `localhost:${port}`;
    const fullUrl = `http://${reqHost}${req.url || "/"}`;
    const url = new URL(fullUrl);
    const { pathname } = url;

    // 1. Health check
    if (pathname === "/healthz") {
      res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" });
      res.end(method === "HEAD" ? undefined : "ok");
      return;
    }

    // 2. API and TanStack server functions
    if (pathname.startsWith("/api/") || pathname.startsWith("/_serverFn")) {
      await handleDynamicRequest(req, res, fullUrl);
      return;
    }

    // 3. Static files from .output/public BEFORE SPA fallback
    if (method === "GET" || method === "HEAD") {
      const staticMatch = resolveStaticFile(pathname);
      if (staticMatch) {
        sendFile(res, staticMatch.filePath, method, pathname.startsWith("/assets/"));
        return;
      }
    }

    // 4. Never serve SPA HTML for missing /assets/* or paths with a file extension
    if (isAssetOrFilePath(pathname)) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end(method === "HEAD" ? undefined : "Not found");
      return;
    }

    // 5. SPA fallback for non-API, non-asset routes
    if (method === "GET" || method === "HEAD") {
      const shellPath = resolveSpaShell();
      if (shellPath) {
        sendFile(res, shellPath, method, false);
        return;
      }
    }

    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end(method === "HEAD" ? undefined : "Not found");
  } catch (error) {
    console.error("Production server error:", error);
    if (!res.headersSent) {
      res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
    }
    res.end("Internal Server Error");
  }
});

server.listen(port, host, () => {
  console.log(`Server listening on http://${host}:${port} (static: ${PUBLIC_DIR})`);
});
