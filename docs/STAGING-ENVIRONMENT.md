# Firebase staging environment preparation

## Status and safety boundary

This is a preparation checklist, not deployment authorization. No staging project was created or accessed, no rules or indexes were deployed, no credentials were generated, no real email was sent, and no data was copied. The local app is Firebase-only; Supabase is not an application fallback. The four Firestore feature flags are `true` in the preserved local environment.

The local Firebase Emulator project is not a staging or production target. Use a dedicated Firebase project, Storage bucket, service identities, secrets, hostnames, and test accounts for each separately approved environment. Never use a `demo-*` project ID or emulator endpoint in hosted configuration.

## Recommended topology

| Component | Staging requirement |
|---|---|
| Next.js application | Node.js host supporting the App Router server runtime, HTTPS, secure cookies, server-side secrets, and a reviewed build of the exact approved revision. |
| Firebase | Dedicated non-production project with an explicitly chosen region, Firestore database, Storage bucket, Auth settings, and scoped Admin service identity. |
| Notification worker | Separate Node service connected only to the same staging Firebase project; expose `/livez`, `/readyz`, and token-protected operations. |
| Scheduler | Separate authenticated HTTP schedules for notification `/process` and request/notification `/expire?dryRun=false`. No schedule is configured by this repository. |
| Verification service | Separate Node service and identity; configure only if the application is to use the service. |
| Email | Start with mocked delivery. Brevo delivery requires a staging-only key, verified sender, explicit test window, and controlled inboxes. Never use `.invalid` addresses for live delivery. |

Use the hosting provider's secret manager. Keep service-account keys, cron tokens, worker tokens, and Brevo keys out of Git, browser bundles, logs, URLs, and screenshots.

## Environment checklist

### Next.js application

Required browser configuration:

- `NEXT_PUBLIC_SITE_URL`: exact HTTPS application origin.
- `NEXT_PUBLIC_FIREBASE_API_KEY`
- `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN`
- `NEXT_PUBLIC_FIREBASE_PROJECT_ID`
- `NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET`
- `NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID`
- `NEXT_PUBLIC_FIREBASE_APP_ID`
- `NEXT_PUBLIC_FIREBASE_USE_EMULATORS=false`

Server configuration:

- `FIREBASE_PROJECT_ID`: exact dedicated staging Firebase project ID.
- `FIREBASE_STORAGE_BUCKET`: bucket belonging to that same project.
- `FIREBASE_CLIENT_EMAIL` and `FIREBASE_PRIVATE_KEY`: server-only, least-privilege Admin identity. Do not configure these in `NEXT_PUBLIC_*`.
- `FIRESTORE_PROFILES_ENABLED=true`
- `FIRESTORE_DONATIONS_ENABLED=true`
- `FIRESTORE_REQUESTS_ENABLED=true`
- `FIRESTORE_NOTIFICATIONS_ENABLED=true`
- `CRON_SECRET`, `NOTIFICATION_WORKER_URL`, and `NOTIFICATION_WORKER_TOKEN` if cron proxying is enabled.
- `NEXT_PUBLIC_VERIFICATION_API_URL` only when connecting to the separately configured verification service.

Do not set `FIREBASE_AUTH_EMULATOR_HOST`, `FIRESTORE_EMULATOR_HOST`, `STORAGE_EMULATOR_HOST`, or `FIREBASE_STORAGE_EMULATOR_HOST` in a hosted environment. Do not set `FIREBASE_ALLOW_NON_EMULATOR` to bypass local safeguards.

Registration must accept valid Firebase Authentication email addresses without a university-domain allowlist. Email verification is ordinary Firebase verification only and is not proof of university affiliation.

### Notification worker

Configure `PORT` as assigned by the host; `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, and `FIREBASE_PRIVATE_KEY` for the same staging project; `NOTIFICATION_WORKER_TOKEN` with at least 32 characters; and `BREVO_API_KEY`, `BREVO_SENDER_EMAIL`, `BREVO_SENDER_NAME` only for an explicitly approved email test. Worker readiness intentionally fails when required Firebase, token, Firestore, or email-provider configuration is missing. `/healthz` and `/livez` indicate liveness only; use `/readyz` for readiness.

The cron proxy must use a distinct high-entropy `CRON_SECRET`; the worker token must not be reused as the cron secret. Store each only in the relevant secret manager and scheduler.

### Verification service

Use `APP_ORIGIN`, `PORT`, `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, and `FIREBASE_PRIVATE_KEY`. Brevo variables are required only if email verification delivery is enabled. Keep its credentials scoped to the same approved staging Firebase project and separate from the notification worker.

## Firebase Console and deployment prerequisites

Before a later staging deployment, an authorized owner must:

1. Create a dedicated Firebase staging project and register its web app.
2. Verify project ID, organization/billing boundary, region, Firestore database, and Storage bucket independently.
3. Configure Auth authorized domains, password-reset/verification action URLs, and any approved email templates for the exact HTTPS staging origin.
4. Create separate least-privilege identities for the Next.js server, notification worker, and verification service.
5. Review [Firestore Rules](../firestore.rules), [Storage Rules](../storage.rules), [Firebase configuration](../firebase.json), and [indexes](../firestore.indexes.json) from the exact approved revision.
6. Validate index status and rules against synthetic data before routing staging traffic.
7. Configure private backups and a restore rehearsal in a separate non-production target.
8. Perform a staged identity/data plan for legacy accounts. No remote Supabase export or migration is authorized or completed here.

Do not deploy rules, indexes, application code, or worker schedules from this document. Do not use the Firebase CLI against a hosted target without a separately verified project ID and explicit deployment approval.

## Notification operations

The existing worker processes Firestore outbox jobs and supports bounded overdue-request/notification expiry. Its `/expire` operation is dry-run by default; a scheduler must explicitly authorize the non-dry-run operation. Configure separate schedules, a conservative batch size, alerting, and a tested stop procedure. No hosted scheduler is configured.

Email is authorized transactionally immediately before delivery by rereading the recipient profile, notification, and current email/category preferences. A preference change committed before that authorization prevents delivery. Once a job has transitioned to `sending`, a concurrent preference change cannot reliably recall an in-flight provider request. Ambiguous outcomes are not blindly resent; stale processing/sending jobs are quarantined. Preserve these states during incidents.

Community reports/private reporter workflows were not found in the repository source. Do not add a staging-only report feature and describe it as a migration.

## Readiness decision

Staging is not ready until an owner selects and verifies the hosting targets, Firebase resources, secrets, Auth URLs, backups, schedules, legacy-user plan, and a synthetic-only test window, and the full local validation passes. Production deployment requires a separate production readiness review and explicit authorization.
