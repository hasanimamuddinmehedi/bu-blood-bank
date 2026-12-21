# BU Blood Bank - Production Infrastructure Setup Guide

Status: **PREPARATION ONLY - NOT DEPLOYMENT AUTHORIZATION**

This guide is a local implementation-supported preparation document. It does not authorize hosted access, deployment, live email, or production data changes.

No secret values, credentials, private keys, tokens, or `.env.local` values are included.

## 1. Architecture

The production application consists of:

1. **Next.js application**
   - App Router frontend, Server Components, Server Actions, API routes, session cookies, private file proxy routes, and notification SSE.
   - Uses Firebase Web SDK values in the browser.
   - Uses Firebase Admin SDK credentials only on the server.

2. **Firebase project**
   - Firebase Authentication.
   - Cloud Firestore.
   - Firebase Storage.
   - Firestore and Storage Security Rules.

3. **Notification worker**
   - Separate Node.js service.
   - Processes `notificationEmailOutbox`.
   - Supports `/process` and `/expire`.
   - Optionally sends through Brevo.

4. **Verification service**
   - Separate Express/Node.js service.
   - Verifies Firebase bearer ID tokens.
   - Sends Firebase email-verification links through Brevo.

5. **Scheduler/Cron**
   - The repository has a Vercel cron that invokes the Next.js `/api/cron/notifications` route every minute.
   - The route forwards only `/process`; it does not automatically invoke `/expire`.
   - `/expire` requires a separate authenticated scheduler or a separately reviewed application route.

6. **Brevo**
   - Optional and environment-based.
   - Used by the notification worker and verification service, not by the main Next.js process.

No Cloudinary integration exists; Firebase Storage is the active media backend.

## 2. Environment variables

Never expose server values in `NEXT_PUBLIC_*`.

### Next.js public/browser variables

Required by [src/lib/firebase/client.ts](C:/Users/HP/bu-blood-bank/src/lib/firebase/client.ts):

- `NEXT_PUBLIC_FIREBASE_API_KEY`
- `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN`
- `NEXT_PUBLIC_FIREBASE_PROJECT_ID`
- `NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET`
- `NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID`
- `NEXT_PUBLIC_FIREBASE_APP_ID`

Other supported variables:

- `NEXT_PUBLIC_FIREBASE_USE_EMULATORS`: hosted value must be `false`.
- `NEXT_PUBLIC_FIREBASE_APPCHECK_SITE_KEY`: public reCAPTCHA v3 site key; configure only for hosted App Check.
- `NEXT_PUBLIC_SITE_URL`: required by same-origin session/request checks.

Local-only optional browser emulator overrides:

- `NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_HOST`
- `NEXT_PUBLIC_FIREBASE_FIRESTORE_EMULATOR_HOST`
- `NEXT_PUBLIC_FIREBASE_STORAGE_EMULATOR_HOST`

These overrides are loopback-only and must not exist in production.

### Next.js server variables

Required in hosted Firebase Admin mode:

- `FIREBASE_PROJECT_ID`
- `FIREBASE_STORAGE_BUCKET`
- `FIREBASE_APP_ID`: exact Web App ID expected by server-side App Check validation.
- `FIREBASE_APPCHECK_ENFORCEMENT_ENABLED`: literal `true` enables custom-route token validation; keep false until staged browser verification passes.
- `FIREBASE_CLIENT_EMAIL`
- `FIREBASE_PRIVATE_KEY`

Required for cron proxy use:

- `CRON_SECRET`
- `NOTIFICATION_WORKER_URL`
- `NOTIFICATION_WORKER_TOKEN`

Legacy migration/helper variables; not proven runtime activation gates:

- `FIRESTORE_PROFILES_ENABLED`
- `FIRESTORE_DONATIONS_ENABLED`
- `FIRESTORE_REQUESTS_ENABLED`
- `FIRESTORE_NOTIFICATIONS_ENABLED`

No application call site currently imports or invokes these helper functions. Do not configure them as a Supabase fallback or production backend switch.

Unused/template-only variable:

