# Independent Authorization Security Review

Review date: 2026-12-15

Scope: read-only review of the local BU Blood Bank repository and local Firebase Emulator test evidence.

No files were edited for this review. Hosted Firebase and Supabase were not accessed. No production data or real notifications were used.

## Executive verdict

**CONDITIONAL PASS**

The Super Admin membership remediation correctly removes membership-status bypasses from the central session guard, login paths, role helpers, `/admin`, and notification route startup.

The implementation should not be considered fully complete for deployment until two inconsistencies are corrected:

1. Firestore notification and notification-preference Rules do not require approved membership.
2. An already-open notification SSE stream is not revalidated against a profile membership or role change.

No confirmed privilege-escalation, cross-user IDOR, or private patient/donor contact disclosure was found in the server-side authorization trace.

## Files inspected

Session and role authorization:

- [session.ts](C:/Users/HP/bu-blood-bank/src/lib/firebase/session.ts)
- [session-core.ts](C:/Users/HP/bu-blood-bank/src/lib/firebase/session-core.ts)
- [authorization.ts](C:/Users/HP/bu-blood-bank/src/lib/firebase/authorization.ts)
- [roles.ts](C:/Users/HP/bu-blood-bank/src/lib/auth/roles.ts)
- [actor-context.ts](C:/Users/HP/bu-blood-bank/src/services/firestore/actor-context.ts)
- [auth-form.tsx](C:/Users/HP/bu-blood-bank/src/components/auth/auth-form.tsx)
- [firebase-email-verification.tsx](C:/Users/HP/bu-blood-bank/src/components/auth/firebase-email-verification.tsx)
- [session/route.ts](C:/Users/HP/bu-blood-bank/src/app/api/auth/session/route.ts)

Protected pages and actions:

- [admin/page.tsx](C:/Users/HP/bu-blood-bank/src/app/admin/page.tsx)
- [account/page.tsx](C:/Users/HP/bu-blood-bank/src/app/account/page.tsx)
- [moderation/requests/page.tsx](C:/Users/HP/bu-blood-bank/src/app/moderation/requests/page.tsx)
- [pending/page.tsx](C:/Users/HP/bu-blood-bank/src/app/auth/pending/page.tsx)
- [membership-status/page.tsx](C:/Users/HP/bu-blood-bank/src/app/auth/membership-status/page.tsx)
- [admin-actions.ts](C:/Users/HP/bu-blood-bank/src/app/actions/admin-actions.ts)
- [moderation-actions.ts](C:/Users/HP/bu-blood-bank/src/app/actions/moderation-actions.ts)
- [proxy.ts](C:/Users/HP/bu-blood-bank/src/proxy.ts)

Notification, private-data, and service entry points:

- [stream/route.ts](C:/Users/HP/bu-blood-bank/src/app/api/notifications/stream/route.ts)
- [notifications/page.tsx](C:/Users/HP/bu-blood-bank/src/app/notifications/page.tsx)
- [preferences/page.tsx](C:/Users/HP/bu-blood-bank/src/app/notifications/preferences/page.tsx)
- [notification-operations.ts](C:/Users/HP/bu-blood-bank/src/services/firestore/notification-operations.ts)
- [request-operations.ts](C:/Users/HP/bu-blood-bank/src/services/firestore/request-operations.ts)
- [profile-operations.ts](C:/Users/HP/bu-blood-bank/src/services/firestore/profile-operations.ts)
- [donor-directory-operations.ts](C:/Users/HP/bu-blood-bank/src/services/firestore/donor-directory-operations.ts)
- [donation-operations.ts](C:/Users/HP/bu-blood-bank/src/services/firestore/donation-operations.ts)
- [community-operations.ts](C:/Users/HP/bu-blood-bank/src/services/firestore/community-operations.ts)

Rules:

- [firestore.rules](C:/Users/HP/bu-blood-bank/firestore.rules)
- [storage.rules](C:/Users/HP/bu-blood-bank/storage.rules)

Tests:

