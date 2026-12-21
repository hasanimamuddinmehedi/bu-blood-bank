# BU Blood Bank — Staging Infrastructure Readiness Audit

Audit date: 2026-12-17

**Final verdict: STAGING NOT READY**

## 1. Scope and safety

This is a local-only review of the production infrastructure guide, staging preparation plan, latest Brevo implementation report, local configuration, and relevant application/service code. No hosted Firebase, Vercel, Render, or Brevo account was accessed. No deployment, live email, production-data operation, or credential inspection occurred. `.env.local` was not inspected or modified; no secret values are included here.

The staging plan is a useful proposal, but it does not demonstrate that a staging project, host, service identity, secret store, controlled email channel, backup, monitoring, or rollback target exists. Documentation completion is not infrastructure readiness.

### Materials reviewed

- [Production infrastructure setup guide](./PRODUCTION-INFRASTRUCTURE-SETUP-GUIDE.md)
- [Staging preparation plan](./STAGING-PREPARATION-PLAN.md)
- [Brevo implementation report](./BREVO-EMAIL-IMPLEMENTATION-REPORT.md)
- [Firebase CLI project selection](../.firebaserc), [Firebase configuration](../firebase.json), [Vercel configuration](../vercel.json), and environment-variable **names only** from the root and service examples
- Firebase Admin/client initialization, session handling, cron proxy, notification stream, notification worker, verification service, service package manifests, and the existing rules/index configuration

## 2. Readiness summary

| Category | Classification | Finding |
|---|---|---|
| Local application and email implementation | **Locally verified** | Firebase Emulator Suite passed 102/102 after endpoint coverage, replay, and App Check tests, notification worker 32/32, verification service 16/16, ESLint, TypeScript, production build, and direct whitespace/newline checks. These are local results, not staging evidence. |
| Rules/indexes and application authorization | **Locally verified / hosted unverified** | Local tests cover Firestore and Storage rules and application authorization. The repository has 44 composite Firestore indexes. No staging deployment or hosted index readiness was verified. |
| Firebase project, Authentication, Storage bucket, hosting | **Externally unverified** | No dedicated staging project, bucket, Auth configuration, hosting project, or staging secrets are evidenced. |
| Staging plan, deployment order, test cases | **Documentation-only** | These are proposed actions and acceptance criteria. No staging sign-off or execution evidence exists. |
| Email recipient containment | **Local safeguard implemented / external setup unverified** | Both email services now require an explicit `disabled`, `test`, or `live` mode. Test mode requires an exact allowlist and matching staging-marked Firebase project ID; invalid or conflicting settings fail closed. No approved allowlist, provider configuration, or hosted deployment has been verified. |
| App Check | **Local implementation / hosted setup unverified** | The browser initializes reCAPTCHA v3 App Check when a public site key is configured and emulator mode is off. Custom routes and private proof/gallery downloads verify one-time Admin SDK tokens. All 26 browser-callable Server Actions receive a fresh token argument or hidden token field and validate it before Firebase Admin operations. Firestore and Storage rules require the exact configured Web App ID. Cron, worker, and verification-service calls remain separately authenticated. Hosted provider registration, App ID configuration, enforcement, and browser tests remain unverified. |
| Backup and recovery | **Documentation-only / unverified** | The production guide has command templates; the staging plan has requirements. No destination, policy, permissions, backup, or isolated restore has been configured or tested. |
| Monitoring and abuse controls | **Documentation-only / incomplete** | No staging alert destinations, dashboards, WAF rules, or on-call ownership are evidenced. The main Next.js app has no global login/registration/session rate limiter in the reviewed source. |

### Locally implemented service controls

- The worker requires a bearer token of at least 32 characters and compares it in constant time. The Next.js cron proxy separately requires a 32-character `CRON_SECRET` and a distinct 32-character worker token; equal tokens fail closed.
- The verification service requires a revocation-checked Firebase ID token, verifies the current Auth user, enforces exact allowed origins, blocks disabled accounts, avoids resend to verified accounts, and applies 3-per-UID and 30-per-IP limits per 15 minutes. Its limiter store is in-process; `trust proxy=1` must be checked against the selected host's actual proxy chain.
- Firebase Admin credential presence/pairing is checked locally where services initialize, but no hosted credential validity or IAM grant was accessed. The verification service supports a paired explicit key/email or Application Default Credentials; the worker uses a paired key/email outside emulator mode. IAM scope and least privilege remain owner/admin verification tasks. No IAM roles are prescribed here.
- Delivery logging uses aggregate worker results and a generic verification failure event. No email credential, recipient, Firebase action link, or message body is logged by the updated send-failure path.

## 3. Prioritized blockers

### P0 — Do not deploy or enable schedules/email before resolution

