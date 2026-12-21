import type { Auth } from "firebase-admin/auth";

export const FIREBASE_SESSION_COOKIE = "__session";
export const FIREBASE_SESSION_DURATION_MS = 5 * 24 * 60 * 60 * 1000;

export class FirebaseSessionVerificationError extends Error {
  constructor() {
    super("A verified, active Firebase account is required.");
    this.name = "FirebaseSessionVerificationError";
  }
}

export function isFirebaseAuthenticationError(error: unknown): boolean {
  return Boolean(
    error &&
      typeof error === "object" &&
      "code" in error &&
      typeof error.code === "string" &&
      error.code.startsWith("auth/"),
  );
}

export function isFirebaseSessionExpired(expirationTime: number, now = Date.now()) {
  return expirationTime * 1000 <= now;
}

export function getFirebaseSessionCookieOptions() {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    maxAge: FIREBASE_SESSION_DURATION_MS / 1000,
  };
}

export async function createFirebaseSessionWithAuth(auth: Auth, idToken: string) {
  let user;
  try {
    const decodedToken = await auth.verifyIdToken(idToken, true);
    user = await auth.getUser(decodedToken.uid);
  } catch (error) {
    if (isFirebaseAuthenticationError(error)) {
      throw new FirebaseSessionVerificationError();
    }
    throw error;
  }
  if (!user.emailVerified || !user.email || user.disabled) {
    throw new FirebaseSessionVerificationError();
  }
  return auth.createSessionCookie(idToken, { expiresIn: FIREBASE_SESSION_DURATION_MS });
}

export async function revokeFirebaseSessionCookieWithAuth(
  auth: Auth,
  sessionCookie: string | undefined,
) {
  if (!sessionCookie) return;
  let decodedToken;
  try {
    decodedToken = await auth.verifySessionCookie(sessionCookie, false);
  } catch (error) {
    if (isFirebaseAuthenticationError(error)) return;
    throw error;
  }
  await auth.revokeRefreshTokens(decodedToken.uid);
}
