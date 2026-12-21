import { createHash } from "node:crypto";
import {
  Timestamp,
  type Firestore,
} from "firebase-admin/firestore";
import { z } from "zod";
import { FIRESTORE_COLLECTIONS } from "../../lib/firebase/collections.ts";
import { FirestoreServiceError, withFirestoreErrors } from "../../lib/firebase/firestore-errors.ts";
import type { Locale } from "../../types/app";
import type { FirebaseFirestoreActor } from "./actor-context";
import { getNotificationBengaliCopy } from "./notification-copy.ts";
import {
  firestoreNotificationCreateSchema,
  firestoreNotificationPreferencesInputSchema,
  firestoreNotificationPreferencesSchema,
  firestoreNotificationSchema,
  firestoreNotificationUpdateSchema,
  notificationTypeSchema,
  type FirestoreNotification,
  type FirestoreNotificationPreferences,
} from "./notification-schemas.ts";
import { firestoreUidSchema } from "./profile-schemas.ts";

const notificationRetentionMs = 30 * 24 * 60 * 60 * 1000;
const maxPageSize = 100;
const maxBatchSize = 400;

const defaultPreferences = {
  locale: "en" as const,
  inAppEnabled: true,
  emailEnabled: false,
  bloodRequestEnabled: true,
  donationEnabled: true,
  communityEnabled: true,
};

function requireApprovedActor(actor: FirebaseFirestoreActor) {
  if (
    !firestoreUidSchema.safeParse(actor.uid).success ||
    !z.string().email().safeParse(actor.email).success ||
    actor.emailVerified !== true
  ) {
    throw new FirestoreServiceError("unauthenticated", "A verified member session is required.");
  }
  if (actor.membershipStatus !== "approved") {
    throw new FirestoreServiceError("permission-denied", "An approved membership is required.");
  }
}

function requireAdmin(actor: FirebaseFirestoreActor) {
  requireApprovedActor(actor);
  if (!["admin", "super_admin"].includes(actor.role)) {
    throw new FirestoreServiceError("permission-denied", "Administrator access is required.");
  }
}

function notificationCollection(db: Firestore, uid: string) {
  return db.collection(FIRESTORE_COLLECTIONS.notifications).doc(uid).collection("items");
}

function notificationReference(db: Firestore, uid: string, dedupeKey: string) {
  const id = createHash("sha256").update(dedupeKey).digest("hex");
  return notificationCollection(db, uid).doc(id);
}

export function getFirestoreNotificationReference(
  db: Firestore,
  uid: string,
  dedupeKey: string,
) {
  return notificationReference(db, uid, dedupeKey);
}

function emailOutboxReference(db: Firestore, uid: string, notificationId: string) {
  const outboxId = createHash("sha256")
    .update(`notification-email:${uid}:${notificationId}`)
    .digest("hex");
  return db.collection(FIRESTORE_COLLECTIONS.notificationEmailOutbox).doc(outboxId);
}

export function stageFirestoreNotificationEmailOutbox(
  transaction: FirebaseFirestore.Transaction,
  db: Firestore,
  input: {
    recipientUid: string;
    notificationId: string;
    notificationType: z.infer<typeof notificationTypeSchema>;
    recipient: FirebaseFirestore.DocumentData | undefined;
    preferences: Omit<FirestoreNotificationPreferences, "updatedAt">;
    now: Timestamp;
  },
) {
  const verifiedRecipient = input.recipient?.emailVerified === true
    && input.recipient?.emailVerificationSource === "firebase";
  const emailEnabled = input.preferences.emailEnabled
    && (input.notificationType !== "request" || input.preferences.bloodRequestEnabled)
    && (input.notificationType !== "donation" || input.preferences.donationEnabled)
    && (input.notificationType !== "campaign" || input.preferences.communityEnabled);
  if (!verifiedRecipient || !emailEnabled) return false;
  const outboxRef = emailOutboxReference(db, input.recipientUid, input.notificationId);
  transaction.create(outboxRef, {
    userId: input.recipientUid,
    notificationPath: `notifications/${input.recipientUid}/items/${input.notificationId}`,
    status: "pending",
    attempts: 0,
    nextAttemptAt: input.now,
    providerMessageId: null,
    lastError: null,
    createdAt: input.now,
    updatedAt: input.now,
  });
  return true;
}

