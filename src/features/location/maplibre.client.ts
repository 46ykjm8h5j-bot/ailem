import * as maplibregl from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";

// MapLibre 6 ships CSP-compatible ESM and a separate, self-contained module worker.
// Vite emits this ?url asset on our origin instead of guessing a path beside a chunk.
maplibregl.setWorkerUrl(workerUrl);

export { maplibregl };
