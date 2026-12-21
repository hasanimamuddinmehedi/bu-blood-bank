# Firebase staging environment template

This is a placeholder worksheet, not a dotenv file. It is not approval to create or access a staging project, deploy services, or send email. Use only after a separate deployment review and approved staging project/secret-manager access. Do not copy real values into this file.

## Web application

```text
NEXT_PUBLIC_SITE_URL=https://<approved-staging-hostname>
NEXT_PUBLIC_FIREBASE_API_KEY=<staging-web-app-public-api-key>
NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=<staging-auth-domain>
NEXT_PUBLIC_FIREBASE_PROJECT_ID=<staging-firebase-project-id>
NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET=<staging-storage-bucket>
NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID=<staging-sender-id>
NEXT_PUBLIC_FIREBASE_APP_ID=<staging-web-app-id>
NEXT_PUBLIC_FIREBASE_USE_EMULATORS=false
NEXT_PUBLIC_VERIFICATION_API_URL=<approved-staging-verification-endpoint>

FIREBASE_PROJECT_ID=<staging-firebase-project-id>
FIREBASE_CLIENT_EMAIL=<server-only-staging-service-identity>
FIREBASE_PRIVATE_KEY=<server-only-staging-private-key-secret-reference>
FIREBASE_STORAGE_BUCKET=<staging-storage-bucket>
FIREBASE_EMULATORS_REQUIRED=false

FIRESTORE_PROFILES_ENABLED=false
FIRESTORE_DONATIONS_ENABLED=false
FIRESTORE_REQUESTS_ENABLED=false
FIRESTORE_NOTIFICATIONS_ENABLED=false

CRON_SECRET=<unique-staging-scheduler-secret-reference>
NOTIFICATION_WORKER_URL=https://<approved-staging-worker-host>
NOTIFICATION_WORKER_TOKEN=<worker-token-secret-reference>
```

## Notification worker

```text
PORT=<platform-assigned-port>
FIREBASE_PROJECT_ID=<staging-firebase-project-id>
FIREBASE_CLIENT_EMAIL=<staging-worker-service-identity>
FIREBASE_PRIVATE_KEY=<staging-worker-private-key-secret-reference>
FIRESTORE_EMULATOR_HOST=<unset-in-staging>
FIREBASE_AUTH_EMULATOR_HOST=<unset-in-staging>
NOTIFICATION_WORKER_TOKEN=<same-secret-as-app-worker-token>
BREVO_API_KEY=<staging-only-key-after-email-approval>
BREVO_SENDER_EMAIL=<approved-staging-sender>
BREVO_SENDER_NAME=BU Blood Bank Staging
```

## Verification service

```text
PORT=<platform-assigned-port>
APP_ORIGIN=https://<approved-staging-hostname>
FIREBASE_PROJECT_ID=<staging-firebase-project-id>
FIREBASE_CLIENT_EMAIL=<verification-service-staging-identity>
FIREBASE_PRIVATE_KEY=<verification-service-private-key-secret-reference>
BREVO_API_KEY=<separate-staging-only-key-after-email-approval>
BREVO_SENDER_EMAIL=<approved-staging-sender>
BREVO_SENDER_NAME=BU Blood Bank Staging
```

## Safety rules

- Keep all four feature flags `false` until a separate staging review authorizes enabling them. Their `true` values in local `.env.local` apply only to the locally validated app configuration.
- Keep all private values in the appropriate secret manager. Never place private keys, worker tokens, or cron secrets in `NEXT_PUBLIC_*`, source files, URLs, or logs.
- Use separate Firebase identities for the application, notification worker, and verification service.
- Keep emulator hosts unset only after an operator confirms the exact isolated staging Firebase project and deployment target.
- `.invalid` email addresses are fixtures only; email delivery is not authorized by this worksheet.
