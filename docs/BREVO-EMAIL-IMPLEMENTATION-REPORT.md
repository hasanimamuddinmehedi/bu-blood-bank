# BU Blood Bank Brevo Email Implementation Report

Status: **LOCAL VALIDATION PASSED WITH LIMITATIONS; HOSTED READINESS NOT VERIFIED**

All work was local. No hosted Firebase/Brevo service was accessed, no live email or notification was sent, and no deployment or production-data operation occurred. `.env.local` was not manually inspected or modified; Next.js reported loading that filename during the production build, but no environment-variable values were displayed.

## Summary

The existing notification worker now renders responsive bilingual HTML and plain-text messages from a static event allowlist. It uses forest-green and crimson BU Blood Bank branding, accessible status indicators and actions, context-aware membership links, and HTML escaping. Email content does not include raw notification messages, arbitrary titles, metadata, IDs, patient/donor details, review notes, hospitals, or locations.

Membership lifecycle events are created transactionally after a new pending registration or an authorized membership status change. The worker now permits only recognized lifecycle events whose expected status still matches the current member profile. All unrelated email still requires approved membership. Global email opt-in and Firebase email verification remain required.

## Phase A — visual and rendering audit

| Requirement | Result |
|---|---|
| Responsive HTML email | Table-based layout, viewport metadata, 100% width with 600px maximum width, inline styles. |
| BU identity and brand | Text-only BU Blood Bank / Bandarban University identity; forest green `#123C32`, crimson `#A51C30`, white and neutral surfaces. |
| English and Bangla | Static per-event subject/body copy, Bangla `lang` attribute, saved preference selection, English fallback. |
| Email-client compatibility | Inline CSS; no external fonts, images, JavaScript, or tracking. |
| Accessibility | Semantic heading and footer; labeled `role="status"` badge; descriptive action anchor styled as a button. |
| HTML escaping | Recipient name, visible text, and URL are escaped. The origin is validated and route paths are fixed in code. |
| Privacy | Only recipient name, static localized copy, and safe action URL reach the renderer. Membership status metadata is checked for authorization but not displayed. |

Membership email actions route pending users to `/auth/pending`, approved/restored users to `/dashboard`, and rejected/suspended users to their membership-status route. Other supported notification emails link to `/notifications`.

## Phase B — actual event mapping

The complete event title, recipient, actual producer payload, preference rules, and exact English/Bangla subject/body mapping are documented in [BREVO-EMAIL-TEMPLATE-GUIDE.md](./BREVO-EMAIL-TEMPLATE-GUIDE.md), Section 2 and Section 4.

### Exact active outbox-backed email event titles

These are source-produced notification titles with an email-outbox path. They are eligible for delivery only after the worker rechecks recipient identity, membership status, and email preferences:

- **Request (15):** `Blood request submitted`; `New blood request awaiting review`; `Blood request approved`; `Blood request not approved`; `Blood request fulfilled`; `Blood request cancelled`; `Blood request expired`; `Blood request status changed`; `Critical blood request`; `Urgent blood request`; `Blood request near your preferred location`; `Donor response received`; `Request assigned to you`; `Moderator assigned to your request`; `Moderator accepted your request`.
- **Donation (4):** `Donation received`; `New donation awaiting verification`; `Donation approved`; `Donation not approved`.
- **Membership (6):** `Membership application received`; `Membership approved`; `Membership rejected`; `Membership suspended`; `Membership restored`; `Membership status updated`.

Request recipients are the requester, matched donor, assigned moderator, or approved administrator as selected by each source workflow. Donation recipients are the submitting member, approved administrators, or reviewed record owner. Membership recipients are the applicant/member whose profile is affected.

Other verified notification events:

- Community post review creates `system` notifications (`Post approved` / `Post not approved`) for the author, but does not stage an email outbox record. The renderer translations do not activate email delivery.
- There is no active campaign, important system-announcement, password-changed, login-alert, donation-story, or `New membership application` producer. Such events were not invented. Public registration does not fan out admin notifications, avoiding an admin-inbox spam path.
- Firebase verification and password-reset messages remain native Firebase Auth emails. The separate Brevo verification service is not connected to the frontend.

The outbox stores only `userId` and `notificationPath` with processing state. The worker reads canonical notification content and preferences. It uses the static title mapping rather than raw notification title/body/metadata.

## Phase C — membership lifecycle integration

### Application received

`provisionFirebaseRegistration` creates the pending user, donor profile, email index, and `Membership application received` notification in the same Firestore transaction. Client-submitted role or status is not trusted. Existing idempotent registration behavior is preserved and does not create a duplicate notification. Notification/outbox creation occurs only as part of the successful new registration transaction.

