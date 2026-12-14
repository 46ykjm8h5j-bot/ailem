# AILEM · Location security and youth consent

Task 002 · Local implementation, 13 December 2026 · Target release 1 January 2027

**Release decision remains on hold.** The local location tests pass. A production guardian verification process, migration review, device validation and resolution of outstanding release risks are still required. No Firebase deployment or production data access took place.

## Baseline

The local branch is `chore/ailem-launch-baseline`. Checkpoint `c247eaf14b60d53a904ac6a77f07d96039cd25ba` contains the nine Task 001 changes only. Its parent is `28fe40f2f0f5673a6e838fd36d71b0dfe5b7c4e5`. Task 002 remains an uncommitted diff against that checkpoint. The earlier technical baseline is a historical measurement. This document and security_spec.md supersede the former blanket prohibition on youth sharing.

## Why the previous behavior was unsafe

1. A member could turn sharing on without a verified guardian grant. The application accepted both youth roles and the database checked schema and membership alone.
2. Live reads trusted the audience saved on the point. Deleting settings could leave an accessible point. A separate setting could even specify a different audience.
3. Trips had no active-sharing or history check. A renewed relationship could inherit old data if access were based only on current assignment.
4. SOS and check-in recipients can differ from live map viewers. Copying youth coordinates into persistent messages could outlast consent.

## Authorization protocol

All paths below are under `families/{familyId}`. A missing setting means off. Use active membership records and verified Firebase identities. Sharing by adults keeps the existing family, adults and guardians choices and the existing restriction to adult viewers of others' locations.

1. **Independent verification.** A trusted operator or backend must establish the guardian's authority for this particular youth member. No client, including a family owner, can issue a `locationVerifications/{youthMemberId}` document. It binds guardian_id, guardian_uid, youth_uid, assignment_at (the exact guardians document creation timestamp) and verified_at (a fresh trusted timestamp). A verified email or assignment alone is insufficient. Do not store identity documents in these records.
2. **Guardian decision.** Only that verified assigned guardian can authorize via `locationGrants/{youthMemberId}`. The grant binds guardian_id and verified_at with a new server granted_at. This implementation supports one independently verified guardian per youth at a time. Other assigned adults gain no coordinates. The owner can read grant metadata for assignment cleanup. A grant cannot turn on sharing.
3. **Youth choice.** The map names the viewer, explains live location and trips, allows cancellation and requests browser permission. Only the youth's authenticated account can activate its setting. The youth setting must use the guardians audience, server updated_at and a grant_at equal to the current granted_at. The publishing page keeps its activation timestamp in memory. A second device or reloaded page requires a new local choice before it can start collecting. The user can pause indefinitely or stop. Adults retain timed pauses.
4. **Live data.** Youth points and trips carry sharing_at matching the exact setting updated_at. Coordinate bounds, accuracy and server timestamp checks apply. Cross-member reads require current sharing, the permitted audience and valid membership. Youth reads by a guardian additionally require the exact proof, grant, assignment and activation. Old grants cannot resume sharing. Restrictions apply to database clients independently of the UI.
5. **Revocation.** Pausing, stopping, deleting settings, revoking the grant or removing the relevant assignment requires atomic live-point cleanup. Grant deletion invalidates the old setting even if it still says sharing. The app evaluates effective consent, clears query data, trip buffers, markers and cached addresses, and stops the foreground watch when it receives the change. Reads of location data use server checks. Never present stale snapshots as authorization.
6. **Trips.** New trips and edits require active sharing and enabled history. The member can read and delete their own history. Youth viewers outside the member's account are restricted to the currently authorized guardian and the current activation only. A previous trip cannot be relabelled for a new session. No retention duration changed.
7. **Safety.** Youth SOS and manual check-ins continue without embedded coordinates or place IDs. Youth automatic place alerts are suppressed because their persistent recipient model is broader than the location grant. Authorized guardians can use the live map. Adult location-enabled safety messages remain supported. A person can still voluntarily type a location in free text.

## Operational requirements and migration

