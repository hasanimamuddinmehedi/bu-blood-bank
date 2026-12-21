# Firebase-only incident and rollback runbook

## Scope

This runbook is for a future, separately approved Firebase staging deployment. No deployment, rollback, hosted operation, data change, or email delivery has been performed. The active application has no Supabase runtime fallback. Turning a Firestore flag off does not restore Supabase behavior.

## Stop conditions

Pause traffic and notify the environment owner if any of the following occurs:

- The project, bucket, database, app origin, or Auth environment is uncertain.
- Real member, donor, patient, or production data appears in a staging environment.
- A pending/rejected/suspended member reaches an approved-only operation.
- Role escalation, cross-user access, private contact/proof leakage, or notification recipient leakage is observed.
- A donation approval changes the wrong donor's last-donation date or moves it backward.
- A request transition, moderator assignment, notification, or audit event is duplicated or missing.
- The worker repeatedly fails, outbox growth is unexplained, or an email delivery outcome is uncertain.
- Secrets or private data appear in a public response, log, notification preview, URL, or screenshot.

## Immediate containment

1. Stop the test/operator activity and record environment, timestamp, affected synthetic IDs, and a redacted trace ID. Do not record credentials, email addresses, patient details, or payloads.
2. If email or expiry work may be involved, pause the worker scheduler first. Preserve `processing`, `sending`, and `quarantined` outbox states; do not reset or manually resend them.
3. Restrict or stop staging traffic at the hosting/access-control layer. Do not assume disabling a feature flag gives a safe alternate backend.
4. If a Firebase identity may be compromised, use the authorized Firebase procedure to revoke sessions and rotate the affected staging-only credentials.
5. Preserve audit logs, Firestore records, and private Storage objects. Do not delete records, proofs, outbox jobs, or audit evidence as an attempted repair.
6. Notify the staging/security owner, record the failed acceptance gate, and suspend further tests until a reviewed fix and targeted validation are available.

## Rollback strategy

There is no Supabase rollback path. A future rollback must use a previously validated Firebase-only application revision and the same reviewed Firebase schema/rules compatibility:

1. Stop scheduled worker calls and restrict the affected app route/traffic.
2. Identify the last known-good Firebase-only application revision and verify its required rules, indexes, and data schema before switching traffic.
3. Restore the application revision through the approved hosting process. Do not deploy from this document.
4. Keep Firestore and Storage data unchanged unless an authorized restore plan requires recovery. Never copy data automatically back to Supabase.
5. Restore only from a reviewed backup into an isolated recovery target first; verify UID relationships, access rules, audit consistency, Storage privacy, and outbox state before any traffic is redirected.
6. Re-run the Firebase Emulator and approved staging smoke tests, then obtain owner sign-off before restoring traffic or schedules.

Do not set a Firestore feature flag to `false` as a backend fallback. Keep all four flags `true` in the active Firebase-only environment unless a separately reviewed application operation explicitly requires disabling a feature and its consequences are understood.

## Notification/email incident

- Pause the scheduler/worker before investigation.
- Treat provider timeouts and unknown outcomes as possibly delivered; never blindly resend.
- Keep stale `processing`/`sending` jobs quarantined by the worker. Do not reset attempts or job status manually.
- Rotate a compromised worker token, cron secret, or Brevo key in the staging secret store and update only the authorized scheduler/service.
- Review aggregate status and redacted IDs only; do not expose recipient lists or notification contents in diagnostics.
- Resume only after mocked-delivery tests pass and the environment owner approves the narrow operation.

## Recovery prerequisites

Before any staging data is created, the owner must approve a Firestore export/retention plan, Storage proof-object backup/versioning, restore permissions, retention/deletion rules, and a restore rehearsal to an isolated non-production project. No backup or restore operation was performed for this task.

## Exit criteria

Keep the environment paused until the incident record, root cause, reviewed fix, targeted automated tests, privacy checks, Firebase Rules/index validation, and affected workflow re-test are signed off. A staging rollback does not authorize production deployment, legacy-data migration, or live email.
