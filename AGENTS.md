# AILEM development rules

Read [the technical baseline](docs/TECHNICAL_BASELINE.md) before working. The current project uses Google AI Studio and Firebase. [Former instructions](docs/history/AGENTS.lovable.md), Lovable reviews, milestone reports and roadmap entries document earlier work only. Do not follow their sync, database, gateway or deployment steps.

## Keep changes safe

- Inspect the branch, commit and working tree first. Use an isolated local branch. Preserve uncommitted work and stop before overwriting it. Never rewrite published history, push to main, deploy the app or modify production Firebase.
- Preserve working behavior. Do not rebuild the application or change approved design tokens, motion, navigation or the Ayla orb. Preserve mobile layouts, accessibility, keyboard focus, reduced motion and back dismissal. Use the existing AILEM primitives, BottomSheet and CSS variables. Keep inactive panels hidden and mounted where state depends on it.
- Keep Azerbaijani (default), English, Russian and Turkish complete. Use useT() with src/i18n/{az,en,ru,tr}.ts for all visible strings.
- Never expose credentials, tokens, API keys or family records in code, logs, prompts, tests, reports or browser bundles. Keep provider secrets server-side. Never use real families or a live Firebase project in automated tests.
- Report exactly what was tested, what failed and what was skipped. Explain consequences in plain English. Never remove assertions or weaken security rules to make checks pass.

## Architecture and boundaries

- React 19 and TypeScript use TanStack Start, Router and Query with Vite and Tailwind. Keep browser APIs in client effects or handlers. Preserve the client-only MapLibre worker and Stadia attribution. Avoid duplicate Vite plugins and hand edits to generated routes.
- Firebase Authentication and Cloud Firestore are the sole active identity and database stack. Never reintroduce Supabase. Preserve AccountSession, cache invalidation, authenticated request middleware and server-side authorization. Enforce family membership, role, assigned guardian, visibility and consent in Firestore rules and relevant handlers. A hidden button is never an access check.
- Isolate /demo, preview roles, sample values and in-memory state from authenticated sessions, caches, writes and permissions. Never substitute sample data for a loading, missing or failed real account.
- Preserve exact integer minor units and localized money formatting, ledger consistency and idempotency. Preserve calendar time zones, recurrence and date-only semantics. Keep location revocation, history and youth permissions explicit.
- Keep Ayla chat and transcription behind authenticated server endpoints. Gemini is the current provider. Provider changes require a separate task.
- Use the committed bun.lock and bun install --frozen-lockfile. Run build, lint, TypeScript, bun run test and bun run test:security as documented. The ordinary test command alone skips Firestore coverage without an emulator.
