# Firebase migration inventory

## Active application architecture

The active application has no Supabase SDK/client imports or Supabase-backed route/action fallback. Current operational paths are:

| Workflow | Active Firebase implementation |
|---|---|
| Auth, sessions, membership | `src/app/auth/**`, `src/app/api/auth/**`, `src/lib/firebase/session.ts`, and registration/identity services under `src/services/firebase/`. |
| Profiles and donors | `src/app/account/page.tsx`, `src/app/dashboard/page.tsx`, `src/app/donors/[id]/page.tsx`, `src/services/firestore/profile-operations.ts`, `donor-directory-operations.ts`, and `donors.service.ts`. |
| Donations and private media | `src/services/firestore/donation-operations.ts`, `donation-gallery-operations.ts`, `donations.service.ts`, `src/app/api/donations/**`, `src/app/api/admin/donations/**`, `src/app/api/donors/**/gallery/**`, and Firebase Storage. |
| Blood requests and moderation | `src/services/firestore/request-operations.ts`, `requests.service.ts`, `src/app/blood-requests/**`, `src/app/moderation/requests/page.tsx`, `src/app/actions/**`, and `/admin`. |
| Community text posts | `src/services/firestore/community-operations.ts`, `community.service.ts`, `src/app/actions/community-actions.ts`, and admin review. There is no original report/private-reporter workflow in the inspected source. |
| Notifications | `src/services/firestore/notification-operations.ts`, `notifications.service.ts`, `src/app/actions/notification-actions.ts`, notification pages/stream, `services/notification-worker/`, and the cron proxy. |
| Firebase policy/config | `firestore.rules`, `storage.rules`, `firebase.json`, and `firestore.indexes.json`. |
| Verification | `services/verification/` validates Firebase Auth identity and is separate from the notification worker. |

The four `FIRESTORE_*_ENABLED` variables are `true` in the preserved local environment. The active application does not use them to select a Supabase fallback.

## Dependency classification

| Search surface | Finding |
|---|---|
| `src/`, `services/`, package manifests/lockfiles, Firebase rules/configuration, `.env.example`, and deployment configuration | No active Supabase application dependency or SDK package was found. |
| `firebase-tests/notification-cron-proxy.test.mjs` | One test description mentions “Supabase fallback” to assert that worker errors are surfaced; it contains no Supabase call or package dependency. |
| `tests/browser/` legacy browser mock/harness | Historical Supabase-mocked test fixture. Current `test:e2e`/`test:e2e:firebase` scripts use `tests/firebase-browser/` and local Firebase emulators. The legacy fixture is not an application runtime dependency. |
| `supabase/` | Historical SQL migrations, policies, local metadata, and tests retained as migration evidence. No Supabase CLI command or hosted service was used. |
| Documentation | Current migration and staging documents describe Firebase-only operation. Any other retained historical material must not be used as current operational guidance. |
| Ignored `.env.local` and `supabase/.temp/` | Preserved without printing or changing values. Legacy variable names and local Supabase CLI artifacts may remain; active source no longer reads Supabase credentials. Treat `.temp` contents as potentially sensitive and do not inspect or disclose them. |
| Legacy users/data | Not migrated; no remote export or local export suitable for identity migration was verified. |

No historical SQL, local user files, or `.env.local` values were deleted.

## Data and relationship inventory

The Firebase implementation uses UID-bound `users/{uid}` and `donorProfiles/{uid}` documents; owner-scoped donation records/private proofs and consented gallery records; blood requests with separate private details, matches, donor responses, and moderator assignments; moderated community posts; recipient-scoped `notifications/{uid}/items` and `notificationPreferences/{uid}`; transactional email outbox jobs; normalized email index; availability history; and audit records.

Firestore has no relational foreign keys. A future legacy migration must preserve stable IDs and verify every reference before writing. No copy/backfill is performed by this repository or this task.

## Validation scope

Local test evidence: 81 Firebase Emulator service/Rules/Storage tests, 10 verification-service tests, 2 mocked notification-worker tests, and 11 Firebase browser tests passed. ESLint, TypeScript, and production build passed; the index file contains 44 parsed composite indexes. No hosted Firebase/Supabase service or real email was used.

The Git worktree has no tracked baseline: project files are untracked. Do not interpret an empty `git diff` as evidence that no changes exist. All user files and `.env.local` were preserved.