1. **No independently identified staging Firebase target.** The local `.firebaserc` default is `demo-bu-blood-bank`, not a staging project or staging alias. `firebase.json` defines local emulator ports and shared Rules/index file paths; it does not establish a staging target. Create/approve a dedicated project and require an explicit staging project ID for every hosted Firebase command. Never rely on the repository default for a hosted deploy.
2. **No evidence of hosting/environment isolation.** There is no verified staging Vercel/Render service, domain, environment scope, or secret store. The root `.env.example` explicitly describes local emulator development; it is not a staging template. `NEXT_PUBLIC_*` Firebase values are build-time browser configuration and must be built with the staging project/origin, not copied from a production build or local example.
3. **Hosted email containment is not configured.** Local code now supports `EMAIL_DELIVERY_MODE=disabled|test|live`. `disabled` rejects provider/allowlist/live-confirmation conflicts and refuses `/process` before Firebase access while leaving `/expire` available. `test` requires a syntactically valid, non-empty exact recipient allowlist, `EMAIL_TEST_PROJECT_ID` equal to `FIREBASE_PROJECT_ID`, a staging/test-marked project ID, provider configuration, and a valid `APP_ORIGIN`; recipient matching is case-insensitive. `live` requires an explicit `EMAIL_LIVE_SENDS_ENABLED=true`, a project ID not marked staging/test, no allowlist, and provider configuration. Verification service requests are also restricted to the authenticated account and test allowlist. These are local code safeguards, not evidence that a hosting environment is configured correctly; do not set live mode or enable schedules without separate approval.
4. **No approved test-recipient boundary or provider account.** Firebase Auth authorized domains constrain action-link domains; they do not restrict which email addresses can register. The code allowlist must be populated with owner-approved controlled test inboxes in a staging-only secret store. A staging sender/account, allowlist ownership, access restriction, and test window remain unapproved and externally unverified. Keep mode disabled and schedules paused until those controls are approved.
5. **App Check hosted setup is unverified.** The local browser client now initializes reCAPTCHA v3 App Check exactly once when `NEXT_PUBLIC_FIREBASE_APPCHECK_SITE_KEY` is configured and emulator mode is off. Browser custom routes receive `X-Firebase-AppCheck`; private proof/gallery downloads use header-capable fetches; all 26 browser-callable Server Actions receive a fresh token argument or hidden token field. The Next.js server validates tokens through Firebase Admin with replay protection (`consume=true`) when `FIREBASE_APPCHECK_ENFORCEMENT_ENABLED=true`. In production, missing or malformed enforcement configuration fails closed; an explicit `false` disables enforcement. `FIREBASE_APP_ID` is required for validation. Missing/invalid/expired/mismatched/already-consumed tokens are rejected and incomplete verifier configuration returns 503. Firestore and Storage rules require `request.app_check` and the exact configured Web App ID. Cron, worker, and verification-service calls remain separately authenticated and do not require browser App Check tokens. App Check does not protect Firebase Admin operations by itself or replace session, membership, role, ownership, or rate-limit checks. Register the reCAPTCHA provider and Web App in the approved Firebase Console, configure staged site key/App ID/enforcement variables, update the exact App ID in Rules for staging, and run browser tests before hosted enforcement.
6. **No staging Firebase Admin credential/IAM validation.** Next.js and the worker require explicit Admin credential pairs in hosted mode; the verification service supports either the pair or Application Default Credentials. Admin SDK operations bypass Firestore/Storage Security Rules. A “least-privilege” label is not evidence that the actual IAM grants are sufficiently restricted. Separate staging identities and verify their actual permissions before use.

### P1 — Required before staging acceptance

