# Milestone 3 — proposed correction, not applied

The test pass found five failures. The seven-viewer sharing/privacy matrix passed; no access policy needs widening.

## Proposed database changes

1. **Trip start (`update_my_location`):** reject impossible jumps before starting a trip, and use the existing accuracy, speed and gap checks consistently for the initial distance and speeds. Preserve the requested 200 m / five-minute / 1.5 m/s rule and update limits.
2. **Trip cleanup (`location_retention`):** determine inactivity from the member's latest saved position, not only trail points, so switching history off does not make an open, updating app appear closed. Keep 30-day and 24-hour retention unchanged.
3. **Check-in (`check_in`):** copy coordinates only when sharing is on and the position is no more than ten minutes old. Otherwise save an honest check-in without coordinates, rather than passing old coordinates off as a current fix.
4. **Arrival preference (`user_preferences`):** allow one optional boolean `arrivals` alongside the existing boolean `family` and `reminders` settings. Keep existing values and all ownership policies unchanged; guardian/other-recipient defaults stay as requested.
5. **Delete my alerts (`loc_purge_member`):** delete all alerts whose subject is the caller's member, including SOS alerts. Preserve the existing SOS-event retention and receipt rules, since the requested delete-location action did not include deleting the SOS event itself.

## Who can do what after this correction

- No new table or client write grant; all eleven location tables keep their existing read-only policies.
- Only the current member submits positions, checks in or deletes their location data.
- Only the user's own preferences can be changed; the new setting cannot change location visibility.
- Cleanup remains callable only by the scheduled/privileged runner, never an ordinary signed-in user.
- No other account, invitation, organizer, guardian, Home or Calendar function/policy changes.
- The related pure location helper/tests will be aligned with the verified server rule; no Map redesign or extra feature.

## Tests and next step

- 105 checks passed and five failed; this correction is intended to make those five pass.
- After approval: apply the narrow correction, rerun permission and failing-rule tests, then show geocoding migration 2 separately.
- Stadia Maps remains the selected provider. No provider key is needed for this correction.
