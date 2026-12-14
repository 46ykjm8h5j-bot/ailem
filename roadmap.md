> **Historical material below.** Lovable, Supabase, migration, test and publishing instructions belong to the earlier architecture. Do not run them. See the [current baseline](docs/TECHNICAL_BASELINE.md).

# Step 2 — Adult Home screen (UI only)

- [x] Sample data file + "Sample" labels
- [x] Greeting row, bell/inbox sheets
- [x] Moments row + sheet, AI suggestion chips → AI tab
- [x] My Day / Our Family segmented switch with animation
- [x] Calendar, tasks, groceries previews (grocery reorder + strikethrough)
- [x] Family-only contextual card
- [x] Skeleton first load, pull-to-refresh, reduced motion
- [x] Translations in 4 languages; test 360/390/430

# Step 3 — Map tab (design preview, UI only)

- [x] Drawn placeholder map labelled "Map preview" (no map provider, no location access)
- [x] Floating controls, family pill, inbox dot, layers → preview sheets
- [x] Three pins, Əli stale; pin tap highlights People row
- [x] Sharing chip with Pause toggle; Check in toast; SOS "not active" sheet
- [x] Draggable People sheet (peek/half/full), states legend, Places sheet + Add a place
- [x] 4 languages; checked at 360/390/430

# Step 4 — AI tab conversation (design preview, UI only)

- [x] Conversation view, scripted replies (week, grocery, generic) labelled not real
- [x] Typing dots + thinking orb, streaming reply, grocery action card
- [x] Error demo via design-preview menu with Retry keeping text
- [x] Mic listening state (no microphone), history sheet, jump-to-latest pill
- [x] 4 languages; checked at 360/390/430

# Step 5 — Welcome, sign-in and create-account (design preview, UI only)

- [x] Welcome with language picker, Sign in, Create account, Join with code, Demo family
- [x] Sign in with validation, show/hide, reset screen, inert Google/Apple buttons
- [x] 10-step create-account flow with progress, skips, guardians, quiet hours, privacy + child safety
- [x] Join → sample confirmation; reachable from profile menu and /design
- [x] 4 languages; checked at 360/390/430

# Step 6 — Polish welcome, sign-in, create-account and language picker (UI only)

- [x] Reusable LanguagePicker (pill + sheet), used on welcome and profile menu; crossfade on change
- [x] Orb welcome, floating-label pill inputs with shake, loading → "Preview only"
- [x] Segmented progress, slide transitions, chips/check rows, pinned Continue + Skip
- [x] 4 languages; checked at 360/390/430

# Step 6 — Calendar tab (design preview, UI only)

- [x] Four date-preserving views, Monday-first localized dates, member filters
- [x] Sample events, accessible categories, detail/completion and conflict sheets
- [x] Dismissible weekly summary, Quick Add and unsaved add-event form
- [x] First-open skeleton, pull refresh, reduced motion; tests in four languages at 360/390/430

# Step 7 — Adult Finance tab (design preview, UI only)

- [x] Personal/Family snapshots, month selector, manual-balance honesty note
- [x] Exact minor-unit amounts, large-amount test switch, safe amount formatting
- [x] Budgets, bill details/paid toggle, goals, breakdown/trend, sample Ayla insights
- [x] Transactions, add sheet with keypad, large-amount confirmation, unsaved toast
- [x] Skeleton, pull refresh, reduced motion; four languages and 360/390/430 checks

# Step 8 — Child and teen experience (UI only)

- [x] Three-role preview switch and state-preserving navigation
- [x] Youth Home, School views and homework detail sheets
- [x] My Money, unsaved spending and purchase requests
- [x] Adult Family Finance requests and allowance sheets only
- [x] Rules tests, four languages, 360/390/430, reduced motion

# Sheet and pop-up motion polish (UI only)

- [x] Audit all overlay entry points and shared-sheet usage
- [x] Shared enter/exit lifecycle, tokens, focus, scroll, keyboard and back dismissal
- [x] Migrate Map People drawer and onboarding overlay without changing content
- [x] Verify conditional, nested, replacement and persistent sheets in four languages
- [x] Verify dragging, simulated keyboard, reduced motion and state restoration; physical-device and screen-reader testing remain unverified

# Map-to-Home display regression

- [x] Keep inactive Map surfaces out of painting and interaction without resetting tabs
- [x] Verify repeated navigation, Home controls, and retained Map state at 360/393/430/1280px; original black square and physical-device behavior remain unverified

# Production map worker correction (only)

- [x] Configure the installed MapLibre 6 CSP-compatible module worker as an explicit Vite URL asset; distinguish worker, authorization, network and other map failures
- [x] Verify same-origin worker delivery (200, JavaScript), real worker-processed geometry, zero browser errors and 26 passing regression tests; no database, privacy or map behavior changes
- [ ] Verify the published Map tab after republishing — current deployment still has old code; user-managed Supabase prevents automatic signed-in verification

# Milestone 1 — Real accounts, family and roles

