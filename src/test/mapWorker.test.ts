import { describe, expect, it, vi } from "vitest";
import { classifyMapError } from "@/features/location/mapErrors";

const { setWorkerUrl } = vi.hoisted(() => ({ setWorkerUrl: vi.fn() }));
vi.mock("maplibre-gl", () => ({ setWorkerUrl }));
vi.mock("maplibre-gl/dist/maplibre-gl-worker.mjs?url", () => ({
  default: "/assets/maplibre-gl-worker-test.mjs",
}));

describe("production map worker", () => {
  it("sets the bundled module worker URL when the browser module loads", async () => {
    await import("@/features/location/maplibre.client");
    expect(setWorkerUrl).toHaveBeenCalledOnce();
    expect(setWorkerUrl.mock.calls[0]?.[0]).toMatch(/maplibre-gl-worker.*\.mjs/);
  });
});

describe("map failure diagnosis", () => {
  it("identifies MapLibre's real worker failure without blaming authorization", () => {
    expect(
      classifyMapError(new Error("Worker failed to load. Check that the worker URL is correct.")),
    ).toBe("worker");
  });
  it.each([401, 403])("identifies tile authorization status %i", (status) => {
    expect(classifyMapError({ status, message: "AJAXError" })).toBe("authorization");
  });
  it("does not mislabel an unavailable tile as an authorization problem", () => {
    expect(classifyMapError({ status: 404, message: "Not Found" })).toBe("other");
  });
  it("identifies network failures", () => {
    expect(classifyMapError(new TypeError("Failed to fetch"))).toBe("network");
  });
});
