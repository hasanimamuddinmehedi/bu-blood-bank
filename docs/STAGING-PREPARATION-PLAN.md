# BU Blood Bank - Staging Environment Preparation Plan

Status: **PLANNING ONLY - NO HOSTED STAGING ENVIRONMENT**

This document distinguishes:

- **Completed local work**: implementation and tests already completed in the repository.
- **Proposed staging work**: configuration or hosted validation that can occur only after approval.
- **Owner approval required**: decisions or operations that cannot be selected safely without explicit authorization.

No staging project, deployment, credential, data copy, live email, or production notification is authorized by this plan.

## 1. Completed local work

The following have been completed locally:

- Firebase-only application implementation.
- Firestore and Storage Security Rules.
- 44 composite Firestore indexes.
- Firebase Emulator Auth/Firestore/Storage tests.
- Verification-service tests.
- Notification-worker tests.
- Firebase Playwright browser tests.
- ESLint, TypeScript, and production build validation.
- Notification and membership authorization remediation.
- Storage avatar-delete approval policy.
- Notification Firestore Rules and SSE revalidation implementation.

The local Firebase Emulator is not a staging or production target. No demo project ID or emulator endpoint belongs in hosted configuration.

## 2. Staging architecture

Use a dedicated Firebase project and dedicated service identities for:

1. Next.js application.
2. Notification worker.
3. Verification service.
4. Firebase Authentication.
5. Firestore.
6. Firebase Storage.
7. Scheduler/cron.
8. Brevo, only if live email testing is approved.

The staging environment must not use production data, production Firebase resources, or production identities.

### Hosting topology

| Component | Staging requirement |
|---|---|
| Next.js | Node-compatible App Router host, HTTPS, secure cookies, secret manager, and exact staging origin. |
| Firebase | Dedicated staging project, database, Storage bucket, Auth configuration, least-privilege Admin identities. |
| Notification worker | Separate persistent Node >=20 service with `/healthz`, `/livez`, `/readyz`, `/process`, and `/expire`. |
| Verification service | Separate persistent Node >=20 Express service with `/health` and `/send-verification-email`. |
| Scheduler | Separate authenticated schedule for `/process`; separate authenticated schedule for `/expire` if expiry is staged. |
| Brevo | Delivery disabled by default. Test delivery requires a staging-marked project ID and explicit recipient allowlist; live delivery requires separate approval and explicit confirmation. |

## 3. Staging Firebase project requirements

The project owner must separately approve:

- Project name and project ID.
- Google Cloud organization/billing boundary.
- Region and database location.
- Storage bucket name.
- Authorized domains and exact staging origin.
- Password reset and email verification action URLs.
- Email templates.
- Service identities and IAM roles.
- App Check decision.
- Backup destination and retention.
- Monitoring and alert destinations.

The staging project must not use emulator endpoints or demo project IDs.

### Firebase Authentication

- Enable the approved Email/Password provider.
- Configure only approved providers.
- Add only the exact staging frontend origin and any separately approved custom domain.
- Configure ordinary Firebase email verification.
- Do not represent Firebase email verification as university-issued verification.
- Configure password reset and verification action URLs.
- Configure password policy and account-enumeration protections.
- Configure session and refresh-token revocation procedures.
- Create staged synthetic accounts for member, moderator, admin, and Super Admin roles.
- Create pending, approved, rejected, and suspended fixtures.

No production account or password hash migration is authorized.

### Firestore

- Create the database in the approved region.
- Deploy the exact reviewed [firestore.rules](C:/Users/HP/bu-blood-bank/firestore.rules) only after explicit approval.
- Deploy [firestore.indexes.json](C:/Users/HP/bu-blood-bank/firestore.indexes.json) only after exact project verification.
- Wait for all 44 composite indexes to build before routing traffic.
- Validate private details, outbox, notifications, preferences, audit logs, moderator assignments, and recipient isolation.

No hosted deploy is part of this document.

### Storage

- Create the staging bucket.
- Match browser and server bucket variables.
- Deploy the exact reviewed [storage.rules](C:/Users/HP/bu-blood-bank/storage.rules) only after approval.
- Validate proof, avatar, and gallery paths.
- Use synthetic image fixtures no larger than configured limits.
- Configure lifecycle/retention only after privacy and cost owner approval.
- Do not use production proof or gallery objects.

