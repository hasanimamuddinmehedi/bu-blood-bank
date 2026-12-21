# BU Blood Bank - Pre-Deployment Readiness Report

Audit date: 2026-12-15

Scope: local repository and Firebase Emulator configuration only.

This audit did not deploy, access hosted Firebase or Supabase, modify production data, send real email, or print secret values.

## Executive verdict

**NOT READY FOR DEPLOYMENT**

Classification: **NEEDS FIX** and **NEEDS CONFIGURATION**.

The local application passed Emulator, browser, lint, type, build, and index checks, but production Firebase configuration, Admin credentials, authorized domains, worker hosting, cron credentials, backup/restore, monitoring, and a few authorization inconsistencies remain unresolved.

## Classification summary

| Area | Classification | Result |
|---|---|---|
| Local Firebase services and rules | READY | Rules, indexes, Emulator, Storage, and local browser tests passed. |
| Authentication email policy | READY | No university-domain allowlist remains in active source. Firebase email verification is distinct from university affiliation. |
| Login, session, and logout | READY | HTTP-only cookie, same-origin session exchange, refresh persistence, and logout revocation passed locally. |
| Approved member/admin route policy | READY AFTER REMEDIATION | Super Admin membership bypasses were removed; role helpers and protected routes now require approved membership. |
| Public API and private-file authorization | READY | Private proof and gallery routes use verified session actors and private storage paths. |
| Profile-avatar Storage deletion | READY AFTER REMEDIATION | Avatar deletion now requires an approved, verified profile and UID ownership. |
| Production Firebase configuration | NEEDS CONFIGURATION | Hosted providers, domains, service account, Rules, indexes, Storage bucket, and backups are not verified or deployed. |
| Brevo and notification worker | NEEDS CONFIGURATION | Emulator delivery was tested safely, but hosted worker, credentials, TLS origin, cron, alerts, and sender approval are not configured. |
| Hosting/build configuration | NEEDS CONFIGURATION | Vercel cron exists; frontend and notification worker hosting targets are not all defined. |
| Backup, monitoring, and recovery | NEEDS CONFIGURATION | No backup/restore rehearsal or production monitoring configuration is evidenced. |

## 1. Security findings

### READY AFTER REMEDIATION: Super Admin membership enforcement

The original inconsistency came from role-specific membership bypasses in login, email-verification, central session guards, and the notification stream.

Corrected code paths:

- [auth-form.tsx](C:/Users/HP/bu-blood-bank/src/components/auth/auth-form.tsx) now routes every pending/rejected/suspended profile through membership-status handling, regardless of role.
- [firebase-email-verification.tsx](C:/Users/HP/bu-blood-bank/src/components/auth/firebase-email-verification.tsx) applies the same role-independent membership policy.
- [session.ts](C:/Users/HP/bu-blood-bank/src/lib/firebase/session.ts) removed the Super Admin/platform-owner membership bypass.
- [stream/route.ts](C:/Users/HP/bu-blood-bank/src/app/api/notifications/stream/route.ts) requires `membershipStatus === "approved"` with no Super Admin exception.
- [authorization.ts](C:/Users/HP/bu-blood-bank/src/lib/firebase/authorization.ts) requires approved membership for admin and Super Admin authorization.
- [roles.ts](C:/Users/HP/bu-blood-bank/src/lib/auth/roles.ts) makes role helpers membership-aware.
- [session/route.ts](C:/Users/HP/bu-blood-bank/src/app/api/auth/session/route.ts) refuses session creation when the current profile is missing.

Pending, rejected, and suspended accounts receive no protected member or administrative access regardless of role.

### READY: Server authorization

- `/admin` uses `requireFirebaseAdmin()` and independently checks the verified session, role, and approved membership.
- Ordinary member, moderator, pending, rejected, and suspended direct access was covered by Emulator browser tests.
- Admin actions re-read the current Firestore profile and reject forged role/member fields.
- Firestore and Storage Rules require verification and approval for protected operations.
- Privileged Admin SDK operations use server-side actor context rather than trusting browser role fields.

