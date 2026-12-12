# Milestone 2 — Real Calendar, Tasks, Groceries and Home

## Approval boundary

Your existing Supabase project has the seven secured Milestone 1 tables and no Milestone 2 tables. **No Milestone 2 database changes have been run.**

Approval covers these three migrations and the requested screens. Preserve the design, shared sheets, four languages (Azerbaijani default), and separate Demo. No unrelated refactors.

## Proposed migrations, in plain language

### 1. Calendar storage and permissions

Add event categories (`sport`, `school`, `family`, `health`, `home`, `celebration`, `work`, `other`), visibility (`private`, `family`, `selected`) and RSVP (`pending`, `accepted`, `declined`, `maybe`).

All seven tables get family references, timestamps, explicit grants, row-level security, query indexes and update triggers. Child records must match their parent's family. Event deletion cascades to participants, exceptions and completions.

| Table                | Information stored                                                                                                                                                   | Who may read, create, change or remove it                                                                                                                                                                                                                                                                                                |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `events`             | Creator, title, description, location, category, UTC start/end, all-day flag, event timezone, visibility, recurrence, stored reminder minutes, stored follow-up flag | Active members see their own events, family-visible events, and selected events in which they participate; owner/adults create any visibility while teens/children create private events only; the creator manages their events and the owner may change/remove family-visible events, never another person's private or selected event. |
| `event_participants` | Event, member, response, response time                                                                                                                               | Anyone permitted to see the event may read its participants; the creator manages participants; each participant may change only their own response, not membership or event details.                                                                                                                                                     |
| `event_exceptions`   | Event, occurrence date, skipped kind                                                                                                                                 | Anyone permitted to see the event may read skipped dates; only its creator may create, change or remove them.                                                                                                                                                                                                                            |
| `event_completions`  | Event, occurrence date, completing member, completion time                                                                                                           | Anyone permitted to see the event may read its completion; its creator manages completion and participants may mark or undo only their own completion, subject to the interpretation below.                                                                                                                                              |

Validate title length of 1–120 characters, end not before start, real IANA timezone, recurrence shape and positive intervals, weekday values, optional end date, reminder values and legitimate occurrence dates. Use one completion per event and occurrence date. Default visibility to private and follow-up to false.

**Completion interpretation for approval:** the brief allows participants their own completion but later lists only RSVP as an exception to creator-only changes. Allow participants to mark/undo their own completion, never replace another member's; retain creator controls. The owner can delete a family series, but only its creator can skip a date.

### 2. Tasks and groceries storage and permissions

| Table           | Information stored                                                                                                                             | Who may read, create, change or remove it                                                                                                                                                                                                                                            |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `tasks`         | Creator, title, notes, optional assignee, due time, private/family visibility, open/done status, completion time/member, optional linked event | Active members read family tasks or their own private tasks; anyone creates for themselves, only owner/adults assign to someone else; creators manage their tasks, assignees change status only, and the owner manages family tasks; creators or the owner may remove visible tasks. |
| `grocery_lists` | Name, kind (`weekly`, `household`, `travel`, `celebration`, `custom`), creator, archive time                                                   | All active family members read, create and edit lists; only owner/adults archive or remove lists.                                                                                                                                                                                    |
| `grocery_items` | List, name, quantity, note, category, optional assignee, checked state/member/time, order, creator                                             | All active family members, including children, read, add, edit, check, reorder and remove items within their family.                                                                                                                                                                 |

Private tasks remain creator-only: no owner blind deletion or assignment to someone who cannot read them. Linked events and eligible assignees must match the family; links never expose hidden details. Completion/check actor fields come from the verified caller.

Validate text lengths and values on the server and database; protect identity/family/creator fields. Use hard deletes, cascading list deletion to items. Grocery checks never create expenses or other business records.

### 3. Checked actions, bounded reads, audit and live updates