7. **Correct the staging worker environment checklist.** `APP_ORIGIN` is present in `services/notification-worker/.env.example` and used by the renderer, but is omitted from the plan's worker variable list. It is optional in worker code, yet without it emails have no application action link. Include the exact HTTPS staging origin before any approved email test.
8. **Decide whether the verification service belongs in this staging phase.** The current frontend uses Firebase Auth's native verification flow; no application call site uses `NEXT_PUBLIC_VERIFICATION_API_URL` or `/send-verification-email`. The plan's service deployment step is therefore not a prerequisite for the current frontend. Defer it unless the architecture is explicitly approved; if deployed, its endpoint can send real email.
9. **Make schedule gating unambiguous.** `vercel.json` declares `/api/cron/notifications` every minute. That route calls only worker `/process`; it does not call `/expire`. The worker `/expire` endpoint is a separate bearer-protected operation, defaults to `dryRun=true`, has a maximum batch of 400, and runs both notification cleanup and overdue blood-request expiration. The staging plan says to keep email and live `/expire` disabled, but its deployment sequence later says to configure the `/process` cron before synthetic testing. Keep all schedules paused until recipient controls, monitoring, and acceptance checks are complete. Verify staging-specific Vercel cron behavior and plan limits; do not assume the production `vercel.json` schedule is safely isolated.
10. **Resolve rate-limit and proxy boundaries.** The verification service applies 3-per-UID and 30-per-IP limits per 15-minute window using the default in-process limiter store. Limits reset on restart and are not shared across replicas. It configures `trust proxy` to exactly one hop. Confirm the staging proxy topology and either keep a single instance or use an approved shared/edge limit. Add hosting/CDN/WAF limits for Next.js registration, login, session exchange, uploads, private endpoints, and cron; no global application limiter for these paths was found.
11. **Complete monitoring and privacy controls.** The worker logs aggregate operation results; verification delivery failures now log only a fixed generic failure code and do not log UID, recipient, credentials, or message content. Set access, retention, redaction, alert routing, and on-call ownership. The services expose health endpoints, but verification `/health` is liveness only; it does not verify Firebase or Brevo readiness. Worker `/readyz` checks configuration and Firestore but does not prove a successful Brevo send.
12. **Turn backup requirements into an approved, executable restore rehearsal.** Select isolated destinations, encryption/access owners, retention, RPO/RTO, permissions, and restore operators. Firestore and Storage backups do not by themselves restore Firebase Auth users, custom claims, Auth providers/domains/templates, App Check settings, secrets, Rules/indexes, hosting, or schedules. Define reconstruction steps for these dependencies without copying production identities or password hashes, then test only with synthetic staging data.
13. **Prove SSE and session behavior on the selected host.** Local session handling uses a five-day HTTP-only, SameSite=Lax cookie, sets `Secure` when `NODE_ENV=production`, verifies Firebase session-cookie revocation, and uses same-origin checks for session-changing requests. The notification route is a persistent SSE stream. These do not prove staging host behavior. The Next.js package requires Node `>=20.9.0`; verify the host runtime, secure cookie attributes on the exact staging HTTPS origin, session revocation after role/status changes, SSE duration/proxy buffering/disconnect cleanup, and the route's 60-second cron limit before acceptance.
14. **Specify source and infrastructure rollback artifacts.** Record the exact reviewed source revision and build identity, last-known-good Rules/index revisions, Auth/Storage configuration, secrets ownership, and operator authority. The plan's application rollback does not fully specify rollback of Rules/indexes, Firebase Auth settings, scheduled jobs, or partially processed email. Pause sends/schedules first; do not replay uncertain outbox work or restore data without a separately approved isolated restore.

### P2 — Correct evidence and operational detail

15. **Do not imply unreported browser-test results.** The staging plan lists Firebase Playwright browser tests as completed local work, but the latest Brevo report's final test table does not report an E2E command/result. Treat the tests as available, not as verified passing, until a run record is supplied.
16. **Sequence controls before exposure.** The staging plan places monitoring/App Check configuration late in its deployment sequence. Install and verify monitoring/alerts before enabling endpoints or schedules. App Check is locally implemented, so staged provider registration, browser token acquisition, custom-route validation, failure behavior, and existing authorization tests must pass before hosted enforcement and final acceptance.
17. **Record exact hosting and recovery ownership.** Assign a named owner for Firebase, each service, Brevo, secrets, backups, alerts, incident response, and rollback. The current plan lists decisions but not accountable operators or completed approvals.

## 4. Staging environment-variable checklist

The following are **names only**. All values, project IDs, origins, credentials, and provider settings must be generated or approved specifically for staging. The lists are reconciled against the local examples and runtime `process.env` use.

### Next.js browser/build configuration

- `NEXT_PUBLIC_SITE_URL`
- `NEXT_PUBLIC_FIREBASE_API_KEY`
- `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN`
- `NEXT_PUBLIC_FIREBASE_PROJECT_ID`
- `NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET`
- `NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID`
- `NEXT_PUBLIC_FIREBASE_APP_ID`
- `NEXT_PUBLIC_FIREBASE_USE_EMULATORS` — `false` for hosted staging; set at build time.
- `NEXT_PUBLIC_FIREBASE_APPCHECK_SITE_KEY` — public reCAPTCHA v3 site key; configure only for hosted App Check.

Public Firebase Web configuration is not an Admin credential. The project ID, Auth domain, bucket, and site URL must identify staging. Do not use any `NEXT_PUBLIC_*_EMULATOR_HOST` variable.

### Next.js server configuration