- [authorization-policy.test.mjs](C:/Users/HP/bu-blood-bank/firebase-tests/authorization-policy.test.mjs)
- [firebase-auth-services.test.mjs](C:/Users/HP/bu-blood-bank/firebase-tests/firebase-auth-services.test.mjs)
- [auth-account.spec.ts](C:/Users/HP/bu-blood-bank/tests/firebase-browser/auth-account.spec.ts)
- [notification-workflow.spec.ts](C:/Users/HP/bu-blood-bank/tests/firebase-browser/notification-workflow.spec.ts)
- [request-workflow.spec.ts](C:/Users/HP/bu-blood-bank/tests/firebase-browser/request-workflow.spec.ts)

## Findings

### Remediated: Firestore notification and preference approval checks

Status: **RESOLVED**

Root cause:

- Notification and notification-preference Rules checked ownership and authentication but did not independently verify the user's current approved membership.
- The independent review identified this as inconsistent with the application policy.

Remediation:

- [firestore.rules](C:/Users/HP/bu-blood-bank/firestore.rules) now defines `isApprovedNotificationOwner(uid)`.
- The helper requires:
  - Verified Firebase authentication.
  - An existing `users/{uid}` profile.
  - `membershipStatus == 'approved'`.
  - `request.auth.uid == uid`.
- Notification item get/list/update and notification-preference get/create/update rules now use this helper.
- Per-user ownership remains enforced; create/delete outbox and cross-user notification access remain denied.

Verified by the new Emulator Rules test:

- Approved members can read their own notifications and preferences.
- Pending, rejected, and suspended accounts are denied.
- Another user cannot read or update notification or preference documents.

### Remediated: Active notification SSE membership revalidation

Status: **RESOLVED**

Root cause:

- The notification SSE route validated membership once at stream start.
- It did not subscribe to the current user profile or periodically re-read membership.
- A profile change could leave an already-open stream active.

Remediation:

- [stream/route.ts](C:/Users/HP/bu-blood-bank/src/app/api/notifications/stream/route.ts) now subscribes to `users/{uid}`.
- It closes the stream when the profile is missing or invalid.
- It closes the stream unless `membershipStatus == "approved"` and the role is a valid application role.
- A 15-second Admin SDK revalidation timer independently re-reads the profile.
- Timer, profile subscription, notification subscriptions, preference subscription, and abort listeners are included in shared cleanup.
- Notification data is never sent from the route; membership denial closes the stream before refresh output continues.
- Role changes remain allowed while membership stays approved, preventing an unnecessary stream close on an ordinary role change.

Verified by Browser tests:

- Pending, rejected, and suspended Super Admin profiles receive stream denial.
- An approved member promoted to Super Admin keeps the stream active.
- Changing that stream account to suspended closes the stream promptly through profile listener/revalidation.

### Medium: Firestore notification and preference Rules do not require approved membership

Evidence:

- [firestore.rules](C:/Users/HP/bu-blood-bank/firestore.rules:220) allows notification-item `get/list` when the requester is signed in and the UID matches the notification path.
- [firestore.rules](C:/Users/HP/bu-blood-bank/firestore.rules:230) allows notification-preference `get` and self-only create/update without checking Firebase email verification or profile membership.
- The central notification service requires approved membership in [notification-operations.ts](C:/Users/HP/bu-blood-bank/src/services/firestore/notification-operations.ts:35).
- The notification page and SSE route use the approved-member guard.

Impact:

A pending, rejected, or suspended user with a valid Firebase identity could potentially access their own notification documents or preferences directly through Firestore Client SDKs. This is not a cross-user disclosure, but it is inconsistent with the rule that protected functionality requires approved membership.

Required remediation:

Add a verified-and-approved profile helper to notification and notification-preference Rules, and apply it to reads and writes.

### Medium: Open notification SSE streams are not revalidated after profile changes

Evidence:

- [stream/route.ts](C:/Users/HP/bu-blood-bank/src/app/api/notifications/stream/route.ts:8) resolves the actor once at stream start.
- [stream/route.ts](C:/Users/HP/bu-blood-bank/src/app/api/notifications/stream/route.ts:24) enforces approved membership only at that startup point.
- [stream/route.ts](C:/Users/HP/bu-blood-bank/src/app/api/notifications/stream/route.ts:39) creates three Admin SDK snapshot listeners.
- Membership and role changes are not monitored as authorization state.
- The stream continues sending heartbeat and refresh events until the client disconnects or one listener aborts.