### Initial elevated account

Provision staging elevated accounts only through an audited server-side or Firebase Console procedure.

Do not use `scripts/provision-emulator-super-admin.mjs` for hosted staging.

## 4. Exact environment-variable checklist

No values are included below.

### Next.js public/browser variables

- `NEXT_PUBLIC_SITE_URL`
- `NEXT_PUBLIC_FIREBASE_API_KEY`
- `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN`
- `NEXT_PUBLIC_FIREBASE_PROJECT_ID`
- `NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET`
- `NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID`
- `NEXT_PUBLIC_FIREBASE_APP_ID`
- `NEXT_PUBLIC_FIREBASE_USE_EMULATORS=false`
- `NEXT_PUBLIC_FIREBASE_APPCHECK_SITE_KEY`

These are browser-safe configuration values.

### Next.js server variables

- `FIREBASE_PROJECT_ID`
- `FIREBASE_STORAGE_BUCKET`
- `FIREBASE_APP_ID`
- `FIREBASE_APPCHECK_ENFORCEMENT_ENABLED=false`
- `FIREBASE_CLIENT_EMAIL`
- `FIREBASE_PRIVATE_KEY`
- `CRON_SECRET`
- `NOTIFICATION_WORKER_URL`
- `NOTIFICATION_WORKER_TOKEN`

Optional/currently unused template variables:

- `NEXT_PUBLIC_VERIFICATION_API_URL`

No verified application source usage currently exists. Label it unused or integrate it intentionally before relying on it.

Legacy helper-only variables:

- `FIRESTORE_PROFILES_ENABLED`
- `FIRESTORE_DONATIONS_ENABLED`
- `FIRESTORE_REQUESTS_ENABLED`
- `FIRESTORE_NOTIFICATIONS_ENABLED`

The repository helper modules read these variables, but no application call site invokes them. They are not migration-fallback switches and must not be used to choose Supabase or alternate Firebase behavior.

The existing staging template used `false`; for staging preparation, treat these as legacy metadata unless a separately reviewed implementation change explicitly activates them.

Next.js must not receive:

- Brevo variables.
- Verification-service secret values.
- Notification worker secrets.
- Emulator host variables.
- The worker token and cron secret as browser variables.

### Notification worker variables

- `PORT`
- `FIREBASE_PROJECT_ID`
- `FIREBASE_CLIENT_EMAIL`
- `FIREBASE_PRIVATE_KEY`
- `NOTIFICATION_WORKER_TOKEN`
- `APP_ORIGIN`
- `EMAIL_DELIVERY_MODE` (`disabled`, `test`, or `live`)
- `EMAIL_RECIPIENT_ALLOWLIST` (required for `test`)
- `EMAIL_TEST_PROJECT_ID` (required for `test`, must equal the staging-marked `FIREBASE_PROJECT_ID`)
- `EMAIL_LIVE_SENDS_ENABLED` (must be literal `true` for `live`; separate approval required)
- `BREVO_API_KEY`
- `BREVO_SENDER_EMAIL`
- `BREVO_SENDER_NAME`

`NOTIFICATION_WORKER_TOKEN` must be at least 32 characters and must differ from `CRON_SECRET`.
The local example uses `disabled` mode and blank provider/allowlist settings. Invalid or conflicting email settings fail closed. Test mode sends only to exact allowlisted addresses; live mode is not a staging default.

Local-only variables must be absent:

- `FIRESTORE_EMULATOR_HOST`
- `FIREBASE_AUTH_EMULATOR_HOST`

### Verification service variables

Required:

- `APP_ORIGIN`
- `FIREBASE_PROJECT_ID`
- `EMAIL_DELIVERY_MODE` (`disabled`, `test`, or `live`)
- `EMAIL_RECIPIENT_ALLOWLIST` (required for `test`)
- `EMAIL_TEST_PROJECT_ID` (required for `test`, must match the staging-marked `FIREBASE_PROJECT_ID`)
- `EMAIL_LIVE_SENDS_ENABLED` (literal `true` required for `live`; separate approval required)
- `BREVO_API_KEY`
- `BREVO_SENDER_EMAIL`

