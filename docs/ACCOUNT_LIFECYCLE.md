# AILEM Task 005 · Local implementation and launch review

14 December 2026 · Local branch `chore/ailem-launch-baseline` · Tasks 001–004 checkpoint `64dd6b213f1a540eb08376ed26490d862193896f`

**The privacy page is a local draft. Do not publish it as a finished policy.** No production account or database was inspected or changed.

## Review locally

Open [the synthetic login](http://127.0.0.1:4177/auth?sample=1), tap the profile avatar and scroll to Privacy and data. [Read the public draft](http://127.0.0.1:4177/privacy). The isolated copy connects only to local Firestore and Firebase Auth for account actions. A temporary sign-in fixture selects a synthetic identity. The repository contains no sample login shortcut. Other APIs and external connections are blocked in this preview. Do not enter real credentials. The main settings and confirmation components and lifecycle handler are the application code. A live Google popup and a physical file saved to the device remain unverified.

## Inventory and disposition

The inventory comes from the repository's Firestore rules, Firebase types, client repositories, and API handlers. It covers the current application schema. Historical orphan collections, provider-side copies or alternate projects outside that schema require a separate operator inventory.

| Area | Handling |
|---|---|
| Firebase Authentication | Verify the caller and current email verification. Require Google reauthentication in the sheet and an Auth sign-in time within five minutes at the endpoint. Disable the user, revoke refresh tokens, then delete that single Firebase Auth user after Firestore cleanup. The underlying Google account remains. |
| Personal documents | Delete profiles, nested aylaMessages including assistant responses and proposals, user_preferences, memberAvatars and memberContacts for the member. Avatar photos are Firestore data URLs. No active Firebase Storage uploads or separate file bucket were found. Google-hosted profile image references are removed. |
| Local device | On confirmed completion clear the app's avatar cache, home completion/hint keys and profile local preferences, sign out the matching account and reload. No remote wipe of other devices, third-party caches, screenshots or downloads. |
| Family identity | Inspect all families and historical members by user_id, independent of the profile pointer. Remove memberByUid, members, associated invitations and inviteCodes, unclaimed invitation slots tied to the author and guardianByMember entries without surviving assignments. Remove pairs involving the departing person. Existing independent pairs assigned by a departing third party keep their original authority with a random non-account assigner reference. |
| Family ownership | For a departing owner, use the first active adult by member document ID with a matching active adult index, verified enabled Auth account and no pending closure. Update both owner records atomically. No guardian assignment is created. Owner-created family name is cleared to a neutral dash. Without a candidate the remaining members keep their roles and may leave or delete. Owner-only operations are unavailable pending a future recovery mechanism. The former creator reference is replaced with an unassigned random identifier. When no other linked member remains, remove the workspace and its known children. Removed account-linked memberships still count for preservation of their history. Invited placeholders do not. |
| Organizer | Remove authored events, tasks, groceryItems, groceryLists and savedPlaces. A list containing another author's items remains under a neutral label and random author reference. Remove participation, responses, completion, assignment, check-off, event and place references from surviving records. |
| Location and safety | Remove the current point and settings when starting a verified active membership closure. Clean locationVerifications, locationGrants, locationSettings, memberLocations, trips, checkIns, placePresence, placeEvents, SOS events, rates, receipts, alerts including nested alertRecipients and alertPreferences. Removal of a verifying guardian also clears affected youth grants, points and settings. Retain the youth's own history. Remove departing recipients and resolution identifiers on surviving alerts and events. Remove authored emergencyContacts and own emergencyInfo. Keep another member's medical information, clearing the departing editor reference and notes on their last edit. |
| Messages | Remove authored messages including in direct threads, preview text, matching reply snapshots, reactions, read state, preferences and messageRateLimits. Surviving peer messages, read state and preferences move to a new direct thread key with only the remaining participant. The archive is private. A dedicated archive browsing experience has not been added. Remove involving pings, pingCooldowns, own pingRateLimits, pingSettings and mute references. |
| Finance | For a departing child remove that account's moneyAccounts, moneyLedger, savingsGoals, purchaseRequests and allowanceRules as a unit of cleanup behind the family barrier. For surviving accounts keep exact integer balances, amounts, entry IDs, reversals, decision states and settlement history. Replace the departing actor with random references and clear ledger and decision notes. Disable allowance rules authored by that person. No extra ledger posting or automatic payment. |
| Other records | Remove own aylaUsage and own or directly targeted auditLog entries. References in free text written by others, independently copied content and untracked individual edits in shared documents cannot reliably be attributed. Those require a separate review process. |

## Safe retries and service boundaries

- The JSON POST endpoint at `/api/account/lifecycle` accepts export, delete or resume. It rejects client-supplied user IDs. Admin Auth checks verified tokens with revocation checking. A fresh sign-in also satisfies the server's five-minute freshness check. The UI explicitly reauthenticates.
- The first transaction creates a server-only `accountClosures/{uid}` barrier and `closureReceipts/{sha256}` entry. Rules reject stale client reads and writes. A temporary `familyClosures/{familyId}` barrier pauses ordinary access during that family's cleanup. A worker lease is checked on writes. Cleanup traverses children before parents, records a direct thread relocation before moving children and removes membership evidence last. A failed job stays pending. An expired worker lease may be reclaimed after two minutes.
- A random receipt kept on the initiating device can finish an already authorized job even after sign-out. It cannot initiate a job, change the target or return personal records. The sign-in, error and policy pages expose retry where a receipt is present. If the receipt is lost, the server operator can run `node scripts/resume-closures.mjs` on a configured Node host. This enumerates only pending jobs. **No scheduled worker is deployed.** A family can remain temporarily locked after a crash until recovery runs. Arrange automatic retries, monitoring, alerts and escalation before enabling the service.
- Completion follows actual Auth deletion and final Firestore commit. The blocked UID with pending false and a separate unlinked receipt hash with completion status remain. The retention and eventual disposal of both are undecided. No legal basis or retention period has been assumed.
- The Node server loads firebase-admin from installed dependencies. Live execution is off by default. A future approved runtime needs a secure server identity, least privilege, the exact project in AILEM_LIFECYCLE_PROJECT, the configured Firestore database and matching security rules. Do not enable deletion ahead of those rules. The edge-only runtime is unverified. Do not expose service credentials to Vite or browser code.

## Export scope

The download is a JSON object with format, guide, generatedAt, verified account email and display name, profile, preferences and personal sections. It uses 100-row document cursors until exhaustion and converts Firestore timestamps to UTC. It includes selected personal membership fields, avatars, own contact, location settings and history, personal health and safety fields, authored organizer data, sent messages and pings, read markers, own Ayla prompts and usage, audit activity, and the child's own money account, ledger, requests, allowances and goals. Empty groups may be omitted.

The server projects named primitive fields. No raw Auth records, service settings, tokens, passwords, invite capabilities, recipient rosters, other senders' messages or reply previews, guardian views of another person's finances, shared emergency contact lists or generated Ayla summaries are included. A user's own free text can contain names or details they typed. This is a scoped personal export, not a backup. Reads are paginated, but the response is assembled in memory and the scan is not a point-in-time snapshot. The family discovery scan, memory use, latency and deletion time need load testing before scale.

## Verification

| Local check | Result |
|---|---|
| Auth and Firestore lifecycle integration | 6 passed, 0 failed, 0 skipped. Includes 521 messages, 214 prompts, former memberships, unverified and invalid access, valid stale-write control, interrupted jobs, youth, successor and no-successor cases, exact financial values and final cleanup. |
| Privacy UI | 7 passed, 0 failed, 0 skipped. Four languages, confirmation, failed reauthentication, simulated JSON download and failed recovery. Included in ordinary tests. |
| bun run test:security | 101 passed, 0 failed, 0 skipped. Money 33, location 19, safety 10, messaging 14, profiles 25. |
| bun run test | 366 passed, 0 failed, 104 skipped. Includes the 101 security cases run separately. External connections blocked. |
| bun run build | Passed. A separate import and HTTP check caught and then verified a fix for bundled Admin SDK loading. |
| Built local endpoint | Synthetic export returned 200, anonymous delete 401, disposable account deletion 200, retry 200, stale export 401. Confirmed Auth and profile removal. |
| Static checks | TypeScript still reports 197 diagnostics. Lint reports 14 errors and 37 warnings. These checks are not green. |
| Browser | Observed sign-in policy link, real profile actions, disabled confirmation before acknowledgment, cancellation and export sheet. Download event observation timed out. No live Google sign-in or physical-device testing. |

Run `bun run test:lifecycle` with free local ports 8180 and 9198. It starts only the demo project in firebase.lifecycle.json. The final six-case rerun used the same script directly against the already running isolated emulators. The separate security command uses demo-ailem-baseline. Node 24 was used. The original settings test was updated to require three enabled controls. The organizer test now uses the fixture's Baku date. The child-role assertion checks the profile header separately from the family roster. No map, Ayla or navigation design changes. TanStack regenerated its route manifest for the privacy route and picked up three existing demo routes.

## Decisions before publication

Confirm the operator identity, privacy contact, launch countries, applicable age and guardian procedures, international transfers, provider terms and data flows, user requests and complaints process, retention and backup erasure schedules including logs and closure markers. Review the automatic adult succession rule, ownerless recovery, financial and health record treatment, stored SOS locations and shared-text attribution. Verify real provider authentication, delivery of the download on supported devices, production-scale recovery and an independent privacy/security review before publication. This draft makes no compliance claims.

## Task 008 Stage 4 · Manual Finance inventory and retention decision

**Founder review required before release.** Personal finance belongs to one account. A household keeps its shared ledger when someone leaves, is removed or deletes their account so other members can still reconcile expenses and goals. This is a product decision. No legal obligation or retention period is assumed.

The roots are `profiles/{uid}` for Personal and `families/{familyId}` for Family. Task 003 children's accounts and their lifecycle policy stay separate.

| Collection under either root | Export | Departure and closure |
|---|---|---|
| `financeTransactions` | Type, integer amount, category, title, note, date, month, links and void state | Remove private entries including voids. Preserve household records and deterministic bill expense IDs. |
| `financeBudgets` | Category, month and integer limit | Remove private limits. Preserve shared limits. |
| `financeBills` | Name, amount, category, first due date, recurrence and archive state | Remove private schedules. Preserve shared schedules and archive state. |
| `financeGoals` | Name, target and status | Remove private goals after their movements. Preserve shared goals. |
| `financeGoals/{goalId}/contributions` | Goal reference, kind, amount, date, month and void state | Remove private movements. Keep shared deposits and withdrawals, including voids. |
| `financeGoalBalances` | Personal total and last movement reference only | Remove private progress. Preserve shared progress without changing amounts. |

The JSON file also includes scope, record ID, version and available timestamps. An active adult can export their own authored entries in their current household. Household aggregates, peers' entries and identifiers for other actors are excluded. The server pages through all records for export and deletion, independent of the 1,000-document interactive view limit. Personal records queued for departure cleanup are excluded. No bank, AI or payment service receives these records.

Leaving or removing a linked member atomically removes membership access and writes `financeDepartures/{uid}` with family, member, requesting actor and server time. Only a real departure can queue the job. A pending marker blocks personal Finance even after rejoining. The app requests authenticated server cleanup via `finishDeparture` without supplying a target UID. The server checks the marker revision before every batch of up to 200 records, then removes the marker. A lost connection, unavailable Admin service or interruption leaves cleanup pending. Membership departure can succeed before physical deletion completes. The existing `scripts/resume-closures.mjs` operator runner also retries these jobs. A scheduled runner and monitoring must be arranged before rollout. Apply compatible rules, indexes, server and client together. Older clients cannot remove a linked member without the new marker.

On a regular departure the member record becomes inactive. On account deletion the worker also replaces matching shared creator and voiding actor references with an unlinked identifier behind the family lock. The app displays “Former member” for inactive or missing authors. Stored amounts, entry dates, versions, void states, contribution links and household text remain. Titles and notes can still identify a person. Review this residual risk and the policy before publication. When the last linked account closes, the existing workspace deletion policy removes all six household collections, including nested movements. No new ongoing retention period applies to the cleanup marker.
