# BU Blood Bank - Production Infrastructure Guide Audit

Audit date: 2026-12-16

Scope: read-only comparison of `docs/PRODUCTION-INFRASTRUCTURE-SETUP-GUIDE.md` against the repository implementation and local configuration.

No hosted Firebase, Supabase, Vercel, Render, Brevo, or other production service was accessed.

## Overall verdict

**CONDITIONAL PASS**

The guide correctly identifies the main hosted services, Firebase Rules/indexes, Admin SDK secret separation, worker and verification service topology, and the fact that deployment and backups remain unverified.

It must be corrected before operational use because:

- It overstates several environment variables as required.
- It lists Brevo variables and an unused verification URL for the Next.js host.
- It does not mention that the four `FIRESTORE_*` helper flags are currently unused by application call sites.
- It does not describe the verification service endpoints and optional Firebase credential modes precisely.
- It does not address serverless SSE compatibility or the direct `/expire` scheduler dependency.
- It does not provide executable backup, restore, RPO/RTO, or monitoring procedures.

## Correct instructions

The following guide statements are supported by the implementation:

- The Next.js application requires Firebase Auth, Firestore, and Storage public configuration and server-side Firebase Admin credentials.
- Firebase Emulator hosts must not be used in hosted configuration.
- The notification worker is separate and uses bearer-token authorization, `/healthz`, `/livez`, `/readyz`, `/process`, and `/expire`.
- The verification service is separate and uses Firebase Admin Auth, Brevo, origin checks, and per-user/IP rate limiting.
- The cron route uses `CRON_SECRET` and `NOTIFICATION_WORKER_TOKEN`.
- `NOTIFICATION_WORKER_URL` must be HTTPS outside loopback.
- Firestore and Storage Rules plus 44 Firestore indexes should be deployed.
- Profile/avatar, proof, gallery, blood-request, notification, and outbox privacy boundaries are implemented.
- Hosted deployment and backup/restore are not locally verified.
- Supabase is not an application fallback.

## Incorrect or unsupported instructions

### Medium - Brevo variables are listed for the Next.js host but are not read there

Guide location:

- Production infrastructure guide, Next.js server environment section.
- Lists `BREVO_API_KEY`, `BREVO_SENDER_EMAIL`, and `BREVO_SENDER_NAME` for the Next.js host.

Evidence:

- The Next.js source only reads `BREVO_*` in the cron route search result? It does not; [cron/notifications/route.ts](C:/Users/HP/bu-blood-bank/src/app/api/cron/notifications/route.ts) reads only `CRON_SECRET`, `NOTIFICATION_WORKER_URL`, and `NOTIFICATION_WORKER_TOKEN`.
- Brevo delivery is implemented in [services/notification-worker/src/brevo.mjs](C:/Users/HP/bu-blood-bank/services/notification-worker/src/brevo.mjs) and [services/verification/src/email.mjs](C:/Users/HP/bu-blood-bank/services/verification/src/email.mjs).
- The main [package.json](C:/Users/HP/bu-blood-bank/package.json) has no Next-side Brevo dependency.

Correction:

- Classify Brevo variables as required only on the notification-worker and verification-service hosts.
- Do not require or configure them on the Next.js host unless a future Next-side integration is intentionally added.

### Medium - `NEXT_PUBLIC_VERIFICATION_API_URL` is listed as a required public value but is not read

Guide location:

- Next.js public environment checklist.

Evidence:

- [`.env.example`](C:/Users/HP/bu-blood-bank/.env.example:16) defines `NEXT_PUBLIC_VERIFICATION_API_URL`.
- Repository search found no Next.js source use of this variable.
- The verification service is not called through a variable discovered in the application source.

Correction:

- Remove it from the required frontend checklist.
- Classify it as currently unused/template-only or add a real verification-service integration before declaring it required.

### Medium - Four Firestore feature flags are described as operational activation gates

Guide location:

- Next.js server environment section.
- Says all four flags must be `true`.

Evidence:

- [profile-feature.ts](C:/Users/HP/bu-blood-bank/src/lib/firebase/profile-feature.ts:1), [donation-feature.ts](C:/Users/HP/bu-blood-bank/src/lib/firebase/donation-feature.ts:1), [request-feature.ts](C:/Users/HP/bu-blood-bank/src/lib/firebase/request-feature.ts:1), and [notification-feature.ts](C:/Users/HP/bu-blood-bank/src/lib/firebase/notification-feature.ts:1) read environment flags.
- Repository search found no application call site importing or invoking these helpers.