function parseNotification(
  data: FirebaseFirestore.DocumentData | undefined,
): FirestoreNotification {
  const result = firestoreNotificationSchema.safeParse(data);
  if (!result.success) {
    throw new FirestoreServiceError(
      "failed-precondition",
      "A notification record does not match the expected schema.",
    );
  }
  return result.data;
}

function parsePreferences(
  data: FirebaseFirestore.DocumentData | undefined,
): FirestoreNotificationPreferences {
  if (!data) {
    return {
      ...defaultPreferences,
      updatedAt: Timestamp.fromMillis(0),
    };
  }
  const partialResult = firestoreNotificationPreferencesSchema.partial().safeParse(data);
  if (!partialResult.success) {
    throw new FirestoreServiceError(
      "failed-precondition",
      "The notification preferences do not match the expected schema.",
    );
  }
  return {
    ...defaultPreferences,
    ...partialResult.data,
    updatedAt: partialResult.data.updatedAt ?? Timestamp.fromMillis(0),
  };
}

function isEssential(type: string) {
  return type === "membership" || type === "system";
}

function isSuppressedByPreferences(
  type: z.infer<typeof notificationTypeSchema>,
  preferences: Omit<FirestoreNotificationPreferences, "updatedAt">,
) {
  if (isEssential(type)) return false;
  return !preferences.inAppEnabled
    || (type === "request" && !preferences.bloodRequestEnabled)
    || (type === "donation" && !preferences.donationEnabled)
    || (type === "campaign" && !preferences.communityEnabled);
}

export function createFirestoreNotificationInTransaction(
  transaction: FirebaseFirestore.Transaction,
  db: Firestore,
  input: {
    recipientUid: string;
    recipient: FirebaseFirestore.DocumentData | undefined;
    preferenceData?: FirebaseFirestore.DocumentData;
    title: string;
    titleBn?: string | null;
    message: string;
    messageBn?: string | null;
    type: z.infer<typeof notificationTypeSchema>;
    relatedEntityType?: z.infer<typeof firestoreNotificationSchema.shape.relatedEntityType>;
    relatedEntityId?: string | null;
    dedupeKey: string;
    metadata?: Record<string, unknown>;
    now: Timestamp;
    alreadyExists: boolean;
  },
) {
  if (input.alreadyExists) return false;
  const preferences = parsePreferences(input.preferenceData);
  const ref = notificationReference(db, input.recipientUid, input.dedupeKey);
  const bengaliCopy = getNotificationBengaliCopy(
    input.type,
    input.title,
    input.messageBn,
  );
  const notification = {
    userId: input.recipientUid,
    title: input.title,
    titleBn: input.titleBn ?? bengaliCopy.titleBn,
    message: input.message,
    messageBn: bengaliCopy.messageBn,
    type: input.type,
    relatedEntityType: input.relatedEntityType ?? null,
    relatedEntityId: input.relatedEntityId ?? null,
    dedupeKey: input.dedupeKey,
    metadata: input.metadata ?? {},
    isRead: false,
    readAt: null,
    isDismissed: isSuppressedByPreferences(input.type, preferences),
    createdAt: input.now,
    expiresAt: Timestamp.fromMillis(input.now.toMillis() + notificationRetentionMs),
  };
  transaction.create(ref, notification);
  stageFirestoreNotificationEmailOutbox(transaction, db, {
    recipientUid: input.recipientUid,
    notificationId: ref.id,
    notificationType: input.type,
    recipient: input.recipient,
    preferences,
    now: input.now,
  });
  return true;
}

