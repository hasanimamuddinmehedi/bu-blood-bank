# BU Blood Bank Firebase-only migration

## Final local cutover status

The active app uses Firebase Authentication, Cloud Firestore, Firebase Storage, and Firebase Admin SDK. There is no active Supabase application fallback. The four local feature flags—`FIRESTORE_PROFILES_ENABLED`, `FIRESTORE_DONATIONS_ENABLED`, `FIRESTORE_REQUESTS_ENABLED`, and `FIRESTORE_NOTIFICATIONS_ENABLED`—are `true`; disabling a flag does not restore Supabase behavior.

The local notification worker uses the Firestore outbox and Firebase Auth. Brevo remains server-side and was mocked for tests. The cron Route Handler proxies to the authenticated worker. No hosted service, deployment, production data, real email, or remote Supabase export was accessed.

The repository source has no community-report/private-reporter workflow. No report feature was invented. Legacy Supabase users and records have not been migrated.

## Migrated workflows

- Firebase Auth registration, email verification, login/logout, password reset, account security and UID-bound Firestore profile provisioning.
- Member profile, donor preferences, donor directory/detail, consented gallery and private media routes.
- Donation submission, idempotency, private proof access, administrator review, audit records and transactional last-donation updates.
- Blood-request creation, listing/details, owner actions, status changes, donor matching/responses, moderator coordination, admin review, expiry and participant notification staging.
- Community text-post submission/feed visibility and authorized moderation.
- Recipient-scoped notification listing, unread/read/dismiss state, preferences, Firebase-backed stream, outbox, retry/quarantine and notification expiry.
- Admin member, donor-eligibility, donation, request and community queues; Super Admin Firestore operational metrics.

Matching remains preliminary coordination only. It does not determine blood compatibility, medical eligibility, or current donor availability.

## Security and operations

Protected application requests use a verified Firebase session cookie and current Firestore membership/role. Privileged Admin SDK operations independently authorize the actor because Admin SDK bypasses Firestore and Storage Rules. Public donor/request DTOs exclude private contact details; private donation proof and gallery access are rechecked server-side. See [the authorization audit](./FIREBASE-AUTHORIZATION-AUDIT.md).

Before email delivery, the worker transaction rereads the Firebase Auth identity, user profile, notification, and current email/category preferences. A committed opt-out before the `sending` transition skips delivery. Once a job is `sending`, a concurrent preference change cannot reliably recall an in-flight provider request. Stale `processing`/`sending` jobs are quarantined rather than blindly resent. `/readyz` checks Firebase configuration, Firestore connectivity, token configuration, and Brevo configuration; `/healthz` and `/livez` are liveness endpoints. `/expire` is authenticated and dry-run by default. No scheduler is configured.

The emulator-only Super Admin provisioner requires an existing enabled, email-verified Auth Emulator user and loopback Auth/Firestore/Storage emulators. It preserves existing profile fields, creates only missing UID-matched records, writes an audit event, and never reads or sets a password. It must not be used against a hosted project.

## Legacy users and data

No Supabase records or identities were imported. A safe future migration needs an authorized local export, a reviewed mapping of each legacy Auth UID to its Firebase UID, and preservation of IDs/relationships for profiles, donor records, donations, requests, matches/responses, moderation/assignment history, notifications and audit records. Reconcile collisions and missing references before writing. If the exact UID cannot be preserved, maintain an explicit immutable mapping and update every relationship transactionally.

Do not transfer password hashes. Establish Firebase Auth identities through a supported invitation/account-creation or password-reset flow; communicate the recovery process to users. Re-verify email and membership using trusted server-side steps, and preserve role/status only through an audited administrator migration. No remote export or access is authorized in this task.

## Local validation evidence

Final local validation: 81 Firebase Auth/Firestore/Storage Emulator tests, 10 verification-service tests, 2 notification-worker tests, and 11 Firebase browser tests passed. ESLint, TypeScript, and production build passed. `firestore.indexes.json` parsed with 44 composite indexes and no field overrides. All provider/network testing used local emulators or mocked delivery. The browser run used a clean isolated demo-project Emulator namespace; the user's separately running emulator and account were not used by automated tests.

An initial emulator test attempt used the user's existing non-demo Emulator project and was not valid for the suite; the final run used an isolated demo project and passed. A first browser attempt reused a Firestore Emulator containing simplified Rules-test fixtures and failed profile parsing; the clean, separate browser run passed 11/11. These were environment-isolation issues, not flaky test outcomes. Git reports project files as untracked, so `git diff --check` cannot audit a tracked baseline; no files were reset, cleaned, committed, or pushed.

These are local results, not staging or production evidence. Production deployment, Firebase rules/index deployment, worker scheduling, backups, and legacy account/data migration require separate approval and review.