### READY: Private information

- Donation proof objects are under private Storage paths.
- Owner/admin proof download routes are server-authorized and return `no-store`, `nosniff`, and a restrictive content policy.
- Gallery objects require explicit consent and approved visible donor profiles.
- Blood-request private details remain in separate Firestore data and are limited to owners, administrators, and assigned moderators.
- Public request cards and donor-directory projections exclude private contact fields.
- Notification reads are recipient-scoped.

### READY: Upload validation

The application validates MIME type and file size and inspects image signatures:

- Profile avatars: JPEG, PNG, or WebP; maximum 3 MB.
- Donation proofs: JPEG, PNG, or WebP; maximum 5 MB.
- Gallery photos: JPEG, PNG, or WebP; maximum 5 MB.

Storage Rules enforce matching content types and extension limits. Proof uploads cannot be updated or deleted through client Storage rules.
Profile-avatar deletion is restricted to the verified UID owner with approved membership. Pending, rejected, and suspended users cannot delete their own avatars, and administrators cannot delete another user's avatar.

### READY: Open redirect, XSS, and CSRF defenses

- `/auth/callback` rejects protocol-relative, external, backslash, and newline redirects.
- Successful login always redirects approved accounts to `/account`; role status is not used to choose `/admin`.
- Registration and session mutation routes require same-origin requests and reject cross-site fetches.
- No active `dangerouslySetInnerHTML` or direct `innerHTML` usage was found.
- Private download routes use restrictive `Content-Disposition`, `Cache-Control`, `nosniff`, and CSP headers.

### NEEDS CONFIGURATION: General abuse protection

- The verification service has per-UID and per-IP rate limiting, Helmet, JSON size limits, origin checks, and bearer-token verification.
- The main Next.js application does not show a global application rate limiter for login attempts, session exchange, registration, or server actions.
- Firebase Authentication abuse protection, quotas, blocking functions, and authorized-domain configuration must be configured in Firebase Console.
- Hosted hosting/CDN/WAF limits should be configured for login, registration, uploads, and cron endpoints.

### NEEDS CONFIGURATION: Firebase project settings

The repository does not verify or change hosted Firebase project settings. Required manual checks:

- Correct project ID and Firebase Web App values.
- Password provider enabled and only intended authentication providers enabled.
- Email/password templates configured without university-affiliation claims.
- Authorized domains include the exact frontend origins and no unrelated wildcard or legacy domain.
- Custom Auth domain and DNS ownership, if used.
- Session cookie verification and refresh-token revocation operationally tested.
- Service account/Workload Identity access follows least privilege.
- App Check status requires a separate decision; rules currently do not depend on App Check.
- Firebase abuse protection, quotas, and monitoring alerts.

## 2. Required environment variables

Do not place server credentials in `NEXT_PUBLIC_*` variables.

### Main Next.js application

Public browser configuration:

- `NEXT_PUBLIC_SITE_URL`
- `NEXT_PUBLIC_FIREBASE_API_KEY`
- `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN`
- `NEXT_PUBLIC_FIREBASE_PROJECT_ID`
- `NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET`
- `NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID`
- `NEXT_PUBLIC_FIREBASE_APP_ID`
- `NEXT_PUBLIC_FIREBASE_USE_EMULATORS`
- `NEXT_PUBLIC_VERIFICATION_API_URL`

Server-only Firebase and application configuration:

- `FIREBASE_PROJECT_ID`
- `FIREBASE_STORAGE_BUCKET`
- `FIREBASE_CLIENT_EMAIL`
- `FIREBASE_PRIVATE_KEY`
- `FIRESTORE_PROFILES_ENABLED`
- `FIRESTORE_DONATIONS_ENABLED`
- `FIRESTORE_REQUESTS_ENABLED`
- `FIRESTORE_NOTIFICATIONS_ENABLED`
- `CRON_SECRET`
- `NOTIFICATION_WORKER_URL`
- `NOTIFICATION_WORKER_TOKEN`
- `BREVO_API_KEY`
- `BREVO_SENDER_EMAIL`
- `BREVO_SENDER_NAME`