- Checked database actions cover all requested writes, including RSVP, skips, completion, ordering and archive; fixed-search-path helpers enforce permissions.
- Create actions retain a client UUID across retries; database uniqueness returns the same record. Event/participant writes and reordering are atomic.
- Every action checks active membership, role, visibility and allowed fields. Deny anonymous/cross-family callers; ordinary reads and permission decisions never use a privileged client.
- Audit deletion of family-visible events and grocery lists without private content; preserve existing owner-only audit access.
- Publish tasks/items to Realtime with scoped creation/update subscriptions respecting private-task visibility. **No deletion subscriptions:** deletion notifications bypass visibility checks.
- Refetch after own deletes, focus, reconnect or subscription failure. Another phone's hard deletes appear on refresh/focus, without unsafe deleted-identifier broadcasts.
- Paginate growing lists deterministically; load only visible calendar-range candidates and relevant recurrence series. Cache by identity/family/range/filter and clear private cache on identity changes.
- After each migration, report affected tables' security and read/create/change/remove permissions in plain words.

## Screens to build

### Calendar

- Day, Monday-first Week, Month and paginated Agenda load the visible range with real member chips.
- Create/edit sheet: title, timed/all-day dates, location, participants, category, repeat/end date and explained visibility. Default private; youth see private only.
- Details: permitted edit/delete, skip-date/whole-series deletion, per-occurrence completion, own RSVP and stored follow-up toggle labeled for later Ayla use.
- Conflicts use readable events only. Hide reminders, weekly summary and unfinished add choices; Quick Add contains Event, Task and Grocery item only.
- Empty/loading/localized retry states; success only after saving.

### Tasks and groceries

- Protected Tasks/Groceries pages linked from Home and Quick Add, preserving navigation and shared sheets.
- Tasks: Mine/Family, create/edit, role-appropriate assignment, due date, privacy, animated completion and delete.
- Groceries: multiple lists and five kinds, create/edit, item quantity/note/category/assignment, animated check/strikethrough/move-to-bottom, reverse on uncheck, reorder, item deletion and owner/adult list archive/delete.
- Optimistic toggles roll back with translated errors on failure; retain create UUIDs and prevent repeated submission.

### Real Home and profile

- My Day: today's readable creator/participant events and own open tasks. Our Family: today's/upcoming family events, family tasks and main grocery preview (oldest active weekly list, otherwise oldest active list).
- Adult/youth Home share real calendar/tasks; hide empty sections, not empty cards.
- Replace calendar/task/grocery samples. Hide or label unbuilt Moments/AI/school/homework/money as Sample; no Demo identities on real screens.
- Detect/save device timezone once, preserving manual overrides in the existing profile timezone setting.

## Technical approach

- Preserve the client-rendered TanStack shell/AILEM primitives. Separate real/Demo data sources; never fall back to samples after real-data errors.
- Authenticated server functions use existing bearer middleware and user-scoped Supabase, preserving one session subscription and cache invalidation.
- A proven runtime-compatible recurrence engine expands bounded ranges in event timezone, preserving local time across daylight saving. All-day dates never shift; occurrence keys use event-local dates.
- Skip nonexistent monthly/yearly dates, include the event-local until date, exclude skipped dates, and reject impossible/ambiguous entered local times rather than silently moving them.
- Preserve sheet/reduced motion, mounted-tab safeguards, money and Demo behavior; record new structural rules in `AGENTS.md`. New pages get unique head metadata.

## Verification and delivery

1. Database tests as owner/adult/youth/outsider: private/selected visibility, removed-member denial, child family-event/adult-assignment denial, participant edit denial, field restrictions, audit, cross-family links, cascades and UUID retries.
2. Unit tests: daily/weekday-weekly/monthly/yearly/leap recurrence, intervals, inclusive until, skips, DST, timezones, all-day invariance and Monday weeks.
3. Signed-in UI read-back flows for all requested actions, two-session updates, rollback/offline, pagination and private conflicts; clean up temporary fixtures.
4. Four languages, phone widths, reduced motion, sheets, navigation, Demo isolation and identity changes. Report actual test counts/failures.
5. Report per-table permissions, tested/untested work and exact dashboard steps; check Realtime. Preserve Auth/SMTP settings. Physical/native, screen-reader and real-mailbox testing remain unverified unless exercised.

## Excluded

No reminder/notification delivery, Ayla/follow-up execution, finance, messaging, Moments, map, school records, polls, notes, wishlists, pets, household routines, weekly summary, attachments or single-occurrence editing beyond skipping. Do not enable Lovable Cloud or publish the app as part of this milestone.