- `FIREBASE_PROJECT_ID`
- `FIREBASE_STORAGE_BUCKET`
- `FIREBASE_APP_ID` — exact Web App ID expected by server-side App Check validation.
- `FIREBASE_APPCHECK_ENFORCEMENT_ENABLED` — literal `true` to validate browser custom-route tokens; keep false until staged browser verification passes.
- `FIREBASE_CLIENT_EMAIL`
- `FIREBASE_PRIVATE_KEY`
- `CRON_SECRET`
- `NOTIFICATION_WORKER_URL`
- `NOTIFICATION_WORKER_TOKEN`

`CRON_SECRET`, `NOTIFICATION_WORKER_TOKEN`, and `FIREBASE_PRIVATE_KEY` are secrets. The cron secret and worker token must be distinct. Set `NODE_ENV=production` through the host's production runtime configuration; do not set `FIREBASE_EMULATORS_REQUIRED=true`.

### Notification worker

- `PORT` — host-assigned runtime port.
- `APP_ORIGIN` — exact HTTPS staging origin; required operationally for working email links, although optional in worker code.
- `FIREBASE_PROJECT_ID`
- `FIREBASE_CLIENT_EMAIL`
- `FIREBASE_PRIVATE_KEY`
- `NOTIFICATION_WORKER_TOKEN`
- `EMAIL_DELIVERY_MODE` — explicit `disabled`, `test`, or `live`.
- `EMAIL_RECIPIENT_ALLOWLIST` — required for test mode; exact comma-separated addresses.
- `EMAIL_TEST_PROJECT_ID` — required in test mode; must equal the staging-marked Firebase project ID.
- `EMAIL_LIVE_SENDS_ENABLED` — literal `true` is required for live mode; do not enable without separate approval.
- `APP_ORIGIN` — exact HTTPS staging origin for rendered email actions.
- `BREVO_API_KEY`
- `BREVO_SENDER_EMAIL`
- `BREVO_SENDER_NAME`

Do not set `FIRESTORE_EMULATOR_HOST` or `FIREBASE_AUTH_EMULATOR_HOST` on hosted staging. The safe template mode is `disabled` with no provider credentials. In `test` mode, set the exact approved allowlist and matching staging project ID in the staging-only secret store. Never use live mode for staging without explicit owner approval.

### Verification service, only if explicitly approved for deployment

- `PORT` — optional; code defaults to 10000.
- `APP_ORIGIN`
- `FIREBASE_PROJECT_ID`
- `EMAIL_DELIVERY_MODE`
- `EMAIL_RECIPIENT_ALLOWLIST` — required for test mode.
- `EMAIL_TEST_PROJECT_ID` — required for test mode and must match a staging-marked Firebase project ID.
- `EMAIL_LIVE_SENDS_ENABLED` — live mode requires literal `true`; approval remains separate.
- `BREVO_API_KEY`
- `BREVO_SENDER_EMAIL`
- `BREVO_SENDER_NAME` — optional; code defaults to `BU Blood Bank`.
- `FIREBASE_CLIENT_EMAIL` and `FIREBASE_PRIVATE_KEY` — optional pair; provide both together, or omit both only when the approved host supplies Application Default Credentials.

No emulator variables are supported by this service. The endpoint sends only to the authenticated user's address; in test mode that address must also match the configured allowlist, while disabled mode rejects sends.

### Do not configure as staging features

- `NEXT_PUBLIC_VERIFICATION_API_URL` — no runtime application usage was found; do not set it as an active integration.
- `FIRESTORE_PROFILES_ENABLED`, `FIRESTORE_DONATIONS_ENABLED`, `FIRESTORE_REQUESTS_ENABLED`, `FIRESTORE_NOTIFICATIONS_ENABLED` — legacy helper switches; do not use them as a backend/fallback selector.
- `FIREBASE_ALLOW_NON_EMULATOR` — code recognizes this development escape hatch; do not set it in staging.
- Emulator variables: `FIREBASE_AUTH_EMULATOR_HOST`, `FIRESTORE_EMULATOR_HOST`, `FIREBASE_STORAGE_EMULATOR_HOST`, `STORAGE_EMULATOR_HOST`, `NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_HOST`, `NEXT_PUBLIC_FIREBASE_FIRESTORE_EMULATOR_HOST`, `NEXT_PUBLIC_FIREBASE_STORAGE_EMULATOR_HOST`.
- `BREVO_API_KEY`, sender variables, Admin credentials, cron secret, or worker token in the Next.js browser environment.

## 5. Staging configuration checklist

Status for every item is **not configured or externally verified** unless explicitly marked as local evidence.