- `NEXT_PUBLIC_VERIFICATION_API_URL`

There is no verified application source usage. Add a real integration or remove it before production configuration.

### Notification worker variables

- `PORT`
- `APP_ORIGIN` — exact HTTPS application origin for email action links.
- `FIREBASE_PROJECT_ID`
- `FIREBASE_CLIENT_EMAIL`
- `FIREBASE_PRIVATE_KEY`
- `NOTIFICATION_WORKER_TOKEN`
- `EMAIL_DELIVERY_MODE` (`disabled`, `test`, or `live`)
- `EMAIL_RECIPIENT_ALLOWLIST` (required for `test`)
- `EMAIL_TEST_PROJECT_ID` (required for `test`; must match a staging-marked Firebase project ID)
- `EMAIL_LIVE_SENDS_ENABLED` (literal `true` required for `live`)
- `BREVO_API_KEY`
- `BREVO_SENDER_EMAIL`
- `BREVO_SENDER_NAME`

The worker requires an explicit worker token of at least 32 characters. Delivery mode is required. Keep mode `disabled` with no Brevo credentials unless a separately approved send configuration is established. Test mode enforces exact case-insensitive recipient matching against the allowlist and requires matching staging project IDs. Live mode has no recipient allowlist and requires explicit confirmation; it must not be enabled without separate approval.

Local-only variables:

- `FIRESTORE_EMULATOR_HOST`
- `FIREBASE_AUTH_EMULATOR_HOST`

They must be loopback-only and omitted in production.

### Verification service variables

Required:

- `APP_ORIGIN`
- `FIREBASE_PROJECT_ID`
- `EMAIL_DELIVERY_MODE` (`disabled`, `test`, or `live`)

Optional:

- `PORT`; defaults to 10000.
- `BREVO_SENDER_NAME`; defaults to `BU Blood Bank`.

Conditional:

- `EMAIL_RECIPIENT_ALLOWLIST` and `EMAIL_TEST_PROJECT_ID` are required for `test`.
- `EMAIL_LIVE_SENDS_ENABLED` must be literal `true` for `live`.
- `BREVO_API_KEY` and `BREVO_SENDER_EMAIL` are required for `test` or `live`, and must be absent in `disabled` mode.

Firebase Admin credential choice:

- Explicit service-account pair: `FIREBASE_CLIENT_EMAIL` and `FIREBASE_PRIVATE_KEY`.
- Approved Application Default Credentials: omit both explicit variables.
- Configure both explicit variables together or neither.

Local-only emulator variables are not implemented by the verification service and should not be added to its hosted configuration.

## 3. Firebase Admin initialization

The Next.js and notification worker use explicit `FIREBASE_CLIENT_EMAIL` plus `FIREBASE_PRIVATE_KEY` in production.

The verification service supports:

- Explicit certificate credentials.
- Application Default Credentials.

For production, prefer one explicitly approved identity pattern across services and document it. Do not mix emulator endpoints with hosted credentials.

The Admin identities must be permitted to:

- Verify Firebase ID/session tokens.
- Read and write only the collections required by their service.
- Read/write Storage objects for approved server operations.
- Create audit records.
- Process notification outbox and expiry operations.

An initial Super Admin must be provisioned through an audited server-side or Firebase Console procedure. The emulator-only Super Admin script is not a production bootstrap.

## 4. Firebase Console and configuration

### Authentication

- Enable the approved Email/Password provider only if it matches product requirements.
- Register the exact production frontend origin.
- Configure password reset and email-verification action URLs.
- Configure authorized domains.
- Configure password and account enumeration protections.
- Plan MFA for Firebase Console administrators.
- Review whether account recovery and email templates expose university affiliation.
- Ordinary Firebase verification is not proof of university affiliation.

### Firestore

- Create the approved production database in the approved region.
- Deploy [firestore.rules](C:/Users/HP/bu-blood-bank/firestore.rules).
- Deploy [firestore.indexes.json](C:/Users/HP/bu-blood-bank/firestore.indexes.json).
- There are 44 composite indexes and no field overrides in the local JSON.
- Wait for index completion before exposing affected queries.
- Verify private request details, proof records, notification items/preferences, audit logs, and outbox collections.

