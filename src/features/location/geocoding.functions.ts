import { createServerFn } from "@tanstack/react-start";
import { requireFirebaseAuth } from "@/integrations/firebase/auth.server";
import { geocodeSearchSchema, reverseGeocodeSchema, type GeocodeResult } from "./geocoding";

export const searchAddress = createServerFn({ method: "POST" })
  .middleware([requireFirebaseAuth])
  .inputValidator((input: unknown) => input)
  .handler(async ({ data, context }): Promise<GeocodeResult> => {
    const parsed = geocodeSearchSchema.safeParse(data);
    if (!parsed.success) return { ok: false, error: "invalid" };
    const apiKey = process.env["STADIA_MAPS_API_KEY"];
    if (!apiKey) return { ok: false, error: "unavailable" };
    const { searchAddressServer } = await import("./geocoding.server");
    return searchAddressServer(context.userId, parsed.data.query, apiKey);
  });

export const reverseGeocode = createServerFn({ method: "POST" })
  .middleware([requireFirebaseAuth])
  .inputValidator((input: unknown) => input)
  .handler(async ({ data, context }): Promise<GeocodeResult> => {
    const parsed = reverseGeocodeSchema.safeParse(data);
    if (!parsed.success) return { ok: false, error: "invalid" };
    const apiKey = process.env["STADIA_MAPS_API_KEY"];
    if (!apiKey) return { ok: false, error: "unavailable" };
    const { reverseGeocodeServer } = await import("./geocoding.server");
    return reverseGeocodeServer(context.userId, parsed.data.lat, parsed.data.lng, apiKey);
  });
