export function isFirestoreProfilesEnabled() {
  return process.env.FIRESTORE_PROFILES_ENABLED === "true";
}
