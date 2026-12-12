# Milestone 3 — Migration 1 approval proposal (Part A, not applied)

Nothing has been run. This creates the location tables only; functions (Part B) and access rules (Part C) follow in the same approved migration so no table is ever open.

## New value lists

sharing_state (off, sharing, paused); sharing_audience (guardians, adults, family); place_kind (home, school, work, other); place_event_kind (arrived, left, checked_in); alert_kind (sos, arrived, left, checked_in); sos_state (active, resolved, cancelled); trip_status (active, ended).

## New tables (all carry family_id, indexes, coordinate checks lat -90..90, lng -180..180)

| Table                     | Holds                                                               | Who can read                                                           | Who can create / change / delete                                       |
| ------------------------- | ------------------------------------------------------------------- | ---------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| location_settings         | each member's sharing choice, audience, pause end, history switch   | only the member themself (others see a status only, never coordinates) | nobody directly; only set_sharing for your own member                  |
| member_locations          | latest position only, battery if reported, server time              | you, plus people can_see_location allows                               | nobody directly; update_my_location / set_sharing / deletion functions |
| location_history          | trail points (max one per 20 s, only while sharing with history on) | same as above                                                          | functions only                                                         |
| trips                     | start/end, distance, duration, average/max speed (approximate)      | same as above                                                          | functions only                                                         |
| saved_places              | name 1–60, kind, address, point, radius 50–500 (default 150)        | all active family members                                              | owner and adults only, via functions                                   |
| place_events              | arrived / left / checked in, verified by the server                 | same as location                                                       | functions only                                                         |
| check_ins                 | place or "here"; coordinates only if sharing                        | same as location                                                       | functions only                                                         |
| alerts / alert_recipients | in-app alerts                                                       | only the recipient, for their own rows                                 | functions only (mark-as-read through a function)                       |
| sos_events / sos_receipts | SOS with one stored position, note ≤200, who has seen it            | sender and SOS recipients only                                         | functions only                                                         |

Defaults: audience "guardians" for child/teen, "adults" for owner/adult; sharing starts Off; history on.

## Functions (each checks the caller first, fixed search path)

set_sharing, update_my_location (10 s minimum, range and accuracy checks, auto-resume after pause, trip detection), add/update/delete_saved_place, record_place_event (server distance check, 10-minute repeat block), check_in, trigger_sos (works with sharing off, one per minute, returns real delivery count), cancel_sos (sender, 10 s), resolve_sos, mark_sos_seen, mark_alert_read, delete_my_location_data, can_see_location, sharing_status_for_viewer, a retention cleanup function. remove_member and leave_family are extended to delete that member's location data and alerts — no other existing function or policy changes.

## Not in this migration

Geocoding cache (migration 2, shown separately), the scheduled retention job switch (you enable it in the dashboard; I'll give exact steps), any map keys.
