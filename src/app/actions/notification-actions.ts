"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import {
  listCurrentFirestoreNotifications,
  markAllCurrentFirestoreNotificationsRead,
  updateCurrentFirestoreNotification,
  updateCurrentFirestoreNotificationPreferences,
} from "@/services/firestore/notifications.service";
import {
  requireFirebaseAppCheckForFormData,
  requireFirebaseAppCheckToken,
} from "@/lib/firebase/app-check";

export async function listFirestoreNotificationsAction(
  limit = 50,
  appCheckToken: string,
) {
  await requireFirebaseAppCheckToken(appCheckToken);
  return listCurrentFirestoreNotifications({ limit });
}

export async function updateFirestoreNotificationAction(
  notificationId: string,
  changes: { isRead?: boolean; isDismissed?: boolean },
  appCheckToken: string,
) {
  await requireFirebaseAppCheckToken(appCheckToken);
  await updateCurrentFirestoreNotification(notificationId, changes);
}

export async function markAllFirestoreNotificationsReadAction(
  appCheckToken: string,
) {
  await requireFirebaseAppCheckToken(appCheckToken);
  return markAllCurrentFirestoreNotificationsRead();
}

export async function saveNotificationPreferencesAction(formData: FormData) {
  await requireFirebaseAppCheckForFormData(formData);
  const locale = formData.get("locale");
  if (locale !== "en" && locale !== "bn") {
    redirect("/notifications/preferences?error=invalid");
  }

  await updateCurrentFirestoreNotificationPreferences({
    locale,
    inAppEnabled: formData.get("in_app_enabled") === "on",
    emailEnabled: formData.get("email_enabled") === "on",
    bloodRequestEnabled: formData.get("blood_request_enabled") === "on",
    donationEnabled: formData.get("donation_enabled") === "on",
    communityEnabled: formData.get("community_enabled") === "on",
  });

  revalidatePath("/notifications");
  revalidatePath("/notifications/preferences");
  redirect("/notifications/preferences?updated=1");
}
