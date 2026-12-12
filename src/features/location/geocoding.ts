import { z } from "zod";

export const geocodeSearchSchema = z.object({
  query: z.string().trim().min(2).max(200),
});

export const reverseGeocodeSchema = z.object({
  lat: z.number().finite().min(-90).max(90),
  lng: z.number().finite().min(-180).max(180),
});

export const geocodePlaceSchema = z.object({
  id: z.string().min(1).max(300),
  name: z.string().min(1).max(300),
  label: z.string().min(1).max(500),
  lat: z.number().finite().min(-90).max(90),
  lng: z.number().finite().min(-180).max(180),
});

export type GeocodePlace = z.infer<typeof geocodePlaceSchema>;
export type GeocodeResult =
  | { ok: true; results: GeocodePlace[] }
  | { ok: false; error: "invalid" | "forbidden" | "limit" | "unavailable" };

export const geocodeCacheSchema = z.object({
  results: z.array(geocodePlaceSchema).max(8),
});

export function normalizeGeocodeQuery(query: string): string {
  return query.normalize("NFKC").trim().replace(/\s+/g, " ");
}

/** About 100 m of latitude; longitude becomes progressively finer away from the equator. */
export function roundGeocodeCoordinate(value: number): number {
  const rounded = Number(value.toFixed(3));
  return Object.is(rounded, -0) ? 0 : rounded;
}

const providerFeatureSchema = z.object({
  geometry: z.object({
    coordinates: z.tuple([z.number().finite(), z.number().finite()]),
  }),
  properties: z.object({
    gid: z.string().min(1).max(300).optional(),
    name: z.string().min(1).max(300).optional(),
    label: z.string().min(1).max(500),
  }),
});

/** Accept only the small place DTO used by the app; discard all other provider fields. */
export function parseProviderPlaces(payload: unknown, take = 8): GeocodePlace[] | null {
  const envelope = z.object({ features: z.array(z.unknown()).max(100) }).safeParse(payload);
  if (!envelope.success) return null;
  const results: GeocodePlace[] = [];
  for (const candidate of envelope.data.features) {
    const parsed = providerFeatureSchema.safeParse(candidate);
    if (!parsed.success) continue;
    const [lng, lat] = parsed.data.geometry.coordinates;
    if (lat < -90 || lat > 90 || lng < -180 || lng > 180) continue;
    const { gid, name, label } = parsed.data.properties;
    const place = geocodePlaceSchema.safeParse({
      id: gid ?? `${lat},${lng}`,
      name: name ?? label,
      label,
      lat,
      lng,
    });
    if (place.success) results.push(place.data);
    if (results.length === take) break;
  }
  return results;
}