Optional:

- `PORT`; code defaults to 10000.
- `BREVO_SENDER_NAME`; code defaults to `BU Blood Bank`.

Firebase credential choice:

- Explicit pair: `FIREBASE_CLIENT_EMAIL` and `FIREBASE_PRIVATE_KEY`.
- Approved Application Default Credentials: omit both explicit variables.
- Configure both explicit variables together or neither.

No emulator variables belong to the verification service.

### Secret separation

Browser-safe/public:

- Firebase Web App configuration.
- Exact application origin.

Server-only secrets:

- Firebase Admin credentials.
- Cron secret.
- Worker bearer token.
- Brevo API keys.
- Any service signing or backup credentials.

Never place secrets in source, URLs, browser bundles, logs, screenshots, or alert payloads.

## 5. Verification service staging requirements

The verification service must expose:

- `GET /health`
- `POST /send-verification-email`

Staging requirements:

- Exact HTTPS frontend origin in `APP_ORIGIN`.
- Bearer Firebase ID token on the send endpoint.
- Origin allowlist and CORS checks.
- Helmet and 16 KB JSON limit.
- 3 sends per UID per 15 minutes.
- 30 sends per IP per 15 minutes.
- Disabled-account rejection.
- Already-verified account no-send behavior.
- Separate Firebase identity and Brevo key.
- `EMAIL_DELIVERY_MODE=disabled` by default, with no Brevo credentials.
- Test mode only after an approved exact inbox allowlist and matching staging project ID are configured.
- Live mode only after separate authorization and explicit confirmation.

The worker and verification service should use separate service identities where practical.

## 6. Notification worker staging requirements

Worker endpoints:

- `GET /healthz`
- `GET /livez`
- `GET /readyz`
- `POST /process`
- `POST /expire`

Start with:

- Worker token configured.
- Firebase Admin credentials for staging.
- Firestore connectivity.
- `EMAIL_DELIVERY_MODE=disabled` with no Brevo credentials, or explicitly approved test mode with an exact staging recipient allowlist.
- `/expire` dry-run.
- `/process` scheduler paused.

Worker readiness means:

- Firebase Admin configuration is present.
- Worker token is sufficiently long.
- Firestore read succeeds.
- Email mode is valid. In `test` or `live` mode, provider settings and an HTTPS application origin are syntactically valid. `disabled` mode is an intentional no-send state.

`/readyz` does not prove a live Brevo send. `/process` returns a failure before initializing Firebase or consuming jobs when email delivery is disabled or misconfigured; `/expire` remains separately authenticated and available.

### `/process` schedule

The existing Vercel cron invokes `/api/cron/notifications` every minute.

The route:

- Requires `CRON_SECRET`.
- Requires `NOTIFICATION_WORKER_TOKEN`.
- Requires `NOTIFICATION_WORKER_URL`.
- Sends `POST /process`.
- Has a Next.js 60-second route limit.
- Uses a 55-second worker fetch timeout.

Confirm provider cron authentication and execution behavior before activation.

### `/expire` schedule

Vercel cron does not invoke `/expire`.

Configure a separate scheduler only after explicit approval:

1. Authenticate with the worker bearer token.
2. Start with `POST /expire?dryRun=true&limit=<approved-limit>`.
3. Review changes and notification staging impact.
4. Require separate approval before `dryRun=false`.
5. Preserve outbox `processing`, `sending`, and `quarantined` states.
6. Never blindly resend uncertain provider outcomes.

Never reuse `CRON_SECRET` as the worker bearer token.

## 7. Notification SSE staging constraints

The notification stream:

- Uses a persistent `ReadableStream`.
- Opens notification, unread, preference, and profile listeners.
- Sends heartbeat and refresh events.
- Revalidates membership at stream start, on profile snapshot changes, and every 15 seconds.

Before staging:

- Verify that the selected host supports persistent SSE.
- Verify proxy/CDN buffering and connection timeout behavior.
- Verify disconnect signals reach `request.signal`.
- Verify that listener cleanup stops timers and all listeners.
- Monitor reconnect loops and stream authorization closure.