- Approve the independent verification process and who is permitted to issue, replace and revoke proofs. This repository has no production identity verification provider. With no trusted proof the youth flow stays off. The emulator uses synthetic proofs only.
- Check membership roles and guardian relationships before rollout. Roles come from family membership records. Birth date, identity and legal authority cannot be inferred from them. Review the owner-controlled role change policy. Crossing the adult/youth boundary clears live settings and points.
- Do not backfill consent from assignments, existing flags or historical coordinates. For each legacy youth account, remove the live point and reset settings together in an approved migration. Preserve private history pending retention review. Review legacy SOS, place events, notifications, check-ins, caches and prior data exports for stored location information before release.
- A privileged verifier bypasses client rules. On invalidation or replacement it must atomically remove the prior proof, grant and live point, and reset the setting. Never reuse verification timestamps. If a record is removed outside that procedure, current proof checks deny guardian access but physical cleanup still requires the trusted service.
- Validate production indexes, read costs, large families and mobile permission transitions in staging. The app now reads individual authorized documents instead of broad coordinate queries. A disconnected device cannot receive an immediate remote signal. Revocation prevents future authorized reads and writes after commit. It cannot erase previously viewed, cached or copied information.
- Firestore can enforce authenticated account actions and timestamps. It cannot independently certify that a person read the notice, physically holds a particular device, granted an OS prompt, or reported genuine GPS data. Browser permission and session checks are application controls. No native device attestation was added.

## Verification results

The local runner used the isolated demo-ailem-baseline emulator with demo-ailem-location for the new suite. All fixtures were synthetic. The app integration test supplies emulator Firestore clients and simulated signed-in identities. The ordinary Vitest checks used the workspace's external network guard. It blocked a browser SDK connection attempt in the profile suite.

| Check | Passed | Failed | Skipped |
|---|---:|---:|---:|
| Location emulator | 19 | 0 | 0 |
| Messaging emulator, final run | 14 | 0 | 0 |
| Profile emulator | 25 | 0 | 0 |
| Money emulator | 15 | 2 | 0 |
| Safety emulator | 2 | 3 | 0 |
| **bun run test:security** | **75** | **5** | **0** |
| Focused Vitest across ten location, map, migration, geocoding and safety files | 83 | 0 | 0 |
| Separate bun test ./src/test/mapV2.node.ts | 7 | 0 | 0 |
| Full bun run test without emulator | 349 | 2 | 83 |

The 83 focused tests overlap with the ordinary suite. They include seven interface tests using simulated geolocation and a stub map surface. The 83 ordinary skips comprise 80 separately executed emulator tests and three live Stadia tests. No physical device, native background behavior, real guardian identity or live notification delivery was verified.

- Both full security runs with 80 cases passed all 19 location tests. The first had 74 passes and six failures. The additional messaging failure at src/test/messagesRules.emulator.test.ts:637–671 concerned the coupled message/rate-limit write. The emulator reported an expression limit. It passed on the repeat. Its intermittent cause remains unresolved.
- The five repeat failures are the Task 001 allowance duplicate and valid payment scenarios at src/test/moneyRules.emulator.test.ts:534,586 and the SOS creation, cancellation/resolution and emergency privacy fixtures at src/test/safetyRules.emulator.test.ts:127,279,368. The latter omit verified email and include an obsolete SOS rate-limit payload. Narrow passing location-related safety tests do not certify end-to-end SOS delivery.
- The ordinary failures were a missing sample event at src/test/realAppRedesign.test.tsx:405 and duplicate Azerbaijani child labels at src/test/profileArea.test.tsx:108–109. A separate unmodified checkout of the checkpoint reproduced both failures in a two-file run (14 passed, 2 failed). The profile failure had not appeared in the original Task 001 summary.
- Production build passed, prerendered one page and produced .output/public/index.html. The known 63-line generated route delta was restored. ESLint reported the same 14 errors and 37 warnings. TypeScript reported 221 diagnostics in 47 files versus 239 in 49 at the checkpoint. No new diagnostic location remained after accounting for moved lines and translated key unions.
- Run bun run test:security with the isolated toolchain in docs/TECHNICAL_BASELINE.md. It now requires five suites. It exited with status 1 because of the reported failures.

## Code references

- firestore.rules:914–992, 2011–2038 and 2215–2286 contain proof, assignment, grant, active sharing and history checks. SOS and check-in paths start at 2895 and 3027.
- firebase-blueprint.json and src/integrations/firebase/types.ts describe the added documents and timestamps. Preserve Firestore timestamp precision.
- src/features/location/consent.ts, location.functions.ts:156,314,437 and history.functions.ts implement the client reads, state transitions and scoped trips. locationService.ts and FullScreenMapView.tsx clear active watches and transient data.
- src/features/location/RealMap.tsx:124,386,544–655 and src/i18n/{az,en,ru,tr}.ts implement the permission flow. src/features/account/functions.ts handles removal and role changes.
- src/features/safety/safetyHandler.server.ts:250,501,593, safety/api.ts and account/AccountApp.tsx limit safety copies and scope subscriptions.
- src/test/locationRules.emulator.test.ts and src/test/locationConsent.test.tsx provide database and interface coverage. Migration fixtures now supply explicit authorization. The SOS handler test retains positive adult coordinate checks and adds youth redaction checks.
