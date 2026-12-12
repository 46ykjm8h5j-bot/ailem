# Milestone 1 — Real accounts, family and roles

## Confirmed starting point

- Backend: **your own connected Supabase project**, `jdhtucmofzuojworkrqt`. Lovable Cloud will not be enabled.
- The application database currently has **no public tables**.
- Preserve existing screen design, initials, motion, sheets and four languages.
- This is the **migration preview**; nothing has run. Approval authorizes these migrations; later changes need separate approval.

## Proposed migration 1 — Private accounts and family records

Create the requested `family_role` values (owner, adult, teen, child) and `member_status` values (invited, active, removed), then these seven tables:

| Table                | Stored information                                                                      | Who may read                              | Who may create                                        | Who may update                                    | Who may delete                                             |
| -------------------- | --------------------------------------------------------------------------------------- | ----------------------------------------- | ----------------------------------------------------- | ------------------------------------------------- | ---------------------------------------------------------- |
| profiles             | Display name, reserved avatar address, optional birthday, language, timezone            | Only the user can read their full profile | Automatic account-creation trigger                    | Only the user, limited to editable profile fields | No client deletion                                         |
| user_preferences     | Quiet hours and notification preferences                                                | Only the user                             | Account trigger or the user for their own preferences | Only the user                                     | Only the user for their preferences                        |
| families             | Family name and creator                                                                 | Active members of that family             | Only the checked family-creation function             | Only the owner, and only the name                 | No client deletion; no deletion function in this milestone |
| family_members       | Family, linked user, display name, role, optional relationship, status and joining date | Active members of that family             | Only checked family functions                         | Only checked family functions                     | No direct deletion; removal changes status                 |
| guardian_assignments | Family, adult guardian, child/teen and assigner                                         | Active members of that family             | Only the owner's checked assignment function          | No direct updates                                 | Only the owner's checked removal function                  |
| invitations          | Family, pending member, random code, creator, expiry, used/revoked status               | Only that family's owner                  | Only the owner's checked invitation function          | Only checked accept/revoke functions              | No direct deletion                                         |
| audit_log            | Family, actor, action, target and nonsensitive details                                  | Only that family's owner                  | Only checked functions                                | No updates                                        | No deletions                                               |

**RLS is enabled on all seven tables, with explicit access policies and matching Data API grants.** Signed-out visitors cannot read or write these tables. Function-only writes receive no direct client write privileges.

### Account and membership safeguards

- Sign-up creates profiles/preferences; roles never come from account metadata.
- Keep emails out of application tables and family responses. Other family members see only safe member display names and reserved avatar addresses, through a narrowly scoped family-member projection; birthdays, language, timezone and preferences stay private.
- One active membership per user, and exactly one active owner per family. Enforce this in the database, including transaction-end owner validation.
- A guardian must be an active adult/owner; the assigned member must be an active child/teen in the same family. Reject duplicate pairs and remove obsolete assignments when a member leaves or is removed.
- Validate names, relationship length, supported languages, dates, timezones and preference shape on the server. Prevent future birthdays. Do not infer child permissions solely from a birthday.
- Invitation codes use cryptographically random characters, at least 10 characters long, expire after seven days, and are never put in logs.

## Proposed migration 2 — Checked, atomic family actions

All privileged functions derive the caller from the verified session, use a fixed search path, and check permissions before changing anything. Anonymous callers cannot execute them. Safe read helpers prevent recursive access policies and must not reveal other families.

| Function                                                   | Who may call it and result                                                                                                              |
| ---------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| create_family(name)                                        | Signed-in user with no active family; creates a family, its active owner and audit entry together                                       |
| invite_member(family_id, display_name, role, relationship) | That family's owner only; creates an invited member and returns a code; owner invitations are rejected                                  |
| accept_invitation(code)                                    | Signed-in user with no active family; validates and consumes a usable code atomically, activates membership and returns the family name |
| revoke_invitation(invitation_id)                           | That family's owner only; makes the invitation unusable                                                                                 |
| assign_guardian(guardian_member_id, child_member_id)       | That family's owner only; validates both members and adds the assignment                                                                |
| remove_guardian(guardian_member_id, child_member_id)       | That family's owner only; removes the assignment                                                                                        |
| remove_member(member_id)                                   | That family's owner only; cannot remove the owner; deactivates membership, related assignments and pending invitations                  |
| leave_family()                                             | Active non-owner member only; deactivates their membership and related assignments                                                      |