Impact:

An existing stream may remain open after a profile changes from approved to suspended, rejected, or pending. The stream does not expose notification document content directly, but it remains an active refresh channel and may trigger client-side re-fetching after authorization loss.

Required remediation:

Periodically or reactively re-read the current Firestore profile, close the stream immediately on missing/invalid/unapproved profile, and preferably add a listener to the user's profile document.

### Low: Middleware is not a centralized authorization guard

Evidence:

- [proxy.ts](C:/Users/HP/bu-blood-bank/src/proxy.ts:1) currently returns `NextResponse.next()` and does not inspect Firebase sessions or membership.

Impact:

There is no proxy-level defense in depth. Authorization instead depends on Server Components, Server Actions, route handlers, and Firestore services. The relevant entry points inspected do re-read the current profile.

This is not currently a bypass, but middleware would be an appropriate place for a fast untrusted-session gate once its behavior is fully cache-safe.

### Low: Role-helper utility accepts no membership parameter for a standalone role-change helper

Evidence:

- [authorization.ts](C:/Users/HP/bu-blood-bank/src/lib/firebase/authorization.ts:57) exports `canManageFirebaseRoleChange()`, which validates role values and role hierarchy but not membership status.
- Repository search found no current caller of this helper.

Impact:

It is not an active privilege escalation path today because the actual member-access service calls `requireAdmin()` first and re-reads the actor profile. However, reuse of this helper as a standalone authorization decision would be unsafe unless membership is explicitly added.

## Central authorization evidence

### Existing sessions

Every protected server operation obtains the current profile rather than relying only on session claims:

- [session.ts](C:/Users/HP/bu-blood-bank/src/lib/firebase/session.ts:59) verifies the session cookie with revocation checking and reads the current `users/{uid}` document.
- [session.ts](C:/Users/HP/bu-blood-bank/src/lib/firebase/session.ts:119) requires `membershipStatus === "approved"` for approved-member operations.
- [actor-context.ts](C:/Users/HP/bu-blood-bank/src/services/firestore/actor-context.ts:18) validates the session profile and returns the current role/membership status to Admin SDK services.

Therefore, changing an existing user's role or membership status is reflected on the next server operation. The session does not embed or trust role/membership claims for protected authorization.

### Session creation

- [session/route.ts](C:/Users/HP/bu-blood-bank/src/app/api/auth/session/route.ts:75) validates the Firebase ID token and verified, enabled identity.
- [session/route.ts](C:/Users/HP/bu-blood-bank/src/app/api/auth/session/route.ts:85) rejects a missing `users` profile before setting the session cookie.
- It permits a pending profile to create a login session, because pending users must be able to authenticate and view their membership status. Protected operations remain denied.
- Rejected and suspended profiles receive a valid authentication session only to reach status pages unless further provider-level suspension is configured.

No protected data is exposed merely by obtaining an authentication session.

### Revocation

- [session-core.ts](C:/Users/HP/bu-blood-bank/src/lib/firebase/session-core.ts:54) revokes Firebase refresh tokens during logout.
- [session.ts](C:/Users/HP/bu-blood-bank/src/lib/firebase/session.ts:59) verifies session cookies with `checkRevoked=true`.
- Logout clears the HTTP-only `__session` cookie.

### Role and membership policy

[roles.ts](C:/Users/HP/bu-blood-bank/src/lib/auth/roles.ts:5) now makes admin and Super Admin helpers membership-aware.

Current policy:

- `member`: approved membership only.
- `moderator`: approved membership plus approved moderator assignment/operation checks.
- `admin`: approved membership plus approved admin role.
- `super_admin`: approved membership plus Super Admin role.

Pending, rejected, suspended, and missing profiles do not receive Super Admin or admin access.

## Server Component, action, and API assessment

### `/admin`

[admin/page.tsx](C:/Users/HP/bu-blood-bank/src/app/admin/page.tsx:58) calls `requireFirebaseAdmin()`.

