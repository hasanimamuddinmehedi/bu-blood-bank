import { createHash } from "node:crypto";
import {
  Timestamp,
  type Firestore,
} from "firebase-admin/firestore";
import { FIRESTORE_COLLECTIONS } from "../../lib/firebase/collections.ts";
import { FirestoreServiceError } from "../../lib/firebase/firestore-errors.ts";

type FirebaseTrustedIdentity = {
  uid: string;
  email: string;
  emailVerified: boolean;
};

function emailIndexId(email: string) {
  return createHash("sha256").update(email).digest("hex");
}

export async function synchronizeFirebaseMemberIdentity(
  db: Firestore,
  identity: FirebaseTrustedIdentity,
) {
  const uid = identity.uid;
  const email = identity.email.trim().toLowerCase();
  if (
    !/^[A-Za-z0-9_-]{1,128}$/.test(uid) ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
  ) {
    throw new FirestoreServiceError(
      "invalid-argument",
      "The trusted Firebase identity is invalid.",
    );
  }

  const userRef = db.collection(FIRESTORE_COLLECTIONS.users).doc(uid);
  const nextEmailRef = db.collection("emailIndex").doc(emailIndexId(email));
  const now = Timestamp.now();
  return db.runTransaction(async (transaction) => {
    const userSnapshot = await transaction.get(userRef);
    if (!userSnapshot.exists) {
      throw new FirestoreServiceError(
        "not-found",
        "The Firebase member profile has not been provisioned.",
      );
    }

    const currentProfile = userSnapshot.data();
    if (!currentProfile) {
      throw new FirestoreServiceError(
        "failed-precondition",
        "The Firebase member profile is invalid.",
      );
    }
    const currentEmail = typeof currentProfile.email === "string"
      ? currentProfile.email.trim().toLowerCase()
      : "";
    const previousEmailRef = currentEmail
      ? db.collection("emailIndex").doc(emailIndexId(currentEmail))
      : null;
    const emailRefs = previousEmailRef &&
      previousEmailRef.path !== nextEmailRef.path
      ? [nextEmailRef, previousEmailRef]
      : [nextEmailRef];
    const emailSnapshots = await transaction.getAll(...emailRefs);
    const nextEmailSnapshot = emailSnapshots[0];
    if (
      nextEmailSnapshot.exists &&
      nextEmailSnapshot.data()?.uid !== uid
    ) {
      throw new FirestoreServiceError(
        "already-exists",
        "This email address is associated with another member.",
      );
    }

    const alreadyVerifiedAt = currentProfile.emailVerifiedAt instanceof Timestamp
      ? currentProfile.emailVerifiedAt
      : null;
    const emailVerifiedAt = identity.emailVerified
      ? alreadyVerifiedAt ?? now
      : null;
    const unchanged = currentEmail === email &&
      currentProfile.emailVerified === identity.emailVerified &&
      (alreadyVerifiedAt?.toMillis() ?? null) ===
        (emailVerifiedAt?.toMillis() ?? null) &&
      currentProfile.emailVerificationSource === "firebase";

    if (!unchanged) {
      transaction.update(userRef, {
        email,
        emailVerified: identity.emailVerified,
        emailVerifiedAt,
        emailVerificationSource: "firebase",
        updatedAt: now,
      });
    }
    transaction.set(nextEmailRef, { uid, email });

    const previousSnapshot = emailSnapshots[1];
    if (
      previousEmailRef &&
      previousEmailRef.path !== nextEmailRef.path &&
      previousSnapshot?.exists &&
      previousSnapshot.data()?.uid === uid
    ) {
      transaction.delete(previousEmailRef);
    }

    return {
      uid,
      email,
      emailVerified: identity.emailVerified,
      emailVerifiedAt,
      changed: !unchanged,
    };
  });
}
