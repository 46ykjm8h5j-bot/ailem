# AILEM technical baseline and launch review

13 December 2026 · Target release 1 January 2027

**Hold release.** The web build succeeded. Isolated Firestore tests exposed youth location and financial privacy risks. Valid allowance writes failed and SOS coverage is unreliable. No live family records, production settings or App Store Connect records were inspected.

## Source and scope

[46ykjm8h5j-bot/ailem, main at 28fe40f2f0f5673a6e838fd36d71b0dfe5b7c4e5](https://github.com/46ykjm8h5j-bot/ailem/tree/28fe40f2f0f5673a6e838fd36d71b0dfe5b7c4e5) was cloned into an empty workspace. Git reported a clean main before creating local branch `chore/ailem-launch-baseline`. The local clone has no push remote. No existing checkout or user work was overwritten. All code references below use the original commit.

The original AGENTS.md lines 1–31 and 46–56, README.md lines 5–24, roadmap.md lines 84–145, .lovable reviews and milestone reports describe former Lovable or Supabase workflows. Prior SQL tests, deployment instructions and scheduled retention jobs establish no Firebase guarantees. The original agent guide is archived under docs/history. The historical reports and roadmap retain their text. Treat security_spec.md as intended policy and check it against the rules.

## How the app works

- React 19, TypeScript, Tailwind, TanStack Start, Router and Query run a client-rendered shell. vite.config.ts still uses the Lovable Vite preset. src/router.tsx and src/routes/__root.tsx establish routing, cache, account session, error handling and Azerbaijani, English, Russian and Turkish translations. src/routes/index.tsx opens authentication. src/routes/_authenticated/route.tsx gates the account routes. The app loader and AccountApp load family, organizer and feature screens. /demo has separate preview routes.
- src/integrations/firebase/firebase.ts:1–8 initializes Firebase Auth and the configured Firestore database. Browser SDK reads and writes rely on firestore.rules. Verified email and active membership gate family access (19–24, 83–110). Server requests use Firebase ID tokens. src/start.ts configures middleware and src/features/account/sessionMiddleware.ts attaches the token for server functions.
- scripts/serve.mjs serves built assets and the SPA fallback, forwarding API and server-function traffic. src/server.ts:82–96 dispatches Ayla configuration, chat, transcription, money and safety. Protected handlers use the caller's credentials with Firestore REST. Gemini handles Ayla today. MapLibre GL renders the map with Stadia styles and server geocoding. No AI migration or native build was performed.
- firebase.json selects firestore.rules (3,517 lines) and local port 8080. The four emulator suites read this file, seed synthetic fixtures and clear their separate test databases. They exercise the local rules file, independent of what is deployed.

## Reproduction

Tested on macOS ARM64 with Bun 1.4.5, standalone Node 24.12.0, Firebase CLI 15.39.0 on PATH, Java 21 and Firestore emulator 1.22.0. CLI and Java are external prerequisites. Use a clean environment without live credentials. Limit automated test traffic to loopback. The browser Firebase module attempts a connection on import at lines 74–86, so do not assume a CLI project flag redirects browser SDK traffic. Ordinary Vitest runs here used an external Node network guard. Leave live Stadia tests disabled.

```sh
bun install --frozen-lockfile
bun run tsc --noEmit
bun run lint
bun run test
bun run test:security
bun run build
bun run tsc --noEmit
```

For development, `bun run dev` listens on port 3000. `bun run start` serves the build, `bun run preview` invokes Vite preview and `bun run test:watch` watches tests. Use isolated configuration before starting the app. The build prerenders the shell and copies it to .output/public/index.html. Build in a clean checkout because route generation changes a tracked file. Never discard existing edits.

The security command starts Firestore only through emulators:exec with demo-ailem-baseline. It checks the loopback host, requires all four suites, discovers additional matching files, runs serially and propagates failure. The existing test IDs are ailem-m5-rules-test, ailem-messages-rules-test, ailem-m6-rules-test and ailem-profile-rules-test. Use the wrapper with free port 8080, never supply a remote emulator. Direct invocation without the host exited 1. Emulator shutdown was observed. The ordinary test script retains optional skips.

## Measurements

| Check | Observed result |
|---|---|
| Frozen install | 674 packages installed. Recheck found no changes. Bun blocked default postinstall hooks for protobufjs and @firebase/util. Lockfile unchanged. |
| Build | Passed with standalone Node. One page prerendered and index.html present. Chunk size warning. The bundled desktop Node initially failed macOS signature checks for Lightning CSS. |
| ESLint | Failed with 14 formatting errors in five onboarding views and 37 warnings. |
| TypeScript | Failed with 239 diagnostics in 49 files on the checked-in tree. After route generation there were 224. The build added 63 lines for three demo routes. Only this generated change was reverted. |
| Vitest without emulator | 342 passed, 1 failed, 64 skipped out of 407 across 46 files (40 passed, 1 failed, 5 skipped). The skips comprise 61 Firestore tests and 3 live geocoding tests. |
| First concurrent run | 341 passed, 2 failed, 64 skipped. ProfileSheet timed out at src/test/realAppRedesign.test.tsx:595. Two subsequent runs passed that case. The missing synthetic calendar entry at line 405 persisted. jsdom also warned about canvas support. |
| Firestore | 56 passed, 5 failed, 0 skipped. Same failures before and after adding the command. An early launcher attempt ended with SIGKILL before results. Direct Node execution and the completed wrapper run agreed. |

ESLint and checked-in TypeScript diagnostics were identical before and after adding the test runner. No new failing check was observed. The successful build does not include a passing type check.

| Suite in src/test | Passed | Failed | Skipped | Evidence |
|---|---:|---:|---:|---|
| moneyRules.emulator.test.ts | 15 | 2 | 0 | Ledger coupling, child restrictions and backdating denials exercised. Valid settlement failed. |
| messagesRules.emulator.test.ts | 14 | 0 | 0 | Outsiders and nonparticipants denied, direct thread roles, rate limits, receipts and edits exercised (382–637, 815–1141). |
| safetyRules.emulator.test.ts | 2 | 3 | 0 | SOS creation, cancellation/resolution and emergency privacy failed. Denials may reflect missing authentication claims. |
| profileRules.emulator.test.ts | 25 | 0 | 0 | Profile edits, avatars, phone permissions and outsider access exercised (150–end). |

Separately, 46 synthetic operations used verified test identities in a disposable emulator. These are observations, excluded from suite totals. A member of a different family was denied the tested reads of the private event, money, emergency information, profile, preferences and live locations. Only the creator read the private event. Only the user read their profile and preferences. A guardian could read the assigned child's emergency information while the ordinary adult could not. These were individual document checks, not exhaustive list, update or removal tests. See firestore.rules:1598–1600, 1656–1658, 1977–1982, 3186–3194 and 3365–3374.

## Findings by priority

### Critical

**Youth location and revocation.** security_spec.md:13 forbids youth sharing. src/features/location/rules.ts:3–5 currently includes both youth roles. In the emulator, both child and teen identities enabled sharing and wrote coordinates with history disabled. Both could create trips after settings were deleted or sharing was paused. Deleting the child's settings alone left the last point readable by the assigned guardian. Ordinary adults and the other family were denied the tested guardian-only points. The normal UI batches a point deletion on pause or off (src/features/location/location.functions.ts:413–419). The database still accepts a separate settings deletion. See firestore.rules:745–795, 2147–2172, 2178–2203 and 2208–2227. This establishes a policy gap in local rules. It does not establish a production incident.

### High

- **Children's financial privacy.** Both an ordinary adult and assigned guardian read the same child's balance and ledger entry. Another family and a sibling were denied. Owner/adult status grants access independent of guardian assignment. Allowance management and transfers also use broad adult checks. See firestore.rules:102–110, 2530–2537, 2577–2584, 2626–2632 and src/features/money/moneyHandler.server.ts:328–335. Confirm the intended owner exception and adult powers before changing permissions.
- **Allowance reliability.** Firestore reached its 1,000-expression limit during allowed writes (firestore.rules:2554, 2581, 2643). The first valid payment in src/test/moneyRules.emulator.test.ts:534–545 failed before the duplicate attempt. The valid weekly case at 586–601 failed before the subsequent monthly check. Backdating denials at 506–532 and 565–585 passed, but denial alone cannot prove the intended safeguard caused it. Duplicate protection remains unverified.
- **SOS verification.** Synthetic accounts in src/test/safetyRules.emulator.test.ts:128, 301, 385 lack the verified-email claim required at firestore.rules:19–20. An out-of-tree diagnostic copy with that claim alone passed 4 of 5. The remaining SOS batch at lines 155–201 uses windowStartMs and omits lastSosId. Rules at 2857–2870 and 2907–2914 expect windowStart and lastSosId. The real handler supplies those fields at src/features/safety/safetyHandler.server.ts:353–372. The stale fixture leaves actual SOS delivery unverified. No assertion or tracked fixture changed.
- **Sample amounts in authenticated money.** The default-off large amount switch replaces balances and ledger amounts in src/features/money/AdultMoneyScreen.tsx:22,124,208–209,307,330,533 and ChildMoneyScreen.tsx:23,135,231–266,524. The latter also prefills Request to Buy (574,646–674) from src/lib/sampleData.ts:408. Submission has validation and confirmation. No persisted sample transaction was demonstrated.
- **Ayla and minors.** Missing or unrecognized configuration enables youth access. Only false or 0 disables it (src/features/ayla/config.ts:23–30, chatHandler.server.ts:493, transcribeHandler.server.ts:182). The chat handler builds a family context payload at 536–558. Verify clear AI disclosure and explicit permission before personal data leaves the app. No live provider or deployed setting was tested.
- **App Store readiness.** The real profile disables account deletion, privacy policy and export (src/features/account/ProfileSheet.tsx:725–753). Only Google popup sign-in was found (src/features/account/AuthScreen.tsx:31–38,70). Apple requires in-app deletion for apps offering account creation and accessible privacy links. Plan a qualifying equivalent login such as Sign in with Apple unless an exception applies. Export is a separate product and market review item. See [Apple guidelines 4.8, 5.1.1 and 5.1.2](https://developer.apple.com/app-store/review/guidelines/). vite.config.ts:12–18 builds a web shell. No tracked iOS project, signing setup, entitlements, privacy manifest or native wrapper was found. Confirm any separate iOS project, device permission descriptions, review access, privacy disclosures and device testing.

### Medium

- **Ayla usage race.** src/features/ayla/context.server.ts:437–487 sums daily usage and then conditionally updates one user. Two different users could each see space for the last request. firestore.rules:2258–2278 caps each user separately. This is a code review finding. No concurrent load test was run.
- **Personal details in diagnostics.** src/integrations/firebase/firebase.ts:51–71 logs and throws identity and provider details on some errors. External collection was not established. Lines 74–86 also initiate an import-time connection check in browser environments. Keep test traffic isolated.
- **Reliability.** Type errors remain after route generation, including src/components/ailem/MessagesConversation.tsx:295,324 and src/test/stickers.test.tsx:157,179,199. The recurring Home test at src/test/realAppRedesign.test.tsx:271–277,405 did not find its synthetic event. Its cause is unresolved.

### Low

- **Maintenance.** Formatting failures include src/features/onboarding/ui/ChoosePathView.tsx:48,62,83. The generated route tree at src/routeTree.gen.ts:19–23 trails the three demo routes. Historical workflow instructions are now labelled. The active Vite preset remains intentional for this baseline.

## Next approval

Prioritize Task 002, youth location consent and revocation. Add failing emulator cases for both youth roles, assigned and unassigned adults, removal, audience changes, pause, deletion and history. Then align all write paths and reader access with the approved consent policy. Require regression tests before rollout. Keep SOS fixture repair, allowance integrity, guardian policy, account lifecycle and iOS readiness as launch blockers.

The founder should confirm youth sharing and retention policy, decide who may view or manage child money, approve AI data handling and provide the privacy policy, account deletion/ownership transfer decisions and status of Apple Developer access or a separate iOS project. No credentials are needed in chat.

## Local handoff

The checkout is in `work/ailem` beneath this chat's workspace. The local diff covers nine files. AGENTS.md was updated and its original archived. README.md, roadmap.md and the two milestone reports now flag historical material. This baseline, a package.json script and scripts/test-security.mjs complete the changes. Application source, existing tests, Firestore rules, firebase.json and bun.lock remain unchanged. No commit, push, merge or deployment was made.

To reuse the workspace-only tools from this chat's workspace root in a temporary shell, run the following. The ordinary and security checks are independent and both currently return failure.

```sh
(
  export W="$PWD/work"
  export PATH="$W/bin:$W/node_modules/.bin:$PATH"
  source "$W/env"
  cd "$W/ailem" || exit 1
  unset FIRESTORE_EMULATOR_HOST AILEM_GEOCODE_LIVE_TESTS
  NODE_OPTIONS="--require=$W/local.cjs" bun run test
  bun run test:security
)
```