- [ ] Owner approves a separate staging Firebase project ID, organization/billing boundary, region, Firestore database, and Storage bucket.
- [ ] Add a staging project alias only after approval, or require explicit project IDs on all Firebase commands; verify no command can silently target the demo/default project.
- [ ] Create staging-only Web App configuration and set build-time public variables; confirm all runtime and build variables resolve to the same staging project and bucket.
- [ ] Configure Auth providers, authorized staging domains, verification/password-reset action URLs, password policy, account recovery, and Auth abuse protections.
- [ ] Create staging Firestore and Storage resources; deploy the reviewed Rules and all 44 composite indexes to the explicitly selected staging project; wait for index completion and run isolated rule tests.
- [ ] Register the approved reCAPTCHA v3 provider and Web App in the staging Firebase project. Set `NEXT_PUBLIC_FIREBASE_APPCHECK_SITE_KEY`, `FIREBASE_APP_ID`, and a staged `FIREBASE_APPCHECK_ENFORCEMENT_ENABLED=true` only after browser token acquisition and server verification are tested. Confirm emulator mode skips browser App Check initialization and hosted enforcement does not affect cron/worker/verification service calls. Do not infer that Firebase Admin operations are protected.
- [ ] Replace the exact App ID literal in `firestore.rules` and `storage.rules` with the approved staging Web App ID before deploying Rules. Confirm a wrong App ID is denied. The local emulator rules tests intentionally bypass only the emulator-unsupported `request.app_check` check while retaining all authentication, authorization, ownership, and privacy checks.
- [ ] Create staging-only Admin identities. Verify actual IAM grants separately for Next.js, worker, and (if used) verification. Confirm the impact of Admin SDK bypassing Rules.
- [ ] Configure the exact environment names above in separate host/service secret stores. Verify no production values or emulator endpoints are present; never echo secret values.
- [ ] Choose whether the verification service is in scope. If it is, approve its external endpoint, staging origin, identity, test recipients, health/readiness monitoring, and live-send gate.
- [ ] Approve the staging sender/account, authorized test inboxes, allowlist owner, access restrictions, and test window. Configure `EMAIL_DELIVERY_MODE=disabled` by default; only use `test` mode with the exact staging project ID, allowlist, provider settings, and approved origin. Local code enforces these conditions, but no hosted configuration has been verified.
- [ ] Deploy the notification worker only with a staging project identity. Verify `/healthz`, `/livez`, `/readyz`; treat readiness as configuration/Firestore evidence, not proof of provider delivery. Confirm `/process` fails closed when disabled or misconfigured.
- [ ] Keep `/process` and `/expire` schedules paused during initial setup. Confirm Vercel cron behavior for the staging deployment. For expiry rehearsal, call only authenticated `/expire` with `dryRun=true`; require explicit approval for `dryRun=false`.
- [ ] Configure CDN/WAF/edge limits and match `trust proxy=1` to the verification service's actual proxy chain. Test expected 401/403/429 responses without live email.
- [ ] Configure dashboards, log access/retention, redaction, alerts, delivery/outbox/expiry health checks, and named on-call owners before enabling traffic or schedules.
- [ ] Confirm the chosen Next.js host supports Node `>=20.9.0`, server-side Firebase Admin, secure cookies, and the required SSE behavior; test session revocation and stream cleanup on the deployed staging origin.
- [ ] Approve backup destinations, retention, encryption, operator IAM, RPO/RTO, and the isolated restore project/bucket. Run and validate a synthetic-data restore before acceptance.
- [ ] Record reviewed source revision, build ID, Rules/index revisions, environment ownership, stop conditions, and rollback contacts.
- [ ] Complete staging acceptance tests and obtain owner/security approval before enabling any schedule or live email.

## 6. Required manual actions and owners

These are external/manual tasks; none were performed by this audit:

1. **Environment owner:** approve and create the isolated Firebase project, database, bucket, billing boundary, and hosting project/domain.
2. **Firebase administrator:** configure Auth, deploy Rules/indexes/Storage Rules to the explicit staging project, configure App Check only after implementation approval, and provision staging test identities.
3. **Security owner:** approve separate service identities and actual IAM grants; decide App Check, abuse controls, log retention, email containment, and staging access restrictions.
4. **Application/hosting owner:** create environment-specific builds, configure secrets without exposing them, confirm Node/runtime/SSE/cookie behavior, and ensure the cron is paused until approved.
5. **Email owner:** decide whether the unused verification service will be deployed; approve the staging sender/account, allowlist recipients, mode, secret-store ownership, and test window before configuring test mode. Live mode requires separate authorization.
6. **Worker/scheduler owner:** verify worker readiness, keep schedules paused initially, define `/process` frequency and timeout handling, and specify a separate `/expire` scheduler and dry-run/live approval process.
7. **Backup owner:** approve destination, retention, encryption, RPO/RTO, operator IAM, Auth/configuration reconstruction steps, and execute an isolated restore rehearsal using synthetic staging data.
8. **Operations owner:** configure alert routing, thresholds, dashboards, log privacy/retention, on-call coverage, and incident/rollback runbooks.
9. **Release owner:** identify the immutable source/build revision, validate rollback compatibility for Rules/indexes/Auth/configuration, run staging acceptance tests, and record sign-offs.