Local Emulator-only variables:

- `FIREBASE_EMULATORS_REQUIRED`
- `FIREBASE_AUTH_EMULATOR_HOST`
- `FIRESTORE_EMULATOR_HOST`
- `FIREBASE_STORAGE_EMULATOR_HOST`
- `STORAGE_EMULATOR_HOST`

The local `.env.example` currently contains local Firebase and email placeholders only. It must not be copied as staging/production configuration. `.env.local` is preserved and was not printed or modified during this audit.

`FIREBASE_ALLOW_NON_EMULATOR` is used by local safeguards but is not required in the hosted production path. Emulator-host variables must be absent in production.

### Verification service

- `PORT`
- `APP_ORIGIN`
- `FIREBASE_PROJECT_ID`
- `FIREBASE_CLIENT_EMAIL`
- `FIREBASE_PRIVATE_KEY`
- `BREVO_API_KEY`
- `BREVO_SENDER_EMAIL`
- `BREVO_SENDER_NAME`

### Notification worker

Hosted mode:

- `PORT`
- `FIREBASE_PROJECT_ID`
- `FIREBASE_CLIENT_EMAIL`
- `FIREBASE_PRIVATE_KEY`
- `NOTIFICATION_WORKER_TOKEN`
- `BREVO_API_KEY`
- `BREVO_SENDER_EMAIL`
- `BREVO_SENDER_NAME`

Hosted Firebase Emulator variables must not be configured for production.

### Cloudinary

No Cloudinary integration or Cloudinary environment-variable reference was found. Cloudinary is not required for the current implementation.

## 3. Firebase production requirements

### Firestore

Verified locally:

- Rules syntax and Emulator behavior passed.
- 44 composite indexes were parsed and accepted.
- Private request details, proof records, and notification collections are not broadly readable.
- Community and admin operations include server-side role checks.

Deployment requirements:

- Deploy [firestore.rules](C:/Users/HP/bu-blood-bank/firestore.rules).
- Deploy [firestore.indexes.json](C:/Users/HP/bu-blood-bank/firestore.indexes.json).
- Verify index build completion before enabling traffic.
- Use the exact production Firebase project ID.
- Confirm Firestore location and backup/export retention policy.

### Storage

Verified locally:

- [storage.rules](C:/Users/HP/bu-blood-bank/storage.rules) passed Storage Emulator tests.
- Proof, avatar, and gallery access is approval-gated.
- Public gallery reads require public consent, an approved user, and a visible donor profile.

Deployment requirements:

- Deploy [storage.rules](C:/Users/HP/bu-blood-bank/storage.rules).
- Confirm the production bucket name matches `FIREBASE_STORAGE_BUCKET` and the browser storage-bucket value.
- Enable object lifecycle/versioning or deletion policy appropriate to proof retention.
- Do not expose signed proof URLs outside server-authorized responses.

### Authentication

Required manual Firebase Console configuration:

- Email/password provider.
- Email verification behavior as ordinary Firebase verification.
- Authorized domains.
- Password reset and verification action-handler URLs.
- Password policy and account enumeration protection.
- Session cookie lifetime and refresh-token revocation behavior.
- Initial approved Super Admin provisioning procedure.

Ordinary Firebase email verification is required for session creation. It is not presented as university-email verification. Any valid supported email address may register, but registration immediately creates a pending member profile.

## 4. Email and notification readiness

Verified locally:

- Brevo settings are environment-based.
- Verification and notification email tests use mocked providers or Emulator data.
- Notification outbox delivery has bounded retries, idempotent identifiers, stale-job quarantine, recipient revalidation, and preference checks.
- 429 responses are retryable; provider rejection and uncertain outcomes are handled safely.
- Worker returns provider status codes and no secret values in logs.
- Worker readiness distinguishes liveness and readiness.