[authorization.ts](C:/Users/HP/bu-blood-bank/src/lib/firebase/authorization.ts:11) requires:

- Verified session.
- Existing profile.
- Approved membership.
- `admin` or `super_admin` role.

No frontend role field is trusted.

### Admin Server Actions

[admin-actions.ts](C:/Users/HP/bu-blood-bank/src/app/actions/admin-actions.ts:20) validates input but also delegates authorization to server services.

[profile-operations.ts](C:/Users/HP/bu-blood-bank/src/services/firestore/profile-operations.ts:520) re-reads the actor and requires an approved admin or Super Admin before member-access changes.

Privilege boundaries:

- The actor cannot change its own access.
- A Super Admin target cannot be modified.
- A normal admin cannot modify an existing admin account.
- A Super Admin can modify ordinary accounts and moderator/admin accounts subject to the existing protections.

No confirmed permission broadening or unauthorized self-promotion was found.

### Moderator operations

[authorization.ts](C:/Users/HP/bu-blood-bank/src/lib/firebase/authorization.ts:35) requires approved membership and an existing moderator assignment for blood-request coordination.

[request-operations.ts](C:/Users/HP/bu-blood-bank/src/services/firestore/request-operations.ts:67) requires approved membership for request operations.

No moderator escalation was found in the reviewed paths.

### Private APIs

Donation proof routes call `downloadFirestoreDonationProof()`, which re-reads the actor and enforces owner/admin access in [donation-operations.ts](C:/Users/HP/bu-blood-bank/src/services/firestore/donation-operations.ts).

Gallery routes similarly authorize through current Firestore profile and visible-gallery checks.

No confirmed cross-user proof or gallery object disclosure was found.

## Firestore rule consistency assessment

Consistent areas:

- User documents require verified reads and protect role/membership fields.
- Admin, Super Admin, and moderator helpers require approved membership.
- Blood-request private details require approved coordination access.
- Blood-request public records require approved-member or moderator/admin conditions.
- Donation proof records require approved owner or approved admin access.
- Donation gallery records require approved viewer and explicit public consent.
- Audit logs and outbox collections are restricted.

Inconsistent area:

- Notification items and preferences do not require an approved membership profile.
- This is the only notification-specific rule inconsistency identified in the review.

## Storage rule consistency assessment

Consistent areas:

- Donation proofs require owner/approved-member or approved admin access.
- Gallery uploads require explicit consent and approved membership.
- Profile avatars require approved membership for create/update.
- Admin/Super Admin proof access requires approved membership.

One inconsistent rule:

- [storage.rules](C:/Users/HP/bu-blood-bank/storage.rules:69) now requires approved membership for profile-avatar deletion by the verified UID owner. Pending, rejected, and suspended users are denied.

This does not expose cross-user private files, but it is inconsistent with the strict approved-membership policy.

## Stale session and privilege-change assessment

Evidence for stale-session denial:

- [session.ts](C:/Users/HP/bu-blood-bank/src/lib/firebase/session.ts:59) re-reads `users/{uid}` on every server session lookup.
- Protected services use that profile, not the ID-token role claim.
- Admin/Super Admin role helpers require the current profile role and approved membership.
- Revoked session cookies are rejected with `checkRevoked=true`.

There is no confirmed stale-token path for direct server routes or Admin SDK operations. The SSE finding is a live-stream lifecycle gap rather than a stale session-claim bypass.

No tested evidence was found for production session behavior outside Emulator, but the server implementation itself is consistent.

## Patient and donor privacy assessment

Patient/requester information:

- Blood-request private details are isolated in `bloodRequestPrivateDetails`.
- Firestore Rules require approved coordination: owner, approved admin, or assigned approved moderator.
- Admin SDK request detail operations require approved membership.
- Public blood-request records do not contain private patient/contact details.

Donor contact information:

- Donor directory projections exclude phone and private contact fields.
- Request coordination only exposes donor phone after `contact_me`, consent, and approved coordination context.
- Firestore Rules limit private matching and response documents to the donor or approved coordinator.

No direct public exposure or confirmed IDOR was identified.