## 7. Deployment order and rollback gates

### Safe proposed order

1. Obtain project, recipient-safety, App Check, and service-scope approvals.
2. Create and independently verify staging project/hosting resources and project identifiers.
3. Configure Auth, Storage, Admin identities, secret stores, monitoring, and access controls.
4. Deploy reviewed Rules/indexes to staging and wait for indexes; run synthetic authorization/privacy tests.
5. Deploy the application and persistent worker with all schedules paused and email not enabled for non-test users.
6. Deploy the verification service only if separately approved; it is not currently called by the frontend.
7. Verify session/cookie, role revocation, SSE, storage, and worker endpoints on the actual HTTPS staging host.
8. Complete backup and isolated restore rehearsal, alert tests, and a source/configuration rollback rehearsal.
9. If approved, enable Brevo only for controlled test recipients after verifying the containment mechanism. Then enable `/process` with monitoring.
10. Run `/expire` in dry-run and review output; keep live mutation off until a separate approval.
11. Obtain documented owner/security sign-off before broader staging access.

### Rollback gates

- Pause `/process` and `/expire` schedules and restrict staging access first.
- Stop live notification/verification sends; do not requeue uncertain or quarantined messages automatically.
- Roll back the application to a recorded immutable build only after checking Rules/index and schema compatibility.
- Keep staged Firestore/Storage data unchanged unless an isolated, approved restore is required.
- Restore Rules/index/Auth/hosting settings from a known reviewed revision; the current plan does not define an automated rollback for these resources.
- Re-run synthetic auth, privacy, storage, worker, and alert smoke tests before restoring any schedule.
- Require the designated owner/security approver to authorize traffic/schedule restoration.

## 8. App Check endpoint coverage matrix

### Next.js API routes

| Route / method | Browser access and data effect | Existing authentication/authorization | App Check decision |
|---|---|---|---|
| `/api/auth/session` POST | Browser creates a five-day session cookie from a Firebase ID token. | Same-origin check, revocation-checked ID token, verified active user, profile existence. | **Covered:** `X-Firebase-AppCheck` forwarded; server validation runs when enforcement is enabled. |
| `/api/auth/session` GET | Browser reads the current session/profile. | Firebase session-cookie verification and profile lookup. | **Covered:** header forwarded. |
| `/api/auth/session` DELETE | Browser signs out and revokes session. | Same-origin check, session-cookie revocation. | **Covered:** header forwarded. |
| `/api/auth/profile` POST | Browser provisions/recoveries the member profile. | Same-origin, revocation-checked ID token, normalized email match, server-side profile provisioning. | **Covered:** header forwarded. |
| `/api/auth/registration-validation` POST | Browser preflight validates registration input. | Same-origin and Zod registration schema. | **Covered:** header forwarded. |
| `/api/notifications/stream` GET | Browser opens a persistent private notification stream. | Firebase session, approved membership, verified Firebase email source, profile revalidation. | **Covered:** header-capable fetch and server validation. |
| `/api/donors/[uid]/gallery/[photoId]` GET | Browser fetches an explicitly shared gallery photo. | Session, approved viewer, gallery visibility/consent, UID/record checks. | **Covered:** private route validation and header-capable image fetch. |
| `/api/donations/[id]/proof` GET | Browser downloads a private owner/admin proof. | Session, owner/admin authorization, private proof lookup. | **Covered:** private route validation and header-capable download. |
| `/api/admin/donations/[id]/proof` GET | Browser downloads a private admin proof. | Approved admin/session and private proof lookup. | **Covered:** private route validation and header-capable download. |
| `/api/cron/notifications` GET/POST | Server-to-server cron invokes worker `/process`. | Timing-safe `CRON_SECRET`, distinct worker bearer token, HTTPS/loopback URL validation. | **Intentionally exempt:** browser App Check is not appropriate for cron. |

The `/auth/callback` page is a browser redirect-only route. It validates/sanitizes the internal next path and does not perform Firebase Admin data access; it is intentionally outside App Check.

### Server Actions

All 26 browser-callable Server Actions are now protected before any Firebase Admin-backed operation:

