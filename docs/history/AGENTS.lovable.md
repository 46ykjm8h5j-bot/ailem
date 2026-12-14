<!-- LOVABLE:BEGIN -->

> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `add_connector` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.

<!-- LOVABLE:END -->

- All visible text lives in src/i18n/{az,en,ru,tr}.ts and is read via useT(); az is the default language. Why: four-language app with no hardcoded strings.
- AILEM UI primitives live in src/components/ailem and use only CSS-variable tokens from src/styles.css. Why: one themed design system.
- The product shell is a static client-rendered single-page app, with browser APIs confined to effects or event handlers. Why: it will be wrapped for native iOS and Android later.

- Calendar preview uses date-fns for Monday-first date arithmetic, Intl for date order and translated date names, and in-memory interaction state; literal sample dates and events stay in sampleData. Why: date views stay consistent without storage or recurrence logic.
- Finance samples use integer minor units; parsing and formatting use BigInt with locale separators, and large amounts use measured, wrapping text. Why: every digit remains exact without rounding or overflow, including values beyond safe numeric input limits.
- Keep Finance sections, sheets, and reusable amount/status controls in separate AILEM modules. Why: the tab stays focused while all monetary displays share the same safety behavior.
- Preview roles are in-memory presentation modes, never authorization; preserve mounted tab state and mount guardian additions only in adult Family Finance. Why: role demos cannot grant access or leak guardian controls into youth views.
- Inactive tab panels stay mounted but use native hidden visibility. Why: offscreen map and sheet surfaces must leave painting and hit testing without losing preview state.
- Youth Home and School share in-memory homework completion; youth money forms reuse exact minor-unit parsing and measured amounts. Why: preview interactions stay consistent without persistence or a second money implementation.
- All app overlays use AILEM BottomSheet (modal, map-embedded, or fullscreen); its browser-effect lifecycle owns token-based motion, inert exit snapshots, nested focus/scroll locks and back dismissal. Why: conditional callers cannot bypass enter/exit motion, and the existing content/layout stays intact.
- Real account modules live in src/features/account; keep local preview screens isolated in /demo. Why: real sessions must never inherit demo identities or preview-role permissions.
- Real account reads and changes use authenticated TanStack server functions, user-scoped Supabase clients, and checked database RPCs. Why: RLS and database invariants govern permissions without ordinary service-role access.
- One root AccountSession subscription owns identity changes and cache invalidation; accountBearer attaches tokens while preserving request middleware. Why: session changes must not leak cached family data or create duplicate auth listeners.
- Signed-in SECURITY DEFINER RPC execution is intentional only for checked family actions and caller-scoped safe read helpers with fixed search paths. Why: function-only writes and nonrecursive membership policies require this controlled boundary.
- Real organizer features live in src/features/organizer with separate checked-write, query, timezone, form and screen modules; Demo retains its sample source. Why: real reads never fall back to preview identities or data.
- Home loads the lightweight account shell, bounded calendar candidates, open task previews and one main grocery list; full account controls load only when opened. Why: opening Home must not fetch all family records.
- Organizer recurrence uses rrule floating wall-clock dates and Temporal timezone conversion, with date-based all-day values and event-local occurrence keys. Why: recurrence must preserve local time across DST without shifting all-day dates.
- Organizer writes use caller-checked actions with caller/family/action-scoped create tokens, database-generated record IDs and private null-family audit receipts; failures are generic. Task/item optimism rolls back, and scoped Realtime subscriptions omit DELETE with bounded refresh fallback. Why: retries must not duplicate or resurrect records, disclose hidden identifiers or misrepresent failed saves.
- Real location logic lives in src/features/location; permission and time-shifted tests replay migrations in disposable PostgreSQL, while session tests use scoped temporary Supabase families. Why: location rules stay replaceable and retention tests never delete real family records.
- The real map dynamically imports maplibre.client in an effect; MapLibre 6 uses its CSP-compatible ESM build with an explicit ?url module-worker asset. Tiles authenticate by domain and provider secrets remain in server geocoding handlers. Why: workers must ship on the app origin without crossing SSR or secret boundaries.
- Location service owns a single foreground geolocation watch and family-scoped INSERT/UPDATE refresh subscriptions; revoke/delete visibility refreshes periodically. Why: offscreen tabs retain state without leaking deleted identifiers or pretending to provide native background tracking.
- Trip history uses bounded caller-scoped server reads and labels truncated summaries; youth position writes remain gated until database consent checks exist. Why: preview controls cannot substitute for privacy enforcement.
