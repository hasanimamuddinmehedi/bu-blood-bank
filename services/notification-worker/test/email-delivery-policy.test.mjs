import assert from "node:assert/strict";
import test from "node:test";
import {
  isEmailRecipientAllowed,
  resolveEmailDeliveryPolicy,
} from "../../shared/email-delivery-policy.mjs";

const stagingProject = "bu-blood-bank-staging";

function testEnvironment(overrides = {}) {
  return {
    FIREBASE_PROJECT_ID: stagingProject,
    EMAIL_DELIVERY_MODE: "test",
    EMAIL_TEST_PROJECT_ID: stagingProject,
    EMAIL_RECIPIENT_ALLOWLIST: "authorized@example.invalid",
    EMAIL_LIVE_SENDS_ENABLED: "false",
    BREVO_API_KEY: "synthetic-provider-key",
    BREVO_SENDER_EMAIL: "noreply@example.invalid",
    BREVO_SENDER_NAME: "BU Blood Bank",
    ...overrides,
  };
}

test("delivery policy requires an explicit recognized mode", () => {
  assert.equal(resolveEmailDeliveryPolicy({}).valid, false);
  assert.equal(
    resolveEmailDeliveryPolicy({ EMAIL_DELIVERY_MODE: "preview" }).reason,
    "email_delivery_mode_invalid",
  );
  assert.equal(resolveEmailDeliveryPolicy({
    EMAIL_DELIVERY_MODE: "disabled",
    BREVO_API_KEY: "unexpected-key",
  }).reason, "email_disabled_configuration_conflict");
});

test("disabled mode is safe only when provider and recipient configuration are absent", () => {
  const policy = resolveEmailDeliveryPolicy({
    EMAIL_DELIVERY_MODE: "disabled",
    EMAIL_LIVE_SENDS_ENABLED: "false",
  });
  assert.equal(policy.valid, true);
  assert.equal(policy.mode, "disabled");
  assert.equal(isEmailRecipientAllowed(policy, "authorized@example.invalid"), false);
});

test("test mode permits only explicitly allowlisted recipients using the declared staging project", () => {
  const policy = resolveEmailDeliveryPolicy(testEnvironment());
  assert.equal(policy.valid, true);
  assert.equal(isEmailRecipientAllowed(policy, "AUTHORIZED@example.invalid"), true);
  assert.equal(isEmailRecipientAllowed(policy, "other@example.invalid"), false);
});

test("test mode fails closed for missing, malformed, duplicate, or production project configuration", () => {
  assert.equal(
    resolveEmailDeliveryPolicy(testEnvironment({
      EMAIL_RECIPIENT_ALLOWLIST: "",
    })).reason,
    "email_recipient_allowlist_required",
  );
  assert.equal(
    resolveEmailDeliveryPolicy(testEnvironment({
      EMAIL_RECIPIENT_ALLOWLIST: "approved@example.invalid,,other@example.invalid",
    })).reason,
    "email_recipient_allowlist_invalid",
  );
  assert.equal(
    resolveEmailDeliveryPolicy(testEnvironment({
      EMAIL_RECIPIENT_ALLOWLIST: "approved@example.invalid, APPROVED@example.invalid",
    })).reason,
    "email_recipient_allowlist_invalid",
  );
  assert.equal(
    resolveEmailDeliveryPolicy(testEnvironment({
      FIREBASE_PROJECT_ID: "bu-blood-bank",
      EMAIL_TEST_PROJECT_ID: "bu-blood-bank",
    })).reason,
    "email_test_project_not_staging",
  );
});

test("test and live modes reject conflicting delivery configuration", () => {
  assert.equal(
    resolveEmailDeliveryPolicy(testEnvironment({
      EMAIL_LIVE_SENDS_ENABLED: "true",
    })).reason,
    "email_test_live_configuration_conflict",
  );
  assert.equal(
    resolveEmailDeliveryPolicy(testEnvironment({
      EMAIL_TEST_PROJECT_ID: "other-staging-project",
    })).reason,
    "email_test_project_mismatch",
  );
  assert.equal(
    resolveEmailDeliveryPolicy({
      EMAIL_DELIVERY_MODE: "live",
      EMAIL_LIVE_SENDS_ENABLED: "true",
    }).reason,
    "email_live_configuration_conflict",
  );
  assert.equal(
    resolveEmailDeliveryPolicy({
      EMAIL_DELIVERY_MODE: "live",
      EMAIL_LIVE_SENDS_ENABLED: "true",
    }).reason,
    "email_live_configuration_conflict",
  );
  assert.equal(
    resolveEmailDeliveryPolicy({
      FIREBASE_PROJECT_ID: "bu-blood-bank",
      EMAIL_DELIVERY_MODE: "live",
      EMAIL_LIVE_SENDS_ENABLED: "yes",
    }).reason,
    "email_live_confirmation_invalid",
  );
});

test("live mode requires explicit confirmation and rejects allowlists or staging projects", () => {
  const live = resolveEmailDeliveryPolicy({
    FIREBASE_PROJECT_ID: "bu-blood-bank",
    EMAIL_DELIVERY_MODE: "live",
    EMAIL_LIVE_SENDS_ENABLED: "true",
  });
  assert.equal(live.valid, true);
  assert.equal(isEmailRecipientAllowed(live, "any-recipient@example.invalid"), true);
  assert.equal(resolveEmailDeliveryPolicy({
    FIREBASE_PROJECT_ID: "bu-blood-bank",
    EMAIL_DELIVERY_MODE: "live",
  }).valid, false);
  assert.equal(resolveEmailDeliveryPolicy({
    FIREBASE_PROJECT_ID: stagingProject,
    EMAIL_DELIVERY_MODE: "live",
    EMAIL_LIVE_SENDS_ENABLED: "true",
  }).reason, "email_live_configuration_conflict");
  assert.equal(resolveEmailDeliveryPolicy({
    FIREBASE_PROJECT_ID: "bu-blood-bank",
    EMAIL_DELIVERY_MODE: "live",
    EMAIL_LIVE_SENDS_ENABLED: "true",
    EMAIL_RECIPIENT_ALLOWLIST: "authorized@example.invalid",
  }).reason, "email_live_configuration_conflict");
});
