const deliveryModes = new Set(["disabled", "test", "live"]);
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const nonProductionProjectPattern = /(?:^|-)(?:staging|stage|stg|test|testing|dev)(?:-|$)/i;
const providerEnvironmentNames = [
  "BREVO_API_KEY",
  "BREVO_SENDER_EMAIL",
  "BREVO_SENDER_NAME",
];

function trimmedEnvironmentValue(environment, name) {
  const value = environment[name];
  return typeof value === "string" ? value.trim() : "";
}

function parseRecipientAllowlist(value) {
  if (value === undefined || value === "") {
    return { valid: true, recipients: new Set() };
  }
  if (typeof value !== "string") {
    return { valid: false, recipients: new Set() };
  }

  const recipients = new Set();
  for (const entry of value.split(",")) {
    const recipient = entry.trim().toLowerCase();
    if (!recipient || recipient.length > 254 || !emailPattern.test(recipient) || recipients.has(recipient)) {
      return { valid: false, recipients: new Set() };
    }
    recipients.add(recipient);
  }
  return { valid: true, recipients };
}

function invalidPolicy(reason) {
  return {
    valid: false,
    mode: null,
    reason,
    allowedRecipients: new Set(),
  };
}

export function resolveEmailDeliveryPolicy(environment = {}) {
  const mode = environment.EMAIL_DELIVERY_MODE;
  if (typeof mode !== "string" || !deliveryModes.has(mode)) {
    return invalidPolicy("email_delivery_mode_invalid");
  }

  const rawAllowlist = environment.EMAIL_RECIPIENT_ALLOWLIST;
  const parsedAllowlist = parseRecipientAllowlist(rawAllowlist);
  const testProjectId = trimmedEnvironmentValue(environment, "EMAIL_TEST_PROJECT_ID");
  const projectId = trimmedEnvironmentValue(environment, "FIREBASE_PROJECT_ID");
  const liveConfirmation = environment.EMAIL_LIVE_SENDS_ENABLED;

  if (
    liveConfirmation !== undefined
    && liveConfirmation !== ""
    && liveConfirmation !== "true"
    && liveConfirmation !== "false"
  ) {
    return invalidPolicy("email_live_confirmation_invalid");
  }

  if (!parsedAllowlist.valid) {
    return invalidPolicy("email_recipient_allowlist_invalid");
  }

  if (mode === "disabled") {
    const hasProviderConfiguration = providerEnvironmentNames.some(
      (name) => trimmedEnvironmentValue(environment, name) !== "",
    );
    if (
      parsedAllowlist.recipients.size > 0
      || testProjectId
      || liveConfirmation === "true"
      || hasProviderConfiguration
    ) {
      return invalidPolicy("email_disabled_configuration_conflict");
    }
    return {
      valid: true,
      mode,
      reason: null,
      allowedRecipients: new Set(),
    };
  }

  if (mode === "test") {
    if (liveConfirmation === "true") {
      return invalidPolicy("email_test_live_configuration_conflict");
    }
    if (parsedAllowlist.recipients.size === 0) {
      return invalidPolicy("email_recipient_allowlist_required");
    }
    if (!projectId || !testProjectId || testProjectId !== projectId) {
      return invalidPolicy("email_test_project_mismatch");
    }
    if (!nonProductionProjectPattern.test(projectId)) {
      return invalidPolicy("email_test_project_not_staging");
    }
    return {
      valid: true,
      mode,
      reason: null,
      allowedRecipients: parsedAllowlist.recipients,
    };
  }

  if (
    !projectId || liveConfirmation !== "true"
    || parsedAllowlist.recipients.size > 0
    || testProjectId
    || nonProductionProjectPattern.test(projectId)
  ) {
    return invalidPolicy("email_live_configuration_conflict");
  }

  return {
    valid: true,
    mode,
    reason: null,
    allowedRecipients: new Set(),
  };
}

export function isEmailRecipientAllowed(policy, email) {
  if (!policy?.valid || policy.mode === "disabled" || typeof email !== "string") {
    return false;
  }
  if (policy.mode === "live") return true;
  return policy.allowedRecipients.has(email.trim().toLowerCase());
}

export function isEmailProviderConfigured(environment = {}, { requireSenderName = true } = {}) {
  const apiKey = trimmedEnvironmentValue(environment, "BREVO_API_KEY");
  const senderEmail = trimmedEnvironmentValue(environment, "BREVO_SENDER_EMAIL");
  const senderName = trimmedEnvironmentValue(environment, "BREVO_SENDER_NAME");
  return Boolean(
    apiKey
    && senderEmail.length <= 254
    && emailPattern.test(senderEmail)
    && (!requireSenderName || senderName),
  );
}
