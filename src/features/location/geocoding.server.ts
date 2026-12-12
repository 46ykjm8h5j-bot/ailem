import {
  normalizeGeocodeQuery,
  parseProviderPlaces,
  roundGeocodeCoordinate,
  type GeocodePlace,
  type GeocodeResult,
} from "./geocoding";

type Lookup = { cacheKey: string; queryText: string; url: URL; take: number };

const CACHE_TTL_MS = 30 * 86400000;
const RATE_WINDOW_MS = 3600000;
const RATE_LIMIT = 60;
const MAX_CACHE_ENTRIES = 500;

const geocodeCache = new Map<string, { results: GeocodePlace[]; expiresAt: number }>();
const rateBuckets = new Map<string, { count: number; resetAt: number }>();

const failure = (error: "forbidden" | "limit" | "unavailable"): GeocodeResult => ({
  ok: false,
  error,
});

function consumeRateLimit(userId: string): boolean {
  const now = Date.now();
  const bucket = rateBuckets.get(userId);
  if (!bucket || bucket.resetAt <= now) {
    rateBuckets.set(userId, { count: 1, resetAt: now + RATE_WINDOW_MS });
    return true;
  }
  if (bucket.count >= RATE_LIMIT) return false;
  bucket.count += 1;
  return true;
}

function getCachedPlaces(cacheKey: string): GeocodePlace[] | null {
  const entry = geocodeCache.get(cacheKey);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    geocodeCache.delete(cacheKey);
    return null;
  }
  return entry.results;
}

function setCachedPlaces(cacheKey: string, results: GeocodePlace[]) {
  if (geocodeCache.size >= MAX_CACHE_ENTRIES) {
    const oldest = geocodeCache.keys().next().value;
    if (oldest !== undefined) geocodeCache.delete(oldest);
  }
  geocodeCache.set(cacheKey, {
    results: results.map(({ id, name, label, lat, lng }) => ({ id, name, label, lat, lng })),
    expiresAt: Date.now() + CACHE_TTL_MS,
  });
}

async function performLookup(userId: string, lookup: Lookup): Promise<GeocodeResult> {
  try {
    if (!userId) return failure("forbidden");
    if (!consumeRateLimit(userId)) return failure("limit");

    const cached = getCachedPlaces(lookup.cacheKey);
    if (cached) return { ok: true, results: cached };

    const response = await fetch(lookup.url, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) return failure("unavailable");
    const results = parseProviderPlaces(await response.json(), lookup.take);
    if (!results) return failure("unavailable");

    setCachedPlaces(lookup.cacheKey, results);
    return { ok: true, results };
  } catch {
    return failure("unavailable");
  }
}

export async function searchAddressServer(
  userId: string,
  rawQuery: string,
  apiKey: string,
): Promise<GeocodeResult> {
  const query = normalizeGeocodeQuery(rawQuery);
  const url = new URL("https://api-eu.stadiamaps.com/geocoding/v1/search");
  url.searchParams.set("text", query);
  url.searchParams.set("size", "8");
  url.searchParams.set("api_key", apiKey);
  return performLookup(userId, {
    cacheKey: `search:v1:${query.toLocaleLowerCase("en-US")}`,
    queryText: query,
    url,
    take: 8,
  });
}

export async function reverseGeocodeServer(
  userId: string,
  lat: number,
  lng: number,
  apiKey: string,
): Promise<GeocodeResult> {
  const roundedLat = roundGeocodeCoordinate(lat);
  const roundedLng = roundGeocodeCoordinate(lng);
  const queryText = `${roundedLat.toFixed(3)},${roundedLng.toFixed(3)}`;
  const url = new URL("https://api-eu.stadiamaps.com/geocoding/v1/reverse");
  url.searchParams.set("point.lat", String(roundedLat));
  url.searchParams.set("point.lon", String(roundedLng));
  url.searchParams.set("size", "1");
  url.searchParams.set("api_key", apiKey);
  return performLookup(userId, {
    cacheKey: `reverse:v1:${queryText}`,
    queryText,
    url,
    take: 1,
  });
}
