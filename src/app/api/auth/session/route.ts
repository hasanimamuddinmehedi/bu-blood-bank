import { NextResponse, type NextRequest } from "next/server";
import {
  createFirebaseSession,
  FirebaseSessionVerificationError,
  FIREBASE_SESSION_COOKIE,
  getFirebaseMemberSession,
  getFirebaseSessionCookieOptions,
  revokeFirebaseSessionCookie,
} from "@/lib/firebase/session";
import {
  getFirebaseAdminAuth,
  getFirebaseAdminFirestore,
} from "@/lib/firebase/admin";
import { hasSameOriginRequest } from "@/lib/firebase/request-security";
import { synchronizeFirebaseMemberIdentity } from "@/services/firebase/identity-synchronization";
import { requireFirebaseAppCheck } from "@/lib/firebase/app-check";

const maximumRequestBytes = 16 * 1024;

async function readJsonBody(request: NextRequest): Promise<unknown> {
  if (!request.body) return null;
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    totalBytes += value.byteLength;
    if (totalBytes > maximumRequestBytes) {
      await reader.cancel();
      throw new RangeError("request_too_large");
    }
    chunks.push(value);
  }

  const bytes = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return JSON.parse(new TextDecoder().decode(bytes));
}

export async function POST(request: NextRequest) {
  if (!hasSameOriginRequest(request)) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }
  const appCheckError = await requireFirebaseAppCheck(request);
  if (appCheckError) return appCheckError;
  const contentType = request.headers.get("content-type")?.split(";")[0].trim();
  const contentLengthHeader = request.headers.get("content-length");
  const contentLength = contentLengthHeader === null ? null : Number(contentLengthHeader);
  if (
    contentType !== "application/json" ||
    (contentLength !== null &&
      (!Number.isFinite(contentLength) || contentLength < 1 || contentLength > maximumRequestBytes))
  ) {
    return NextResponse.json({ error: "invalid_request" }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await readJsonBody(request);
  } catch (error) {
    const status = error instanceof RangeError ? 413 : 400;
    return NextResponse.json({ error: status === 413 ? "request_too_large" : "invalid_request" }, { status });
  }
  if (
    !body ||
    typeof body !== "object" ||
    !("idToken" in body) ||
    typeof body.idToken !== "string" ||
    !body.idToken ||
    body.idToken.length > maximumRequestBytes
  ) {
    return NextResponse.json({ error: "invalid_request" }, { status: 400 });
  }

  try {
    const sessionCookie = await createFirebaseSession(body.idToken);
    const auth = getFirebaseAdminAuth();
    const decodedToken = await auth.verifyIdToken(body.idToken, true);
    const user = await auth.getUser(decodedToken.uid);
    if (!user.email || !user.emailVerified || user.disabled) {
      return NextResponse.json({ error: "verified_account_required" }, { status: 401 });
    }
    const db = getFirebaseAdminFirestore();
    const profileSnapshot = await db.collection("users").doc(user.uid).get();
    if (!profileSnapshot.exists) {
      return NextResponse.json(
        { error: "registration_profile_required" },
        { status: 403, headers: { "cache-control": "no-store" } },
      );
    }
    await synchronizeFirebaseMemberIdentity(db, {
      uid: user.uid,
      email: user.email,
      emailVerified: user.emailVerified,
    });
    const response = NextResponse.json(
      { status: "authenticated" },
      { headers: { "cache-control": "no-store" } },
    );
    response.cookies.set(
      FIREBASE_SESSION_COOKIE,
      sessionCookie,
      getFirebaseSessionCookieOptions(),
    );
    return response;
  } catch (error) {
    if (!(error instanceof FirebaseSessionVerificationError)) throw error;
    return NextResponse.json({ error: "verified_account_required" }, { status: 401 });
  }
}

export async function GET(request: NextRequest) {
  const appCheckError = await requireFirebaseAppCheck(request);
  if (appCheckError) return appCheckError;
  const session = await getFirebaseMemberSession();
  if (!session) {
    return NextResponse.json(
      { error: "unauthenticated" },
      { status: 401, headers: { "cache-control": "no-store" } },
    );
  }
  return NextResponse.json(session, {
    headers: { "cache-control": "no-store" },
  });
}

export async function DELETE(request: NextRequest) {
  if (!hasSameOriginRequest(request)) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }
  const appCheckError = await requireFirebaseAppCheck(request);
  if (appCheckError) return appCheckError;
  await revokeFirebaseSessionCookie(
    request.cookies.get(FIREBASE_SESSION_COOKIE)?.value,
  );
  const response = NextResponse.json(
    { status: "signed_out" },
    { headers: { "cache-control": "no-store" } },
  );
  response.cookies.set(FIREBASE_SESSION_COOKIE, "", {
    ...getFirebaseSessionCookieOptions(),
    maxAge: 0,
  });
  return response;
}