If Vercel/serverless plan limits terminate persistent connections reliably, use a persistent Node host or an explicitly approved streaming-compatible platform. Do not assume that Vercel supports this route indefinitely.

## 8. App Check, abuse protection, and monitoring

### App Check

The browser client now initializes reCAPTCHA v3 App Check exactly once when `NEXT_PUBLIC_FIREBASE_APPCHECK_SITE_KEY` is configured and emulator mode is off. It supplies a fresh `X-Firebase-AppCheck` token to custom auth/profile/registration requests, notification-stream fetches, and private proof/gallery fetches. Direct Firebase SDK Firestore/Storage requests receive App Check tokens through the SDK.

The Next.js server validates App Check tokens through Firebase Admin with replay protection (`consume=true`) when `FIREBASE_APPCHECK_ENFORCEMENT_ENABLED=true`. In production, missing or malformed enforcement configuration fails closed; an explicit `false` disables enforcement. It requires `FIREBASE_APP_ID`, rejects missing/invalid/expired/mismatched/already-consumed tokens, and fails closed for incomplete verifier configuration. App Check validation is not applied to cron, notification worker, or verification-service calls, which remain separately authenticated.

All 26 browser-callable Server Actions now receive an App Check token: direct actions receive a token argument, while form actions receive a hidden `firebaseAppCheckToken` field. The server validates the token before Firebase Admin-backed work. This is token-based Server Action protection, not a request-header check. Existing Next.js Server Action origin behavior, Firebase session checks, membership, role, ownership, assignment, schema validation, and revalidation behavior remain mandatory.

Firebase Admin operations are not protected by browser SDK App Check initialization. Firestore and Storage rules require `request.app_check` and the exact configured Web App ID. The exact App ID literal must be replaced with the staged Web App ID before staging Rules deployment. Emulator rule tests intentionally bypass only the emulator-unsupported `request.app_check` check while retaining authorization/privacy checks. Custom-route and Server Action token consumption prevents replay after successful server verification. Direct Firebase SDK Firestore/Storage requests remain subject to normal App Check token lifetime and cannot use server-side consumption. App Check does not replace Firebase Auth verification, session-cookie checks, membership approval, role checks, ownership checks, or rate limiting.

Before staging:

- Decide whether App Check is required.
- Select and register the approved reCAPTCHA v3 provider and Web App in the staging Firebase project.
- Configure `NEXT_PUBLIC_FIREBASE_APPCHECK_SITE_KEY`, `FIREBASE_APP_ID`, and server enforcement only for the staged build/environment.
- Replace the exact App ID literal in `firestore.rules` and `storage.rules` with the staged Web App ID before deploying Rules.
- Decide staged enforcement mode.
- Identify each Firebase client SDK and custom API route in scope; implement server-side App Check token verification where required, in addition to existing Firebase identity, membership, ownership, and authorization checks.
- Decide how synthetic automation is excluded or provisioned.
- Document rollback behavior.
- Test browser token acquisition, custom-route validation, missing/invalid/expired token failures, emulator skip behavior, and existing authentication/authorization/privacy checks before enabling hosted enforcement.
- Test proof/gallery fetches with valid and missing App Check tokens; direct navigation must not be used as a protected download path.
- Test every Server Action with a valid token, missing token, invalid token, and existing unauthenticated/unapproved/insufficient-role authorization cases.
- Test a consumed token is rejected and that a new browser token is obtained for a second request.
- Confirm production missing/malformed enforcement configuration fails closed and explicit `false` is used only for an intentional local/test disable.
- Keep `NEXT_PUBLIC_FIREBASE_USE_EMULATORS=true` local development in emulator mode; browser App Check initialization is intentionally skipped there.
- Do not enable hosted enforcement without approved provider registration and staged browser evidence.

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

Firebase Admin operations are not protected by browser SDK App Check initialization. Firestore and Storage rules require `request.app_check` and the exact configured Web App ID. Custom-route and Server Action verification consumes tokens; direct SDK Firestore/Storage requests remain subject to normal App Check token lifetime. Existing session/authorization/CSRF checks remain mandatory.