### Storage

- Create the exact approved production bucket.
- Match browser and server bucket environment variables.
- Deploy [storage.rules](C:/Users/HP/bu-blood-bank/storage.rules).
- Proof objects remain private.
- Gallery objects require consent and matching records.
- Profile avatar create/update/delete requires approved membership and UID ownership.
- Configure lifecycle and retention only after owner approval.

### Firebase Admin

- Create least-privilege identities separately for Next.js, worker, and verification service.
- Use secret manager storage or an approved hosted identity mechanism.
- Remove unused keys.
- Restrict Console/admin-role assignment.

## 5. Independent service hosting

### Next.js host

- Node-compatible Next.js 16 App Router runtime.
- HTTPS origin.
- Cache Components support.
- Server Actions body limit aligned with `next.config.ts` at 6 MB.
- Secure cookie support.
- Secret environment variables.
- No emulator endpoints.
- No live Brevo variables unless a future Next-side integration is added.

### Notification worker

Endpoints:

- `GET /healthz`: liveness.
- `GET /livez`: liveness.
- `GET /readyz`: configuration and Firestore readiness.
- `POST /process`: bearer-token-protected outbox processing.
- `POST /expire`: bearer-token-protected expiry operation.

`/readyz` checks:

- Firebase project configuration.
- Worker token length.
- Email mode and conditional provider/origin configuration.
- Firestore connectivity.

In `disabled` mode, `/process` returns a failure before initializing Firebase or consuming outbox jobs; `/expire` remains separately protected. `/readyz` does not perform a live Brevo send and therefore does not prove provider delivery.

The worker uses Node >=20 and has a `start` script in [services/notification-worker/package.json](C:/Users/HP/bu-blood-bank/services/notification-worker/package.json).

### Verification service

Endpoints:

- `GET /health`.
- `POST /send-verification-email`.

Authentication:

- Requires Firebase bearer ID token.
- Requires an allowed exact `Origin`.
- Rejects disabled accounts.
- Returns no email send for already-verified accounts.
- Uses 3 sends per UID per 15 minutes.
- Uses 30 sends per IP per 15 minutes.

The service uses:

- Express.
- Helmet.
- 16 KB JSON limit.
- CORS/Origin allowlist.
- Firebase Admin Auth.
- Brevo.

The service uses Node >=20 and has a `start` script.

## 6. Cron and `/expire` scheduling

### Existing Vercel cron

[vercel.json](C:/Users/HP/bu-blood-bank/vercel.json) schedules `GET/POST /api/cron/notifications` every minute.

The route:

- Requires `CRON_SECRET` in a bearer authorization header.
- Requires `NOTIFICATION_WORKER_TOKEN`.
- Requires `NOTIFICATION_WORKER_URL`.
- Sends `POST /process` to the worker.
- Has a 60-second route limit.
- Uses a 55-second worker fetch timeout.

The hosting provider must supply the exact cron bearer credential. Confirm Vercel plan cron authentication and execution behavior before activation.

### `/expire`

Vercel cron does not cover `/expire`.

Configure a separate scheduler if expiry is required:

1. Authenticate with the worker bearer token.
2. Call `POST /expire`.
3. Omit `dryRun` or explicitly keep `dryRun=true` for rehearsal.
4. Use `POST /expire?dryRun=false&limit=<approved-limit>` only for an approved live expiry operation.
5. Schedule a conservative frequency and bounded limit.
6. Alert on failed HTTP status and unexpected result counts.

Never reuse the cron secret as the worker bearer token.

## 7. Notification SSE hosting

The current [notification stream route](C:/Users/HP/bu-blood-bank/src/app/api/notifications/stream/route.ts):

- Opens a persistent `ReadableStream`.
- Installs notification, unread, preference, and profile listeners.
- Sends heartbeat and refresh events.
- Revalidates the profile immediately and every 15 seconds.
- Closes on missing/invalid/unapproved profile.
- Cleans timers and subscriptions on close/disconnect.

