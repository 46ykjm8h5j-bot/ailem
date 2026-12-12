# Milestone 3 — Migration 2 (address search), applied

Both tables have RLS and explicit deny policies for anonymous and signed-in app users. Only server-side code can use them. The server-only counter allows exactly 30 lookups per user per minute, and daily cleanup removes cache entries after 30 days.

## New table: geocode_cache

- Holds: a normalized search text or rounded coordinates (about 100 m), the provider result, and when it was saved.
- Who can read, create, change or delete it: **nobody in the app**. Access rules are on with no policies for signed-in users; only the app's own server-side code uses it.
- Rows older than 30 days are removed by the same daily clean-up.

## New private table: geocode_usage

- Counts lookups per user per minute so one person can't overuse the map provider (limit: 30 lookups per minute).
- Same rule: no app user can read or change it.

## How lookups work

- Two server actions in the app (not separate edge functions, which is how this project's server code is built): address search and "what is this place called".
- Each one checks that the caller is signed in and an active family member, applies the per-user limit, uses the cache, then asks Stadia Maps.
- Coordinates for "what is this place called" are rounded to about 100 m before leaving the app. Nothing personal is logged.
- Provider errors show a friendly, translated message.

## Privacy consequence

For these lookups, the typed address or the rounded coordinates are sent to Stadia Maps. Positions themselves are never sent for sharing.

## Credential and verification

The Stadia Maps API key was entered through the secure form and is available only to backend code. Four live tests passed with a temporary signed-in account: no-family denial, direct-table denial, cached address search, and rounded-coordinate reverse lookup. Seven unit tests and all 98 isolated location/database checks passed, including the exact 30-lookup boundary and 30-day cache cleanup. Temporary accounts, families, usage rows and test cache entries were removed.