## Test coverage

### Existing coverage

The isolated local run passed:

- Firebase Emulator/Auth/Firestore/Storage/Rules: 83 tests.
- Full Firebase Playwright suite: 14 tests.

Relevant browser coverage includes:

- Approved member login redirect to `/account`.
- Admin and Super Admin login redirect to `/account`.
- Admin Dashboard visibility by role and membership.
- Direct `/admin` denial for member/moderator/pending/rejected/suspended accounts.
- Approved admin and Super Admin `/admin` access.
- Logout cookie removal.
- Browser refresh/navigation and session persistence.
- Role/membership change in an existing browser session.

### Missing or weak cases

The following are not sufficiently demonstrated:

1. Full 4-role x 4-status direct `/admin` browser/API matrix.
2. Full role/status matrix for admin and moderator Server Actions.
3. Notification stream test from approved start through suspension/rejection/pending change.
4. Direct Firestore notification and preference-rule tests for pending/rejected/suspended identities.
5. Direct hosted Storage verification for the deployed avatar-delete rule remains outstanding.
6. SSE stream cleanup test after membership or role change.
7. Missing-profile notification stream test.
8. Revoked-session direct API test after cookie/logout, not only helper-level revocation.
9. Existing-session test for membership change across all protected services, not just `/admin` and `/account`.
10. Moderator assignment removal after an existing session remains active.
11. Cross-user request-detail and donor-phone IDOR tests at the HTTP route level for every status.

The authorization matrix test validates role-helper booleans and profile creation, but it is not a substitute for server-action and direct-route matrix testing.

The "revoked sessions" test currently creates a custom token and revokes refresh tokens; it does not fully demonstrate that an already-issued session cookie is denied on a subsequent protected route.

## Notification remediation validation

Tests added or changed:

- [firestore.rules.test.mjs](C:/Users/HP/bu-blood-bank/firebase-tests/firestore.rules.test.mjs): approved owner access and pending/rejected/suspended denial for notifications and notification preferences.
- [notification-workflow.spec.ts](C:/Users/HP/bu-blood-bank/tests/firebase-browser/notification-workflow.spec.ts): pending/rejected/suspended stream denial and active SSE closure after Super Admin membership becomes suspended.

Actual results:

- Firebase Emulator/Auth/Firestore/Storage/Rules: 84 passed, 0 failed.
- Firebase Playwright browser suite: 16 passed, 0 failed.
- ESLint: passed.
- TypeScript: passed.
- Production build: passed.
- Notification service tests: 10 passed.
- Notification worker tests: 2 passed.
- `git diff --check`: passed.

## Deployment blockers

The core Super Admin remediation is locally consistent, but the following remain before deployment authorization:

1. Notification Firestore Rules must require approved membership.
2. Notification SSE streams must revalidate membership or close reactively.
3. Add direct status-change SSE, notification-rule, and revoked-cookie regression tests.
4. Confirm production Firebase providers, authorized domains, bucket, session cookie settings, and Admin credentials.
5. Confirm backups, monitoring, alerting, and incident response.
6. Confirm notification worker and cron secrets and hosting.

## Local versus production distinction

Locally verified:

- 83 Firebase Emulator/Auth/Firestore/Storage/Rules tests passed.
- 14 Firebase Playwright browser tests passed.
- Pending/rejected/suspended member and Super Admin browser denial.
- Approved admin and Super Admin browser access.
- Session refresh/navigation/logout behavior.
- Server profile re-read on each protected session lookup.

Not locally/production verified:

- Hosted Firebase Console configuration.
- Hosted authorized domains.
- Hosted App Check decision.
- Hosted rules deployment state.
- Hosted token revocation timing.
- Production SSE infrastructure or proxy buffering.
- Hosted notification delivery and Brevo configuration.
- Hosted backup/restore rehearsal.

## Final conclusion

The remediation closes the original role-membership bypass in the central application authorization flow and no confirmed cross-user privilege escalation was found.

The notification Rules gap and live SSE revalidation gap prevent an unconditional pass for deployment readiness. These findings are separate from the corrected central session and `/admin` policy.
