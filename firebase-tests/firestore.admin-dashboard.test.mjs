import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { deleteApp, initializeApp } from "firebase-admin/app";
import { getFirestore, Timestamp } from "firebase-admin/firestore";
import { getFirebaseSuperAdminOperationalMetrics } from "../src/services/firestore/admin-dashboard-operations.ts";
import { FirestoreServiceError } from "../src/lib/firebase/firestore-errors.ts";

if (!process.env.FIRESTORE_EMULATOR_HOST) {
  throw new Error("Admin dashboard tests require the Firestore Emulator.");
}

const projectId = process.env.GCLOUD_PROJECT || "demo-bu-blood-bank";
if (projectId !== "demo-bu-blood-bank") {
  throw new Error(`Admin dashboard tests refuse non-demo Firebase project ${projectId}.`);
}

const app = initializeApp({ projectId }, `admin-dashboard-tests-${randomUUID()}`);
const db = getFirestore(app);
const prefix = randomUUID();
const notificationUid = `${prefix}-notification-user`;
const notificationId = `${prefix}-notification`;
const auditId = `${prefix}-audit`;
const outboxIds = [`${prefix}-sent`, `${prefix}-failed`, `${prefix}-pending`];
const requestIds = [`${prefix}-expired`, `${prefix}-active`, `${prefix}-pending-request`];

function actor(role = "super_admin", membershipStatus = "approved") {
  return {
    uid: `${prefix}-actor`,
    email: "dashboard-admin@example.invalid",
    emailVerified: true,
    role,
    membershipStatus,
  };
}

after(async () => {
  await Promise.all([
    db.collection("notifications").doc(notificationUid).collection("items")
      .doc(notificationId).delete(),
    db.collection("auditLogs").doc(auditId).delete(),
    ...outboxIds.map((id) => db.collection("notificationEmailOutbox").doc(id).delete()),
    ...requestIds.map((id) => db.collection("bloodRequests").doc(id).delete()),
  ]);
  await deleteApp(app);
});

test("operational metrics require an approved Super Admin and use Firestore data", async () => {
  await assert.rejects(
    getFirebaseSuperAdminOperationalMetrics(db, actor("admin")),
    (error) => error instanceof FirestoreServiceError && error.code === "permission-denied",
  );
  await assert.rejects(
    getFirebaseSuperAdminOperationalMetrics(db, actor("super_admin", "suspended")),
    (error) => error instanceof FirestoreServiceError && error.code === "permission-denied",
  );

  const now = Timestamp.now();
  await db.collection("notifications").doc(notificationUid).collection("items")
    .doc(notificationId).set({
      userId: notificationUid,
      title: "Synthetic dashboard notification",
      type: "donation",
      relatedEntityType: "donation",
      isRead: false,
      isDismissed: false,
      createdAt: now,
    });
  await db.collection("auditLogs").doc(auditId).set({
    actorId: `${prefix}-reviewer`,
    action: "synthetic_admin_action",
    entityType: "synthetic",
    entityId: `${prefix}-entity`,
    createdAt: now,
  });
  await Promise.all(["sent", "failed", "pending"].map((status, index) =>
    db.collection("notificationEmailOutbox").doc(outboxIds[index]).set({
      status,
      createdAt: now,
    }),
  ));
  await Promise.all([
    db.collection("bloodRequests").doc(requestIds[0]).set({
      status: "expired",
      updatedAt: now,
    }),
    db.collection("bloodRequests").doc(requestIds[1]).set({
      status: "finding_donors",
      updatedAt: now,
    }),
    db.collection("bloodRequests").doc(requestIds[2]).set({
      status: "pending_review",
      updatedAt: now,
    }),
  ]);

  const metrics = await getFirebaseSuperAdminOperationalMetrics(db, actor());
  assert.ok(metrics.notifications_generated >= 1);
  assert.ok(metrics.unread_notifications >= 1);
  assert.ok(metrics.email_sent >= 1);
  assert.ok(metrics.email_failed >= 1);
  assert.ok(metrics.email_pending >= 1);
  assert.ok(metrics.expired_requests >= 1);
  assert.ok(metrics.active_requests >= 1);
  assert.ok(metrics.requests_awaiting_moderation >= 1);
  assert.ok(metrics.recent_actions.some(({ action }) => action === "synthetic_admin_action"));
  assert.ok(metrics.recent_notification_activity.some(
    ({ title }) => title === "Synthetic dashboard notification",
  ));
});
