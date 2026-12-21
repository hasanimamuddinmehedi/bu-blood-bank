import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  assertFirebaseAppCheckToken,
  isFirebaseAppCheckEnforcementEnabled,
  validateFirebaseAppCheckToken,
} from "../src/lib/firebase/app-check-validation.ts";
import {
  getFirebaseAppCheckHeader,
  shouldInitializeFirebaseAppCheck,
} from "../src/lib/firebase/app-check-config.ts";

const expectedAppId = "1:123456789:web:synthetic";

test("App Check accepts a verified token for the configured Web App", async () => {
  const result = await validateFirebaseAppCheckToken({
    token: "synthetic-valid-token",
    expectedAppId,
    verifyToken: async (token, options) => {
      assert.equal(token, "synthetic-valid-token");
      assert.deepEqual(options, { consume: true });
      return { appId: expectedAppId };
    },
  });
  assert.deepEqual(result, { ok: true });
});

test("App Check rejects missing, malformed, mismatched, and expired tokens", async () => {
  const missing = await validateFirebaseAppCheckToken({
    token: null,
    expectedAppId,
    verifyToken: async () => ({ appId: expectedAppId }),
  });
  assert.deepEqual(missing, {
    ok: false,
    reason: "missing",
    status: 401,
    code: "app_check_required",
  });

  const malformed = await validateFirebaseAppCheckToken({
    token: "x".repeat(4097),
    expectedAppId,
    verifyToken: async () => ({ appId: expectedAppId }),
  });
  assert.equal(malformed.reason, "invalid");

  const mismatched = await validateFirebaseAppCheckToken({
    token: "synthetic-mismatched",
    expectedAppId,
    verifyToken: async () => ({ appId: "another-web-app" }),
  });
  assert.equal(mismatched.reason, "invalid");

  const consumed = await validateFirebaseAppCheckToken({
    token: "synthetic-consumed",
    expectedAppId,
    verifyToken: async () => ({
      appId: expectedAppId,
      alreadyConsumed: true,
    }),
  });
  assert.equal(consumed.reason, "invalid");
  assert.equal(consumed.code, "app_check_invalid");

  const invalid = await validateFirebaseAppCheckToken({
    token: "synthetic-invalid",
    expectedAppId,
    verifyToken: async () => {
      throw { code: "app-check/invalid-argument" };
    },
  });
  assert.equal(invalid.reason, "invalid");
  assert.equal(invalid.code, "app_check_invalid");

  const expired = await validateFirebaseAppCheckToken({
    token: "synthetic-expired",
    expectedAppId,
    verifyToken: async () => {
      throw { code: "app-check/app-check-token-expired" };
    },
  });
  assert.equal(expired.reason, "expired");
  assert.equal(expired.code, "app_check_invalid");
});

test("App Check fails closed when configuration or verifier availability is incomplete", async () => {
  const configuration = await validateFirebaseAppCheckToken({
    token: "synthetic-token",
    expectedAppId: undefined,
    verifyToken: async () => ({ appId: expectedAppId }),
  });
  assert.equal(configuration.reason, "configuration");
  assert.equal(configuration.status, 503);

  const unavailable = await validateFirebaseAppCheckToken({
    token: "synthetic-token",
    expectedAppId,
    verifyToken: async () => {
      throw new Error("synthetic verifier unavailable");
    },
  });
  assert.equal(unavailable.reason, "unavailable");
  assert.equal(unavailable.status, 503);
});

test("client App Check initialization is disabled for emulator mode and missing site keys", () => {
  assert.equal(shouldInitializeFirebaseAppCheck({
    useEmulators: true,
    siteKey: "synthetic-recaptcha-key",
  }), false);
  assert.equal(shouldInitializeFirebaseAppCheck({
    useEmulators: false,
    siteKey: undefined,
  }), false);
  assert.equal(shouldInitializeFirebaseAppCheck({
    useEmulators: false,
    siteKey: "synthetic-recaptcha-key",
  }), true);
  assert.deepEqual(getFirebaseAppCheckHeader("synthetic-token"), {
    "X-Firebase-AppCheck": "synthetic-token",
  });
  assert.deepEqual(getFirebaseAppCheckHeader(""), {});
});

