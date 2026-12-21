import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { after, test } from "node:test";
import {
  expireOverdueBloodRequests,
  expireNotifications,
  processPendingJobs,
} from "../services/notification-worker/src/processor.mjs";

const requireWorkerDependency = createRequire(
  new URL("../services/notification-worker/package.json", import.meta.url),
);
const { deleteApp, initializeApp } = requireWorkerDependency("firebase-admin/app");
const { getFirestore, Timestamp } = requireWorkerDependency("firebase-admin/firestore");
const { createNotificationWorkerServer, workerConfiguration } = await import(
  "../services/notification-worker/src/server.mjs",
);

if (!process.env.FIRESTORE_EMULATOR_HOST) {
  throw new Error("Notification worker tests require the Firestore Emulator.");
}
const projectId = process.env.GCLOUD_PROJECT || "demo-bu-blood-bank";
if (projectId !== "demo-bu-blood-bank") {
  throw new Error(`Notification worker tests refuse non-demo Firebase project ${projectId}.`);
}

const app = initializeApp({ projectId }, `notification-worker-tests-${randomUUID()}`);
const db = getFirestore(app);
const prefix = randomUUID().replaceAll("-", "");
const createdUids = new Set();
const createdOutboxIds = new Set();
const createdNotificationPaths = new Set();
const createdRequestIds = new Set();

async function getTrustedIdentity(uid) {
  return {
    id: uid,
    email: `${uid}@example.invalid`,
    emailVerified: true,
    disabled: false,
  };
}

function outboxId(uid, notificationId) {
  return createHash("sha256")
    .update(`notification-email:${uid}:${notificationId}`)
    .digest("hex");
}

async function seedJob(
  label,
  status = "pending",
  sharedUid = null,
  {
    type = "request",
    title = "Test",
    metadata = {},
    membershipStatus = "approved",
    preferences = {
      emailEnabled: true,
      bloodRequestEnabled: true,
      donationEnabled: true,
      communityEnabled: true,
    },
  } = {},
) {
  const uid = sharedUid ?? `${prefix}-${label}`;
  const notificationId = createHash("sha256").update(`${prefix}:${label}`).digest("hex");
  const notificationPath = `notifications/${uid}/items/${notificationId}`;
  const id = outboxId(uid, notificationId);
  createdUids.add(uid);
  createdOutboxIds.add(id);
  createdNotificationPaths.add(notificationPath);
  await Promise.all([
    db.collection("users").doc(uid).set({
      email: `${uid}@example.invalid`,
      emailVerified: true,
      emailVerificationSource: "firebase",
      membershipStatus,
    }),
    db.doc(notificationPath).set({
      userId: uid,
      type,
      title,
      message: "Test",
      metadata,
      isRead: false,
      isDismissed: false,
      createdAt: Timestamp.now(),
      expiresAt: Timestamp.fromMillis(Date.now() - 1),
    }),
    db.collection("notificationEmailOutbox").doc(id).set({
      userId: uid,
      notificationPath,
      status,
      attempts: 0,
      nextAttemptAt: Timestamp.fromMillis(Date.now() - 1000),
      processingStartedAt: null,
      providerMessageId: null,
      lastError: null,
      createdAt: Timestamp.now(),
      updatedAt: Timestamp.now(),
    }),
    db.collection("notificationPreferences").doc(uid).set(preferences),
  ]);
  return { uid, notificationId, notificationPath, id };
}

after(async () => {
  const audits = await db.collection("auditLogs")
    .where("entityType", "==", "blood_request")
    .get();
  await Promise.all([
    ...[...createdUids].flatMap((uid) => [
      db.collection("users").doc(uid).delete(),
      db.collection("notificationPreferences").doc(uid).delete(),
    ]),
    ...[...createdOutboxIds].map((id) =>
      db.collection("notificationEmailOutbox").doc(id).delete()),
    ...[...createdNotificationPaths].map((path) => db.doc(path).delete()),
    ...audits.docs
      .filter((document) => createdRequestIds.has(document.get("entityId")))
      .map((document) => document.ref.delete()),
    ...[...createdRequestIds].map((id) => db.collection("bloodRequests").doc(id).delete()),
  ]);
  const [matches, assignments] = await Promise.all([
    db.collection("bloodRequestMatches").get(),
    db.collection("moderatorAssignments").get(),
  ]);
  await Promise.all([
    ...matches.docs
      .filter((document) => createdRequestIds.has(document.get("requestId")))
      .map((document) => document.ref.delete()),
    ...assignments.docs
      .filter((document) => createdRequestIds.has(document.get("requestId")))
      .map((document) => document.ref.delete()),
  ]);
  await deleteApp(app);
});

