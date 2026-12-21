import { NextResponse } from "next/server";
import { getFirebaseAdminAppCheck } from "@/lib/firebase/admin";
import {
  assertFirebaseAppCheckToken,
  FirebaseAppCheckError,
  isFirebaseAppCheckEnforcementEnabled,
} from "@/lib/firebase/app-check-validation";

export const FIREBASE_APP_CHECK_HEADER = "X-Firebase-AppCheck";

type AppCheckVerifier = (
  token: string,
  options: { consume: true },
) => Promise<{ appId: string; alreadyConsumed?: boolean }>;

export async function requireFirebaseAppCheckToken(
  token: string | null,
  {
    enforcementEnabled = isFirebaseAppCheckEnforcementEnabled(),
    expectedAppId = process.env.FIREBASE_APP_ID,
    verifyToken = (value, options) =>
      getFirebaseAdminAppCheck().verifyToken(value, options),
  }: {
    enforcementEnabled?: boolean;
    expectedAppId?: string;
    verifyToken?: AppCheckVerifier;
  } = {},
) {
  await assertFirebaseAppCheckToken(token, {
    enforcementEnabled,
    expectedAppId,
    verifyToken,
  });
}

export async function requireFirebaseAppCheckForFormData(formData: FormData) {
  const token = formData.get("firebaseAppCheckToken");
  await requireFirebaseAppCheckToken(
    typeof token === "string" && token ? token : null,
  );
}

export async function requireFirebaseAppCheck(
  request: Request,
  {
    enforcementEnabled = isFirebaseAppCheckEnforcementEnabled(),
    expectedAppId = process.env.FIREBASE_APP_ID,
    verifyToken = (token, options) =>
      getFirebaseAdminAppCheck().verifyToken(token, options),
  }: {
    enforcementEnabled?: boolean;
    expectedAppId?: string;
    verifyToken?: AppCheckVerifier;
  } = {},
) {
  if (!enforcementEnabled) return null;
  try {
    await requireFirebaseAppCheckToken(
      request.headers.get(FIREBASE_APP_CHECK_HEADER),
      { enforcementEnabled, expectedAppId, verifyToken },
    );
    return null;
  } catch (error) {
    if (!(error instanceof FirebaseAppCheckError)) throw error;
    const status = error.reason === "unavailable"
      || error.reason === "configuration"
      ? 503
      : 401;
    return NextResponse.json(
      { error: error.code },
      {
        status,
        headers: { "cache-control": "no-store" },
      },
    );
  }
}
