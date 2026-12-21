# BU Blood Bank - Final Pre-Deployment Security Gate

Gate date: 2026-12-16

Scope: independent, read-only local verification of the repository and Firebase Emulator test evidence.

This gate did not access hosted Firebase or Supabase, deploy, modify production data, send email or notifications, print secrets, or modify `.env.local`.

## Verdict

**CONDITIONAL PASS**

The authorization implementation passes the local security gate for protected application operations, notification access, SSE revocation, private blood-request data, and donor privacy.

Deployment is **NOT RECOMMENDED** until:

- Hosted Firebase/Storage/Auth configuration is separately verified.
- Hosted backups, monitoring, worker, cron, Brevo, and abuse controls are configured.
- Production Rules are deployed and verified in the real project.

This is a conditional pass, not a deployment authorization.

## Critical findings

None confirmed.

No confirmed application-level privilege escalation, cross-user IDOR, patient/requester disclosure, or unauthorized donor-contact disclosure was found.

## High findings

None confirmed.

## Medium findings

None confirmed after remediation.

Profile-avatar deletion is now denied unless the requester is approved and owns the avatar UID path. The approved-owner, pending, rejected, suspended, cross-user, unauthenticated, admin, and Super Admin cases are covered by Emulator Storage Rules tests.

Policy decision:

- Pending, rejected, and suspended users are intentionally denied avatar deletion.
- The application lifecycle does not require avatar management before membership approval; avatar upload controls are restricted to approved members.
- The rule preserves UID ownership and does not allow admins to delete another user's avatar.
- Existing approved admin and Super Admin read permissions remain unchanged.

## Low findings

### Low - Middleware is not an authorization gate

Evidence:

- [proxy.ts](C:/Users/HP/bu-blood-bank/src/proxy.ts:1) does not inspect Firebase session or membership status.

Assessment:

This is not a bypass because protected Server Components, Server Actions, API routes, Admin SDK services, and Rules perform authorization independently. Middleware centralization would provide defense in depth but is not required for the tested authorization property.

### Low - Standalone role-change helper is not used

Evidence:

- [authorization.ts](C:/Users/HP/bu-blood-bank/src/lib/firebase/authorization.ts:57) validates role hierarchy but not membership status in `canManageFirebaseRoleChange()`.
- No active repository caller was found.

Assessment:

The actual member-access service calls `requireAdmin()` and re-reads the current profile. Reuse of the standalone helper for authorization would require membership and actor-current-profile inputs.

## Authorization verification

### Approved membership for every role

Evidence:

- [session.ts](C:/Users/HP/bu-blood-bank/src/lib/firebase/session.ts:119) requires approved membership in `requireFirebaseApprovedMember()`.
- [roles.ts](C:/Users/HP/bu-blood-bank/src/lib/auth/roles.ts:5) makes Super Admin and admin helpers membership-aware.
- [authorization.ts](C:/Users/HP/bu-blood-bank/src/lib/firebase/authorization.ts:11) requires an approved profile and role for `/admin` and Super Admin operations.
- [request-operations.ts](C:/Users/HP/bu-blood-bank/src/services/firestore/request-operations.ts:67) requires approved membership before request operations.
- [notification-operations.ts](C:/Users/HP/bu-blood-bank/src/services/firestore/notification-operations.ts:35) requires approved membership.

Assessment:

Member, moderator, admin, and Super Admin protected flows require `membershipStatus === "approved"` in the central and service authorization paths.

### Membership revocation

Evidence:

- [session.ts](C:/Users/HP/bu-blood-bank/src/lib/firebase/session.ts:59) verifies the session cookie and re-reads `users/{uid}` on each server session lookup.
- [actor-context.ts](C:/Users/HP/bu-blood-bank/src/services/firestore/actor-context.ts:18) converts the current profile into the Admin SDK actor.
- Protected services call `requireApprovedMember()` or `requireAdmin()` against that current profile.
- [profile-operations.ts](C:/Users/HP/bu-blood-bank/src/services/firestore/profile-operations.ts:520) re-reads the target and actor for role/membership changes.

Assessment:

An existing session cannot bypass a membership change merely because the cookie remains valid. The next protected server operation reads the current Firestore profile.

No profile-avatar delete membership inconsistency remains. Profile-avatar deletion now follows the approved-membership policy.

### Role downgrades and escalation

Evidence:

- [profile-operations.ts](C:/Users/HP/bu-blood-bank/src/services/firestore/profile-operations.ts:551) prevents Super Admin account modification and normal-admin modification of existing admins.
- [authorization.ts](C:/Users/HP/bu-blood-bank/src/lib/firebase/authorization.ts:57) preserves the role hierarchy.
- [firestore.rules](C:/Users/HP/bu-blood-bank/firestore.rules:74) denies client role/member field changes outside the allow-listed profile fields.
- [roles.ts](C:/Users/HP/bu-blood-bank/src/lib/auth/roles.ts:5) requires approved membership for admin and Super Admin helpers.

Assessment:

Role downgrades remove privileged Server Component and Admin SDK access on the next authorization check. The notification SSE remains available to an approved member after a role downgrade because recipient-only notification access is still appropriate.

### Notification Rules

Evidence:

- [firestore.rules](C:/Users/HP/bu-blood-bank/firestore.rules:48) defines `isApprovedNotificationOwner(uid)`.
- The helper requires verified authentication, an existing profile, approved membership, and UID ownership.
- Notification reads and writes use the helper at [firestore.rules](C:/Users/HP/bu-blood-bank/firestore.rules:220).
- Notification preferences use the same helper at [firestore.rules](C:/Users/HP/bu-blood-bank/firestore.rules:240).
- Notification item updates remain allow-listed to read state/dismissal fields.
- Outbox and audit collections remain denied to ordinary users.

