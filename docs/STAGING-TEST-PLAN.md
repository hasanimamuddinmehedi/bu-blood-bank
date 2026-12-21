# Firebase-only staging test plan

## Scope and evidence labels

This is a future staging checklist, not evidence that staging was run. No hosted project was accessed and no deployment or real email is authorized. The current local application uses Firebase only; Supabase is not an alternate backend.

Report evidence as **unit/service**, **Firebase Emulator**, **browser**, **local integration**, **staging**, or **production**. Never describe emulator or mocked tests as staging evidence. Production tests are outside the scope of this plan.

## Prerequisites

Before a separately approved staging run:

1. Confirm the dedicated staging Firebase project ID, app origin, region, Firestore database, Storage bucket, and service identities with the owner.
2. Verify hosted configuration contains no `demo-*` project IDs or emulator endpoints; keep `NEXT_PUBLIC_FIREBASE_USE_EMULATORS=false`.
3. Deploy reviewed Firestore Rules, Storage Rules, and indexes only through separately authorized change control.
4. Use synthetic identities and non-sensitive fixtures. Do not use member, donor, patient, or production data.
5. Begin with worker delivery mocked and schedulers paused. Any live Brevo send requires separate approval, a controlled owned inbox, a verified sender, and a bounded test window.
6. Create an elevated staging identity only through an approved, audited provisioning action. The local `scripts/provision-emulator-super-admin.mjs` refuses hosted projects and is not a staging tool.
7. Confirm a tested backup/restore plan and Firebase-only rollback revision. Feature flags do not switch to Supabase.

Local validation commands:

```powershell
npm test
npm run test:e2e:firebase
npm run lint
npm run typecheck
npm run build
```

Use Firebase Emulators and mocked email only. Keep the four local Firestore feature flags enabled.

## Authentication and membership

| Case | Expected result |
|---|---|
| Registration and email verification | Firebase Auth creates one identity; server provisions a UID-matched least-privilege `member`/`pending` profile. Client-supplied role, UID, or membership state is ignored/rejected. |
| Duplicate normalized email | No duplicate profile or email-index mapping is created. |
| Login, logout, session expiry/revocation | Only verified Firebase sessions authorize protected routes; sign-out clears/revokes the session as implemented. |
| Pending, rejected, suspended | Operations requiring approved membership are denied by server-side checks. |
| Admin, moderator, Super Admin | Role is read from the current Firestore profile. Admin operations enforce hierarchy and current membership; moderators require the existing assignment policy. |
| Account recovery | Password reset uses Firebase Auth. Never transfer Supabase password hashes. |

## Profiles, donors, donations, and media

- Verify owner-scoped profile read/update and allow-listed fields; reject role, membership, email-verification, and UID forgery.
- Verify pending members cannot read/change approved-only donor details; rejected/suspended accounts cannot mutate donor preferences.
- Verify donor directory DTOs omit phone, email, private preferences, and medical eligibility. Hidden profiles remain owner-only.
- Verify donor gallery reads require approved visible donor status, photo ownership, and explicit consent; proof objects remain private.
- Verify donation submission idempotency, private proof access, administrator-only review, no self-review, audit records, and transactional last-donation-date updates that never move backward.

## Requests, matching, and moderation

- Verify request creation, owner reads/updates/cancellation, moderator assignment/authorization, status transitions, audit history, and private patient/requester details.
- Verify public request views contain no private contact details and donors cannot read unrelated donor contact information.
- Exercise the existing donor filters and ordering only. Matching is preliminary coordination, not blood compatibility, donor availability, or medical eligibility advice.
- Verify overdue-request expiry is token-protected, dry-run by default, idempotent, audited, and stages deduplicated participant notifications. Confirm expiry does not remove notifications with active outbox jobs.
- Confirm moderator assignment and private access follow the existing authorization policy; an unassigned moderator cannot access another request's private data.

## Community

- Verify text-post creation starts in the existing moderation state; pending content is not visible in member feeds.
- Verify only authorized admins can review a post, authors cannot review their own posts, and changes/audit/notifications are idempotent.
- The repository source has no community-report/private-reporter feature. Do not test or claim a report workflow that does not exist.

## Notifications and worker

- Verify recipient-only listing, unread counts, read/dismiss actions, preferences, localized copy, stream/reconnect behavior, and no cross-recipient access.
- Verify outbox creation is deduplicated and respects global/category email preferences.
- Before delivery, verify the worker transaction rereads the Firebase Auth identity, current member profile, notification, and current email preferences. An opt-out committed before send authorization must skip delivery.
- Verify one concurrent claim sends once, retryable outcomes use bounded backoff, permanent/uncertain outcomes are not blindly retried, and stale jobs are quarantined.
- Verify `/healthz` and `/livez` are liveness only; `/readyz` requires Firebase Admin configuration, Firestore connectivity, a sufficiently long worker token, and valid Brevo configuration.
- Verify `/process` and `/expire` reject missing/invalid bearer tokens. `/expire` defaults to dry-run; only an approved scheduler may request `dryRun=false`.
- Keep live delivery disabled unless a separate email test is explicitly approved. Test providers must be mocked.

## Stop and acceptance criteria

Stop on any privacy leak, unexpected role/status, duplicate/lost operation, uncertain email result, incorrect donor history, cross-user access, rules/index failure, or unexpected external network request. Preserve logs and records while investigating; do not reset/clean data.

Staging acceptance requires all applicable Firebase Emulator, Rules, Storage Rules, service, browser, worker, lint, type, build, and index checks to pass; a synthetic-only staging run; reviewed secrets and hosting; tested backups/rollback; and owner sign-off. Passing local tests alone is not staging or production readiness.
