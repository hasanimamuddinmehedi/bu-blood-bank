import { z } from "zod";
import type { DocumentSnapshot } from "firebase-admin/firestore";
import { FirestoreServiceError } from "./firestore-errors.ts";

export function parseFirestoreDocument<TSchema extends z.ZodType>(
  snapshot: DocumentSnapshot,
  schema: TSchema,
  collectionName: string,
): z.infer<TSchema> {
  if (!snapshot.exists) {
    throw new FirestoreServiceError(
      "not-found",
      `The ${collectionName} record was not found.`,
    );
  }

  const result = schema.safeParse(snapshot.data());
  if (!result.success) {
    throw new FirestoreServiceError(
      "failed-precondition",
      `The ${collectionName} record does not match the expected schema.`,
    );
  }
  return result.data;
}
