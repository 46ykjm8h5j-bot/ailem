> **Historical material below.** Lovable, Supabase, migration, test and publishing instructions belong to the earlier architecture. Do not run them. See the [current baseline](docs/TECHNICAL_BASELINE.md).

# AILEM — Milestone 2 delivery report

## Built

Real Calendar, Tasks, Groceries and adult/youth Home connect to your existing Supabase project `jdhtucmofzuojworkrqt`. Lovable Cloud was not enabled. The existing mint-white design, AILEM controls, shared sheets, four languages and separate Demo remain intact.

- Calendar: Day, Monday-first Week, Month, Agenda, member filters, creation/editing, all-day events, recurrence, privacy, participants, own RSVP, occurrence completion, skip-one-date/full-series deletion and readable-event conflicts.
- Tasks: Mine/Family, create/edit, appropriate assignment, due date, private/family visibility, completion and deletion.
- Groceries: five list kinds, create/edit, item quantity/note/category/assignment, check/uncheck, animated strikethrough and reordering, delete, owner/adult archive/restore/delete.
- Home: own/readable today events and open tasks; family events/tasks and main grocery preview. Empty content sections are hidden. Unbuilt modules do not supply fake real data.
- Quick Add: Event, Task, Grocery item only. Follow-up and reminder values are stored; no delivery or Ayla execution is implemented.
- Profile: device timezone initialization and retained manual override.
- Creates retain client UUIDs across retries; checked writes are atomic. Task/item failed-save optimism rolls back with translated feedback.

## Database access — all seven new tables have RLS enabled

Authenticated clients have read access only through the policies below. Direct create/edit/delete table writes are denied; those operations use `organizer_action`, which validates the authenticated caller, active membership, visibility, role and allowed fields. Anonymous callers have no data reads or checked-action access. Ordinary app reads never use the service-role client.

| Table and read policy                      | Read                                                                                                                                                                                 | Create                                                                                                                              | Change                                                                                                                           | Remove                                                                              |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `events` — `events_read`                   | Active family members see their own events, family-visible events or selected events in which they participate; another creator's private event is hidden even from owner/guardians. | Owner/adults any visibility; teens/children private only.                                                                           | Creator, or owner for family-visible events; participants cannot edit events.                                                    | Creator, or owner for family-visible events.                                        |
| `event_participants` — `participants_read` | Only people who may read the parent event.                                                                                                                                           | Creator through atomic event writes.                                                                                                | Creator manages participation; participants change only their own RSVP.                                                          | Creator; private transitions remove other participants; deleting an event cascades. |
| `event_exceptions` — `exceptions_read`     | Only people who may read the parent event.                                                                                                                                           | Creator skips a legitimate recurring occurrence.                                                                                    | Creator may remove/reapply a skip.                                                                                               | Creator or event cascade.                                                           |
| `event_completions` — `completions_read`   | Only people who may read the parent event.                                                                                                                                           | Creator or participant marks a valid, unskipped occurrence.                                                                         | One completion per occurrence; participants cannot replace another person's; repeat requests preserve original attribution/time. | Creator or completing participant; skipped/deleted event cascades.                  |
| `tasks` — `tasks_read`                     | Active members read family tasks or their own private tasks; owner/guardians cannot read another creator's private task.                                                             | Active members for themselves; only owner/adults assign to others. Private tasks cannot be assigned to someone unable to read them. | Creator, owner for family tasks, or assignee for status only.                                                                    | Creator or owner for visible family tasks; no blind private deletion.               |
| `grocery_lists` — `lists_read`             | All active members of that family.                                                                                                                                                   | All active members, including children.                                                                                             | All active members edit name/kind; only owner/adults archive or restore.                                                         | Owner/adults; deletion removes items and writes a minimal audit entry.              |
| `grocery_items` — `items_read`             | All active members of that family.                                                                                                                                                   | All active members, including children, in an active list.                                                                          | All active members edit/check/uncheck/reorder, with verified actor fields.                                                       | All active members in an active list, or parent-list cascade.                       |

Related family references, assignments and links are validated. Family tasks cannot expose private/selected event links. Event visibility changes clear unsafe family-task links. Family-visible event/list deletions add only minimal audit details, not descriptions or private content.

### Existing tables

- `profiles`: own-profile read; own editable profile fields only, including timezone and its initialization marker; no client create/delete. Account creation initializes the row.
- `user_preferences`: own read/create/edit/delete only.
- `families`: active members read; owner edits permitted fields; checked family actions create; no ordinary client deletion.
- `family_members`: active family members read; checked family/invitation actions create/change/remove memberships.
- `guardian_assignments`: active family members read; checked owner actions assign/remove.
- `invitations`: owner reads; checked owner creates/revokes, checked acceptance consumes.
- `audit_log`: owner reads their family's entries; checked actions write minimal entries; no direct client changes/deletion.

### Functions and security review

`organizer_action` intentionally runs with elevated database execution but checks the authenticated caller on every path. `current_member`, `current_family_role` and `can_read_event` are caller-scoped safe helpers. They use fixed search paths and do not accept a claimed caller identity. Internal occurrence/validation functions are not executable by ordinary signed-in callers. `calendar_range` runs as the signed-in user with RLS.

The final advisor reports **15 intentional signed-in SECURITY DEFINER execution notices**: 11 pre-existing account helpers/actions and four new caller-scoped organizer helpers/actions. They were reviewed; revoking them would break the approved checked-action/read-policy architecture. This is not a claim that the advisor has zero notices. A separate existing configuration notice says leaked-password protection is disabled; see manual steps below. No remaining performance findings were reported in the final advisor result.