| Action file | Actions | Protection |
|---|---|---|
| `auth-actions.ts` | `logoutAction`, `updateProfileAction`, `updateDonorAvailabilityAction`, `createFirestoreDonorProfileAction`, `submitDonationAction`, `shareDonationGalleryPhotoAction`, `deleteDonationGalleryPhotoAction` | Hidden `firebaseAppCheckToken` field + server validation. |
| `community-actions.ts` | `createCommunityPostAction`, `createBloodRequestAction`, `updateBloodRequestAction`, `cancelBloodRequestAction`, `submitBloodRequestResponseAction`, `closeBloodRequestAction` | Token argument from browser + server validation. |
| `admin-actions.ts` | `updateMemberAccessAction`, `reviewDonationAction`, `reviewFirestoreDonationAction`, `updateDonorEligibilityAction`, `updateFirestoreDonorEligibilityAction`, `reviewCommunityContentAction`, `updateBloodRequestStatusAction`, `assignBloodRequestModeratorAction` | Hidden token field + server validation. `updateDonorEligibilityAction` delegates to its protected implementation. |
| `notification-actions.ts` | `listFirestoreNotificationsAction`, `updateFirestoreNotificationAction`, `markAllFirestoreNotificationsReadAction` | Token argument from browser + server validation. |
| `notification-actions.ts` | `saveNotificationPreferencesAction` | Hidden token field + server validation. |
| `moderation-actions.ts` | `acceptRequestAssignmentAction` | Hidden token field + server validation. |

The token argument/hidden field is app attestation, not a user identity. Existing Next.js Server Action origin behavior, Firebase session checks, membership, role, ownership, assignment, schema validation, and CSRF/revalidation behavior remain mandatory.

### Browser Firebase and server-to-server inventory

- Browser Firebase Auth operations are initialized through `getFirebaseClientAuth()`, which initializes App Check once for hosted mode. Auth operations include registration, login, email verification, password reset, account security, and sign-out.
- Browser Firestore and Storage getters initialize App Check, but current source call sites do not invoke browser Firestore/Storage operations; the SDKs are ready for hosted App Check when those call sites are introduced.
- Browser custom fetches are covered for auth/profile/registration/session and notification SSE. Proof/gallery resources use fetch with App Check headers instead of direct navigation.
- Server-to-server calls remain separate: `/api/cron/notifications` uses `CRON_SECRET`; worker `/process` and `/expire` use `NOTIFICATION_WORKER_TOKEN`; verification-service `/send-verification-email` uses a Firebase ID token and origin/rate checks. None receives a browser App Check token.
- Firebase Admin operations in Server Actions and custom routes retain their existing session, membership, role, ownership, and private-data checks. App Check is an additional anti-abuse layer and does not replace those checks.

## 9. Security findings and unresolved risks

| Severity | Finding | Local status |
|---|---|---|
| 🟡 MEDIUM | Enforcement was opt-in and production missing configuration could silently disable validation. | **Fixed locally:** production missing/malformed configuration now fails closed; explicit `false` remains an intentional local/test disable. |
| 🟡 MEDIUM | All 26 Server Actions were outside App Check coverage. | **Fixed locally:** direct actions receive a token argument; form actions receive a hidden token field and validate before Admin-backed work. |
| 🟡 MEDIUM | Proof/gallery download routes were missing App Check and direct navigation could not carry a header. | **Fixed locally:** routes validate App Check and browser callers use header-capable fetch/download/image components. |
| ⚪ LOW | Firebase data-plane App Check enforcement is source-implemented but hosted rule deployment is unverified. | **Locally fixed:** Firestore and Storage rules require `request.app_check` and the exact current Web App ID. Emulator tests bypass only this unsupported check. Hosted staging Rules deployment and browser SDK enforcement remain required. |
| ⚪ LOW | A valid App Check token is not bound to a request, session, action, or nonce. | **Partially mitigated:** custom routes and Server Actions use Firebase Admin replay protection (`consume=true`) and force fresh browser tokens. Firebase SDK direct Firestore/Storage requests remain subject to normal App Check token lifetime and cannot use server consumption. Existing session/authorization/CSRF checks remain mandatory. |

No Critical or High finding was established by this review.

## 10. Evidence boundaries

### Locally verified

