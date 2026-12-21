import assert from "node:assert/strict";
import test from "node:test";
import { createVerificationEmailSender } from "../src/email.mjs";
import { resolveEmailDeliveryPolicy } from "../../shared/email-delivery-policy.mjs";

const deliveryPolicy = resolveEmailDeliveryPolicy({
  FIREBASE_PROJECT_ID: "bu-blood-bank-staging",
  EMAIL_DELIVERY_MODE: "test",
  EMAIL_TEST_PROJECT_ID: "bu-blood-bank-staging",
  EMAIL_RECIPIENT_ALLOWLIST: "member&test@example.invalid,member@example.invalid",
  EMAIL_LIVE_SENDS_ENABLED: "false",
});

test("verification email sender generates a Firebase link and sends it through Brevo", async () => {
  let generatedFor;
  let request;
  const send = createVerificationEmailSender({
    auth: {
      generateEmailVerificationLink: async (email, settings) => {
        generatedFor = { email, settings };
        return "https://firebase.example/action?oobCode=abc&continueUrl=https://bu.example";
      },
    },
    appOrigin: "https://bu.example",
    apiKey: "test-key",
    senderEmail: "noreply@example.invalid",
    senderName: "<BU Blood Bank>",
    deliveryPolicy,
    fetchImpl: async (url, options) => {
      request = { url, options };
      return { ok: true };
    },
  });

  await send("member&test@example.invalid");

  assert.deepEqual(generatedFor, {
    email: "member&test@example.invalid",
    settings: { url: "https://bu.example/auth/verified" },
  });
  assert.equal(request.url, "https://api.brevo.com/v3/smtp/email");
  assert.equal(request.options.headers["api-key"], "test-key");
  const payload = JSON.parse(request.options.body);
  assert.equal(payload.to[0].email, "member&test@example.invalid");
  assert.match(payload.htmlContent, /member&amp;test@example\.invalid/);
  assert.match(payload.htmlContent, /oobCode=abc&amp;continueUrl=/);
  assert.match(payload.htmlContent, /&lt;BU Blood Bank&gt;/);
});

test("verification email sender reports Brevo delivery failures", async () => {
  const send = createVerificationEmailSender({
    auth: { generateEmailVerificationLink: async () => "https://firebase.example/action" },
    appOrigin: "https://bu.example",
    apiKey: "test-key",
    senderEmail: "noreply@example.invalid",
    deliveryPolicy,
    fetchImpl: async () => ({ ok: false, status: 429 }),
  });

  await assert.rejects(send("member@example.invalid"), /Brevo rejected.*429/);
});

test("verification sender blocks recipients outside the allowlist before generating links", async () => {
  let generated = false;
  let sent = false;
  const send = createVerificationEmailSender({
    auth: {
      generateEmailVerificationLink: async () => {
        generated = true;
        return "https://firebase.example/action";
      },
    },
    appOrigin: "https://bu.example",
    apiKey: "test-key",
    senderEmail: "noreply@example.invalid",
    deliveryPolicy,
    fetchImpl: async () => {
      sent = true;
      return { ok: true };
    },
  });

  await assert.rejects(send("other@example.invalid"), /not allowlisted/);
  assert.equal(generated, false);
  assert.equal(sent, false);
});

test("verification sender refuses disabled, missing, and incomplete delivery configuration", async () => {
  let called = false;
  const fetchImpl = async () => {
    called = true;
    return { ok: true };
  };
  const cases = [
    createVerificationEmailSender({
      auth: { generateEmailVerificationLink: async () => "https://firebase.example/action" },
      appOrigin: "https://bu.example",
      deliveryPolicy: resolveEmailDeliveryPolicy({ EMAIL_DELIVERY_MODE: "disabled" }),
      fetchImpl,
    }),
    createVerificationEmailSender({
      auth: { generateEmailVerificationLink: async () => "https://firebase.example/action" },
      appOrigin: "https://bu.example",
      apiKey: "test-key",
      senderEmail: "noreply@example.invalid",
      fetchImpl,
    }),
    createVerificationEmailSender({
      auth: { generateEmailVerificationLink: async () => "https://firebase.example/action" },
      appOrigin: "https://bu.example",
      apiKey: "",
      senderEmail: "noreply@example.invalid",
      deliveryPolicy,
      fetchImpl,
    }),
  ];

  await assert.rejects(cases[0]("member&test@example.invalid"), /disabled/);
  await assert.rejects(cases[1]("member&test@example.invalid"), /configuration is invalid/);
  await assert.rejects(cases[2]("member&test@example.invalid"), /Brevo configuration is incomplete/);
  assert.equal(called, false);
});
