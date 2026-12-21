import "server-only";

import { getFirebaseAdminFirestore } from "@/lib/firebase/admin";
import { getCurrentFirebaseFirestoreActor } from "./actor-context";
import {
  createFirestoreNotification,
  getMyFirestoreNotificationPreferences,
  listMyFirestoreNotifications,
  markAllMyFirestoreNotificationsRead,
  updateMyFirestoreNotification,
  updateMyFirestoreNotificationPreferences,
} from "./notification-operations";

export async function listCurrentFirestoreNotifications(options?: {
  limit?: number;
}) {
  const actor = await getCurrentFirebaseFirestoreActor();
  return listMyFirestoreNotifications(getFirebaseAdminFirestore(), actor, options);
}

export async function getCurrentFirestoreNotificationPreferences() {
  const actor = await getCurrentFirebaseFirestoreActor();
  return getMyFirestoreNotificationPreferences(getFirebaseAdminFirestore(), actor);
}

export async function updateCurrentFirestoreNotificationPreferences(input: unknown) {
  const actor = await getCurrentFirebaseFirestoreActor();
  return updateMyFirestoreNotificationPreferences(
    getFirebaseAdminFirestore(),
    actor,
    input,
  );
}

export async function updateCurrentFirestoreNotification(
  notificationId: string,
  input: unknown,
) {
  const actor = await getCurrentFirebaseFirestoreActor();
  return updateMyFirestoreNotification(
    getFirebaseAdminFirestore(),
    actor,
    notificationId,
    input,
  );
}

export async function markAllCurrentFirestoreNotificationsRead() {
  const actor = await getCurrentFirebaseFirestoreActor();
  return markAllMyFirestoreNotificationsRead(getFirebaseAdminFirestore(), actor);
}

export async function createAdminFirestoreNotification(input: unknown) {
  const actor = await getCurrentFirebaseFirestoreActor();
  return createFirestoreNotification(getFirebaseAdminFirestore(), actor, input);
}