test("worker readiness requires explicit email mode and rejects incomplete or malformed configuration", () => {
  const valid = {
    FIREBASE_PROJECT_ID: "bu-blood-bank-staging",
    APP_ORIGIN: "https://bu.example",
    FIREBASE_CLIENT_EMAIL: "worker@example.invalid",
    FIREBASE_PRIVATE_KEY: "synthetic-test-private-key",
    NOTIFICATION_WORKER_TOKEN: "x".repeat(32),
    EMAIL_DELIVERY_MODE: "test",
    EMAIL_RECIPIENT_ALLOWLIST: "authorized@example.invalid",
    EMAIL_TEST_PROJECT_ID: "bu-blood-bank-staging",
    EMAIL_LIVE_SENDS_ENABLED: "false",
    BREVO_API_KEY: "synthetic-test-api-key",
    BREVO_SENDER_EMAIL: "notifications@example.invalid",
    BREVO_SENDER_NAME: "BU Blood Bank",
  };
  assert.deepEqual(workerConfiguration(valid), {
    firebaseAdminConfigured: true,
    workerTokenConfigured: true,
    emailDeliveryMode: "test",
    emailDeliveryConfigured: true,
    emailProviderConfigured: true,
  });
  assert.equal(workerConfiguration({
    ...valid,
    BREVO_SENDER_EMAIL: "not-an-email",
  }).emailProviderConfigured, false);
  assert.equal(workerConfiguration({
    ...valid,
    BREVO_SENDER_NAME: "   ",
  }).emailProviderConfigured, false);
  assert.equal(workerConfiguration({
    ...valid,
    BREVO_API_KEY: "   ",
  }).emailProviderConfigured, false);
  assert.equal(workerConfiguration({
    ...valid,
    FIREBASE_PRIVATE_KEY: "  ",
  }).firebaseAdminConfigured, false);
});

test("notification outbox claim is transactional across concurrent processors", async () => {
  const job = await seedJob("concurrent");
  let deliveries = 0;
  const deliver = async (recipient) => {
    deliveries += 1;
    assert.equal(recipient.email, `${job.uid}@example.invalid`);
    return { kind: "accepted", messageId: "mock-provider-id" };
  };
  const results = await Promise.all([
    processPendingJobs({ db, deliver, getTrustedIdentity, limit: 10, userId: job.uid }),
    processPendingJobs({ db, deliver, getTrustedIdentity, limit: 10, userId: job.uid }),
  ]);

  assert.equal(deliveries, 1);
  assert.equal(results.reduce((sum, result) => sum + result.sent, 0), 1);
  const saved = await db.collection("notificationEmailOutbox").doc(job.id).get();
  assert.equal(saved.get("status"), "sent");
  assert.equal(saved.get("attempts"), 1);
  assert.equal(saved.get("providerMessageId"), "mock-provider-id");
});

