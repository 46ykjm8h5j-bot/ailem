export type MapFailure = "worker" | "authorization" | "network" | "other";

export function classifyMapError(error: unknown): MapFailure {
  const message =
    error instanceof Error
      ? error.message
      : typeof error === "object" && error !== null && "message" in error
        ? String(error.message)
        : String(error);
  const status =
    typeof error === "object" && error !== null && "status" in error ? Number(error.status) : null;
  if (/worker/i.test(message)) return "worker";
  if (
    status === 401 ||
    status === 403 ||
    /\b(401|403)\b|unauthorized|forbidden|domain authorization/i.test(message)
  )
    return "authorization";
  if (/failed to fetch|network|offline|timeout|timed out|connection/i.test(message))
    return "network";
  return "other";
}
