import { NextResponse, type NextRequest } from "next/server";
import { getFirebaseAdminAuth, getFirebaseAdminFirestore } from "@/lib/firebase/admin";
import {
  hasSameOriginRequest,
  readLimitedJsonBody,
} from "@/lib/firebase/request-security";
import { provisionFirebaseRegistration } from "@/services/firebase/registration-provisioning";
import { FirestoreServiceError } from "@/lib/firebase/firestore-errors";
import { requireFirebaseAppCheck } from "@/lib/firebase/app-check";

const maximumRequestBytes = 16 * 1024;

export async function POST(request: NextRequest) {
  if (!hasSameOriginRequest(request)) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }
  const appCheckError = await requireFirebaseAppCheck(request);
  if (appCheckError) return appCheckError;
  let body: unknown;
  try {
    body = await readLimitedJsonBody(request, maximumRequestBytes);
  } catch (error) {
    const status = error instanceof RangeError ? 413 : 400;
    return NextResponse.json(
      { error: status === 413 ? "request_too_large" : "invalid_request" },
      { status },
    );
  }
  if (
    !body ||
    typeof body !== "object" ||
    !("idToken" in body) ||
    typeof body.idToken !== "string" ||
    body.idToken.length === 0 ||
    body.idToken.length > maximumRequestBytes ||
    !("profile" in body)
  ) {
    return NextResponse.json({ error: "invalid_request" }, { status: 400 });
  }

  try {
    const auth = getFirebaseAdminAuth();
    const token = await auth.verifyIdToken(body.idToken, true);
    const user = await auth.getUser(token.uid);
    if (
      user.disabled ||
      !user.email ||
      token.email?.trim().toLowerCase() !== user.email.trim().toLowerCase()
    ) {
      return NextResponse.json({ error: "registration_identity_invalid" }, { status: 401 });
    }

    const profileEmail = typeof body.profile === "object" && body.profile !== null
      && "email" in body.profile && typeof body.profile.email === "string"
      ? body.profile.email.trim().toLowerCase()
      : "";
    if (profileEmail !== user.email.trim().toLowerCase()) {
      return NextResponse.json({ error: "registration_identity_invalid" }, { status: 400 });
    }

    const result = await provisionFirebaseRegistration(
      getFirebaseAdminFirestore(),
      { uid: user.uid, email: user.email, emailVerified: user.emailVerified },
      body.profile,
    );
    return NextResponse.json(result, {
      status: result.created ? 201 : 200,
      headers: { "cache-control": "no-store" },
    });
  } catch (error) {
    if (error instanceof FirestoreServiceError) {
      const status = error.code === "already-exists" ? 409 : 400;
      return NextResponse.json({ error: error.code }, { status });
    }
    if (
      error &&
      typeof error === "object" &&
      "code" in error &&
      typeof error.code === "string" &&
      error.code.startsWith("auth/")
    ) {
      return NextResponse.json({ error: "invalid_auth_token" }, { status: 401 });
    }
    throw error;
  }
}