function toUiNotification(id: string, notification: FirestoreNotification) {
  return {
    id,
    title: notification.title,
    title_bn: notification.titleBn ?? null,
    message: notification.message,
    message_bn: notification.messageBn ?? null,
    notification_type: notification.type,
    is_read: notification.isRead,
    read_at: notification.readAt?.toDate().toISOString() ?? null,
    related_record_id: notification.relatedEntityId ?? null,
    related_entity_type: notification.relatedEntityType ?? null,
    related_entity_id: notification.relatedEntityId ?? null,
    created_at: notification.createdAt.toDate().toISOString(),
    metadata: notification.metadata,
  };
}

export async function createFirestoreNotification(
  db: Firestore,
  actor: FirebaseFirestoreActor,
  input: unknown,
) {
  requireAdmin(actor);
  const parsed = firestoreNotificationCreateSchema.safeParse(input);
  if (!parsed.success) {
    throw new FirestoreServiceError("invalid-argument", "The notification details are invalid.");
  }

  return withFirestoreErrors(async () => {
    const userRef = db.collection(FIRESTORE_COLLECTIONS.users).doc(parsed.data.recipientUid);
    const ref = notificationReference(db, parsed.data.recipientUid, parsed.data.dedupeKey);
    const preferencesRef = db.collection(FIRESTORE_COLLECTIONS.notificationPreferences)
      .doc(parsed.data.recipientUid);
    return db.runTransaction(async (transaction) => {
      const [recipientSnapshot, existing, preferenceSnapshot] = await Promise.all([
        transaction.get(userRef),
        transaction.get(ref),
        transaction.get(preferencesRef),
      ]);
      if (!recipientSnapshot.exists) {
        throw new FirestoreServiceError("not-found", "The notification recipient was not found.");
      }
      if (existing.exists) return false;
      const now = Timestamp.now();
      return createFirestoreNotificationInTransaction(transaction, db, {
        recipient: recipientSnapshot.data(),
        preferenceData: preferenceSnapshot.data(),
        ...parsed.data,
        now,
        alreadyExists: false,
      });
    });
  });
}

export async function listMyFirestoreNotifications(
  db: Firestore,
  actor: FirebaseFirestoreActor,
  options: { limit?: number } = {},
) {
  requireApprovedActor(actor);
  const limit = z.number().int().min(1).max(maxPageSize).default(50).safeParse(options.limit);
  if (!limit.success) {
    throw new FirestoreServiceError("invalid-argument", "The notification page size is invalid.");
  }
  const now = Timestamp.now();
  const oldest = Timestamp.fromMillis(now.toMillis() - notificationRetentionMs);
  return withFirestoreErrors(async () => {
    const collection = notificationCollection(db, actor.uid);
    const snapshot = await collection
      .where("isDismissed", "==", false)
      .where("createdAt", ">=", oldest)
      .orderBy("createdAt", "desc")
      .limit(limit.data)
      .get();
    const notifications = snapshot.docs.flatMap((document) => {
      const notification = parseNotification(document.data());
      if (notification.expiresAt && notification.expiresAt.toMillis() <= now.toMillis()) {
        return [];
      }
      return [toUiNotification(document.id, notification)];
    });
    const countSnapshot = await collection
      .where("isRead", "==", false)
      .where("isDismissed", "==", false)
      .where("createdAt", ">=", oldest)
      .count()
      .get();
    return {
      notifications,
      unreadCount: countSnapshot.data().count,
      locale: parsePreferences(
        (await db.collection(FIRESTORE_COLLECTIONS.notificationPreferences)
          .doc(actor.uid).get()).data(),
      ).locale as Locale,
    };
  });
}

export async function getMyFirestoreNotificationPreferences(
  db: Firestore,
  actor: FirebaseFirestoreActor,
) {
  requireApprovedActor(actor);
  return withFirestoreErrors(async () => {
    const snapshot = await db.collection(FIRESTORE_COLLECTIONS.notificationPreferences)
      .doc(actor.uid)
      .get();
    const preferences = parsePreferences(snapshot.data());
    return {
      locale: preferences.locale,
      in_app_enabled: preferences.inAppEnabled,
      email_enabled: preferences.emailEnabled,
      blood_request_enabled: preferences.bloodRequestEnabled,
      donation_enabled: preferences.donationEnabled,
      community_enabled: preferences.communityEnabled,
    };
  });
}

