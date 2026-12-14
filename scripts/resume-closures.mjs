// Server operator only. No UID parameter and no ability to initiate deletion.
import { services, resume, finishDeparture } from "../src/features/account/lifecycle.server.ts";
import { rows } from "../src/features/account/data.server.ts";
import config from "../firebase-applet-config.json" with { type: "json" };
const ctx = services(config.projectId, config.firestoreDatabaseId);
for await (const job of rows(ctx.db.collection("accountClosures").where("pending", "==", true))) {
  try {
    await resume(ctx, job.id);
  } catch {
    process.exitCode = 1;
  }
}

for await (const job of rows(ctx.db.collection("financeDepartures"))) {
  try {
    await finishDeparture(ctx.db, job.id);
  } catch {
    process.exitCode = 1;
  }
}