New applicants cannot currently change notification preferences until approval. Their email defaults to opt-out; an email is staged only when Firebase email verification is trusted and `emailEnabled` is explicitly true. The membership event is therefore normally not emailed and is not a substitute for Firebase email verification. The notification-list service requires approved membership, so pending applicants continue to use the existing membership-pending screen rather than seeing this notification until approval.

### Moderation transitions

`updateAdminFirestoreMemberAccess` continues to require the existing approved administrator authorization, self-change denial, Super Admin protection, and role restrictions. When membership status changes, it writes the profile update, audit record, and one notification in the same Firestore transaction. Role-only and same-status updates do not create lifecycle notices.

| Resulting transition | Notification title |
|---|---|
| Any transition to approved, except from suspended | `Membership approved` |
| Suspended → approved | `Membership restored` |
| Any transition to rejected | `Membership rejected` |
| Any transition to suspended | `Membership suspended` |
| Any transition to pending | `Membership status updated` |

The notification metadata records the resulting membership status. Delivery only permits exact lifecycle titles and matching expected status; stale queued events are skipped. A rejected or suspended user can receive an email only when the user has a trusted verified email and an existing explicit email opt-in. Pending/rejected/suspended members cannot currently edit preferences, so opt-in is not silently bypassed.

### Duplicate and retry behavior

Registration notifications use a stable application key and preserve registration idempotency. Moderation transitions use a stable audit-reference-based key across transaction retries and emit no event for same-status updates. The worker's transactional outbox claim prevents concurrent duplicate delivery. Existing bounded retry and uncertain-outcome quarantine behavior is unchanged.

## Files changed

- `src/services/firestore/notification-operations.ts` — shared transaction-safe notification creator and deterministic notification reference.
- `src/services/firebase/registration-provisioning.ts` — transactional application-received notification.
- `src/services/firestore/profile-operations.ts` — status-transition event creation in the existing authorized/audited transaction.
- `services/notification-worker/src/email/template-registry.mjs` — exact bilingual event copy and status tones.
- `services/notification-worker/src/email/render-email.mjs` — crimson/emerald responsive rendering, accessibility, escaping, and membership-aware action routes.
- `services/notification-worker/src/processor.mjs` — exact membership event/status delivery allowlist and stale-event suppression.
- `services/notification-worker/test/email.test.mjs` — visual semantics, escaping, language, mapping, privacy, and membership route tests.
- `services/notification-worker/test/processor-email.test.mjs` — lifecycle status, stale event, and duplicate-delivery tests.
- `firebase-tests/firebase-auth-services.test.mjs` — registration event/idempotency and unverified-recipient assertions.
- `firebase-tests/firestore.profile-services.test.mjs` — registration, membership transition, preference, and deduplication tests.
- `firebase-tests/notification-worker.test.mjs` — emulator-backed membership delivery authorization tests and synthetic profile state.
- `docs/BREVO-EMAIL-TEMPLATE-GUIDE.md` — actual source/payload/recipient map, exact bilingual copy, policy, and rendering details.
- `docs/BREVO-EMAIL-IMPLEMENTATION-REPORT.md` — this report.

During the original template/lifecycle phase, no `.env.local`, Firebase rules/indexes, hosted templates, authentication UI, or client-side permissions were changed. The staging-safety follow-up below updates the separate verification-service source, but still does not modify `.env.local` or client-side authorization.

## Final local validation

All commands below completed successfully in this verification. The complete Firebase suite ran against fresh, in-memory demo emulators on alternate local ports; no existing process was stopped, no emulator data was imported, and no hosted Firebase/Brevo service or real delivery was used.

| Command/check | Result |
|---|---|
| `firebase emulators:exec --config C:\Users\HP\AppData\Local\Temp\brevo-emulator-isolated-audit-20261216.json --project demo-bu-blood-bank --only auth,firestore,storage "node --test --test-concurrency=1 firebase-tests/*.test.mjs"` | **93 tests passed; 0 failed, 0 skipped.** All 17 Firebase test files ran. |
| `npm --prefix services/notification-worker test` | **24 passed; 0 failed.** |
| `npm --prefix services/verification test` | **10 passed; 0 failed.** Verification/Brevo behavior used injected mocks; no email was sent. |
| `npm run lint` | **Passed**, no reported warnings or errors. |
| `npm run typecheck` | **Passed** (`tsc --noEmit`). |
| `npm run build` | **Passed**; Next.js 16.4.5 compiled and generated the production route manifest. |
| `git diff --check` | **Passed.** |
| Separate trailing-whitespace/final-newline scan of the 13 reviewed implementation, test, and guide files | **Passed.** |

### Emulator port diagnosis