This is not guaranteed to remain persistent on every serverless/Vercel configuration.

Before activation:

- Verify streaming response support.
- Verify route runtime and connection timeout limits.
- Verify proxy buffering and CDN timeout behavior.
- Verify that disconnect signals reach `request.signal`.
- Use a persistent Node host or explicitly supported streaming configuration if serverless limits terminate connections.
- Monitor stream connection count, reconnect loops, and authorization closures.

SSE does not expose notification document payloads; it sends refresh/heartbeat events.

## 8. Backup and restoration

### Firestore backup

Use a separately approved Google Cloud project and destination bucket.

Example operator parameters, names only:

- `PROJECT_ID`
- `DATABASE_ID`
- `BACKUP_BUCKET`
- `EXPORT_PREFIX`

Example Firebase CLI export syntax:

```powershell
gcloud firestore export gs://$env:BACKUP_BUCKET/$env:EXPORT_PREFIX `
  --project=$env:PROJECT_ID `
  --database='(default)'
```

Verify exact current `gcloud` syntax before execution. This guide does not authorize or execute a hosted export.

Required retention:

- Daily schedule.
- Immutable or separately protected export destination.
- Encryption/key ownership.
- Regional/retention policy.
- RPO and RTO approvals.
- Access restricted to backup operators.

Before restore, verify:

- Export completeness.
- `users/{uid}` relationships.
- `emailIndex`.
- Audit records.
- Donation records and last-donation dates.
- Blood requests, private details, matches, responses, moderator assignments.
- Notifications, preferences, and outbox status.
- Role/membership consistency.

### Firebase Storage backup

Back up:

- `donation-proofs/{uid}/`.
- `profile-avatars/{uid}/`.
- `donation-gallery/{uid}/`.

Example syntax:

```powershell
gsutil -m rsync -r gs://$env:SOURCE_BUCKET gs://$env:BACKUP_BUCKET/$env:STORAGE_PREFIX
```

Verify exact bucket names before execution.

Required retention:

- Privacy-approved retention period.
- Object checksum or count validation.
- MIME/size metadata validation.
- Consent metadata for gallery objects.
- UID ownership and Firestore storagePath matching.

### Restore prerequisites

1. Stop Next.js traffic and all schedulers.
2. Preserve current audit, proof, gallery, notification, and outbox evidence.
3. Restore Firestore to an isolated Firebase target first.
4. Restore Storage to an isolated bucket.
5. Revalidate Rules and indexes.
6. Validate UID/profile relationships.
7. Validate private proof and gallery access.
8. Validate no duplicate or lost notification outbox work.
9. Run synthetic approval and privacy tests.
10. Obtain owner/security sign-off before traffic or cron restoration.

Never restore into a project with uncertain project ID, bucket, or Admin identity.

Example Firestore import syntax after a separate restore approval:

```powershell
gcloud firestore import gs://$env:BACKUP_BUCKET/$env:EXPORT_PREFIX `
  --project=$env:RESTORE_PROJECT_ID `
  --database='(default)'
```

Verify the exact `gcloud` command against the approved project and installed CLI before execution.

Example Storage restore syntax:

```powershell
gsutil -m rsync -r gs://$env:BACKUP_BUCKET/$env:STORAGE_PREFIX gs://$env:RESTORE_BUCKET
```

Recovery responsibilities:

- Environment owner approves restore scope and target.
- Firebase administrator validates project/bucket/database.
- Security owner validates Rules, private proofs, gallery consent, and notification isolation.
- Application operator verifies UID/profile relationships and audit consistency.
- Notification owner validates outbox state and prevents duplicate/uncertain sends.
- Hosting owner pauses cron, worker, and traffic until all validation passes.

No restore procedure may copy data to Supabase or transfer password hashes.

## 9. App Check and abuse protection

The browser client initializes reCAPTCHA v3 App Check exactly once when `NEXT_PUBLIC_FIREBASE_APPCHECK_SITE_KEY` is configured and emulator mode is off. Firebase Auth, Firestore, and Storage SDK calls receive App Check tokens through the initialized SDK. Browser custom auth/profile/registration requests, notification-stream fetches, and private proof/gallery fetches add fresh `X-Firebase-AppCheck` tokens.

