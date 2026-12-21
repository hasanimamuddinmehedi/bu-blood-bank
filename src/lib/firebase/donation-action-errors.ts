import { FirestoreServiceError } from "./firestore-errors";

export function getDonationActionErrorMessage(error: unknown) {
  if (!(error instanceof FirestoreServiceError)) return null;

  switch (error.code) {
    case "unauthenticated":
      return "Your verified session has expired. Sign in again.";
    case "permission-denied":
      return "Your membership or administrator permissions do not allow this action.";
    case "not-found":
      return "The requested Firebase donation, donor profile, or gallery item is unavailable.";
    case "invalid-argument":
      return "Check the donation details, review status, and proof image.";
    case "already-exists":
      return "This donation record already exists.";
    case "failed-precondition":
      return "This donation record has already been reviewed or is not ready.";
    case "unavailable":
      return "Donation services are temporarily unavailable. Try again.";
  }
}