The repository's default emulator ports were already occupied: Node PID `10536` was the Firebase CLI emulator host listening on Auth `9099`, Storage `9199`, hub `4400`, and logging `4500`; Java PID `11728` was the Cloud Firestore emulator on `8080`. These processes were identified before starting the isolated suite and were not terminated or changed. The clean suite used Auth `19099`, Firestore `18080`, Storage `19199`, hub `14400`, and logging `14500`, with the Emulator UI disabled. The temporary alternate-port configuration was removed after the run.

The earlier partial runs documented in the previous report are superseded by this complete, clean 93/93 result.

## Security and privacy verification

- Registration always provisions a least-privilege member with pending status; caller-supplied role/status values do not elevate access. A single application-received notification is created only with a successful new profile transaction; idempotent retries do not duplicate it.
- Membership status notices are created in the same transaction as the successful status and audit update, only for a real transition. Existing admin authorization, self-change denial, protected-account checks, and role restrictions remain in force. Emulator tests reject unauthorized updates and verify that the notification follows successful transitions.
- The worker allowlists six lifecycle titles, checks each title's expected status against both event metadata and the current profile, and suppresses stale or unsupported events. Non-membership notices still require approved membership.
- Before delivery, the worker requires an enabled account, Firebase-verified Auth identity, Firebase verification source on the profile, matching normalized address, explicit global email opt-in, and applicable request/donation category opt-in. Preferences are rechecked at send time. Membership preference has no category toggle; the global opt-in is still mandatory.
- The renderer uses static localized copy and an allowlisted action route. It does not render notification message text, arbitrary metadata, identifiers, patient/requester/donor contact information, hospital/location details, or private moderation notes. Dynamic visible values and the validated URL are HTML-escaped. Existing route files for pending, dashboard, membership status, and notifications were confirmed in the Next.js build.
- Claims are transactional. Retryable provider outcomes are bounded to five attempts; permanent or uncertain outcomes are not resent, and stale in-flight work is quarantined. This prevents application-level duplicate retries but does not establish exactly-once delivery guarantees from an external email provider.

## Remaining work before staging

1. Decide whether pending, rejected, or suspended members should have a narrowly scoped way to manage essential membership-email preferences. Current behavior intentionally remains opt-in; new applicants default to email off and cannot currently opt in before approval.
2. Decide whether pending applicants should be able to view their persisted application-received notification. Today, the pending-membership screen remains their status source; the existing notification-list service is approved-member-only.
3. Keep community post review, campaign/system announcements, account-security messages, donation stories, and password/login notices out of the email flow until authorized producers and privacy policies are explicitly designed.
4. Validate sender/domain configuration, Firebase Auth templates/action URLs, actual rendering in supported email clients, delivery/retry operations, and monitoring in an approved isolated staging environment. Brevo delivery and hosted Firebase configuration were not tested here.
5. Complete staging secrets/configuration review and operational runbooks before any live provider or production configuration is considered.

**Verdict: LOCAL VALIDATION PASSED WITH LIMITATIONS.** All requested local suites, lint, typecheck, production build, and consistency checks passed. Hosted Firebase/Brevo behavior, staging configuration, and real email-client/delivery behavior remain unverified; this is not a production-readiness claim.

## Staging-safety implementation follow-up

This follow-up implements local delivery safeguards and updates the staging-readiness documentation. It supersedes any earlier statement in this report that the verification service source was unchanged. No email was sent, no hosted service was accessed, and no deployment or production-data operation occurred.

### Delivery modes and decisions

Both the notification worker and separate verification service now require `EMAIL_DELIVERY_MODE`:

- `disabled`: valid no-send state, with no Brevo credentials, test allowlist/project setting, or live confirmation. `/process` returns 503 before initializing Firebase or consuming queue work. The independently authenticated `/expire` operation remains available.
- `test`: requires a non-empty, valid, duplicate-free `EMAIL_RECIPIENT_ALLOWLIST`; `EMAIL_TEST_PROJECT_ID` must exactly equal `FIREBASE_PROJECT_ID`, which must include a recognized staging/test/development project-ID marker. Worker delivery also requires complete Brevo settings and a valid `APP_ORIGIN`. Recipients are normalized case-insensitively and checked before any provider request. Verification sends remain limited to the currently authenticated Firebase account, which must also be allowlisted.
- `live`: requires `EMAIL_LIVE_SENDS_ENABLED=true`, a configured Firebase project ID that is not recognized as staging/test, complete provider settings, and no test allowlist or test project setting. Live sends remain a separately approved external action and were not enabled or tested.

Invalid, missing, malformed, or conflicting configuration fails closed. Provider errors and verification failure logs do not include credentials, recipient identity, or message content. These source-level guards do not prove that hosted environment variables or provider accounts are correctly configured.

Firebase Auth's native email-verification and password-reset flows were not changed. The separate verification service remains unconnected to the frontend.