Correction:

- Classify them as legacy/migration metadata, not proven runtime activation gates.
- Do not instruct operators that setting `false` will switch to an alternate backend or disable a feature; the active services are already Firebase-only.

### Medium - Verification-service credential requirements are overstated

Guide location:

- Verification-service environment checklist.

Evidence:

- [verification/src/server.mjs](C:/Users/HP/bu-blood-bank/services/verification/src/server.mjs:8) requires `APP_ORIGIN`, `BREVO_API_KEY`, `BREVO_SENDER_EMAIL`, and `FIREBASE_PROJECT_ID`.
- [verification/src/server.mjs](C:/Users/HP/bu-blood-bank/services/verification/src/server.mjs:22) supports Application Default Credentials when neither `FIREBASE_CLIENT_EMAIL` nor `FIREBASE_PRIVATE_KEY` is configured.
- `FIREBASE_CLIENT_EMAIL` and `FIREBASE_PRIVATE_KEY` are a pair if explicit cert credentials are used.
- `BREVO_SENDER_NAME` is optional and defaults to `BU Blood Bank`.

Correction:

- State:
  - Required: `APP_ORIGIN`, `BREVO_API_KEY`, `BREVO_SENDER_EMAIL`, `FIREBASE_PROJECT_ID`.
  - Optional: `PORT`, `BREVO_SENDER_NAME`.
  - Credential choice: service-account pair or approved Application Default Credentials.

### Medium - Verification endpoint details are missing

The guide describes the service but not the actual HTTP surface.

Evidence:

- [verification/src/app.mjs](C:/Users/HP/bu-blood-bank/services/verification/src/app.mjs:32) exposes `GET /health`.
- [verification/src/app.mjs](C:/Users/HP/bu-blood-bank/services/verification/src/app.mjs:50) exposes `POST /send-verification-email`.
- The endpoint requires an exact Origin allowlist and a Firebase bearer ID token.
- It uses UID and IP rate limits.
- It verifies that the account is enabled and not already verified.

Correction:

- Add exact endpoint, authentication, origin, and rate-limit requirements.

### Medium - Worker `/readyz` readiness is described too strongly

Guide location:

- Notification worker hosting and readiness sections.

Evidence:

- [notification-worker/src/server.mjs](C:/Users/HP/bu-blood-bank/services/notification-worker/src/server.mjs:168) checks Firebase Admin, worker token, Brevo variable syntax, and a Firestore read.
- It does not call Brevo and does not prove that a live sender, provider credentials, or provider account will successfully deliver.

Correction:

- Describe `/readyz` as local configuration and Firestore connectivity readiness, not live Brevo readiness.

### Medium - Expiry scheduling is incomplete

Evidence:

- [notification-worker/src/server.mjs](C:/Users/HP/bu-blood-bank/services/notification-worker/src/server.mjs:182) exposes `/expire`.
- [cron/notifications/route.ts](C:/Users/HP/bu-blood-bank/src/app/api/cron/notifications/route.ts) forwards only to `/process`.
- [vercel.json](C:/Users/HP/bu-blood-bank/vercel.json) contains only the `/api/cron/notifications` minute schedule.

Correction:

- State that the existing cron proxy cannot trigger `/expire`.
- `/expire` requires a separate approved scheduler authenticated with the worker bearer token, or an application route must be added and reviewed.
- Keep `/expire` dry-run by default; real expiry is not a side effect of the Vercel cron by the current implementation.

### Medium - Vercel cron/worker timeout behavior is incomplete

Evidence:

- [cron/notifications/route.ts](C:/Users/HP/bu-blood-bank/src/app/api/cron/notifications/route.ts:3) sets `maxDuration = 60`.
- The worker fetch has a 55-second timeout.
- [vercel.json](C:/Users/HP/bu-blood-bank/vercel.json) schedules the cron every minute.

Correction:

- Document that the Next.js cron proxy has a 60-second route limit and must finish within that hosting limit.
- Document the 55-second upstream worker timeout.
- Confirm provider cron authentication and schedule behavior against the selected Vercel plan.

### Medium - SSE/serverless hosting compatibility is not addressed

Evidence:

- [notifications/stream/route.ts](C:/Users/HP/bu-blood-bank/src/app/api/notifications/stream/route.ts) creates a persistent `ReadableStream`, profile listener, notification listeners, heartbeat interval, and 15-second revalidation.
- [next.config.ts](C:/Users/HP/bu-blood-bank/next.config.ts) does not define a runtime or stream-specific hosting option.

Correction:

- Explicitly verify persistent SSE support on the selected Next.js host.
- Set/verify route runtime and connection timeout behavior.
- Use a persistent Node host or supported streaming configuration if Vercel/serverless plan limits disconnect the stream.

## Environment-variable discrepancy matrix

### Next.js public

Supported and used:

- `NEXT_PUBLIC_SITE_URL`
- `NEXT_PUBLIC_FIREBASE_API_KEY`
- `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN`
- `NEXT_PUBLIC_FIREBASE_PROJECT_ID`
- `NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET`
- `NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID`
- `NEXT_PUBLIC_FIREBASE_APP_ID`
- `NEXT_PUBLIC_FIREBASE_USE_EMULATORS`

Currently not found in application source:

- `NEXT_PUBLIC_VERIFICATION_API_URL`
- Next-side `BREVO_*`

### Next.js server

Supported:

- `FIREBASE_PROJECT_ID`
- `FIREBASE_STORAGE_BUCKET`
- `FIREBASE_CLIENT_EMAIL`
- `FIREBASE_PRIVATE_KEY`
- `CRON_SECRET`
- `NOTIFICATION_WORKER_URL`
- `NOTIFICATION_WORKER_TOKEN`
- `NEXT_PUBLIC_SITE_URL`

Legacy/helper-only:

- `FIRESTORE_PROFILES_ENABLED`
- `FIRESTORE_DONATIONS_ENABLED`
- `FIRESTORE_REQUESTS_ENABLED`
- `FIRESTORE_NOTIFICATIONS_ENABLED`

No Next-side source use found for:

- `BREVO_API_KEY`
- `BREVO_SENDER_EMAIL`
- `BREVO_SENDER_NAME`

### Notification worker

Supported:

- `PORT`
- `FIREBASE_PROJECT_ID`
- `FIREBASE_CLIENT_EMAIL`
- `FIREBASE_PRIVATE_KEY`
- `NOTIFICATION_WORKER_TOKEN`
- `BREVO_API_KEY`
- `BREVO_SENDER_EMAIL`
- `BREVO_SENDER_NAME`
- Local-only `FIRESTORE_EMULATOR_HOST`
- Local-only `FIREBASE_AUTH_EMULATOR_HOST`

### Verification service

Supported:

- `APP_ORIGIN`
- `FIREBASE_PROJECT_ID`
- `BREVO_API_KEY`
- `BREVO_SENDER_EMAIL`
- `PORT`
- `BREVO_SENDER_NAME`
- `FIREBASE_CLIENT_EMAIL`
- `FIREBASE_PRIVATE_KEY`
- Firebase Application Default Credentials when the explicit service-account pair is omitted

### Public emulator variables omitted from the guide's local-only list

The guide lists server emulator variables but does not explicitly separate these public browser emulator variables:

- `NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_HOST`
- `NEXT_PUBLIC_FIREBASE_FIRESTORE_EMULATOR_HOST`
- `NEXT_PUBLIC_FIREBASE_STORAGE_EMULATOR_HOST`

They are validated as loopback-only in [client.ts](C:/Users/HP/bu-blood-bank/src/lib/firebase/client.ts:99).

## Firebase and rules accuracy

Supported:

- Firebase Admin is initialized with explicit `FIREBASE_CLIENT_EMAIL` and `FIREBASE_PRIVATE_KEY` on the Next.js host.
- Emulator hosts are rejected outside loopback.
- Firestore and Storage Rules are configured in `firebase.json`.
- `firestore.indexes.json` contains 44 composite indexes and no field overrides.
- Storage avatar deletion now requires approved membership and UID ownership.
- Notification item/preference Rules require approved membership and ownership.

Missing or unsupported guide detail:

- It does not state the exact Next.js requirement that emulator variables must all be configured together.
- It does not state that the Next.js Admin SDK cannot use Application Default Credentials; it requires the explicit pair.
- It does not explain that Firebase project configuration is not locally verified.

## Backup and recovery gaps

The guide contains general backup and restore concepts, but no executable procedure is present.

Missing:

- Firestore export schedule or command.
- Storage object backup/export procedure.
- RPO, RTO, and backup retention policy.
- Cross-service restore dependencies:
  - UID/profile mapping.
  - `emailIndex`.
  - Blood-request/match/response private relationships.
  - Donation proof and gallery Storage paths.
  - Notification outbox and audit consistency.
- Storage proof retention and lifecycle.
- Restore target isolation and authorization.
- Exact stop and restart procedure for Vercel cron and worker schedulers.
- Exact provider backup tooling and supported Firebase plan.

The existing rollback document is appropriate as a stop/runbook but does not provide a hosted recovery command or verified procedure.

## Deployment-order problems

The guide order is broadly correct, but one issue is missing:

- `/expire` must be scheduled separately; it is not included in the existing Vercel cron implementation.

The guide should also require:

- Deploy Storage/Firestore Rules and indexes before enabling traffic, not merely before first app smoke tests.
- Verify `/readyz` before the Next.js cron is enabled.
- Keep live Brevo delivery disabled until sender and test-window approval.
- Pause all schedulers during restore or app rollback.
- Validate session, profile, notification, and private-media behavior after a Rule/Ruleset deployment.

## App Check, rate limiting, monitoring, and abuse protection

Supported:

- Verification service has Helmet, JSON size limits, origin checks, bearer ID-token verification, and UID/IP rate limits.
- Notification worker has bearer-token authorization and Firestore delivery controls.
- Cron route has timing-safe bearer-secret checks.

Missing or unsupported:

- No App Check SDK or rule enforcement exists.
- No main Next.js global login/registration/session rate limiter exists.
- No monitoring or alert implementation exists in the repository.
- No hosted WAF/CDN, Firebase abuse protection, or provider alert setup is verifiable here.
- The guide correctly marks these as manual blockers but should clearly state that it is not supported by code.

## Vercel and Next.js accuracy

Supported:

- Next.js 16 App Router with Node runtime dependencies.
- `npm run build` and `npm run start`.
- `vercel.json` has a notification cron path and one-minute schedule.
- Cron route has a 60-second route limit and a 55-second worker fetch timeout.

Unsupported or missing:

- Persistent SSE may not be compatible with every Vercel/serverless function plan.
- No `export const runtime = "nodejs"` or other explicit runtime declaration is present for the SSE/API route.
- No Vercel streaming/rewrite/connection-timeout instruction is included.
- No exact Vercel environment-variable or secret-manager configuration steps are present.

## Prioritized corrections

### Priority 1 - High

1. Add Vercel/serverless SSE compatibility verification and an alternative persistent worker/host if required.
2. Add direct `/expire` scheduling instructions; the existing Vercel cron only calls `/process`.
3. Add executable backup/restore requirements for Firestore and Storage.
4. Correct verification-service environment/credential requirements and exact endpoints.
5. Correct the Next.js environment-variable checklist.

### Priority 2 - Medium

6. Remove Brevo variables from the Next.js host checklist unless Next-side delivery is added.
7. Remove or mark `NEXT_PUBLIC_VERIFICATION_API_URL` as unused/unconfirmed.
8. Mark `FIRESTORE_*_ENABLED` as legacy/helper-only rather than operational activation gates.
9. Add public browser emulator host variables to the local-only section.
10. Clarify `/readyz` verifies configuration/Firestore, not live Brevo delivery.
11. Document 60-second cron route limit and 55-second worker timeout.
12. Document exact monitoring destinations and alert thresholds.

### Priority 3 - Low

13. Add exact verification and worker health endpoint paths and bearer requirements.
14. Add App Check rollout/rollback decision details.
15. Add source-control baseline/release provenance before deployment.

## Test and validation performed

- Firebase Emulator/Auth/Firestore/Storage/Rules tests: 84 passed, 0 failed.
- ESLint: passed.
- TypeScript: passed.
- Production build: passed.
- Firestore index JSON: 44 indexes, 0 field overrides.
- `git diff --check`: passed.

Browser suite and service tests were not rerun by this audit because the guide specifically concerns infrastructure accuracy; the latest repository evidence already reports passing browser, verification-service, and worker suites. No hosted service was accessed.

## Final audit verdict

**CONDITIONAL PASS**

The guide is technically recognizable and conservative, but it is not yet deployment-operational due to incorrect or missing environment classifications, a missing `/expire` schedule, serverless SSE compatibility uncertainty, incomplete backup/recovery procedures, and no hosted monitoring/App Check configuration.
