import assert from "node:assert/strict";
import { createServer } from "node:http";
import test from "node:test";
import { createVerificationApp } from "../src/app.mjs";
import { parseAllowedOrigins } from "../src/security.mjs";
import { resolveEmailDeliveryPolicy } from "../../shared/email-delivery-policy.mjs";

const allowedOrigins = parseAllowedOrigins("https://bu.example");
const testEmailPolicy = resolveEmailDeliveryPolicy({
  FIREBASE_PROJECT_ID: "bu-blood-bank-staging",
  EMAIL_DELIVERY_MODE: "test",
  EMAIL_TEST_PROJECT_ID: "bu-blood-bank-staging",
  EMAIL_RECIPIENT_ALLOWLIST: "member@example.invalid",
  EMAIL_LIVE_SENDS_ENABLED: "false",
});

async function withServer(app, run) {
  const server = createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  try {
    await run(`http://127.0.0.1:${address.port}`);
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
}

function createAuth(user = {
  uid: "member-1",
  email: "member@example.invalid",
  emailVerified: false,
  disabled: false,
}) {
  return {
    verifyIdToken: async (token, checkRevoked) => {
      assert.equal(token, "valid-token");
      assert.equal(checkRevoked, true);
      return { uid: user.uid };
    },
    getUser: async (uid) => {
      assert.equal(uid, user.uid);
      return user;
    },
  };
}

test("verification endpoint requires a valid Firebase session", async () => {
  const app = createVerificationApp({
    auth: createAuth(),
    allowedOrigins,
    emailDeliveryPolicy: testEmailPolicy,
    sendVerificationEmail: async () => assert.fail("must not send"),
    logger: { error: assert.fail },
  });

  await withServer(app, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/send-verification-email`, { method: "POST" });
    assert.equal(response.status, 401);
    assert.deepEqual(await response.json(), { error: "authentication_required" });
  });
});

test("verification endpoint sends only to the authenticated unverified account", async () => {
  const sentTo = [];
  const app = createVerificationApp({
    auth: createAuth(),
    allowedOrigins,
    emailDeliveryPolicy: testEmailPolicy,
    sendVerificationEmail: async (email) => sentTo.push(email),
    logger: { error: assert.fail },
  });

  await withServer(app, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/send-verification-email`, {
      method: "POST",
      headers: {
        authorization: "Bearer valid-token",
        origin: "https://bu.example",
      },
    });

    assert.equal(response.status, 202);
    assert.equal(response.headers.get("access-control-allow-origin"), "https://bu.example");
    assert.deepEqual(sentTo, ["member@example.invalid"]);
  });
});

test("verification endpoint rejects untrusted origins", async () => {
  const app = createVerificationApp({
    auth: createAuth(),
    allowedOrigins,
    emailDeliveryPolicy: testEmailPolicy,
    sendVerificationEmail: async () => assert.fail("must not send"),
    logger: { error: assert.fail },
  });

  await withServer(app, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/send-verification-email`, {
      method: "POST",
      headers: {
        authorization: "Bearer valid-token",
        origin: "https://attacker.example",
      },
    });
    assert.equal(response.status, 403);
    assert.deepEqual(await response.json(), { error: "origin_not_allowed" });
  });
});

test("verification endpoint does not resend to a verified account", async () => {
  const app = createVerificationApp({
    auth: createAuth({ uid: "member-2", email: "verified@example.invalid", emailVerified: true }),
    allowedOrigins,
    emailDeliveryPolicy: testEmailPolicy,
    sendVerificationEmail: async () => assert.fail("must not send"),
    logger: { error: assert.fail },
  });

  await withServer(app, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/send-verification-email`, {
      method: "POST",
      headers: { authorization: "Bearer valid-token" },
    });
    assert.equal(response.status, 204);
  });
});