test("delivery rechecks the current global and category email preferences", async () => {
  const enabledJob = await seedJob("enabled-at-delivery");
  let enabledDeliveries = 0;
  await processPendingJobs({
    db,
    getTrustedIdentity,
    userId: enabledJob.uid,
    deliver: async () => {
      enabledDeliveries += 1;
      return { kind: "accepted", messageId: "mock-enabled" };
    },
  });
  assert.equal(enabledDeliveries, 1);
  assert.equal(
    (await db.collection("notificationEmailOutbox").doc(enabledJob.id).get()).get("status"),
    "sent",
  );

  const optedOutJob = await seedJob("disabled-after-enqueue");
  await db.collection("notificationPreferences").doc(optedOutJob.uid).update({
    emailEnabled: false,
  });
  let optedOutDeliveries = 0;
  const optedOutSummary = await processPendingJobs({
    db,
    getTrustedIdentity,
    userId: optedOutJob.uid,
    deliver: async () => {
      optedOutDeliveries += 1;
      return { kind: "accepted", messageId: "must-not-send" };
    },
  });
  assert.equal(optedOutDeliveries, 0);
  assert.equal(optedOutSummary.skipped, 1);
  const optedOut = await db.collection("notificationEmailOutbox").doc(optedOutJob.id).get();
  assert.equal(optedOut.get("status"), "skipped");
  assert.equal(optedOut.get("lastError"), "email_opted_out");

  const categoryJob = await seedJob("category-disabled-after-enqueue");
  await db.collection("notificationPreferences").doc(categoryJob.uid).update({
    bloodRequestEnabled: false,
  });
  let categoryDeliveries = 0;
  await processPendingJobs({
    db,
    getTrustedIdentity,
    userId: categoryJob.uid,
    deliver: async () => {
      categoryDeliveries += 1;
      return { kind: "accepted", messageId: "must-not-send" };
    },
  });
  assert.equal(categoryDeliveries, 0);
  const categorySkipped = await db.collection("notificationEmailOutbox").doc(categoryJob.id).get();
  assert.equal(categorySkipped.get("status"), "skipped");
  assert.equal(categorySkipped.get("lastError"), "notification_category_disabled");
});

test("unavailable and unverified recipients are skipped without sending", async () => {
  const missingProfileJob = await seedJob("missing-profile");
  await db.collection("users").doc(missingProfileJob.uid).delete();
  const missingProfileResult = await processPendingJobs({
    db,
    getTrustedIdentity,
    userId: missingProfileJob.uid,
    deliver: async () => {
      assert.fail("An unavailable recipient must not receive delivery.");
    },
  });
  assert.equal(missingProfileResult.skipped, 1);
  assert.equal(
    (await db.collection("notificationEmailOutbox").doc(missingProfileJob.id).get()).get("lastError"),
    "recipient_unavailable",
  );

  const unverifiedJob = await seedJob("disabled-auth-account");
  const unverifiedResult = await processPendingJobs({
    db,
    getTrustedIdentity: async (uid) => ({
      ...(await getTrustedIdentity(uid)),
      disabled: true,
    }),
    userId: unverifiedJob.uid,
    deliver: async () => {
      assert.fail("A disabled Auth account must not receive delivery.");
    },
  });
  assert.equal(unverifiedResult.skipped, 1);
  assert.equal(
    (await db.collection("notificationEmailOutbox").doc(unverifiedJob.id).get()).get("lastError"),
    "recipient_unavailable",
  );
});

for (const [title, membershipStatus] of [
  ["Membership application received", "pending"],
  ["Membership approved", "approved"],
  ["Membership rejected", "rejected"],
  ["Membership suspended", "suspended"],
  ["Membership restored", "approved"],
  ["Membership status updated", "pending"],
]) {
  test(`membership email event "${title}" is delivered only for its current status`, async () => {
    const label = title.toLowerCase().replace(/[^a-z0-9_-]/g, "-");
    const job = await seedJob(`membership-${label}`, "pending", null, {
      type: "membership",
      title,
      metadata: { status: membershipStatus },
      membershipStatus,
    });
    let deliveryCount = 0;
    const result = await processPendingJobs({
      db,
      getTrustedIdentity,
      userId: job.uid,
      deliver: async () => {
        deliveryCount += 1;
        return { kind: "accepted", messageId: `mock-${title}` };
      },
    });

    assert.equal(result.sent, 1);
    assert.equal(deliveryCount, 1);
    assert.equal(
      (await db.collection("notificationEmailOutbox").doc(job.id).get()).get("status"),
      "sent",
    );
    const duplicate = await processPendingJobs({
      db,
      getTrustedIdentity: async () => assert.fail("a sent lifecycle event must not be revalidated"),
      userId: job.uid,
      deliver: async () => assert.fail("a sent lifecycle event must not be delivered twice"),
    });
    assert.equal(duplicate.sent, 0);
    assert.equal(deliveryCount, 1);
  });
}