Production requirements:

- Verified Brevo sender domain and sender email.
- Brevo API key stored only in the notification and verification service secret stores.
- Worker token of at least 32 characters, distinct from cron secret.
- Cron secret only in the Next.js cron route and scheduler.
- Worker HTTPS URL.
- Worker `/readyz`, `/livez`, `/healthz`, process and expiry schedules.
- Brevo sender limits and quota monitoring.
- Alerting for failed, quarantined, and repeatedly retried outbox jobs.

No real email was sent during this audit.

## 5. Build and hosting readiness

Verified:

- `npm run lint`: passed.
- `npm run typecheck`: passed.
- `npm run build`: passed.
- Node and package requirements are declared.
- Next.js build uses Next 16 App Router, Cache Components, partial prefetch, and a 6 MB Server Action body limit.

[vercel.json](C:/Users/HP/bu-blood-bank/vercel.json) defines the notification cron at every minute, but does not define the separate notification worker or verification service. This is not sufficient for a complete hosted architecture.

Recommended separate services:

1. Next.js frontend and Server Actions on Vercel or an equivalent Node/Next host.
2. Notification worker on Render or another persistent Node HTTPS host.
3. Verification service on a separate HTTPS host if email verification delivery is enabled.
4. Cron scheduler invoking the Next.js cron proxy with `CRON_SECRET`.

The notification worker repository has a Node `>=20` engine and a `start` script. The verification service also requires Node `>=20`.

Required build and deployment sequence:

1. Create/select the production Firebase project.
2. Configure Authentication providers and authorized domains.
3. Create the Storage bucket and Admin least-privilege credential.
4. Deploy Firestore Rules and indexes.
5. Deploy Storage Rules.
6. Provision initial approved admin identities using a reviewed production procedure.
7. Deploy the verification service with secrets and sender configuration.
8. Deploy the notification worker and verify `/readyz`.
9. Deploy the Next.js frontend with production Firebase web and Admin configuration.
10. Configure the cron secret and worker URL.
11. Run synthetic staging tests, restore rehearsal, and rollback drill.
12. Obtain separate authorization before production deployment or first real email.

## 6. Data and operational readiness

### Collections

The application uses at least:

- `users`
- `donorProfiles`
- `donationRecords`
- `donationGallery`
- `bloodRequests`
- `bloodRequestPrivateDetails`
- `bloodRequestMatches`
- `donorResponses`
- `moderatorAssignments`
- `communityPosts`
- `communityPostReviews`
- `notifications`
- `notificationPreferences`
- `notificationEmailOutbox`
- `auditLogs`
- `campaigns`
- `emailIndex`

Storage objects are separated into proof, avatar, and gallery paths.

### Initial admin provisioning

An Emulator-only Super Admin provisioner exists, but no hosted production provisioning procedure is evidenced. Production provisioning must:

- Create or map an explicitly authorized Firebase identity.
- Set the profile role and approved membership only in an audited server-side process.
- Use no shared admin password.
- Preserve UID relationships.
- Require MFA for administrative Firebase Console access.
- Add a two-person or owner approval step for Super Admin assignment.

### Membership approval

The profile is provisioned as `pending`. Email verification does not approve membership. Approved status and role must be set only through the server-authorized admin workflow.

### Backup and recovery

BLOCKED:

- No hosted backup configuration was verified.
- No restore rehearsal was performed.
- Firestore backup/export scope, retention, region, schedule, encryption, and recovery point objective are not documented as production approvals.
- Storage proof and gallery versioning/backup policy is not established.
- Notification outbox and audit-log recovery semantics require a tested procedure.
- Rollback should restore application revision and Rules/index compatibility, not erase or migrate user data.

## 7. Remaining risks

