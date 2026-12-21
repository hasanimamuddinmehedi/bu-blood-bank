export function isFirestoreDonationsEnabled() {
  return process.env.FIRESTORE_DONATIONS_ENABLED === "true";
}
