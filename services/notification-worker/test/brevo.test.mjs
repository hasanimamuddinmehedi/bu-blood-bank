import assert from "node:assert/strict";
import { test } from "node:test";
import { createBrevoDelivery } from "../src/brevo.mjs";
import { resolveEmailDeliveryPolicy } from "../../shared/email-delivery-policy.mjs";

const deliveryPolicy = resolveEmailDeliveryPolicy({
  FIREBASE_PROJECT_ID: "bu-blood-bank-staging",
  EMAIL_DELIVERY_MODE: "test",
  EMAIL_TEST_PROJECT_ID: "bu-blood-bank-staging",
  EMAIL_RECIPIENT_ALLOWLIST: "member@example.invalid",
  EMAIL_LIVE_SENDS_ENABLED: "false",
});

function providerResponse(status, body = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

test("Brevo delivery sends localized template content with server credentials and returns provider ID", async () => {
  let request;
  const deliver = createBrevoDelivery({
    apiKey: "mock-secret",
    senderEmail: "noreply@example.invalid",
    senderName: "BU Blood Bank",
    appOrigin: "https://bu.example",
    deliveryPolicy,
    fetchImpl: async (url, options) => {
      request = { url, options };
      return providerResponse(201, { messageId: "mock-message-id" });
    },
  });

  assert.deepEqual(
    await deliver({
      email: "member@example.invalid",
      notificationType: "request",
      notificationTitle: "Critical blood request",
      locale: "en",
      recipientName: "Test Member",
    }),
    { kind: "accepted", messageId: "mock-message-id" },
  );
  assert.equal(request.url, "https://api.brevo.com/v3/smtp/email");
  assert.equal(request.options.headers["api-key"], "mock-secret");
  const body = JSON.parse(request.options.body);
  assert.deepEqual(body.to, [{ email: "member@example.invalid" }]);
  assert.equal(body.subject, "Critical blood request | BU Blood Bank");
  assert.match(body.htmlContent, /Open notification center/);
  assert.match(body.htmlContent, /https:\/\/bu\.example\/notifications/);
  assert.equal(body.htmlContent.includes("hospital"), false);
  assert.equal(body.textContent.includes("hospital"), false);
});

test("Brevo rate limits are retryable while rejected and ambiguous results are terminal", async () => {
  const options = {
    apiKey: "mock-secret",
    senderEmail: "noreply@example.invalid",
    senderName: "BU Blood Bank",
    deliveryPolicy,
  };
  const rateLimited = createBrevoDelivery({
    ...options,
    deliveryPolicy,
    fetchImpl: async () => providerResponse(429),
  });
  const rejected = createBrevoDelivery({
    ...options,
    deliveryPolicy,
    fetchImpl: async () => providerResponse(400),
  });
  const uncertain = createBrevoDelivery({
    ...options,
    deliveryPolicy,
    fetchImpl: async () => {
      throw new Error("mock network timeout");
    },
  });
  const recipient = {
    email: "member@example.invalid",
    notificationType: "system",
    notificationTitle: "Post approved",
    locale: "en",
  };
  assert.deepEqual(await rateLimited(recipient), {
    kind: "retryable",
    code: "provider_rate_limited",
  });
  assert.deepEqual(await rejected(recipient), {
    kind: "failed",
    code: "provider_rejected_400",
  });
  assert.deepEqual(await uncertain(recipient), {
    kind: "failed",
    code: "provider_outcome_uncertain",
  });
});

test("Brevo delivery refuses invalid templates or application origins without calling the provider", async () => {
  let called = false;
  const deliver = createBrevoDelivery({
    apiKey: "mock-secret",
    senderEmail: "noreply@example.invalid",
    senderName: "BU Blood Bank",
    appOrigin: "https://bu.example/path",
    deliveryPolicy,
    fetchImpl: async () => {
      called = true;
      return providerResponse(201);
    },
  });

  assert.deepEqual(await deliver({
    email: "member@example.invalid",
    notificationType: "request",
    notificationTitle: "Blood request submitted",
    locale: "en",
  }), { kind: "failed", code: "invalid_app_origin" });
  assert.equal(called, false);

  const unsupported = createBrevoDelivery({
    apiKey: "mock-secret",
    senderEmail: "noreply@example.invalid",
    deliveryPolicy,
    senderName: "BU Blood Bank",
    fetchImpl: async () => {
      called = true;
      return providerResponse(201);
    },
  });
  assert.deepEqual(await unsupported({
    email: "member@example.invalid",
    notificationType: "unknown",
    locale: "en",
  }), { kind: "failed", code: "unsupported_notification_type" });
  assert.equal(called, false);
});

test("test delivery mode blocks non-allowlisted recipients without contacting Brevo", async () => {
  let called = false;
  const deliver = createBrevoDelivery({
    apiKey: "synthetic-provider-key",
    senderEmail: "noreply@example.invalid",
    senderName: "BU Blood Bank",
    appOrigin: "https://staging.example",
    deliveryPolicy,
    fetchImpl: async () => {
      called = true;
      return providerResponse(201);
    },
  });

  assert.deepEqual(await deliver({
    email: "other@example.invalid",
    notificationType: "request",
    notificationTitle: "Blood request submitted",
    locale: "en",
  }), { kind: "failed", code: "email_recipient_not_allowlisted" });
  assert.equal(called, false);
});

test("disabled or invalid delivery policy never contacts Brevo", async () => {
  let called = false;
  const fetchImpl = async () => {
    called = true;
    return providerResponse(201);
  };
  const disabled = createBrevoDelivery({
    senderEmail: "",
    senderName: "",
    deliveryPolicy: resolveEmailDeliveryPolicy({ EMAIL_DELIVERY_MODE: "disabled" }),
    fetchImpl,
  });
  const invalid = createBrevoDelivery({
    apiKey: "synthetic-provider-key",
    senderEmail: "noreply@example.invalid",
    senderName: "BU Blood Bank",
    deliveryPolicy: resolveEmailDeliveryPolicy({}),
    fetchImpl,
  });
  const recipient = {
    email: "member@example.invalid",
    notificationType: "request",
    notificationTitle: "Blood request submitted",
    locale: "en",
  };

  assert.deepEqual(await disabled(recipient), {
    kind: "failed",
    code: "email_delivery_disabled",
  });
  assert.deepEqual(await invalid(recipient), {
    kind: "failed",
    code: "email_delivery_configuration_invalid",
  });
  assert.equal(called, false);
});