1. **Super Admin membership bypass inconsistency**: central login, session, and stream logic should require approved membership for all roles.
2. **No global application rate limiting**: hosted CDN/WAF and Firebase abuse controls are required.
3. **No hosted worker/scheduler/verification deployment evidence**.
4. **No separate monitoring or alerting evidence**.
5. **No backup/restore rehearsal**.
6. **No hosted authorized-domain or Auth template review**.
7. **No production Super Admin provisioning runbook**.
8. **No production App Check decision**.
9. **No production disaster-recovery objective or retention owner**.
10. **The repository has 0 tracked files and 223 untracked entries**, so normal diff/release provenance is unavailable. Create a trusted source-control baseline before deployment.

## 8. Recommended deployment sequence

1. Fix central membership approval checks for every role.
2. Add staging environment values without emulator endpoints.
3. Create a production Firebase project and least-privilege Admin identity.
4. Configure authorized domains and email templates.
5. Deploy and verify Firestore Rules/indexes.
6. Deploy and verify Storage Rules and bucket lifecycle.
7. Provision only approved Super Admin and initial administrator identities.
8. Deploy verification and notification services with secrets.
9. Configure Brevo sender verification and test only in an approved staging target.
10. Deploy Next.js.
11. Configure cron and worker schedules.
12. Run synthetic staging browser, worker, recovery, and rollback tests.
13. Configure backups, monitoring, alerts, and incident response.
14. Obtain separate deployment authorization.

Do not execute deployment or real-email tests from this repository.

## 9. Audit verification

The following local commands completed successfully during this readiness audit:

- Firebase Emulator/Auth/Firestore/Storage/Rules tests: 81 passed.
- Verification service tests: 10 passed.
- Notification worker tests: 2 passed.
- Firebase Playwright browser tests: 13 passed.
- ESLint: passed.
- TypeScript: passed.
- Production build: passed.
- Firestore index JSON: 44 indexes valid.
- `git diff --check`: passed.

The browser suite had one prior transient `ECONNRESET` session-DELETE failure; a complete rerun passed 13/13.

## 10. Critical authorization remediation

Classification for the remediated critical authorization finding: **READY**.

The original Super Admin membership bypass has been removed. The final policy is:

- `member`: approved membership required.
- `moderator`: approved membership plus an assigned or permitted moderator operation.
- `admin`: approved membership plus server-side admin authorization.
- `super_admin`: approved membership plus server-side Super Admin authorization.

Corrected entry points include:

- Firebase session guard [session.ts](C:/Users/HP/bu-blood-bank/src/lib/firebase/session.ts).
- Login [auth-form.tsx](C:/Users/HP/bu-blood-bank/src/components/auth/auth-form.tsx).
- Email verification [firebase-email-verification.tsx](C:/Users/HP/bu-blood-bank/src/components/auth/firebase-email-verification.tsx).
- Notification stream [stream/route.ts](C:/Users/HP/bu-blood-bank/src/app/api/notifications/stream/route.ts).
- Admin authorization helpers [authorization.ts](C:/Users/HP/bu-blood-bank/src/lib/firebase/authorization.ts).
- Membership-aware role helpers [roles.ts](C:/Users/HP/bu-blood-bank/src/lib/auth/roles.ts).
- Session creation [session/route.ts](C:/Users/HP/bu-blood-bank/src/app/api/auth/session/route.ts).
- Moderation protected-page guard [moderation/requests/page.tsx](C:/Users/HP/bu-blood-bank/src/app/moderation/requests/page.tsx).

Regression coverage includes a 16-combination role/membership matrix for the role helpers and missing-profile/revocation checks. Browser coverage verifies approved, pending, rejected, and suspended Super Admin profiles, changed role and membership while an existing session remains active, direct `/admin` denial, notification-stream denial, refresh/navigation, and logout.

Post-remediation validation:

- Firebase Emulator/Auth/Firestore/Storage/Rules tests: 83 passed.
- Verification service: 10 passed.
- Notification worker: 2 passed.
- Full Firebase Playwright browser suite: 14 passed.
- ESLint: passed.
- TypeScript: passed.
- Production build: passed.
- Firestore indexes: 44 valid.
- `git diff --check`: passed.

Remaining hosted behavior is not verified.