export async function updateMyFirestoreNotificationPreferences(
  db: Firestore,
  actor: FirebaseFirestoreActor,
  input: unknown,
) {
  requireApprovedActor(actor);
  const parsed = firestoreNotificationPreferencesInputSchema.safeParse(input);
  if (!parsed.success) {
    throw new FirestoreServiceError("invalid-argument", "The notification preferences are invalid.");
  }
  return withFirestoreErrors(async () => {
    const ref = db.collection(FIRESTORE_COLLECTIONS.notificationPreferences).doc(actor.uid);
    const preferences = {
      ...parsed.data,
      updatedAt: Timestamp.now(),
    };
    await ref.set(preferences);
    return {
      locale: preferences.locale,
      in_app_enabled: preferences.inAppEnabled,
      email_enabled: preferences.emailEnabled,
      blood_request_enabled: preferences.bloodRequestEnabled,
      donation_enabled: preferences.donationEnabled,
      community_enabled: preferences.communityEnabled,
    };
  });
}

export async function updateMyFirestoreNotification(
  db: Firestore,
  actor: FirebaseFirestoreActor,
  notificationId: string,
  input: unknown,
) {
  requireApprovedActor(actor);
  const id = z.string().regex(/^[0-9a-f]{64}$/).safeParse(notificationId);
  const changes = firestoreNotificationUpdateSchema.safeParse(input);
  if (!id.success || !changes.success) {
    throw new FirestoreServiceError("invalid-argument", "The notification update is invalid.");
  }
  return withFirestoreErrors(async () => {
    const ref = notificationCollection(db, actor.uid).doc(id.data);
    await db.runTransaction(async (transaction) => {
      const snapshot = await transaction.get(ref);
      const notification = parseNotification(snapshot.data());
      if (notification.expiresAt && notification.expiresAt.toMillis() <= Date.now()) {
        throw new FirestoreServiceError("not-found", "The notification has expired.");
      }
      if (changes.data.isDismissed && isEssential(notification.type)) {
        throw new FirestoreServiceError(
          "permission-denied",
          "Essential system and membership notices cannot be dismissed.",
        );
      }
      const update: { isRead?: boolean; readAt?: Timestamp | null; isDismissed?: boolean } = {};
      if (changes.data.isRead !== undefined) {
        update.isRead = changes.data.isRead;
        update.readAt = changes.data.isRead ? Timestamp.now() : null;
      }
      if (changes.data.isDismissed !== undefined) update.isDismissed = changes.data.isDismissed;
      transaction.update(ref, update);
    });
  });
}

export async function markAllMyFirestoreNotificationsRead(
  db: Firestore,
  actor: FirebaseFirestoreActor,
) {
  requireApprovedActor(actor);
  return withFirestoreErrors(async () => {
    const collection = notificationCollection(db, actor.uid);
    const cutoff = Timestamp.fromMillis(Date.now() - notificationRetentionMs);
    let updated = 0;
    while (true) {
      const snapshot = await collection
        .where("isRead", "==", false)
        .where("isDismissed", "==", false)
        .where("createdAt", ">=", cutoff)
        .orderBy("createdAt", "desc")
        .limit(maxBatchSize)
        .get();
      if (snapshot.empty) return updated;
      const batch = db.batch();
      const readAt = Timestamp.now();
      snapshot.docs.forEach((document) => {
        const notification = parseNotification(document.data());
        if (notification.expiresAt && notification.expiresAt.toMillis() <= readAt.toMillis()) {
          return;
        }
        batch.update(document.ref, { isRead: true, readAt });
        updated += 1;
      });
      if (updated === 0) return updated;
      await batch.commit();
      if (snapshot.size < maxBatchSize) return updated;
    }
  });
}