The Next.js server validates custom-route tokens through Firebase Admin with replay protection (`consume=true`) when `FIREBASE_APPCHECK_ENFORCEMENT_ENABLED=true`. In production, missing or malformed enforcement configuration fails closed; an explicit `false` disables enforcement. Server validation requires `FIREBASE_APP_ID`, rejects missing/invalid/expired/mismatched/already-consumed tokens, and fails closed for incomplete verifier configuration. Server-to-server cron, notification worker, and verification-service calls remain separately authenticated and do not require browser App Check tokens.

All 26 browser-callable Server Actions now receive an App Check token: direct actions receive a token argument, while form actions receive a hidden `firebaseAppCheckToken` field. The server validates the token before Firebase Admin-backed work. Existing Next.js Server Action origin behavior, Firebase session checks, membership, role, ownership, assignment, schema validation, and revalidation behavior remain mandatory.

Firebase Admin operations are not protected by browser SDK App Check initialization. App Check does not replace Firebase Auth verification, session cookies, membership approval, role checks, ownership checks, or rate limiting.

Before deployment:

- Decide whether App Check is required for web Firebase SDK paths and custom Next.js endpoints.
- Register the approved reCAPTCHA v3 provider and Web App in the target Firebase project.
- Configure `NEXT_PUBLIC_FIREBASE_APPCHECK_SITE_KEY`, `FIREBASE_APP_ID`, and server enforcement only for the approved staged/production environment.
- Replace the exact App ID literal in `firestore.rules` and `storage.rules` with the approved staged/production Web App ID before deploying Rules.
- Implement server-side App Check token verification for applicable custom routes in addition to existing Firebase identity, membership, ownership, and authorization checks.
- Decide staged and rollback behavior.
- Exclude or explicitly provision automation environments.
- Test browser token acquisition, custom-route validation, missing/invalid/expired token failures, emulator skip behavior, and existing auth/privacy checks before hosted enforcement.
- Test proof/gallery fetches with valid and missing App Check tokens; direct navigation must not be used as a protected download path.
- Test every Server Action with valid, missing, and invalid tokens plus existing unauthenticated/unapproved/insufficient-role authorization cases.
- Test consumed tokens are rejected and a second request obtains a fresh token.
- Confirm production missing/malformed enforcement configuration fails closed and explicit `false` is used only for an intentional local/test disable.
- Keep emulator development in emulator mode; browser App Check initialization is intentionally skipped there.
- Do not enable hosted enforcement without staged provider registration and browser evidence.

### Endpoint coverage matrix

| Endpoint / action class | App Check behavior | Intentional exemption or limitation |
|---|---|---|
| `/api/auth/session` POST/GET/DELETE, `/api/auth/profile` POST, `/api/auth/registration-validation` POST | Browser sends `X-Firebase-AppCheck`; server validates when enforcement is enabled. | None. |
| `/api/notifications/stream` GET | Header-capable fetch sends a token; server validates before session/profile access. | None. |
| `/api/donors/[uid]/gallery/[photoId]` GET, `/api/donations/[id]/proof` GET, `/api/admin/donations/[id]/proof` GET | Header-capable browser fetch/image/download sends a token; server validates before private content. | Direct navigation is not a protected path. |
| 26 Server Actions across `auth-actions`, `community-actions`, `admin-actions`, `notification-actions`, and `moderation-actions` | Browser passes token argument or hidden field; server validates before Admin-backed work. | Token is app attestation, not user identity or request freshness. |
| `/api/cron/notifications` GET/POST | No browser App Check token. | **Intentionally exempt:** `CRON_SECRET` plus distinct worker bearer token. |
| Notification worker `/process`, `/expire`, `/healthz`, `/livez`, `/readyz` | No browser App Check token. | **Intentionally exempt:** worker bearer token; health/readiness are public liveness/configuration endpoints. |
| Verification service `/send-verification-email` and `/health` | No browser App Check token. | **Intentionally exempt:** Firebase ID token/origin/account/rate checks. `/health` is public liveness. |
| `/auth/callback` page route | No App Check. | Redirect-only route with internal next-path validation and no Firebase Admin data access. |