test("App Check enforcement is explicit and production fails closed on missing configuration", () => {
  assert.equal(isFirebaseAppCheckEnforcementEnabled({}), false);
  assert.equal(isFirebaseAppCheckEnforcementEnabled({
    FIREBASE_APPCHECK_ENFORCEMENT_ENABLED: "false",
  }), false);
  assert.equal(isFirebaseAppCheckEnforcementEnabled({
    FIREBASE_APPCHECK_ENFORCEMENT_ENABLED: "TRUE",
  }), false);
  assert.equal(isFirebaseAppCheckEnforcementEnabled({
    FIREBASE_APPCHECK_ENFORCEMENT_ENABLED: "true",
  }), true);
  assert.equal(isFirebaseAppCheckEnforcementEnabled({}, "production"), true);
  assert.equal(isFirebaseAppCheckEnforcementEnabled({
    FIREBASE_APPCHECK_ENFORCEMENT_ENABLED: "false",
  }, "production"), false);
  assert.equal(isFirebaseAppCheckEnforcementEnabled({}, "development"), false);
});

test("App Check enforcement disabled skips verification and enabled enforcement validates", async () => {
  let verifyCalls = 0;
  const verifyToken = async () => {
    verifyCalls += 1;
    return { appId: expectedAppId };
  };
  await assertFirebaseAppCheckToken(null, {
    enforcementEnabled: false,
    expectedAppId: undefined,
    verifyToken,
  });
  assert.equal(verifyCalls, 0);

  await assertFirebaseAppCheckToken("synthetic-valid", {
    enforcementEnabled: true,
    expectedAppId,
    verifyToken,
  });
  assert.equal(verifyCalls, 1);

  await assert.rejects(assertFirebaseAppCheckToken("synthetic-consumed", {
    enforcementEnabled: true,
    expectedAppId,
    verifyToken: async () => ({
      appId: expectedAppId,
      alreadyConsumed: true,
    }),
  }), (error) => error?.reason === "invalid");

  await assert.rejects(assertFirebaseAppCheckToken(null, {
    enforcementEnabled: true,
    expectedAppId,
    verifyToken,
  }), (error) => error?.reason === "missing");
});

test("sensitive custom routes and all Server Actions require App Check", () => {
  const root = resolve(process.cwd());
  const routeFiles = [
    "src/app/api/auth/session/route.ts",
    "src/app/api/auth/profile/route.ts",
    "src/app/api/auth/registration-validation/route.ts",
    "src/app/api/notifications/stream/route.ts",
    "src/app/api/donors/[uid]/gallery/[photoId]/route.ts",
    "src/app/api/donations/[id]/proof/route.ts",
    "src/app/api/admin/donations/[id]/proof/route.ts",
  ];
  for (const file of routeFiles) {
    assert.match(
      readFileSync(resolve(root, file), "utf8"),
      /requireFirebaseAppCheck\(request\)/,
      `${file} lacks App Check validation`,
    );
  }

  const actionFiles = [
    ["src/app/actions/auth-actions.ts", 7],
    ["src/app/actions/community-actions.ts", 6],
    ["src/app/actions/admin-actions.ts", 7],
    ["src/app/actions/notification-actions.ts", 4],
    ["src/app/actions/moderation-actions.ts", 1],
  ];
  for (const [file, expectedCalls] of actionFiles) {
    const source = readFileSync(resolve(root, file), "utf8");
    const calls = source.match(/requireFirebaseAppCheck(?:Token|ForFormData)\(/g) ?? [];
    assert.equal(calls.length, expectedCalls, `${file} has incomplete Server Action coverage`);
  }

  const browserCallers = [
    "src/components/auth/auth-form.tsx",
    "src/components/auth/firebase-registration-recovery-form.tsx",
    "src/components/auth/firebase-email-verification.tsx",
    "src/lib/firebase/notification-stream.ts",
  ];
  for (const file of browserCallers) {
    assert.match(
      readFileSync(resolve(root, file), "utf8"),
      /getFirebaseAppCheckHeaders/,
      `${file} does not forward an App Check token`,
    );
  }

  const protectedResource = readFileSync(
    resolve(root, "src/components/protected-firebase-resource.tsx"),
    "utf8",
  );
  assert.match(protectedResource, /getFirebaseAppCheckHeaders/);

  const serverToServerFiles = [
    "src/app/api/cron/notifications/route.ts",
    "services/notification-worker/src/server.mjs",
    "services/verification/src/app.mjs",
  ];
  for (const file of serverToServerFiles) {
    const source = readFileSync(resolve(root, file), "utf8");
    assert.doesNotMatch(source, /requireFirebaseAppCheck/);
  }
});

test("Firestore and Storage rules require the exact configured Firebase App ID", () => {
  const root = resolve(process.cwd());
  const expectedAppId = "1:1098748955862:web:1883742df83247dd87cd77";
  for (const file of ["firestore.rules", "storage.rules"]) {
    const rules = readFileSync(resolve(root, file), "utf8");
    assert.match(rules, /request\.app_check != null/);
    assert.match(rules, /request\.app_check\.token\.app_id == '[^']+'/);
    assert.ok(rules.includes(`request.app_check.token.app_id == '${expectedAppId}'`));
  }
});
