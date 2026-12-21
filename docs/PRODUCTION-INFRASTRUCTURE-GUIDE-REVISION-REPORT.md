# BU Blood Bank - Production Infrastructure Guide Revision Report

Date: 2026-12-16

## Revision verdict

**CONDITIONAL PASS**

The revised guide now matches the repository implementation for environment-variable assignments, verification service endpoints and credentials, `/process` cron behavior, `/expire` scheduling, SSE constraints, and backup/runbook structure.

It remains not a production-ready approval because hosted Firebase, Vercel, worker, verification, Brevo, backup, monitoring, App Check, and security configuration must still be independently verified and approved.

## Environment-variable verification

Verified as public/browser variables:

- `NEXT_PUBLIC_FIREBASE_API_KEY`
- `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN`
- `NEXT_PUBLIC_FIREBASE_PROJECT_ID`
- `NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET`
- `NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID`
- `NEXT_PUBLIC_FIREBASE_APP_ID`
- `NEXT_PUBLIC_FIREBASE_USE_EMULATORS`
- `NEXT_PUBLIC_SITE_URL`

Verified local-only browser variables:

- `NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_HOST`
- `NEXT_PUBLIC_FIREBASE_FIRESTORE_EMULATOR_HOST`
- `NEXT_PUBLIC_FIREBASE_STORAGE_EMULATOR_HOST`

Verified server-only Next.js variables:

- `FIREBASE_PROJECT_ID`
- `FIREBASE_STORAGE_BUCKET`
- `FIREBASE_CLIENT_EMAIL`
- `FIREBASE_PRIVATE_KEY`
- `CRON_SECRET`
- `NOTIFICATION_WORKER_URL`
- `NOTIFICATION_WORKER_TOKEN`

Verified notification-worker variables:

- `PORT`
- `FIREBASE_PROJECT_ID`
- `FIREBASE_CLIENT_EMAIL`
- `FIREBASE_PRIVATE_KEY`
- `NOTIFICATION_WORKER_TOKEN`
- `BREVO_API_KEY`
- `BREVO_SENDER_EMAIL`
- `BREVO_SENDER_NAME`

Verified verification-service variables:

- `APP_ORIGIN`
- `FIREBASE_PROJECT_ID`
- `BREVO_API_KEY`
- `BREVO_SENDER_EMAIL`
- `PORT`
- `BREVO_SENDER_NAME`
- `FIREBASE_CLIENT_EMAIL`
- `FIREBASE_PRIVATE_KEY`
- Application Default Credentials if neither explicit credential variable is configured

Correctly labeled legacy/unimplemented variables:

- `FIRESTORE_PROFILES_ENABLED`
- `FIRESTORE_DONATIONS_ENABLED`
- `FIRESTORE_REQUESTS_ENABLED`
- `FIRESTORE_NOTIFICATIONS_ENABLED`
- `NEXT_PUBLIC_VERIFICATION_API_URL`

The four Firestore flags are read by helper modules but no application call site currently imports or invokes those helpers. `NEXT_PUBLIC_VERIFICATION_API_URL` has no application source usage.

Correctly excluded from Next.js:

- `BREVO_API_KEY`
- `BREVO_SENDER_EMAIL`
- `BREVO_SENDER_NAME`

Brevo variables belong to the notification worker and verification service.

## Corrections applied

1. Removed Brevo variables from the main Next.js environment checklist.
2. Removed `NEXT_PUBLIC_VERIFICATION_API_URL` from required frontend variables and labeled it unused/template-only.
3. Relabeled legacy Firestore feature flags as helper-only migration metadata.
4. Corrected verification-service required and optional variables.
5. Documented verification service `/health` and `/send-verification-email`, bearer-token and Origin authentication, and UID/IP limits.
6. Documented Application Default Credentials support by the verification service.
7. Documented that Vercel cron invokes `/process` only.
8. Added a separate `/expire` scheduler procedure.
9. Documented 60-second Next.js cron route and 55-second worker timeout constraints.
10. Documented notification SSE listeners, revalidation, cleanup, and serverless hosting risks.
11. Added executable Firestore export/import and Storage rsync command examples.
12. Added restore validation, data relationship checks, retention guidance, and recovery responsibilities.
13. Added practical App Check, CDN/WAF, Firebase abuse protection, monitoring, and alerting requirements.
14. Corrected deployment dependency order and rollback sequencing.

## Remaining unsupported assumptions

The revised guide does not claim to verify:

- A production Firebase project, region, database, bucket, or billing boundary.
- A production Firebase Web App and authorized domains.
- Hosted Firebase Admin credentials or least-privilege IAM.
- Vercel cron provider credential delivery and plan timeout behavior.
- Persistent SSE support on Vercel or the selected Next.js host.
- `/expire` scheduler availability or approval.
- Live Brevo sender/domain/API behavior.
- Hosted backup/export tooling and retention.
- Hosted Storage backup/versioning behavior.
- Restore rehearsal or RPO/RTO.
- App Check attestation provider or enforcement decision.
- CDN/WAF and Firebase abuse limits.
- Monitoring destinations and alert ownership.
- Initial Super Admin provisioning in production.
- Legacy Supabase account/data migration.
- Source-control release provenance.

These items remain explicit deployment blockers.

## Backup and recovery assessment

The guide now provides operator command examples and recovery responsibilities.

It still requires separate approval for:

- Exact Firestore CLI syntax in the selected CLI version.
- Export destination and database ID.
- Google Cloud IAM and Storage permissions.
- Storage backup bucket and restore bucket.
- Retention, lifecycle, encryption, and legal/privacy requirements.
- Restore target isolation.
- Notification outbox, audit, and private-record consistency.

The commands are preparation templates, not authorized executed operations.

## Deployment and rollback assessment

The deployment sequence now follows implementation dependencies:

- Firebase project and Auth configuration.
- Least-privilege identities.
- Secret stores.
- Firestore and Storage rules/indexes.
- Verification and worker services.
- Next.js application.
- Cron and separate `/expire` scheduler.
- Synthetic smoke tests.
- Monitoring and backup/restore rehearsal.
- Live email and live schedule approval.

The rollback sequence stops schedulers, preserves data, restores a known-compatible Firebase-only revision, quarantines uncertain notification jobs, re-runs synthetic tests, and requires approval before restoring traffic.

## Final verification

Documentation-only changes were made.

Local verification:

- Firebase Emulator/Auth/Firestore/Storage/Rules tests: 84 passed, 0 failed.
- ESLint: passed.
- TypeScript: passed.
- Production build: passed.
- Firestore index JSON: 44 indexes.
- `git diff --check`: passed.

No hosted Firebase, Vercel, Render, Brevo, or Supabase operation was performed.
