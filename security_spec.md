# AILEM Firestore Security Specification (Phase 0)

## 1. Data Invariants

1. **Profile & Preference PII Isolation**: Only the authenticated user (`request.auth.uid == userId`) can read or write `/profiles/{userId}` and `/user_preferences/{userId}`.
2. **Master Gate Membership**: All sub-collections under `/families/{familyId}/*` check active membership via `/families/{familyId}/memberByUid/{request.auth.uid}`. Removing a member deletes their `memberByUid` record synchronously revoking access.
3. **Role Integrity**: A user cannot self-promote to `owner` or `adult` when accepting an invitation; `memberByUid/{uid}` must match the exact `role` on the valid, unrevoked, unused `inviteCodes/{code}` document and be written atomically with `inviteCodes/{code}` update (`existsAfter`).
4. **No Global Invitation Enumeration**: `/inviteCodes` forbids `list` queries (`allow list: if false;`), and only allows `get` by exact 32-character secret code.
5. **Visibility Enforcement in Rules**:
   - Private calendar events (`visibility == 'private'`) are readable only by `created_by`.
   - Selected calendar events (`visibility == 'selected'`) are readable only by `created_by` or listed `participant_member_ids`.
   - Private tasks (`visibility == 'private'`) are readable only by `created_by` or `assigned_member_id`.
6. **Youth location consent.** Sharing starts off. Children and teens may publish only their own location after independent verification of the current guardian relationship, explicit guardian authorization, informed youth activation on their device and device permission. Only the member and the currently authorized assigned guardian may see it. Owners have no automatic access. Youth can pause or stop. Revocation requires fresh consent before restarting. See [the current protocol](docs/LOCATION_CONSENT.md).
7. **Audience Isolation for Locations**: `/memberLocations/{memberId}` and `/trips/{tripId}` enforce audience visibility (`family`, `adults`, `guardians`) at the rule layer.
8. **Strict Schemas, Sizes & Server Timestamps**: Every document write validates exact allowed/required keys (`hasAll` / `hasOnly`), string `.size()` bounds, ID regexes (`^[a-zA-Z0-9_\\-]+$`), and `request.time` for `created_at` / `updated_at`.

## 2. The "Dirty Dozen" Payloads (Expected: `PERMISSION_DENIED`)

1. **Cross-User Profile Read**: User B attempts `get(/profiles/userA)`.
2. **Self-Role Escalation on Invite Accept**: Invited `child` attempts creating `/families/fam1/memberByUid/userB` with `role: "owner"`.
3. **Orphaned Family Member Creation**: Attacker writes `/families/fam1/members/m1` without being the owner or having a valid invitation.
4. **Global Invite Scraping**: Attacker runs `list(/inviteCodes)` to harvest invite codes.
5. **Shadow Field Injection**: Member updates `/families/fam1/tasks/t1` with `{ title: "Buy milk", isAdmin: true }`.
6. **Reading Another Member's Private Event**: Family adult runs `list(/families/fam1/events)` without filtering out `visibility == 'private'`.
7. **ID Poisoning**: Attacker creates `/families/fam1/tasks/<2000-char-id>` or invalid characters (`../admin`).
8. **Client-Forged Timestamp**: Member creates a task with `created_at: new Date("2020-01-01")` instead of `serverTimestamp()`.
9. **Unauthorized youth location.** A teen attempts to write coordinates before activation or after revocation.
10. **Audience Bypass on Coordinates**: `child` member attempts reading `/families/fam1/memberLocations/adultId` where `audience == "adults"`.
11. **Non-Owner Guardian Assignment**: Regular `adult` attempts creating `/families/fam1/guardians/g1_c1`.
12. **Owner Self-Removal / Leave**: Family `owner` attempts deleting their own `memberByUid` or marking themselves `removed`.
