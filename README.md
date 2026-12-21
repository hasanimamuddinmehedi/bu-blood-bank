# BU Blood Bank

BU Blood Bank is a bilingual university blood-donation and humanitarian community platform initiated by BU CSE Club, Bandarban University. The app preserves its approved emerald, crimson, and gold dashboard design.

## Architecture and migration status

The active application uses Firebase Authentication, Cloud Firestore, Firebase Storage, and Firebase Admin SDK. It has no Supabase runtime dependency or fallback. All four `FIRESTORE_*_ENABLED` values are `true` in the preserved local environment; disabling a migration flag is not a switch back to Supabase.

Registration accepts any valid email address supported by Firebase Authentication. The app does not enforce a university-domain allowlist and does not treat Firebase email verification as proof of university affiliation. Every successful login lands on `/account`; the protected `/admin` route is available only from that Profile page for approved `admin` and `super_admin` accounts.

Account/profile, donation, donor directory and gallery, blood request and matching, community text-post moderation, and recipient-scoped notifications use Firebase. Matching is preliminary coordination, not medical compatibility advice; membership does not establish donor availability or medical eligibility.

The original repository has no community-report/private-reporter workflow. Legacy Supabase users and records have not been migrated; no remote export or access was performed. See [the Firebase-only migration record](./docs/FIREBASE-ONLY-MIGRATION.md), [dependency inventory](./docs/FIREBASE-MIGRATION-INVENTORY.md), and [authorization audit](./docs/FIREBASE-AUTHORIZATION-AUDIT.md).

## Local development

1. Install dependencies:

   ```powershell
   npm install
   ```

2. Create `.env.local` from `.env.example` only if it does not already exist. Preserve existing local values and secrets.

3. Start the local Firebase Auth, Firestore, and Storage emulators:

   ```powershell
   npm run emulators:start
   ```

4. In another terminal, start the app:

   ```powershell
   npm run dev
   ```

Open `http://localhost:3000`. Local browser and Admin SDK traffic must use loopback emulator endpoints. The optional `NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_HOST`, `NEXT_PUBLIC_FIREBASE_FIRESTORE_EMULATOR_HOST`, and `NEXT_PUBLIC_FIREBASE_STORAGE_EMULATOR_HOST` settings allow alternate local ports for isolated tests; non-loopback hosts are rejected by the client and browser test harness.

## Environment variables

The browser needs `NEXT_PUBLIC_SITE_URL`, `NEXT_PUBLIC_FIREBASE_API_KEY`, `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN`, `NEXT_PUBLIC_FIREBASE_PROJECT_ID`, `NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET`, `NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID`, `NEXT_PUBLIC_FIREBASE_APP_ID`, and `NEXT_PUBLIC_FIREBASE_USE_EMULATORS`. These Firebase web-app values are public configuration, not Admin credentials.

The application server needs `FIREBASE_PROJECT_ID`, `FIREBASE_STORAGE_BUCKET`, `FIREBASE_EMULATORS_REQUIRED`, `FIREBASE_AUTH_EMULATOR_HOST`, `FIRESTORE_EMULATOR_HOST`, and `STORAGE_EMULATOR_HOST` for local emulator mode. Outside emulators, use a project-scoped Admin identity through `FIREBASE_CLIENT_EMAIL` and `FIREBASE_PRIVATE_KEY`; never expose these values to client bundles. `FIREBASE_STORAGE_EMULATOR_HOST` is used by local provisioning checks. Registration accepts any valid email address supported by Firebase Authentication; there is no university-domain allowlist.

The verification service uses `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY`, `APP_ORIGIN`, and `PORT`; optional email verification delivery requires the Brevo variables in [its environment example](./services/verification/.env.example). Notification cron proxying requires `CRON_SECRET`, `NOTIFICATION_WORKER_URL`, and `NOTIFICATION_WORKER_TOKEN`. The separate notification worker needs Firebase Admin configuration, a worker token of at least 32 characters, and `BREVO_API_KEY`, `BREVO_SENDER_EMAIL`, and `BREVO_SENDER_NAME` for readiness and email delivery. Keep all secrets in the appropriate local secret store.

All four feature flags—`FIRESTORE_PROFILES_ENABLED`, `FIRESTORE_DONATIONS_ENABLED`, `FIRESTORE_REQUESTS_ENABLED`, and `FIRESTORE_NOTIFICATIONS_ENABLED`—are `true` in the local environment. The Firebase-only app does not use them to select a Supabase fallback.

## Validation

```powershell
npm test
npm run test:e2e:firebase
npm run lint
npm run typecheck
npm run build
```

These commands use local Firebase emulators and mocked email delivery; they do not deploy or access hosted Firebase/Supabase services. Emulator tests require Java. For the emulator-only Super Admin browser test account utility, see `scripts/provision-emulator-super-admin.mjs`; it requires a pre-created, enabled, email-verified Auth Emulator user and never sets or reads a password.

## Safety and deployment

- Firestore and Storage Rules do not authorize Admin SDK operations; each privileged service checks the verified session, current membership, role, ownership, assignment, and allowed transition.
- Patient/requester details, donor contact information, donation proof, and recipient notifications are private.
- Supabase SQL and old Supabase-mocked browser files are retained only as historical migration/test references. Do not use them to connect to or modify a remote project.
- Firebase production configuration, rules/index deployment, hosting, scheduled worker operations, backups, and legacy-account/data migration require a separate deployment review. No deployment or remote migration has been performed.