### Rate limiting and abuse

- Verification service: UID and IP limits.
- Hosting CDN/WAF: login, registration, session exchange, upload, private route, and cron limits.
- Firebase Auth abuse/rate controls.
- Worker bearer authentication.
- Cron timing-safe bearer authentication.
- 55-second worker upstream timeout.
- Conservative `/process` and `/expire` limits.

### Monitoring

Monitor:

- App availability and error rate.
- Auth/session failures.
- 401/403/429/502/503 counts.
- Firestore and Storage denied operations.
- Private proof/gallery failures.
- SSE connection, disconnect, and authorization closure counts.
- Worker outbox pending/retrying/failed/sending/quarantined counts.
- Stale processing/sending jobs.
- Request-expiry failures and duplicate transitions.
- `/healthz`, `/livez`, `/readyz`.
- Cron execution and worker response.
- Brevo success, 429, rejected, and uncertain outcomes.
- Upload MIME/size rejection counts.
- Admin role/status changes and audit failures.
- Project/bucket mismatches.

### Alerting

Alert on:

- 401/403 spikes.
- Worker repeated failure or unknown provider outcomes.
- Outbox growth or stale jobs.
- Private-data access anomalies.
- SSE abnormal closure/reconnect loops.
- Storage proof or gallery upload anomalies.
- Expiry duplicate or missing transitions.
- Rules/index deployment drift.
- Secret or sender misconfiguration.

Alert payloads must redact member, patient, requester, donor, notification, and credential values.

## 9. Backup destination and isolated restore test

### Firestore backup

Require separate approval for:

- Staging project/database ID.
- Export destination bucket.
- Export prefix and retention.
- Encryption/key ownership.
- Backup schedule.
- RPO and RTO.
- Restore operator and security approver.

Preparation command template, not executable authorization:

```powershell
gcloud firestore export gs://$env:BACKUP_BUCKET/$env:EXPORT_PREFIX `
  --project=$env:PROJECT_ID `
  --database='(default)'
```

### Storage backup

Prepare backup for:

- `donation-proofs/{uid}/`
- `profile-avatars/{uid}/`
- `donation-gallery/{uid}/`

Preparation command template:

```powershell
gsutil -m rsync -r gs://$env:SOURCE_BUCKET gs://$env:BACKUP_BUCKET/$env:STORAGE_PREFIX
```

### Restore target

- Isolated staging Firebase project and Storage bucket.
- No production project.
- No production data.
- No cross-project Admin identity.

### Restore validation

Verify:

- UID/profile relationships.
- `emailIndex`.
- Role/membership relationships.
- Audit records.
- Donation history and proof/Storage relationships.
- Blood request private details, matches, responses, and assignments.
- Notification and preference documents.
- Notification outbox state.
- Donation gallery consent and donor visibility.
- Private proof access by owner/admin only.
- Moderator/private-request access only for assigned approved moderators.
- No duplicate notification or request transition.

No restore may transfer password hashes or copy legacy Supabase data.

## 10. Staging test cases

### Authentication and authorization

- Valid Firebase email registration.
- App Check token acquisition and custom-route validation.
- Missing, invalid, expired, and mismatched App Check tokens.
- Emulator development without browser App Check initialization.
- Email verification is Firebase verification only.
- Pending/rejected/suspended status denial.
- Approved member login.
- Admin and Super Admin login to `/account`.
- Direct `/admin` denial and approval.
- Role downgrade while session remains active.
- Membership suspension while session remains active.
- Missing profile.
- Invalid/revoked session.
- Logout cookie clearing and token revocation.

### Notifications

- Approved self-access.
- Pending/rejected/suspended denial.
- Cross-user notification denial.
- Preference approval and ownership.
- SSE stream closure after profile suspension.
- Role change handling.
- Stream cleanup on disconnect and authorization denial.

### Blood requests and privacy

- Owner access.
- Outsider denial.
- Private patient/requester fields.
- Approved admin access.
- Assigned approved moderator access.
- Unassigned moderator denial.
- Public request card privacy.

### Donations and donors

