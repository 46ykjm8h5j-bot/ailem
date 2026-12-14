import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";

if (process.env.FIRESTORE_EMULATOR_HOST !== "127.0.0.1:8080") {
  throw new Error(
    "Local Firestore emulator required on 127.0.0.1:8080. Run bun run test:security.",
  );
}

const suites = readdirSync("src/test")
  .filter((name) => name.endsWith(".emulator.test.ts"))
  .map((name) => "src/test/" + name);
for (const feature of ["money", "messages", "safety", "profile", "location", "ayla", "finance"]) {
  if (!suites.includes("src/test/" + feature + "Rules.emulator.test.ts")) {
    throw new Error("Missing Firestore security suite for " + feature);
  }
}

if (!suites.includes("src/test/financeQueries.emulator.test.ts")) {
  throw new Error("Missing read-only Finance query security suite");
}

const result = spawnSync(
  process.execPath,
  ["node_modules/vitest/vitest.mjs", "run", "--no-file-parallelism", ...suites],
  { stdio: "inherit" },
);
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