### App Check assessment

The installed Firebase Web SDK exposes reCAPTCHA App Check provider APIs. No App Check initialization, staging site key, client token forwarding, or custom Next.js route token verification was added. Firestore operations use Firebase Admin, which is not secured by browser SDK App Check initialization; custom routes need explicit App Check verification in addition to existing Firebase identity, membership, ownership, and authorization checks. Since the staging project/provider/route scope cannot be validated locally, the safe action is to keep App Check unimplemented and unenforced until that scope is approved and testable. No App Check behavior tests apply because no App Check code was introduced.

### Service security and recovery findings

- The cron proxy now rejects cron/worker credentials shorter than 32 characters and refuses forwarding when the two secrets are equal; constant-time comparison remains in place.
- Worker endpoints remain bearer-authenticated, with a minimum 32-character token and constant-time comparison. Verification requests remain Firebase-ID-token authenticated, revocation-checked, origin-checked, disabled-account checked, and rate-limited per UID and IP. Its rate limiter is still in-process and `trust proxy=1`; distributed limits and actual proxy topology require hosting decisions.
- Firebase Admin IAM grants, Application Default Credentials, service identity separation, host secret stores, WAF/rate limits, monitoring, and alerting remain externally unverified. No IAM roles were invented or changed.
- The staging audit now includes a synthetic-data-only isolated restore rehearsal. It was documented, not executed. The procedure excludes production data, production identities/password hashes, and copied production secrets.

### Files changed

- Added `services/shared/email-delivery-policy.mjs`.
- Updated `services/notification-worker/src/brevo.mjs`, `services/notification-worker/src/server.mjs`, `services/notification-worker/test/brevo.test.mjs`, `services/notification-worker/test/email.test.mjs`, and added `services/notification-worker/test/email-delivery-policy.test.mjs`.
- Updated `services/verification/src/server.mjs`, `services/verification/src/app.mjs`, `services/verification/src/email.mjs`, `services/verification/test/app.test.mjs`, and `services/verification/test/email.test.mjs`.
- Updated `src/app/api/cron/notifications/route.ts`, `firebase-tests/notification-cron-proxy.test.mjs`, and `firebase-tests/notification-worker.test.mjs`.
- Updated `.env.example`, `services/notification-worker/.env.example`, and `services/verification/.env.example`.
- Updated `docs/STAGING-READINESS-AUDIT.md`, `docs/STAGING-PREPARATION-PLAN.md`, `docs/PRODUCTION-INFRASTRUCTURE-SETUP-GUIDE.md`, `docs/BREVO-EMAIL-TEMPLATE-GUIDE.md`, and this report.

### Validation after this follow-up

| Command/check | Result |
|---|---|
| `npm --prefix services/notification-worker test` | **32 passed; 0 failed.** |
| `npm --prefix services/verification test` | **16 passed; 0 failed.** |
| Full Firebase Emulator Suite (`auth,firestore,storage`; `node --test --test-concurrency=1 firebase-tests/*.test.mjs`) | **94 passed; 0 failed.** Used an ephemeral config on Auth 19099, Firestore 18080, Storage 19199, hub 14400, logging 14500; UI disabled. Existing processes occupying default ports were identified and left running. |
| `npm run lint` | **Passed.** |
| `npm run typecheck` | **Passed.** |
| `npm run build` | **Passed.** Next.js announced that it loaded `.env.local`; no values were displayed, and that file was not manually inspected or modified. |
| Direct trailing-whitespace/final-newline scan of changed source, test, example, and documentation files | **Passed.** |
| `git diff --check` | Command exited successfully, but the checkout reports all repository files as untracked, so Git has no tracked diff baseline for this check. The direct whitespace scan above is the meaningful source check. |

### Remaining staging blockers

1. No independently verified staging Firebase project, hosting environment, Auth settings, Storage bucket, deployed Rules/indexes, or staging-only identities/IAM grants.
2. No approved staging Brevo sender/account, allowlist recipients, secret-store configuration, or test window. Keep `EMAIL_DELIVERY_MODE=disabled` and schedules paused.
3. App Check provider, route coverage, custom-route verification, and hosted enforcement remain undecided/unimplemented.
4. Verification-service deployment remains optional and is not connected to the current frontend.
5. Distributed rate limiting, proxy trust, WAF/abuse controls, logging/alert ownership, backup destination, and isolated restore rehearsal are not configured or externally verified.
6. Deployment, schedule, and rollback procedures still require explicit owners and staging approval.

**Follow-up verdict: STAGING NOT READY.** Local implementation and validation passed, but hosted staging controls, credentials, provider settings, App Check, infrastructure, and recovery remain unverified. No production-readiness claim is made.
