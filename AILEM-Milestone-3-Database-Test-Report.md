> **Historical material below.** Lovable, Supabase, migration, test and publishing instructions belong to the earlier architecture. Do not run them. See the [current baseline](docs/TECHNICAL_BASELINE.md).

# AILEM — Milestone 3 database test report

## Built / checked

- Part A remains applied; Parts B/C are not marked DONE because five checks fail.
- Existing Map design, Home, Calendar, Ayla and translations are unchanged.
- Expanded tests to seven independently signed-in viewers and six sharing scenarios.
- Added disposable PostgreSQL tests with real roles, RLS and migration replay; synthetic identities, not copied user records.
- Fixed the old test assertion: after pausing, the deleted latest position cannot be read even by its owner.
- Removed the global retention call from live tests; retention now runs only in the disposable database.
- No new migration, policy, server action or provider connection was applied this turn.

## Tested

- 110 distinct checks: 105 passed, 5 failed (repeat runs of the same 14 unit checks counted once).
- Live Supabase: 17/17 passed; seven temporary accounts/families removed, zero test profiles remain.
- Isolated PostgreSQL: 74/79 passed; database stopped and removed after testing.
- Unit logic: 14/14 passed for distance, approximate accuracy, ten-minute/24-hour freshness and basic trip statistics.
- All 42 viewer/scenario checks passed for latest position, history, trips, place events and check-ins.
- Guardian-only child sharing excludes owner/non-guardian adults; family sharing allows only active family members.
- Adult sharing with adults excludes youth; paused/off history is readable only by its subject.
- Direct writes denied; invalid coordinates/accuracy and non-sharing updates rejected; ten-second update limit enforced.
- Far-away arrival rejected; repeat arrival ignored; default arrival alert reaches the assigned guardian only.
- Pause removes latest position and ends active trip; expired pause resumes on the next submitted fix.
- History-off saves no new trail points; off check-in saves no coordinates.
- SOS works while sharing is off, reaches only owner/adults, enforces one per minute, and limits acknowledgement/resolution/cancellation.
- Removing/leaving purges location records; 30-day retention and 24-hour latest-position deletion work in isolated tests.

## Found / not fixed — approval needed

1. An impossible jump (~111 km in 30 seconds) starts a trip instead of being ignored.
2. Retention ends an actively updating member's trip when trail history is off, because it checks trail timestamps instead of the latest position.
3. A sharing check-in copies an eleven-minute-old position without treating it as old.
4. The existing preferences rule rejects the new arrivals on/off setting, making the required choice impossible to save.
5. Delete my location data leaves the sender's SOS alerts, although the requested action includes deleting their alerts.

- Five failing rule assertions remain in the opt-in isolated suite; they are not ignored or marked fixed.

## Security advisor / access

- All 25 application tables have RLS; all 29 location-related functions have a fixed empty search path.
- location_settings: only own full row readable; changes through own sharing action, no direct writes/deletes.
- member_locations, location_history, trips, place_events, check_ins: subject and allowed sharing viewers read; checked actions write/delete.
- saved_places: active family reads; checked owner/adult actions create/edit/delete.
- alerts, alert_recipients: recipients read only their linked alerts/rows; checked actions create and mark read.
- sos_events, sos_receipts: sender/recipients read SOS; receipt access is own row or sender; checked actions write/delete.
- Advisor: 36 signed-in protected-function warnings, intentional for checked actions/read helpers; leaked-password protection still disabled.
- Performance advisor: three missing foreign-key indexes (place creator, trip start/end place); unchanged, not included in the five corrections.

## Not done / manual steps

- Parts D–H (Stadia geocoding, real Map, sharing UI, trips/stats, locationService, Realtime and polish) remain unbuilt.
- First approve the correction summary; then rerun failed tests before proceeding to geocoding migration 2.
- No Stadia key requested or used; secure key collection follows provider setup, never through chat.
- Retention scheduling is not enabled; enable pg_cron and a daily cleanup only after corrections are verified.
- Real-device GPS, provider requests, UI sharing/SOS, browser permission states, Realtime, concurrency and resource-exhaustion testing remain unverified.
- Native-only: background tracking, push alerts, braking/acceleration and iPhone battery reporting; none built or promised.
- Existing email-delivery and leaked-password dashboard steps remain unresolved; publishing was not performed.
