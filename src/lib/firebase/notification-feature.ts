export function isFirestoreNotificationsEnabled() {
  return process.env.FIRESTORE_NOTIFICATIONS_ENABLED === "true";
}