- Proof owner/admin access.
- Proof outsider denial.
- Gallery consent.
- Hidden profile denial.
- Avatar create/update/delete policy.
- Cross-user avatar deletion denial.
- Pending/rejected/suspended media denial.

### Worker and email

- `/healthz`, `/livez`, `/readyz`.
- `/process` token denial and success.
- `/expire` token denial and dry-run behavior.
- Outbox dedupe.
- Preference/identity recheck.
- Retry/quarantine behavior.
- Mock Brevo success/failure/429/timeout.
- No live email.

### Hosting and recovery

- Vercel cron authentication.
- SSE persistent connection behavior.
- 60-second cron limit.
- 55-second worker timeout.
- Backup and restore to isolated target.
- Rollback smoke test.

## 11. Staging acceptance criteria

Staging is acceptable only when:

- All local tests remain passing.
- Synthetic staging identities and data are isolated.
- No production or Supabase data is involved.
- Rules and indexes match the exact reviewed revision.
- Private records, proof, gallery, notification, and donor contacts remain isolated.
- Pending/rejected/suspended identities are denied.
- Existing sessions lose protected access after profile revocation.
- App Check provider registration, Web App ID, browser token acquisition, and custom-route validation are verified in staging.
- Missing/invalid/expired App Check tokens fail closed when server enforcement is enabled. Production missing/malformed enforcement configuration also fails closed; explicit `false` remains an intentional local/test disable. Existing authentication and authorization checks remain enforced.
- Cron, notification worker, and verification-service calls continue to use their separate server-to-server authentication and do not require browser App Check tokens.
- SSE closes on membership denial.
- Worker outbox behavior is duplicate-safe and retry-safe.
- `/expire` is dry-run unless separately approved.
- Live email is disabled or separately approved.
- Backup and restore rehearse successfully.
- Rollback smoke tests pass.
- Owner/security sign-off is recorded.

## 12. Deployment sequence

1. Owner approves staging project and scope.
2. Create Firebase project and bucket.
3. Configure Auth providers/domains/templates.
4. Create separate Admin identities.
5. Configure secret stores.
6. Deploy reviewed Rules and indexes.
7. Wait for index build.
8. Deploy verification service.
9. Verify `/health`.
10. Deploy notification worker.
11. Verify `/healthz`, `/livez`, `/readyz`.
12. Deploy Next.js application.
13. Verify session and same-origin behavior.
14. Configure `/api/cron/notifications`.
15. Keep `/process` and live `/expire` schedules paused; keep email disabled unless a separate controlled test window is approved.
16. Run synthetic staging tests.
17. Exercise backup/restore.
18. Configure monitoring/alerts/App Check.
19. Obtain staging owner/security sign-off.

## 13. Rollback sequence

1. Pause Next.js cron.
2. Pause separate `/expire` and worker schedules.
3. Restrict staging traffic.
4. Identify the last known-good app revision.
5. Verify Rules/index compatibility.
6. Restore the app revision.
7. Keep Firebase data unchanged unless an authorized restore is required.
8. Quarantine uncertain notification jobs.
9. Re-run synthetic authorization/privacy/worker smoke tests.
10. Obtain sign-off before restoring traffic or schedules.

No Supabase rollback path exists.

## 14. Decisions requiring approval

- Staging Firebase project, region, database, and bucket.
- Firebase Auth providers, domains, templates, and account policy.
- Initial staging Super Admin identities.
- Separate service identities and credential method.
- App Check provider and enforcement scope.
- Whether persistent SSE is supported or should move to another host.
- `/expire` schedule, frequency, and live/dry-run mode.
- `/process` cron frequency.
- Brevo live staging enablement, sender, recipients, and test window.
- Backup/export destination and retention.
- Storage lifecycle and retention.
- Restore target and restore scope.
- Monitoring destinations and alert thresholds.
- CDN/WAF and Firebase abuse controls.
- Rollback and traffic restoration authority.
- Any production-like test window or live notification.

## 15. Explicit out of scope

This plan does not authorize:

- Hosted account access.
- Hosted project creation.
- Rule/index deployment.
- Application deployment.
- Production data use.
- Real email or notification delivery.
- Supabase export or migration.
- Secret viewing or rotation.
- Git commit/push/reset/cleanup.