### Invalid input, retries and privacy

- Invitation acceptance returns the **same generic failure** for invalid, expired, used, revoked, already-in-family and otherwise unusable invitations; no code existence hints.
- Limit acceptance to **five attempts per user per 15 minutes**. Store nonsensitive attempt records in the audit log, with no invitation code or personal details; failed attempts remain recorded even when acceptance is rejected. No extra application table is needed.
- Serialize membership changes; two users cannot consume one invitation.
- Request identifiers prevent duplicate families/invitations after double taps or lost responses; fresh requests from existing members still fail.
- Self role changes and ownership transfer remain unavailable. All role-changing client writes are denied.

## Application changes after migration approval

1. **Real accounts:** email/password sign-up, sign-in, sign-out, password reset with a real new-password screen, verification feedback and persisted sessions. Hide Google/Apple and photo-upload controls. Account success requires Supabase confirmation.
2. **Account routing:** signed-out users see Welcome; verified signed-in users without a family see Create or Join; members see the app. Unverified users see confirmation/resend options. Keep navigation within the existing single-page application, without full-page app reloads.
3. **Creation flow:** connect language, name, optional birthday, family creation, invitations with individual code copy/share, applicable guardian choices, quiet hours, privacy and completion. Save each real step only after its confirmed result and allow safe resumption after interruption.
4. **Joining:** signed-out users sign in/create an account before using a code; acceptance shows the confirmed family name, then Home.
5. **Profile sheet:** saved profile language, own profile, sign-out, actual family members/roles; owner-only invitations/status/revocation, member removal and guardian management. Offer Leave Family only to non-owners.
6. **Home:** actual user's display name and greeting. Leave unbuilt modules explicitly labeled Sample, but never show the demo family's identities as real signed-in family members. Do not connect any excluded module to real data.
7. **Demo:** keep Try the Demo Family as a separate local, no-write experience with a visible Demo badge. Preview role switching belongs only to Demo, never real account permissions.
8. **States and translations:** all new messages in Azerbaijani (default), English, Russian and Turkish; pending buttons, empty lists, friendly failures, offline handling, no success on a failed or unconfirmed request. Copy/share controls need supported fallbacks rather than pretending to work.

## Verification and final report

- Check grants, RLS, function permissions, own-profile privacy, outsider denial and owner-only actions.
- Test one active family, exactly one owner, seven-day expiry, no owner invites, guardian rules, five-attempt limit, generic errors and retry safety.
- End-to-end with real signed-in accounts: create, invite, accept, read back membership, revoke, assign/remove guardian, remove/leave, persist language and sign out. Include an outsider account and concurrent invitation acceptance.
- Test invalid codes, weak passwords, duplicate email, verification, owner leaving, retries and offline recovery; check four languages at phone sizes and run automated/security checks.
- Report table access, function callers, passed/unverified tests and dashboard actions; do not claim untested email delivery or physical/native behavior.

## Your dashboard setup

Dashboard setup during implementation:

- Email/password authentication and email confirmation are enabled; configure the intended password policy.
- Set the published Site URL and allow verification/reset return URLs for preview and published origins; exact URLs come in the final report.
- Configure SMTP and test verification/reset delivery before rollout; Google/Apple stay disabled.

## Technical approach

- Preserve TanStack routing and the static product shell. Protect member screens with the supported session gate; keep Welcome and auth-return screens public.
- Use generated Supabase authentication and authenticated TanStack server functions calling database functions as the user, not Edge Functions or service-role reads.
- Preserve request middleware, attach and verify bearer tokens; UI roles never grant access.
- Use constraints for timeless rules, triggers for dates/signup/cross-row rules, restricted columns, fixed search paths and indexed access checks.
- Use only the migration tool after approval; never hand-edit generated database types.

## Not included

No real calendar, tasks, groceries, finance, messaging, Moments, map, AI, notifications, uploads, Google/Apple login, ownership transfer or account deletion. No unrelated refactors. The existing local previews remain isolated from real account permissions.