- Follow-up commands: `npm --prefix services/notification-worker test` (**32/32**), `npm --prefix services/verification test` (**16/16**), `npm run test:firebase` equivalent with an ephemeral alternate-port config (**102/102**), `npm run lint`, `npm run typecheck`, `npm run build`, and direct trailing-whitespace/final-newline scan (**passed**).
- The default Auth/Firestore/Storage emulator ports were occupied by existing Node PID 10536 and Java PID 11728. No process was stopped. The complete suite used Auth 19099, Firestore 18080, Storage 19199, hub 14400, logging 14500, and disabled the Emulator UI. The ephemeral config was removed after execution.
- This follow-up implements explicit delivery modes, test-recipient allowlisting, staging-project matching, fail-closed worker/verification behavior, provider/configuration validation, and generic verification delivery-failure logging.
- The browser now initializes reCAPTCHA v3 App Check exactly once when a public site key is configured and emulator mode is off. Custom auth/profile/registration/notification-stream/private proof/gallery routes and all 26 Server Actions validate tokens through Firebase Admin when enforcement is enabled. Production missing/malformed enforcement configuration fails closed; explicit `false` remains an intentional local/test disable. Direct SDK Firestore/Storage requests receive App Check tokens; server-to-server cron/worker/verification calls remain separately authenticated.
- The worker refuses disabled or invalid `/process` requests before initializing Firebase or consuming queued jobs; `/expire` remains independently available behind worker authorization.
- Local code has Firebase-only client/Admin initialization, local Firestore/Storage rules, 44 composite indexes, server-side membership checks, Firebase session cookies, an authenticated worker, and an origin-checked verification endpoint.
- Worker and verification services retain a real Brevo provider implementation for explicitly configured modes; local tests inject mocks and do not send email. Disabled mode has no provider credentials in the provided examples.
- The installed Firebase SDK exposes reCAPTCHA App Check provider APIs; the local integration is source-validated, but provider exports alone are not evidence of hosted registration or browser token acquisition.
- Local App Check tests cover valid, missing, malformed, mismatched, invalid, expired, already-consumed, unavailable, configuration, explicit enforcement-toggle, and emulator-skip behavior. The full Firebase suite also retains existing unauthenticated, unapproved-member, and insufficient-permission authorization coverage. Firestore/Storage rule tests preserve authorization/privacy checks while bypassing only the emulator-unsupported `request.app_check` check. Hosted provider registration, browser token acquisition, and staged enforcement remain unverified.
- Current frontend verification uses Firebase Auth; the separate verification service has no verified frontend call site.

### Documentation-only

- Project/region/domain selections, service-account/IAM grants, App Check scope/provider, approved test recipients, Brevo account/sender, cron frequencies, backup policies, RPO/RTO, alerting, on-call ownership, deployment sign-off, and rollback ownership are proposals only.
- `STAGING-PREPARATION-PLAN.md` describes tests and restore validation but contains no staging run evidence.
- The production guide has backup command templates, but no destination, permissions, retention configuration, or restore result has been verified.

### Externally unverified

- Staging Firebase project, Auth configuration, Rules/index deployment, Storage bucket, actual IAM grants, App Check enforcement, hosting environment variables, Vercel cron behavior, worker/verification hosting, Brevo account/sender/approved recipient controls, backup destination, monitoring, and restore.
- No live endpoint, sender, test recipient, service credential, production resource, or hosted alert was accessed by this audit.

## 11. Isolated restore rehearsal procedure

This is a future, approval-gated procedure only. It was not executed. It must use synthetic staging data and a disposable restore project/bucket that are distinct from both production and the source staging environment.

1. Obtain written approval for the synthetic source project, disposable restore project, separate Storage buckets, backup location, operator identities, allowed test window, and cleanup/retention. Record and independently verify every project and bucket identifier before any command.
2. Confirm the source contains synthetic accounts and records only. Disable email delivery (`EMAIL_DELIVERY_MODE=disabled` with no Brevo credentials), pause `/process` and `/expire` schedules, and prevent public traffic.
3. Create a Firestore export and Storage copy using the approved staging backup procedure and source-only operator identity. Never source from production or include production identities, objects, or secrets.
4. Record export timestamps, Firestore database/project identifiers, Storage object counts/checksums, and Rules/index/source revision. Confirm backup encryption, retention, and access are approved.
5. Provision the disposable restore project and bucket with separate temporary least-privilege operator credentials. Do not reuse source or production Admin identities. Verify the destination identifiers again before import/copy.
6. Deploy the reviewed Firestore/Storage Rules and required indexes to the disposable target before exposing any application endpoint. Restore the Firestore export and synthetic Storage objects only into that target.
7. Recreate synthetic Firebase Auth users and approved test custom claims through a separately audited procedure; do not export/import production Auth users or password hashes. Reapply Auth providers, authorized domains, action URLs, App Check settings, and other non-data configuration from reviewed documentation rather than copying secrets.
8. Configure a separate disposable application environment with no Brevo credentials, no live confirmation, no schedules, and no production URLs. Verify project/database/bucket parity and that no emulator or production endpoint is configured.
9. Run read-only consistency checks and synthetic authorization/privacy tests for UID/profile links, email index, roles/statuses, audit records, requests/private details, donation proofs, gallery consent, notifications/preferences/outbox, and owner/admin/moderator access boundaries.
10. Verify no email was attempted, no schedule ran, no production data was accessed, and all test access is restricted. Record RPO/RTO observations, discrepancies, operator, approvals, and cleanup decision.
11. Keep the disposable restore isolated until the owner/security approver accepts the evidence. Destroy or retain it only under the separately approved cleanup/retention process; do not run cleanup as part of this audit.

**Final verdict: STAGING NOT READY**
