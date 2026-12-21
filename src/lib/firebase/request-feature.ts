export function isFirestoreRequestsEnabled() {
  return process.env.FIRESTORE_REQUESTS_ENABLED === "true";
}
