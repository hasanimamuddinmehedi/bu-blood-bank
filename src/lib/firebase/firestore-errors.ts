export type FirestoreServiceErrorCode =
  | "unauthenticated"
  | "permission-denied"
  | "not-found"
  | "already-exists"
  | "invalid-argument"
  | "failed-precondition"
  | "unavailable";

export class FirestoreServiceError extends Error {
  public readonly code: FirestoreServiceErrorCode;

  constructor(
    code: FirestoreServiceErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "FirestoreServiceError";
    this.code = code;
  }
}

const firestoreErrorMessages: Partial<Record<string, {
  code: FirestoreServiceErrorCode;
  message: string;
}>> = {
  "permission-denied": {
    code: "permission-denied",
    message: "The requested Firestore operation is not permitted.",
  },
  "not-found": {
    code: "not-found",
    message: "The requested Firestore record was not found.",
  },
  "already-exists": {
    code: "already-exists",
    message: "The Firestore record already exists.",
  },
  "failed-precondition": {
    code: "failed-precondition",
    message: "The Firestore operation could not be completed in its current state.",
  },
  unavailable: {
    code: "unavailable",
    message: "Firestore is temporarily unavailable.",
  },
  "resource-exhausted": {
    code: "unavailable",
    message: "Firestore is temporarily unavailable.",
  },
};

function getErrorCode(error: unknown): string | null {
  if (!error || typeof error !== "object" || !("code" in error)) return null;
  const { code } = error;
  return typeof code === "string" ? code.split("/").at(-1) ?? null : null;
}

export async function withFirestoreErrors<T>(
  operation: () => Promise<T>,
): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    if (error instanceof FirestoreServiceError) throw error;
    const mapped = firestoreErrorMessages[getErrorCode(error) ?? ""];
    if (mapped) throw new FirestoreServiceError(mapped.code, mapped.message);
    throw error;
  }
}
