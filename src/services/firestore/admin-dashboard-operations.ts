import {
  Timestamp,
  type Firestore,
  type Query,
} from "firebase-admin/firestore";
import { z } from "zod";
import { FIRESTORE_COLLECTIONS } from "../../lib/firebase/collections.ts";
import { FirestoreServiceError } from "../../lib/firebase/firestore-errors.ts";
import type { FirebaseFirestoreActor } from "./actor-context";
import { firestoreUidSchema } from "./profile-schemas.ts";

const activeRequestStatuses = ["finding_donors", "donors_contacted"] as const;

async function count(query: Query) {
  const result = await query.count().get();
  return result.data().count;
}

function requireSuperAdmin(actor: FirebaseFirestoreActor) {
  if (
    !firestoreUidSchema.safeParse(actor.uid).success ||
    !z.string().email().safeParse(actor.email).success ||
    actor.emailVerified !== true
  ) {
    throw new FirestoreServiceError(
      "unauthenticated",
      "A verified administrator session is required.",
    );
  }
  if (actor.role !== "super_admin" || actor.membershipStatus !== "approved") {
    throw new FirestoreServiceError(
      "permission-denied",
      "Super Administrator access is required.",
    );
  }
}

export async function getFirebaseSuperAdminOperationalMetrics(
  db: Firestore,
  actor: FirebaseFirestoreActor,
) {
  requireSuperAdmin(actor);
  const since = Timestamp.fromMillis(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const notifications = db.collectionGroup("items");
  const outbox = db.collection(FIRESTORE_COLLECTIONS.notificationEmailOutbox);
  const requests = db.collection(FIRESTORE_COLLECTIONS.bloodRequests);

  const [
    notificationsGenerated,
    unreadNotifications,
    emailSent,
    emailFailed,
    emailPending,
    expiredRequests,
    activeRequests,
    requestsAwaitingModeration,
    recentAudit,
    recentNotifications,
  ] = await Promise.all([
    count(notifications.where("createdAt", ">=", since)),
    count(notifications.where("isRead", "==", false)
      .where("isDismissed", "==", false)),
    count(outbox.where("status", "==", "sent").where("createdAt", ">=", since)),
    count(outbox.where("status", "==", "failed").where("createdAt", ">=", since)),
    count(outbox.where("status", "==", "pending")),
    count(requests.where("status", "==", "expired")
      .where("updatedAt", ">=", since)),
    count(requests.where("status", "in", [...activeRequestStatuses])),
    count(requests.where("status", "==", "pending_review")),
    db.collection(FIRESTORE_COLLECTIONS.auditLogs)
      .orderBy("createdAt", "desc").limit(10).get(),
    notifications.orderBy("createdAt", "desc").limit(10).get(),
  ]);

  const recentActions = recentAudit.docs.map((document) => {
    const data = document.data();
    if (
      typeof data.action !== "string" ||
      typeof data.entityType !== "string" ||
      !(data.createdAt instanceof Timestamp) ||
      (data.entityId !== undefined && typeof data.entityId !== "string")
    ) {
      throw new FirestoreServiceError(
        "failed-precondition",
        "An administrative audit event is invalid.",
      );
    }
    return {
      action: data.action,
      entity_type: data.entityType,
      entity_id: data.entityId ?? null,
      created_at: data.createdAt.toDate().toISOString(),
    };
  });
  const recentNotificationActivity = recentNotifications.docs.map((document) => {
    const data = document.data();
    if (
      typeof data.title !== "string" ||
      typeof data.type !== "string" ||
      !(data.createdAt instanceof Timestamp) ||
      (data.relatedEntityType !== undefined &&
        data.relatedEntityType !== null &&
        typeof data.relatedEntityType !== "string")
    ) {
      throw new FirestoreServiceError(
        "failed-precondition",
        "A notification activity record is invalid.",
      );
    }
    return {
      title: data.title,
      notification_type: data.type,
      created_at: data.createdAt.toDate().toISOString(),
      related_entity_type: data.relatedEntityType ?? null,
    };
  });

  return {
    notifications_generated: notificationsGenerated,
    unread_notifications: unreadNotifications,
    email_sent: emailSent,
    email_failed: emailFailed,
    email_pending: emailPending,
    expired_requests: expiredRequests,
    active_requests: activeRequests,
    requests_awaiting_moderation: requestsAwaitingModeration,
    recent_actions: recentActions,
    recent_notification_activity: recentNotificationActivity,
  };
}
