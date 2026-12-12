# Milestone 3: proposed safety corrections — NOT applied

The map and trip screens can use the existing database. These four function corrections are needed before child sharing, SOS and history-off controls can be considered safe. No table, policy, grant, account or organizer change is proposed here.

## 1. `loc_visible` — enforce child audience restrictions

Currently a child can choose “family” through a direct database call, exposing their position and history to unassigned members. For child/teen subjects, allow only the subject themselves and their assigned guardians; never an unassigned family member. This also governs existing location, history, trip, place-event and check-in read policies without replacing those policies.

## 2. `set_sharing` — temporary consent gate and history deletion

Until verified parental consent and parent controls are implemented, reject attempts to turn on or pause child/teen sharing. Turning sharing off remains available to the child. Adult sharing is unchanged. If history is explicitly turned off, atomically delete that caller's history and trip summaries, without deleting their current shared position, check-ins, or alerts. History still defaults on. This temporary gate does not implement COPPA compliance or grant guardians the ability to enable a child's sharing.

## 3. `update_my_location` — prevent bypass and automatic youth restart

Reject ordinary child/teen position updates while the temporary consent gate is in force, including an expired pause. Keep adult pause resumption, GPS validation, position timing, trip detection and retry behavior unchanged. This closes direct-call bypasses of the app's temporary guard.

## 4. `trigger_sos` — explicit coordinates only, correct recipients

Never copy a previously stored location when no coordinates were explicitly supplied; an SOS without a position remains valid. Keep its existing function signature and rate limit. For child/teen senders, notify only assigned guardians, not every adult. For adult senders, retain the current adult-recipient audience. Return the actual number of recipient records, including zero. The app will require a separate explicit location choice before supplying coordinates. Cancellation timing and resolving/seen functions are unchanged.

## What stays unchanged

- The existing map design and domain-authenticated Stadia tiles; no browser key.
- The user's external Supabase project, all RLS policies and grants.
- Invitation throttling, organizer retry protection, retention scheduling and all other functions.
- No existing data is deleted by applying the migration itself. History/trip deletion occurs only when that caller subsequently chooses history off.

## Still needs a later proposal

Verified parental consent/age checks, parent controls, check-in messages, SOS acknowledgement, complete deletion/export, and any other required schema extension. None of these is authorized by approving these four corrections.

After approval, the exact four function definitions will be prepared against the current live definitions, replayed in disposable PostgreSQL and applied only within this scope; then direct-call denial and adult regression tests will run.
