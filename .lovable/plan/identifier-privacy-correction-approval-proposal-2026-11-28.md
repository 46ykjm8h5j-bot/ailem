# Identifier privacy correction — approval proposal

## Built / checked / not done / your steps

- **Prepared:** a narrow proposal for the known-identifier existence leak, covering event, task, grocery-list and grocery-item creation through the same affected action.
- **Checked:** the live `organizer_action` definition, its caller, and the database's existing attempt-limit logic. No production behavior was changed and no migration was applied.
- **Not done:** implementation and new live tests. No numeric organizer retry throttle exists in the inspected function.
- **Your steps:** review the interpretation of your retry-limit confirmation below, resolve the response-scope restriction and approve the resulting migration.

## Plain-language migration summary

1. **Change only the affected database function, `organizer_action`.** Keep its permissions, fixed search path, family checks, role restrictions and all non-create behavior intact, except making its failures generic.
2. **Stop treating a caller's create/retry identifier as a globally searchable saved-record identifier.** A supplied identifier becomes a request token scoped to that signed-in person, family and create action. New saved records receive a random database-generated identifier.
3. **Remember successful creates privately.** Reuse `audit_log` for internal retry receipts rather than create another table or change any policy. A receipt stores the caller, family/action/request token and resulting record identifier; its top-level `family_id` remains empty so the existing owner-read policy cannot expose private-create receipts to family owners. Do not store event/task contents or raw errors in receipts.
4. **Add one uniqueness index for those private retry receipts.** It prevents duplicate receipts for the same caller/family/action/request token without changing anyone's record permissions. Existing audit entries remain unchanged.
5. **Keep retries safe.** Repeating the same successful request returns its previously created record, without creating another record. Concurrent retries are serialized for that caller. Failed writes and their receipts roll back together. Invitation acceptance's existing per-user limit remains five attempts per 15 minutes; its function is untouched and no new organizer throttle is introduced.
6. **Keep earlier successful requests compatible.** Check an older record identifier only within records already owned by that caller in that family. Do not first look it up globally. If a token matches someone else's hidden record, behave exactly as if that hidden record did not exist: create a new caller-owned record with a fresh identifier. Both paths have the same success structure, not a hidden-record-specific rejection.
7. **Give every failure handled by this database action the same response.** Use one generic error message, SQL error code and empty diagnostic fields; do not return identifiers, ownership, constraint names, details, hints or different categories. Missing, inaccessible, invalid, duplicate-conflict and limit-exceeded cases must not disclose hidden-record existence.

**No other database function, policy, table grant, authentication setting or visible design changes.** The excessive-grant and password-protection findings are explicitly excluded. No migration-time rewriting of existing event/task/grocery records or audit entries.

## Decisions that block implementation

### Per-user retry limit — confirmation interpreted

Your “yes” is interpreted as preserving invitation acceptance's existing five-attempts-per-15-minutes per-user limit. Its count/window/reset behavior and function remain unchanged. The inspected organizer function has same-request deduplication but no numeric per-user attempt throttle; do not invent one or transplant the invitation limit. This interpretation is visible for your review, not a newly added rule.

### “Every failure” versus “no other function”

The existing application request handler, `organizerAction`, independently returns `invalid`, `forbidden` or `save`, and performs validation before calling the database. Changing only `organizer_action` cannot make those separate application failures identical.

Under the current restriction, **leave that other function unchanged** and hold the complete all-failures guarantee rather than claim it is achieved. To satisfy uniform failures throughout the organizer request, approval must explicitly permit a narrowly scoped normalization change in that existing application handler, with no permission or feature change. Shared authentication middleware and unrelated request handlers remain untouched. Authentication/transport failures outside the organizer operation cannot be made identical by this migration; they must not expose identifier-dependent details.

## Technical approach

- One replacement definition of `public.organizer_action(text,uuid,uuid,jsonb)`; keep the existing execution grants and `search_path = ''`.
- One partial unique index on internal retry receipt entries in `public.audit_log`, scoped to caller plus family, action and request token. No new policies or helper functions.
- Take the caller's existing profile lock before family/record locks for consistent caller-scoped request serialization; resolve successful receipts only for the authenticated caller and requested family/action.
- Keep successful receipt and record creation atomic. A retry after deliberate record deletion must not resurrect it; its generic outcome must not inspect another caller's records.
- Generate record IDs in the database and return the saved ID on success. Update only security test expectations to use returned IDs; the existing app refreshes saved records after success.
- Use a consistent generic database exception envelope, including sanitized diagnostics. Preserve necessary internal error handling without exposing raw private data.
- No claim of constant-time execution: inspect identifier-dependent branches and timing differences, but do not promise mathematically identical network timing.

## Tests required after approval

- Same authenticated request and payload with a known other-member private event/task ID versus a nonexistent ID: matching response shape/status, no private contents or identifiers; both create caller-owned records rather than probe the hidden one.
- Repeat those probes across families and for grocery lists/items.
- Missing versus inaccessible update/delete targets and invalid payload/constraint/limit cases: identical generic failure envelopes, including details/hints.
- Same request token reused by two users: no receipt sharing, attribution theft or cross-user record access.
- Sequential and concurrent retries: exactly one created record per caller/family/action/token; preserve legacy own-record retries.
- Verify invitation acceptance still preserves its existing per-user five-attempts-per-15-minutes limit; do not change that function or introduce an organizer throttle.
- Failed saves leave no record or successful receipt; retry after deletion does not recreate the deleted record.
- Family owner/other members cannot read private retry receipts through the existing audit policy.
- Rerun existing privacy/role tests and compare policy/function/grant inventory to ensure no unrelated changes.

## Approval boundary

This is a proposal only. Do not submit a migration, change production code, alter other policies/functions or claim the privacy issue fixed until the response-scope restriction is resolved and the resulting migration is approved. Preserve the retry-limit interpretation above unless you correct it.
