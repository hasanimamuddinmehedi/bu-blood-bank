# Firebase authorization and privacy audit

## Scope and evidence

This is a local source and Emulator audit, not a production security certification. The active app uses Firebase sessions and Firestore/Storage services; there is no Supabase runtime fallback. Firebase Emulator service, Firestore Rules, Storage Rules, and browser suites passed locally. No hosted service or production data was accessed.

## Authentication and membership

- Server routes/actions verify the Firebase session cookie through Firebase Admin and derive the UID from the verified token/cookie, not form input.
- Current membership and role are read from `users/{uid}`. Protected member operations reject unverified, pending, rejected, and suspended identities according to the operation policy.
- Profile writes use an allowlist; role, membership status, UID, and trusted email-verification metadata cannot be changed through member profile forms.
- Registration provisions least-privilege member/pending records; the emulator Super Admin utility is separately guarded, loopback-only, requires a verified Auth Emulator user, and records an audit event.

## Privileged operations

Admin SDK calls bypass Security Rules. Each service operation therefore independently checks the verified actor, current role/status, ownership, assignment, target state, and allowed transition:

- Admin/Super Admin member access and donor eligibility.
- Donation review, private proof reads, transactional donor last-donation updates and audit.
- Blood-request review/status transitions, private details, moderator assignment/coordination, matching, and expiry.
- Community post review and audit.
- Notification creation, preferences, recipient-scoped access, and worker outbox delivery.

Tests cover forged roles/UIDs, self-review/self-approval restrictions, protected administrator targets, pending/rejected/suspended denial, request ownership/assignment, duplicate transitions, audit writes, and recipient isolation.

## Private-data boundaries

- Public donor DTOs omit email, phone, private donor preferences, eligibility, and contact details. Hidden donor profiles are owner-only.
- Public blood-request views exclude patient/requester contact details. Private details are limited to the owner, authorized administrator, and assigned moderator policy.
- Donation proof is served through a private, no-store route with current owner/admin authorization; it is not publicly exposed through a long-lived signed URL.
- Gallery storage requires explicit consent metadata and a matching Firestore record. Reads also check current approval, profile visibility, owner, and viewer authorization.
- Notifications are under each recipient's UID path; listing, stream, preferences, read/dismiss updates and counts are recipient-scoped.
- No community report/private reporter data exists in the original inspected application.

## Firestore and Storage Rules

`firestore.rules` and `storage.rules` deny direct client writes to privileged records; server Admin operations are separately authorized. `publicProfiles` has no active sanitized projection and is denied. Availability history requires an approved owner/admin. The unused Storage `user-documents` path has no allow rule and is denied by default. Donation proofs remain private; gallery reads require consent; avatars are owner/approved-member scoped. Default unmatched paths deny access.

Deploy only the reviewed `firestore.rules`, `storage.rules`, `firebase.json`, and `firestore.indexes.json` in a separately authorized deployment. Rule deployment was not performed. The Emulator Rules tests passed, including denial of unused/public paths.

## Notification worker

- `/process` and `/expire` require a bearer token of at least 32 characters and compare it in constant time.
- `/readyz` checks Firebase Admin configuration, Firestore connectivity, worker token, and syntactically valid Brevo configuration. `/healthz` and `/livez` are liveness only.
- Outbox claims are transactional and idempotent. Before `sending`, the worker checks the Auth Emulator/Identity's enabled and verified state, current Firestore profile, notification recipient, and current global/category email preferences.
- A preference change committed before the authorization transaction prevents delivery. After transition to `sending`, an in-flight provider send cannot be recalled.
- Retryable rate limits use bounded backoff. Permanent/uncertain outcomes are not blindly resent; stale processing/sending jobs are quarantined.
- `/expire` is dry-run by default, bounded and token-protected. Notification expiry preserves pending/processing/sending jobs. Request expiry updates status/audit/matches and stages deduplicated participant notifications; a pending notification operation is retried idempotently.
- No hosted scheduler or live email operation is configured or tested.

## Known limitations and deployment gates

- Firestore Rules and emulator tests do not prove hosted IAM, Auth authorized domains, deployed index readiness, Storage bucket configuration, or real provider behavior.
- No independent staging deployment, backup/restore rehearsal, worker schedule, or live-email test has occurred.
- Legacy Supabase users/records remain unmigrated. An authorized export, UID/relationship map, and Firebase account recovery process are needed; never transfer password hashes.
- `git diff --check` cannot validate a tracked baseline because the repository files are untracked. No commit, push, reset, or cleanup was performed.

Final local validation: 81 Firebase Emulator tests, 10 verification tests, 2 worker tests, and 11 browser tests passed; ESLint, TypeScript, production build, and the 44-index JSON check passed. All email provider calls in tests were mocked.
