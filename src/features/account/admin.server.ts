// Load the Admin SDK from the Node installation. Bundling gRPC for a worker
// strips Node runtime hooks and can produce a successful but unusable build.
import { createRequire } from "node:module";
const load = createRequire(import.meta.url);
export const { getApps, initializeApp } = load(
  "firebase-admin/app",
) as typeof import("firebase-admin/app");
export const { getAuth } = load("firebase-admin/auth") as typeof import("firebase-admin/auth");
export const { getFirestore, FieldPath, Timestamp, FieldValue } = load(
  "firebase-admin/firestore",
) as typeof import("firebase-admin/firestore");