## Time, queries and live updates

- UTC timed storage; event-local timezone recurrence; inclusive local until date; nonexistent month/year dates skipped rather than clamped.
- Entered ambiguous/nonexistent local times are rejected. Generated daylight-saving gaps are skipped; generated folds use the earlier instant. Nonrecurring events retain their exact stored instant, including the later folded-hour instant.
- All-day storage uses UTC-midnight calendar dates with exclusive stored end; the form's end date is inclusive. Viewer timezone never shifts those dates.
- Occurrence keys use event-local dates; skips/completions validate occurrence eligibility. After series edits, invalid exceptions/completions are removed; still-valid dates retain their state.
- Calendar candidate pages are 50 rows and date-range filtered; relevant skips/completions are paged by event/date. Tasks/items/lists use deterministic pagination. Home loads a lightweight identity/family shell, five open tasks, one main list and five unchecked items; full account controls load on opening the profile.
- Tasks and grocery items are in the Realtime publication. Unique, family-filtered INSERT/UPDATE subscriptions respect read policies. **No DELETE subscriptions** or unsafe deleted-ID broadcasts.
- Own deletions refetch immediately. Focus, reconnect and a 30-second visible-app refresh converge remote deletions or visibility revocations whose notifications are suppressed by RLS. Consequently remote deletion/privacy removal may not update instantly while another screen remains open; server permissions take effect immediately. Removed membership refresh redirects away from mounted family data.

## Tested

**162 automated tests passed; 0 final failures across 12 test files.**

- **64 Milestone 2 real database tests:** owner/adult/teen/child/outsider identities, private/selected/family visibility, removed membership, anonymous denial, child restrictions, participant/assignee field restrictions, completion contention/attribution, malformed input, UUID retries, cross-family rollback, deletion cascades/audit, range scope and tied-date pagination.
- **22 Milestone 2 recurrence/time tests:** daily/weekly/monthly/yearly, weekdays/intervals, leap/month-end skips, until, exceptions, DST gaps/folds, exact nonrecurring instants, all-day invariance, overnight ranges, exclusive boundaries, zero-duration events, Monday weeks and conflicts.
- **76 existing regression tests passed**, including 26 account/family database tests.

Browser checks used real temporary signed-in owner/adult/child/outsider accounts, not Demo or empty signed-out substitutes:

- Event creation/read-back/edit, completion, stored follow-up changes, child RSVP/private-only choices, skip occurrence and whole-series deletion.
- Real Home, private/outsider isolation, all-day/overnight visibility, profile language saving and manual timezone surviving reload on a differently zoned device.
- Task assignment/child completion, edits/deletion, failed-save rollback, shared creation/completion and private task identifiers absent from another member's received live-update frames.
- List/item creation, quantity, edits/deletion, shared grocery checking, uncheck/order, five list kinds, archive/restore/deletion and child list restrictions.
- UI pagination at 50 plus next page for tasks and grocery items; 120-character task titles wrap at 360px.
- Calendar/forms and Tasks/Groceries in Azerbaijani, English, Russian and Turkish at 360/393/430px; reduced-motion desktop Calendar; sign-out/Back clearing; member removal clearing mounted screens on focus; preserved Demo Map/Home navigation.
- No runtime errors in the central successful browser flow. Latest preview build signal: build OK.

All temporary database/browser accounts and their family/organizer records were removed. Earlier test/debug attempts encountered a SQL quoting rejection, library import incompatibility and fixture cleanup ordering; each was corrected and the final regression suite passed. Browser selector/timing failures were corrected before rerunning the relevant flows.

## Not built / not fully tested

- No reminder/notification delivery, Ayla execution/follow-up logic, real finance/messaging/Moments/map/school records, polls, notes, wishlists, pets, routines, weekly summary, single-occurrence editing beyond skip, attachments or publishing.
- No physical iOS/Android/native wrapper tests, actual device keyboard/notch/gesture tests or screen-reader audit.
- The published deployment has not been exercised; multi-phone tests used separate browser sessions against the live preview.
- No long-duration network soak, high-volume simultaneous reorder stress, full calendar/list pagination UI stress under concurrent inserts, or every category/quantity/assignment combination independently exercised.
- The existing real signup confirmation/password-recovery email flow still waits on configured SMTP/redirects and a real mailbox; Milestone 2 does not resolve that Milestone 1 blocker.

## Your Supabase dashboard steps

1. **Database → Replication / Publications → `supabase_realtime`:** confirm `tasks` and `grocery_items` are listed. Both were added and verified; no manual SQL is required for this milestone.
2. **Authentication → Providers → Email / Password security:** enable leaked-password protection if your Supabase plan supports it; review your password policy. The advisor currently reports protection disabled. No credentials should be pasted into chat.
3. Keep Milestone 1 **Authentication → URL Configuration** exact preview/published redirects and **SMTP/sender** setup; test confirmation and recovery with your own mailbox. Existing settings were not changed.
4. Do not grant anonymous data access or direct write access to the seven new tables, and do not revoke approved caller-checked functions merely to remove an advisor notice.
5. When ready to deploy, publish from Lovable and verify on real phones; the app was not published automatically.

There are no additional Milestone 2 secrets to add and no manual database import or seed step.