Firestore and Storage rules require `request.app_check` and the exact configured Web App ID. Emulator rule tests intentionally bypass only the emulator-unsupported `request.app_check` check while retaining authorization/privacy checks. Custom-route and Server Action verification consumes tokens; direct SDK Firestore/Storage requests remain subject to normal App Check token lifetime. Existing session/authorization/CSRF checks remain mandatory.

Existing implemented controls:

- Verification service UID/IP limits.
- Verification service Helmet and JSON limits.
- Worker bearer authorization.
- Cron timing-safe bearer-secret authorization.
- Worker outbox retry/quarantine behavior.
- Same-origin checks for sensitive Next.js session/profile requests.

Add hosting controls:

- CDN/WAF rate limits for login, registration, session exchange, uploads, private routes, and cron.
- Firebase Authentication abuse protection.
- Monitoring for 401/403/429/502/503 spikes.
- Storage and Firestore denied-operation alerts.
- Worker and cron timeout alerts.

## 10. Monitoring and alerting

Monitor:

- Application availability and error rate.
- Login/session failures.
- 401/403/429/502/503 rates.
- Firestore and Storage denied operations.
- Notification outbox pending/retrying/failed/sending/quarantined.
- Worker stale processing/sending jobs.
- Request expiration failures.
- SSE connection, disconnect, and authorization closure counts.
- `/healthz`, `/livez`, `/readyz`.
- Cron execution and worker response.
- Brevo success, 429, rejected, and uncertain outcomes.
- Proof/gallery upload and size/MIME failures.
- Admin role/status changes.
- Audit write failures.
- Project/bucket mismatch.

Alert payloads must redact member, patient, requester, donor, and notification private content.

## 11. Deployment dependency order

1. Obtain project and environment owner approval.
2. Create dedicated Firebase project and Storage bucket.
3. Configure Authentication, authorized domains, templates, and abuse protection.
4. Create least-privilege identities.
5. Configure secret stores.
6. Deploy Firestore Rules and indexes.
7. Wait for index build.
8. Deploy Storage Rules.
9. Run synthetic Rules, Storage, and privacy tests.
10. Deploy verification service.
11. Verify `/health`.
12. Deploy notification worker.
13. Verify `/healthz`, `/livez`, and `/readyz`.
14. Deploy Next.js application.
15. Configure and verify `/api/cron/notifications`.
16. Configure `/expire` only through a separate approved scheduler.
17. Run synthetic browser/API smoke tests.
18. Configure monitoring and alerting.
19. Exercise backup/restore and rollback.
20. Obtain owner/security sign-off.
21. Enable live Brevo and live schedules only through separate authorization.

## 12. Rollback

1. Pause worker and `/expire` schedulers.
2. Pause Next.js cron schedule.
3. Restrict application traffic.
4. Identify a previously validated Firebase-only revision.
5. Verify Rules, indexes, and data schema compatibility.
6. Restore application hosting revision.
7. Keep Firestore and Storage unchanged unless an authorized restore is required.
8. Quarantine uncertain notification jobs.
9. Re-run synthetic tests.
10. Verify private data boundaries.
11. Obtain owner approval before restoring traffic.

Do not use feature flags as a Supabase fallback. No Supabase rollback path exists.

## 13. Outstanding blockers

- Production Firebase project and billing boundary.
- Admin identities and credential method.
- Auth providers/domains/templates.
- Production bucket and retention policy.
- Rules/index deployment approval.
- Initial Super Admin provisioning.
- Verification and worker hosting.
- `/expire` dedicated scheduler.
- Cron scheduler credentials and Vercel timeout confirmation.
- SSE host streaming support.
- Brevo sender/domain/key and live-email approval.
- Backup/export destination and restore rehearsal.
- Monitoring, alerting, and on-call ownership.
- App Check and CDN/WAF decisions.
- Source-control baseline/provenance.
