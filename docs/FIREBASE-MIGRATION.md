# BU Blood Bank Firebase architecture and migration record

## Current architecture

The application backend is Firebase-only:

- Firebase Authentication for identity and account recovery.
- Cloud Firestore for member, donor, donation, request, community, moderation, notification, outbox, and audit records.
- Firebase Storage for private donation proof, profile avatars, and consented gallery media.
- Firebase Admin SDK for trusted server operations, with operation-level authorization.
- Firestore/Storage Security Rules for direct client access; Admin SDK permissions are checked separately.
- A separate Firebase notification worker for outbox delivery and bounded expiry; Brevo is optional server-side email delivery.

Supabase SDK packages and runtime integrations have been removed from the active app. Historical SQL/migration material remains in `supabase/`; it is not an application dependency or deployment target.

## Feature status

| Feature | Firebase path |
|---|---|
| Auth/profile/membership | Verified Firebase sessions, current Firestore membership, allow-listed owner profile updates, role/status-independent registration provisioning. |
| Donor directory/gallery | Approved-member Firestore reads, minimized public DTOs, hidden-profile restrictions, consented private Storage media. |
| Donations | Idempotent submission, private proof, authorized review, audit, and transactional last-donation update. |
| Blood requests | Owner workflow, private details, status lifecycle, matching, responses, moderator coordination, admin review and expiry. |
| Community | Existing text-post feed and moderation. The original source has no community report/private reporter workflow. |
| Notifications | Recipient-specific listing/state/preferences/stream, deterministic Firestore outbox, worker retries/quarantine and retention. |
| Admin | Firebase-backed member, donation, donor eligibility, request and community review, plus Super Admin operational metrics. |

The four local Firestore feature flags are `true`. They do not select a Supabase fallback. Matching is preliminary coordination, never compatibility or medical-eligibility advice.

## Firestore document families

Current operations use UID-bound user/donor profiles; donation records and private proof objects; requests with separated private details, matches, donor responses and moderator assignments; moderated community posts; recipient-scoped notification items and preferences; deterministic email outbox jobs; normalized email index; consented gallery entries; availability history; and audit logs.

Document IDs and references must remain stable during any future migration. Firestore does not enforce foreign keys; trusted operations and transactions enforce relevant relationships.

## Legacy account and data migration

No Supabase data was imported and no remote export was accessed. A future authorized migration needs a locally supplied export, an immutable legacy-UID/Firebase-UID mapping, reviewed collision handling, relationship validation, and an audited one-time import plan for profile/donor, donation, request/match/response, moderation, notification, and audit history.

Do not transfer password hashes. Users must establish Firebase Auth credentials through a supported account-creation, invitation, or password-reset flow, then verify their email and recover access. Preserve legacy IDs when safely possible; otherwise retain an explicit mapping and rewrite every dependent reference consistently. No legacy migration is claimed complete.

## Emulator Super Admin testing

`scripts/provision-emulator-super-admin.mjs` is a local test utility only. It requires loopback Auth/Firestore/Storage emulators, matching project IDs, an enabled and verified Auth Emulator user, and an explicit test email. It links by Firebase UID, creates only missing profile/donor/index records, changes only role/membership/verification metadata on an existing user, and writes an audit event. It does not read or set passwords and refuses hosted endpoints. This is not a production bootstrap procedure.

## Local verification and limitations

The current local run passed 81 Firebase Emulator tests, 10 verification-service tests, 2 mocked notification-worker tests, and 11 Firebase browser tests; ESLint, TypeScript, build, and Firestore index JSON validation also passed. All tests used local emulators or mocked provider delivery. No hosted service, deployment, remote data, or real email was used.

The deployment environment, deployed Rules/indexes, hosting, worker schedules, backups/restore, and legacy user/data migration still require separate review. See the [staging preparation](./STAGING-ENVIRONMENT.md), [rollback runbook](./STAGING-ROLLBACK.md), [test plan](./STAGING-TEST-PLAN.md), and [authorization audit](./FIREBASE-AUTHORIZATION-AUDIT.md).