test("stale, unsupported, and unapproved non-membership events are never delivered", async () => {
  const stale = await seedJob("membership-stale", "pending", null, {
    type: "membership",
    title: "Membership application received",
    metadata: { status: "pending" },
    membershipStatus: "approved",
  });
  const unsupported = await seedJob("membership-unsupported", "pending", null, {
    type: "membership",
    title: "New membership application",
    metadata: { status: "pending" },
    membershipStatus: "approved",
  });
  const unapprovedRequest = await seedJob("unapproved-request", "pending", null, {
    type: "request",
    membershipStatus: "pending",
  });
  for (const [job, reason] of [
    [stale, "membership_status_changed"],
    [unsupported, "membership_event_unsupported"],
    [unapprovedRequest, "recipient_not_eligible"],
  ]) {
    const result = await processPendingJobs({
      db,
      getTrustedIdentity,
      userId: job.uid,
      deliver: async () => assert.fail("ineligible event must not be sent"),
    });
    assert.equal(result.skipped, 1);
    const saved = await db.collection("notificationEmailOutbox").doc(job.id).get();
    assert.equal(saved.get("status"), "skipped");
    assert.equal(saved.get("lastError"), reason);
  }
});

test("outbox retries are bounded and permanent/uncertain errors are not resent", async () => {
  const retryJob = await seedJob("retry");
  let retries = 0;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    await processPendingJobs({
      db,
      getTrustedIdentity,
      deliver: async () => {
        retries += 1;
        return { kind: "retryable", code: "provider_rate_limited" };
      },
      now: Timestamp.fromMillis(Date.now() + attempt * 24 * 60 * 60 * 1000),
      userId: retryJob.uid,
    });
  }
  assert.equal(retries, 5);
  let saved = await db.collection("notificationEmailOutbox").doc(retryJob.id).get();
  assert.equal(saved.get("status"), "failed");
  assert.equal(saved.get("attempts"), 5);
  assert.equal(saved.get("lastError"), "provider_rate_limited");

  const permanentJob = await seedJob("permanent");
  let permanentCalls = 0;
  await processPendingJobs({
    db,
    getTrustedIdentity,
    deliver: async () => {
      permanentCalls += 1;
      return { kind: "failed", code: "provider_outcome_uncertain" };
    },
    userId: permanentJob.uid,
  });
  saved = await db.collection("notificationEmailOutbox").doc(permanentJob.id).get();
  assert.equal(saved.get("status"), "failed");
  await processPendingJobs({
    db,
    getTrustedIdentity,
    deliver: async () => {
      permanentCalls += 1;
      return { kind: "accepted", messageId: "must-not-send" };
    },
    userId: permanentJob.uid,
  });
  assert.equal(permanentCalls, 1);
});

test("stale processing jobs are quarantined instead of delivered again after restart", async () => {
  const job = await seedJob("stale", "processing");
  await db.collection("notificationEmailOutbox").doc(job.id).update({
    processingStartedAt: Timestamp.fromMillis(Date.now() - 21 * 60 * 1000),
    workerId: "previous-worker",
    attempts: 1,
  });
  let deliveries = 0;
  await processPendingJobs({
    db,
    getTrustedIdentity,
    userId: job.uid,
    deliver: async () => {
      deliveries += 1;
      return { kind: "accepted", messageId: "duplicate" };
    },
  });
  const saved = await db.collection("notificationEmailOutbox").doc(job.id).get();
  assert.equal(deliveries, 0);
  assert.equal(saved.get("status"), "quarantined");
  assert.equal(saved.get("lastError"), "delivery_outcome_uncertain");
});