test("verification endpoint limits email sends per account", async () => {
  let sendCount = 0;
  const app = createVerificationApp({
    auth: createAuth(),
    allowedOrigins,
    emailDeliveryPolicy: testEmailPolicy,
    sendVerificationEmail: async () => {
      sendCount += 1;
    },
    logger: { error: assert.fail },
  });

  await withServer(app, async (baseUrl) => {
    const statuses = [];
    for (let index = 0; index < 4; index += 1) {
      const response = await fetch(`${baseUrl}/send-verification-email`, {
        method: "POST",
        headers: { authorization: "Bearer valid-token" },
      });
      statuses.push(response.status);
    }

    assert.deepEqual(statuses, [202, 202, 202, 429]);
    assert.equal(sendCount, 3);
  });
});

test("verification endpoint blocks disabled and invalid delivery modes without sending", async () => {
  for (const [emailDeliveryPolicy, expectedError] of [
    [
      resolveEmailDeliveryPolicy({ EMAIL_DELIVERY_MODE: "disabled" }),
      "email_delivery_disabled",
    ],
    [undefined, "email_delivery_configuration_invalid"],
  ]) {
    let sendCount = 0;
    const app = createVerificationApp({
      auth: createAuth(),
      allowedOrigins,
      emailDeliveryPolicy,
      sendVerificationEmail: async () => {
        sendCount += 1;
      },
      logger: { error: assert.fail },
    });

    await withServer(app, async (baseUrl) => {
      const response = await fetch(`${baseUrl}/send-verification-email`, {
        method: "POST",
        headers: { authorization: "Bearer valid-token" },
      });
      assert.equal(response.status, 503);
      assert.deepEqual(await response.json(), { error: expectedError });
      assert.equal(sendCount, 0);
    });
  }
});

test("verification endpoint blocks recipients outside the test allowlist", async () => {
  let sendCount = 0;
  const restrictedPolicy = resolveEmailDeliveryPolicy({
    FIREBASE_PROJECT_ID: "bu-blood-bank-staging",
    EMAIL_DELIVERY_MODE: "test",
    EMAIL_TEST_PROJECT_ID: "bu-blood-bank-staging",
    EMAIL_RECIPIENT_ALLOWLIST: "authorized@example.invalid",
    EMAIL_LIVE_SENDS_ENABLED: "false",
  });
  const app = createVerificationApp({
    auth: createAuth(),
    allowedOrigins,
    emailDeliveryPolicy: restrictedPolicy,
    sendVerificationEmail: async () => {
      sendCount += 1;
    },
    logger: { error: assert.fail },
  });

  await withServer(app, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/send-verification-email`, {
      method: "POST",
      headers: { authorization: "Bearer valid-token" },
    });
    assert.equal(response.status, 403);
    assert.deepEqual(await response.json(), { error: "recipient_not_allowlisted" });
    assert.equal(sendCount, 0);
  });
});

test("verification service health endpoint remains a liveness check", async () => {
  const app = createVerificationApp({
    auth: createAuth(),
    allowedOrigins,
    emailDeliveryPolicy: testEmailPolicy,
    sendVerificationEmail: async () => assert.fail("must not send"),
  });

  await withServer(app, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/health`);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { status: "ok" });
  });
});

test("verification delivery logs omit recipient identity, credentials, and message content", async () => {
  const logs = [];
  const app = createVerificationApp({
    auth: createAuth(),
    allowedOrigins,
    emailDeliveryPolicy: testEmailPolicy,
    sendVerificationEmail: async () => {
      throw new Error("private message body synthetic-provider-key");
    },
    logger: { error: (...args) => logs.push(args) },
  });

  await withServer(app, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/send-verification-email`, {
      method: "POST",
      headers: { authorization: "Bearer valid-token" },
    });
    assert.equal(response.status, 502);
  });

  const serializedLogs = JSON.stringify(logs);
  assert.doesNotMatch(serializedLogs, /member-1|member@example\.invalid|private message body|synthetic-provider-key/);
});
