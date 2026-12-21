import "server-only";

import { getFirebaseMemberSession } from "@/lib/firebase/session";
import { FirestoreServiceError } from "@/lib/firebase/firestore-errors";
import {
  membershipStatusSchema,
  userRoleSchema,
} from "./profile-schemas";

export type FirebaseFirestoreActor = {
  uid: string;
  email: string;
  emailVerified: boolean;
  emailVerifiedAt: string | null;
  role: "member" | "moderator" | "admin" | "super_admin";
  membershipStatus: "pending" | "approved" | "rejected" | "suspended";
};

export async function getCurrentFirebaseFirestoreIdentity(): Promise<FirebaseFirestoreActor> {
  const session = await getFirebaseMemberSession();
  if (!session) {
    throw new FirestoreServiceError(
      "unauthenticated",
      "An active, verified Firebase session is required.",
    );
  }
  if (!session.profile) {
    throw new FirestoreServiceError(
      "not-found",
      "A matching Firebase member profile is required.",
    );
  }

  const role = userRoleSchema.safeParse(session.profile.role);
  const membershipStatus = membershipStatusSchema.safeParse(
    session.profile.membershipStatus,
  );
  if (!role.success || !membershipStatus.success) {
    throw new Error("Member authorization data is invalid.");
  }

  return {
    uid: session.userId,
    email: session.email.trim().toLowerCase(),
    emailVerified: true,
    emailVerifiedAt: session.profile.emailVerifiedAt,
    role: role.data,
    membershipStatus: membershipStatus.data,
  };
}

export async function getCurrentFirebaseFirestoreActor(): Promise<FirebaseFirestoreActor> {
  return getCurrentFirebaseFirestoreIdentity();
}