test("notification delivery rejects stale or unverified Firebase email identities", async () => {
  let deliveries = 0;
  for (const [label, identity] of [
    ["identity-mismatch", (uid) => ({
      id: uid,
      email: `changed-${uid}@example.invalid`,
      emailVerified: true,
    })],
    ["unverified-identity", (uid) => ({
      id: uid,
      email: `${uid}@example.invalid`,
      emailVerified: false,
    })],
  ]) {
    const job = await seedJob(label);
    await processPendingJobs({
      db,
      userId: job.uid,
      getTrustedIdentity: async (uid) => identity(uid),
      deliver: async () => {
        deliveries += 1;
        return { kind: "accepted", messageId: "must-not-send" };
      },
    });
    const saved = await db.collection("notificationEmailOutbox").doc(job.id).get();
    assert.equal(saved.get("status"), "skipped");
    assert.equal(saved.get("lastError"), "recipient_not_eligible");
  }
  assert.equal(deliveries, 0);
});

test("worker health separates liveness from emulator-backed readiness and protects expiry", async () => {
  const testToken = "local-emulator-worker-token-1234567890";
  const logs = [];
  const server = createNotificationWorkerServer({
    getDb: () => db,
    token: testToken,
    configuration: {
      firebaseAdminConfigured: true,
      workerTokenConfigured: true,
      emailDeliveryMode: "test",
      emailDeliveryConfigured: true,
      emailProviderConfigured: true,
    },
    deliver: async () => ({ kind: "accepted", messageId: "mock" }),
    getTrustedIdentity,
    logger: {
      info: (entry) => logs.push(entry),
      error: (entry) => logs.push(entry),
    },
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  try {
    const [live, ready] = await Promise.all([
      fetch(`${baseUrl}/healthz`),
      fetch(`${baseUrl}/readyz`),
    ]);
    assert.equal(live.status, 200);
    assert.deepEqual(await live.json(), { status: "ok" });
    assert.equal(ready.status, 200);
    const readyBody = await ready.json();
    assert.equal(readyBody.status, "ready");
    assert.equal(readyBody.emailDeliveryMode, "test");
    assert.deepEqual(readyBody.checks, {
      firebaseAdmin: true,
      workerToken: true,
      emailDelivery: true,
      emailProvider: true,
      firestore: true,
    });

    const unauthenticatedExpiry = await fetch(`${baseUrl}/expire?dryRun=false`, {
      method: "POST",
    });
    assert.equal(unauthenticatedExpiry.status, 401);
    const missingConfigurationServer = createNotificationWorkerServer({
      getDb: () => {
        throw new Error("invalid processing must not initialize Firebase");
      },
      token: testToken,
      configuration: {
        firebaseAdminConfigured: true,
        workerTokenConfigured: true,
        emailDeliveryMode: "invalid",
        emailDeliveryConfigured: false,
        emailProviderConfigured: false,
      },
    });
    await new Promise((resolve) => missingConfigurationServer.listen(0, "127.0.0.1", resolve));
    try {
      const notReady = await fetch(
        `http://127.0.0.1:${missingConfigurationServer.address().port}/readyz`,
      );
      assert.equal(notReady.status, 503);
      assert.equal((await notReady.json()).checks.emailDelivery, false);

      const invalidProcess = await fetch(
        `http://127.0.0.1:${missingConfigurationServer.address().port}/process`,
        {
          method: "POST",
          headers: { authorization: `Bearer ${testToken}` },
        },
      );
      assert.equal(invalidProcess.status, 503);
      assert.deepEqual(await invalidProcess.json(), {
        error: "email_delivery_configuration_invalid",
      });
    } finally {
      await new Promise((resolve, reject) => missingConfigurationServer.close((error) =>
        error ? reject(error) : resolve(),
      ));
    }

    const authorizedDryRun = await fetch(`${baseUrl}/expire?dryRun=true&limit=1`, {
      method: "POST",
      headers: { authorization: `Bearer ${testToken}` },
    });
    assert.equal(authorizedDryRun.status, 200);
    assert.equal((await authorizedDryRun.json()).bloodRequests.expired, 0);
    assert.equal(logs.length, 1);
    assert.equal(logs[0].includes("@"), false);

    let deliveryCalled = false;
    const disabledServer = createNotificationWorkerServer({
      getDb: () => {
        throw new Error("disabled processing must not initialize Firebase");
      },
      token: testToken,
      configuration: {
        firebaseAdminConfigured: true,
        workerTokenConfigured: true,
        emailDeliveryMode: "disabled",
        emailDeliveryConfigured: true,
        emailProviderConfigured: false,
      },
      deliver: async () => {
        deliveryCalled = true;
        return { kind: "accepted", messageId: "unexpected" };
      },
    });
    await new Promise((resolve) => disabledServer.listen(0, "127.0.0.1", resolve));
    try {
      const disabledProcess = await fetch(
        `http://127.0.0.1:${disabledServer.address().port}/process`,
        {
          method: "POST",
          headers: { authorization: `Bearer ${testToken}` },
        },
      );
      assert.equal(disabledProcess.status, 503);
      assert.deepEqual(await disabledProcess.json(), { error: "email_delivery_disabled" });
      assert.equal(deliveryCalled, false);
    } finally {
      await new Promise((resolve, reject) => disabledServer.close((error) =>
        error ? reject(error) : resolve(),
      ));
    }
  } finally {
    await new Promise((resolve, reject) => server.close((error) =>
      error ? reject(error) : resolve(),
    ));
  }
});

test("expiration supports dry run and skips notifications with active outbox jobs", async () => {
  const uid = `${prefix}-expiration`;
  const activeJob = await seedJob("active", "pending", uid);
  const processingJob = await seedJob("processing-active", "processing", uid);
  const standalone = await seedJob("standalone", "sent", uid);
  const dryRun = await expireNotifications({ db, dryRun: true, notificationUid: uid });
  assert.equal(dryRun.scanned, 3);
  assert.equal(dryRun.skippedActiveOutbox, 2);
  assert.ok(dryRun.wouldDelete >= 1);
  assert.equal((await db.doc(standalone.notificationPath).get()).exists, true);

  const result = await expireNotifications({ db, dryRun: false, notificationUid: uid });
  assert.equal(result.deleted, 1);
  assert.equal((await db.doc(activeJob.notificationPath).get()).exists, true);
  assert.equal((await db.doc(processingJob.notificationPath).get()).exists, true);
  assert.equal((await db.doc(standalone.notificationPath).get()).exists, false);
  assert.equal((await db.collection("notificationEmailOutbox").doc(activeJob.id).get()).exists, true);
});

test("overdue blood requests expire idempotently and notify request participants", async () => {
  const requestId = randomUUID();
  const requesterUid = `${prefix}-expiry-owner`;
  const donorUid = `${prefix}-expiry-donor`;
  const moderatorUid = `${prefix}-expiry-moderator`;
  const now = Timestamp.now();
  const due = Timestamp.fromMillis(now.toMillis() - 60_000);
  const requestRef = db.collection("bloodRequests").doc(requestId);
  createdRequestIds.add(requestId);
  [requesterUid, donorUid, moderatorUid].forEach((uid) => {
    createdUids.add(uid);
    const notificationId = createHash("sha256")
      .update(`blood-request-status:${requestId}:expired:${uid}`)
      .digest("hex");
    const notificationPath = `notifications/${uid}/items/${notificationId}`;
    createdNotificationPaths.add(notificationPath);
    createdOutboxIds.add(outboxId(uid, notificationId));
  });
  await Promise.all([
    ...[requesterUid, donorUid, moderatorUid].map((uid) =>
      db.collection("users").doc(uid).set({
        email: `${uid}@example.invalid`,
        emailVerified: true,
        emailVerificationSource: "firebase",
      }),
    ),
    db.collection("notificationPreferences").doc(requesterUid).set({
      emailEnabled: true,
      bloodRequestEnabled: true,
      inAppEnabled: true,
    }),
    requestRef.set({
      requesterId: requesterUid,
      status: "pending_review",
      neededBy: due,
      reviewedAt: null,
      reviewedBy: null,
      expiredAt: null,
      createdAt: due,
      updatedAt: due,
    }),
    db.collection("bloodRequestMatches").doc(`${requestId}_${donorUid}`).set({
      requestId,
      donorId: donorUid,
      isActive: true,
    }),
    db.collection("moderatorAssignments").doc(`${requestId}_${moderatorUid}`).set({
      requestId,
      moderatorId: moderatorUid,
    }),
  ]);

  const dryRun = await expireOverdueBloodRequests({ db, dryRun: true, now });
  assert.ok(dryRun.wouldExpire >= 1);
  assert.equal((await requestRef.get()).get("status"), "pending_review");

  const result = await expireOverdueBloodRequests({ db, dryRun: false, now });
  assert.equal(result.expired, 1);
  assert.equal(result.notificationsProcessed, 1);
  const expired = await requestRef.get();
  assert.equal(expired.get("status"), "expired");
  assert.equal(expired.get("expiredAt").toMillis(), now.toMillis());
  assert.equal(expired.get("reviewedAt").toMillis(), now.toMillis());
  assert.equal(expired.get("expirationNotificationsPending"), false);
  assert.equal(
    (await db.collection("bloodRequestMatches").doc(`${requestId}_${donorUid}`).get())
      .get("isActive"),
    false,
  );
  const expirationAudit = await db.collection("auditLogs")
    .where("entityId", "==", requestId)
    .where("action", "==", "blood_request_expired")
    .get();
  assert.equal(expirationAudit.size, 1);
  for (const uid of [requesterUid, donorUid, moderatorUid]) {
    const notices = await db.collection("notifications").doc(uid).collection("items")
      .where("relatedEntityId", "==", requestId).get();
    assert.equal(notices.size, 1);
    assert.equal(notices.docs[0].get("title"), "Blood request expired");
  }
  const requesterNoticeId = createHash("sha256")
    .update(`blood-request-status:${requestId}:expired:${requesterUid}`)
    .digest("hex");
  const requesterOutbox = await db.collection("notificationEmailOutbox")
    .doc(outboxId(requesterUid, requesterNoticeId)).get();
  assert.equal(requesterOutbox.get("status"), "pending");

  const repeated = await expireOverdueBloodRequests({ db, dryRun: false, now });
  assert.equal(repeated.expired, 0);
  assert.equal(repeated.notificationsProcessed, 0);
  assert.equal((await db.collection("notifications").doc(requesterUid).collection("items")
    .where("relatedEntityId", "==", requestId).get()).size, 1);
});

test("request expiration retries pending participant notifications after a prior transition", async () => {
  const requestId = randomUUID();
  const requesterUid = `${prefix}-expiry-retry`;
  const requestRef = db.collection("bloodRequests").doc(requestId);
  createdRequestIds.add(requestId);
  createdUids.add(requesterUid);
  const notificationId = createHash("sha256")
    .update(`blood-request-status:${requestId}:expired:${requesterUid}`)
    .digest("hex");
  createdNotificationPaths.add(`notifications/${requesterUid}/items/${notificationId}`);
  await Promise.all([
    db.collection("users").doc(requesterUid).set({
      email: `${requesterUid}@example.invalid`,
      emailVerified: true,
      emailVerificationSource: "firebase",
    }),
    requestRef.set({
      requesterId: requesterUid,
      status: "expired",
      neededBy: Timestamp.fromMillis(Date.now() - 60_000),
      reviewedAt: Timestamp.now(),
      reviewedBy: null,
      expiredAt: Timestamp.now(),
      expirationNotificationsPending: true,
      createdAt: Timestamp.now(),
      updatedAt: Timestamp.now(),
    }),
  ]);

  const result = await expireOverdueBloodRequests({ db, dryRun: false });
  assert.equal(result.expired, 0);
  assert.equal(result.notificationsProcessed, 1);
  assert.equal((await requestRef.get()).get("expirationNotificationsPending"), false);
  assert.equal((await db.collection("notifications").doc(requesterUid).collection("items")
    .where("relatedEntityId", "==", requestId).get()).size, 1);
});