Assessment:

Notification and preference Rules enforce authentication, approved membership, and per-user ownership consistently.

### Notification SSE

Evidence:

- [stream/route.ts](C:/Users/HP/bu-blood-bank/src/app/api/notifications/stream/route.ts:8) validates the current actor and refuses unapproved membership at startup.
- [stream/route.ts](C:/Users/HP/bu-blood-bank/src/app/api/notifications/stream/route.ts:39) installs profile, notification, unread, and preference listeners.
- [stream/route.ts](C:/Users/HP/bu-blood-bank/src/app/api/notifications/stream/route.ts:91) closes the stream for missing, invalid, or unapproved profiles.
- [stream/route.ts](C:/Users/HP/bu-blood-bank/src/app/api/notifications/stream/route.ts:103) revalidates every 15 seconds.
- Shared cleanup clears heartbeat and revalidation timers and unsubscribes all listeners and abort handlers.

Assessment:

An active stream is closed reactively through the profile listener and periodically by fallback revalidation. It does not send notification document content in the SSE payload; it sends only refresh and heartbeat events.

### Patient and requester privacy

Evidence:

- [firestore.rules](C:/Users/HP/bu-blood-bank/firestore.rules:124) exposes private request details only to approved owners, admins, or assigned moderators.
- [request-operations.ts](C:/Users/HP/bu-blood-bank/src/services/firestore/request-operations.ts:302) requires approved membership and separately validates owner/admin/moderator coordinator access.
- Private patient/contact fields are kept in `bloodRequestPrivateDetails`, not public request records.
- Rules deny unapproved and unrelated users.

Assessment:

No confirmed patient/requester disclosure was found. Moderator access depends on an approved profile and an existing assignment.

### Donor contact privacy

Evidence:

- [donor-directory-operations.ts](C:/Users/HP/bu-blood-bank/src/services/firestore/donor-directory-operations.ts:20) requires approved membership for directory access.
- Directory projections include blood group and availability, not phone or private contact details.
- Blood-request coordination exposes a matched donor phone only after the response is `contact_me`, contact consent is present, and coordinator context is authorized.
- Storage gallery and proof rules require approved owner, consent, and admin/visibility conditions.

Assessment:

No confirmed unauthorized donor-contact disclosure was found.

## Sensitive API and Server Action assessment

Protected entry points reviewed:

- `/api/auth/session`: verifies Firebase ID token, verified email, enabled account, and profile existence.
- `/api/notifications/stream`: verifies actor and continuously revalidates membership/profile.
- `/api/donations/[id]/proof`: server-authorized owner/admin proof download.
- `/api/admin/donations/[id]/proof`: server-authorized admin proof download.
- `/api/donors/[uid]/gallery/[photoId]`: server-authorized gallery download with consent/visibility checks.
- Admin Server Actions: delegate authorization to Admin SDK actor and role/membership checks.
- Moderation Server Actions: call assignment-scoped request services that recheck membership and assignment.
- Logout action: revokes refresh tokens and clears the session cookie.

No direct client-trusted role or membership field was found in sensitive operations.

## Test evidence

Executed locally:

- Firebase Emulator/Auth/Firestore/Storage/Rules: **84 passed, 0 failed**.
- Firebase Playwright browser suite: **16 passed, 0 failed**.
- Verification service: **10 passed, 0 failed**.
- Notification worker: **2 passed, 0 failed**.
- ESLint: passed.
- TypeScript: passed.
- Production build: passed.
- Firestore indexes: **44 valid**.
- `git diff --check`: passed.

Security-relevant coverage includes:

- Approved/pending/rejected/suspended notification and preference access.
- Cross-user notification denial.
- Pending/rejected/suspended stream denial.
- SSE closure after membership suspension.
- Admin and Super Admin direct-route behavior.
- Existing-session role/membership changes.
- Private request and moderator-assignment enforcement.
- Proof and gallery privacy.

Not fully demonstrated:

- A full 4-role x 4-membership HTTP/API matrix for every protected route.
- Moderator assignment removal during an already-open SSE or protected request session.
- Revoked-cookie denial in every direct route after role/status change.
- Direct hosted Storage verification after Rules deployment.
- Production hosting and SSE proxy cleanup.

## Production blockers

1. Firestore Rules and Storage Rules must be deployed and revalidated in the real project.
2. Hosted Firebase Authentication providers, password policy, authorized domains, and Auth templates must be configured.
3. Hosted Firebase Admin credentials must use least-privilege access.
4. Notification worker, verification service, Brevo, cron secret, and worker token must be configured and separately hosted.
5. Backups, restore rehearsal, monitoring, alerting, and incident response remain unverified.
6. Firebase App Check and hosted CDN/WAF abuse protection decisions remain open.
7. Initial approved Super Admin provisioning and MFA procedures remain open.
8. Repository source-control baseline is not reliable because Git reports zero tracked files and 226 untracked entries.

## Remaining security concerns

- The independent review document retains historical pre-remediation findings before the remediated sections. It should be read as superseded for notification Rules/SSE findings, but no source edit was made for this gate.
- The 15-second fallback revalidation is deliberately reactive through the profile snapshot as the primary mechanism. Final behavior also depends on Firebase snapshot delivery and hosting network reliability.
- Hosted configuration not inspected here may introduce configuration-only vulnerabilities even when local rules pass.

## Deployment recommendation

**DO NOT DEPLOY YET.**

The implementation passes the local security gate after the notification remediation, with no Critical or High application-authorization findings.

Separate approval is required for:

1. Production Firebase configuration and Rules deployment.
2. Backups, monitoring, worker infrastructure, abuse controls, and initial admin provisioning.

Once those items are resolved and reverified, deployment may proceed through a separate authorized deployment review.