- [x] Confirm user's external Supabase connection and inspect current application schema
- [x] Prepare database and access-rule proposal for approval
- [x] Apply approved schema, policies, validation, account triggers and family functions
- [x] Connect real account, create/join, invite, guardian and profile flows
- [x] Isolate local Demo mode and use real signed-in identity
- [x] Localize all new states in four languages
- [x] Test authenticated family flows, cross-family privacy, invalid invitations, retry safety and navigation (76 automated tests)
- [x] Report table access, function permissions, verification gaps and dashboard setup
- [ ] Verify real signup confirmation and password-recovery email delivery — waiting for SMTP/redirect setup and access to a real test mailbox

# Milestone 2 — Real Calendar, Tasks, Groceries and Home

- [x] Approve the database and permissions proposal before migrations
- [x] Add seven tables, checked actions, validation, scoped reads and Realtime publication
- [x] Add timezone-safe recurrence and occurrence tests
- [x] Connect real Calendar, event sheets, conflicts and Quick Add
- [x] Add real Tasks and Groceries screens with rollback, pagination and live updates
- [x] Connect adult/youth Home and profile timezone; preserve Demo isolation and existing design
- [x] Verify database permissions, retries, authenticated flows, languages and phone layouts (162 automated tests passed)
- [x] Report per-table permissions, test results, unverified areas and dashboard steps in AILEM-Milestone-2-Report.md

# Milestone 2 — Security audit

- [x] Inventory live table policies, grants and database functions
- [x] Audit privacy, authorization, indirect disclosures and duplicate retries
- [x] Run security advisor and adversarial regression checks (94 tests passed)
- [x] Show security corrections without applying unapproved changes; no features
- [x] Deliver found / fixed / not fixed / manual steps report in Files
- [x] Review asynchronous deep-scan results (no reported code findings; manual UUID probe still confirmed)
- [x] Close known-ID create existence probe — caller-scoped receipts and generated record IDs verified
- [ ] Remove excessive structural/maintenance grants — waiting for approval of the report's exact SQL
- [ ] Enable leaked-password protection — requires user's external Supabase dashboard setting

# Identifier privacy correction — approved implementation

- [x] Inspect current organizer action and verify existing throttle scope
- [x] Approve the narrow migration proposal; no other database policies/functions may change
- [x] Allow only the organizer request handler's generic validation-error normalization
- [x] Interpret the retry-limit confirmation as preserving invitation acceptance's five attempts per 15 minutes unchanged; no new organizer throttle
- [x] Apply the single-function/index correction and generic organizer failure handling; adapt receipt encoding to the existing audit constraint
- [x] Verify hidden-ID probes, atomic retries, unchanged permissions and signed-in UI saves (196 tests; real browser readback; temporary accounts removed)
- [x] Report built / tested / not done / manual steps in the identifier privacy correction report

## Milestone 3 — Full map (in progress)

- [x] Part A: location tables applied (migration 1, approved)
- [x] Part C test pass: seven authenticated viewers, six sharing scenarios, all 11 table grants, trip/retention tests and 14 location unit tests (110 distinct tests: 105 passed, 5 failed)
- [x] Parts B+C completion: five approved fixes applied; 110/110 location tests pass
- [x] Part D: geocoding with Stadia Maps (migration 2 applied; private cache, 30 lookups/user/minute, signed-in server actions, rounded reverse coordinates; 98 isolated database checks, 7 unit tests and 4 live provider tests passed)
- [x] Part E foundation: real Stadia map, adult sharing/audience confirmation, 15-minute/1-hour/morning pause, initials, accuracy, 2/10-minute freshness; no browser key
- [x] Part E browser flow: temporary signed-in family; supplied browser position saved/read back, reload, off deletes position, Map→Home→Map; zero page errors
- [x] Part F foundation: 7/30-day paginated trip history, trip details, bounded weekly summary; 4 live privacy/read tests
- [x] Part G foundation: fresh-position validation, foreground watch across mounted tabs, expiry-aware pause resume, scoped INSERT/UPDATE subscriptions + refresh fallback; 20 unit checks
- [ ] Part E/F remaining: saved-place editor and geocoding UI, check-in messages, custom pause, route/gap view, history-off/delete and complete export — safety/schema corrections need approval
- [ ] Part G/H remaining: SOS consent/recipients/acknowledge and school emergency view; child consent/parent controls — safety/schema corrections need approval; native background tracking requires the future native wrapper
- [ ] Part H final verification: physical devices, screen reader, domain-whitelisted deployed tiles, subscription delivery, denied/offline flows and final safety audit — external device/domain setup and approved safety corrections required
- [x] Apply four narrow safety-function corrections described in .lovable/reviews/milestone-3-safety-gates.md — applied (`20261209001009`); verified 107/107 isolated PG tests and 17/17 live Supabase permission tests
- Manual: after corrections are verified, enable pg_cron and schedule `select public.location_retention();` daily in the Supabase dashboard; this is not enabled yet
- [x] Map key clarification: browser tiles use Stadia domain-based auth (no tile key); address lookups use api-eu.stadiamaps.com with the server-only key
