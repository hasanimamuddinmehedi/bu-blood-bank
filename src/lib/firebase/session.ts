import "server-only";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getFirebaseAdminAuth, getFirebaseAdminFirestore } from "@/lib/firebase/admin";
import type { UserRole } from "@/types/app";
import {
  createFirebaseSessionWithAuth,
  FIREBASE_SESSION_COOKIE,
  getFirebaseSessionCookieOptions,
  isFirebaseAuthenticationError,
  isFirebaseSessionExpired,
  revokeFirebaseSessionCookieWithAuth,
} from "@/lib/firebase/session-core";

export {
  FirebaseSessionVerificationError,
  FIREBASE_SESSION_COOKIE,
  getFirebaseSessionCookieOptions,
} from "@/lib/firebase/session-core";

type FirebaseProfile = {
  id: string;
  email: string;
  fullName: string;
  role: UserRole;
  membershipStatus: "pending" | "approved" | "rejected" | "suspended";
  emailVerifiedAt: string | null;
};

export type FirebaseMemberSession = {
  userId: string;
  email: string;
  profile: FirebaseProfile | null;
};

export async function createFirebaseSession(idToken: string) {
  return createFirebaseSessionWithAuth(getFirebaseAdminAuth(), idToken);
}

export async function clearFirebaseSession() {
  const cookieStore = await cookies();
  cookieStore.set(FIREBASE_SESSION_COOKIE, "", {
    ...getFirebaseSessionCookieOptions(),
    maxAge: 0,
  });
}

export async function hasFirebaseSessionCookie() {
  const cookieStore = await cookies();
  return Boolean(cookieStore.get(FIREBASE_SESSION_COOKIE)?.value);
}

export async function revokeFirebaseSessionCookie(sessionCookie: string | undefined) {
  if (!sessionCookie) return;
  return revokeFirebaseSessionCookieWithAuth(getFirebaseAdminAuth(), sessionCookie);
}

export async function getFirebaseMemberSession(): Promise<FirebaseMemberSession | null> {
  const cookieStore = await cookies();
  const sessionCookie = cookieStore.get(FIREBASE_SESSION_COOKIE)?.value;
  if (!sessionCookie) return null;

  const auth = getFirebaseAdminAuth();
  let decodedToken;
  try {
    decodedToken = await auth.verifySessionCookie(sessionCookie, true);
  } catch (error) {
    if (isFirebaseAuthenticationError(error)) return null;
    throw error;
  }

  if (isFirebaseSessionExpired(decodedToken.exp)) return null;
  if (!decodedToken.email_verified || !decodedToken.email) return null;
  const profileSnapshot = await getFirebaseAdminFirestore()
    .collection("users")
    .doc(decodedToken.uid)
    .get();
  if (!profileSnapshot.exists) {
    return {
      userId: decodedToken.uid,
      email: decodedToken.email,
      profile: null,
    };
  }

  const profile = profileSnapshot.data();
  if (
    !profile ||
    typeof profile.email !== "string" ||
    profile.email.trim().toLowerCase() !== decodedToken.email.trim().toLowerCase() ||
    !["member", "moderator", "admin", "super_admin"].includes(profile.role) ||
    !["pending", "approved", "rejected", "suspended"].includes(profile.membershipStatus) ||
    typeof profile.fullName !== "string" ||
    profile.emailVerified !== true ||
    profile.emailVerificationSource !== "firebase" ||
    !(profile.emailVerifiedAt instanceof Date) &&
      typeof profile.emailVerifiedAt?.toDate !== "function"
  ) {
    throw new Error("The Firebase member profile is invalid.");
  }
  const verifiedAt = profile.emailVerifiedAt instanceof Date
    ? profile.emailVerifiedAt
    : profile.emailVerifiedAt.toDate();

  return {
    userId: decodedToken.uid,
    email: decodedToken.email,
    profile: {
      id: decodedToken.uid,
      email: decodedToken.email,
      fullName: profile.fullName,
      role: profile.role as UserRole,
      membershipStatus: profile.membershipStatus,
      emailVerifiedAt: verifiedAt.toISOString(),
    },
  };
}

export async function requireFirebaseApprovedMember(nextPath: string) {
  const session = await getFirebaseMemberSession();
  if (!session) redirect(`/login?next=${encodeURIComponent(nextPath)}`);
  if (!session.profile) redirect("/auth/registration-recovery");

  if (session.profile.membershipStatus === "pending") {
    redirect("/auth/pending");
  }
  if (session.profile.membershipStatus !== "approved") {
    redirect(`/auth/membership-status?status=${session.profile.membershipStatus}`);
  }
  return session;
}
