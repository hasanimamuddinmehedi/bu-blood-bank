export type FirebaseAppCheckFailureReason =
  | "missing"
  | "invalid"
  | "expired"
  | "configuration"
  | "unavailable";

export type FirebaseAppCheckValidation =
  | { ok: true }
  | {
      ok: false;
      reason: FirebaseAppCheckFailureReason;
      status: 401 | 503;
      code: "app_check_required" | "app_check_invalid" | "app_check_unavailable";
    };

export class FirebaseAppCheckError extends Error {
  readonly reason: FirebaseAppCheckFailureReason;
  readonly code: "app_check_required" | "app_check_invalid" | "app_check_unavailable";

  constructor(
    reason: FirebaseAppCheckFailureReason,
    code: "app_check_required" | "app_check_invalid" | "app_check_unavailable",
  ) {
    super("Firebase App Check validation failed.");
    this.name = "FirebaseAppCheckError";
    this.reason = reason;
    this.code = code;
  }
}

type AppCheckVerifier = (
  token: string,
  options: { consume: true },
) => Promise<{ appId: string; alreadyConsumed?: boolean }>;

export function isFirebaseAppCheckEnforcementEnabled(
  environment: NodeJS.ProcessEnv = process.env,
  nodeEnvironment: string | undefined = process.env.NODE_ENV,
) {
  const configured = environment.FIREBASE_APPCHECK_ENFORCEMENT_ENABLED;
  if (configured === "true") return true;
  if (configured === "false") return false;
  return nodeEnvironment === "production";
}

function getErrorCode(error: unknown) {
  if (
    error &&
    typeof error === "object" &&
    "code" in error &&
    typeof error.code === "string"
  ) {
    return error.code;
  }
  return "";
}

export async function validateFirebaseAppCheckToken({
  token,
  expectedAppId,
  verifyToken,
}: {
  token: string | null;
  expectedAppId: string | undefined;
  verifyToken: AppCheckVerifier;
}): Promise<FirebaseAppCheckValidation> {
  if (!token?.trim()) {
    return {
      ok: false,
      reason: "missing",
      status: 401,
      code: "app_check_required",
    };
  }

  if (!expectedAppId?.trim()) {
    return {
      ok: false,
      reason: "configuration",
      status: 503,
      code: "app_check_unavailable",
    };
  }
  const normalizedToken = token.trim();
  if (normalizedToken.length > 4096) {
    return {
      ok: false,
      reason: "invalid",
      status: 401,
      code: "app_check_invalid",
    };
  }

  try {
    const response = await verifyToken(normalizedToken, { consume: true });
    if (response.appId !== expectedAppId.trim()) {
      return {
        ok: false,
        reason: "invalid",
        status: 401,
        code: "app_check_invalid",
      };
    }
    if (response.alreadyConsumed === true) {
      return {
        ok: false,
        reason: "invalid",
        status: 401,
        code: "app_check_invalid",
      };
    }
    return { ok: true };
  } catch (error) {
    const code = getErrorCode(error);
    if (code.includes("app-check-token-expired")) {
      return {
        ok: false,
        reason: "expired",
        status: 401,
        code: "app_check_invalid",
      };
    }
    if (
      code.includes("invalid-argument")
      || code.includes("invalid-credential")
      || code.includes("unauthenticated")
      || code.includes("permission-denied")
    ) {
      return {
        ok: false,
        reason: "invalid",
        status: 401,
        code: "app_check_invalid",
      };
    }
    return {
      ok: false,
      reason: "unavailable",
      status: 503,
      code: "app_check_unavailable",
    };
  }
}

export async function assertFirebaseAppCheckToken(
  token: string | null,
  {
    enforcementEnabled,
    expectedAppId,
    verifyToken,
  }: {
    enforcementEnabled: boolean;
    expectedAppId: string | undefined;
    verifyToken: AppCheckVerifier;
  },
) {
  if (!enforcementEnabled) return;
  const result = await validateFirebaseAppCheckToken({
    token,
    expectedAppId,
    verifyToken,
  });
  if (!result.ok) {
    throw new FirebaseAppCheckError(result.reason, result.code);
  }
}
