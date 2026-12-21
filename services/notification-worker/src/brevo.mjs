import { renderNotificationEmail } from "./email/render-email.mjs";
import { isEmailProviderConfigured, isEmailRecipientAllowed } from "../../shared/email-delivery-policy.mjs";

export function createBrevoDelivery({
  apiKey,
  senderEmail,
  senderName,
  appOrigin,
  deliveryPolicy,
  fetchImpl = fetch,
}) {
  return async (recipient) => {
    if (!deliveryPolicy?.valid) {
      return { kind: "failed", code: "email_delivery_configuration_invalid" };
    }
    if (deliveryPolicy.mode === "disabled") {
      return { kind: "failed", code: "email_delivery_disabled" };
    }
    if (!isEmailRecipientAllowed(deliveryPolicy, recipient.email)) {
      return { kind: "failed", code: "email_recipient_not_allowlisted" };
    }
    if (!isEmailProviderConfigured({
      BREVO_API_KEY: apiKey,
      BREVO_SENDER_EMAIL: senderEmail,
      BREVO_SENDER_NAME: senderName,
    })) {
      return { kind: "failed", code: "provider_not_configured" };
    }
    const rendered = renderNotificationEmail({ ...recipient, appOrigin });
    if (!rendered.ok) return { kind: "failed", code: rendered.code };

    try {
      const response = await fetchImpl("https://api.brevo.com/v3/smtp/email", {
        method: "POST",
        headers: {
          "api-key": apiKey,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          sender: { email: senderEmail, name: senderName },
          to: [{ email: recipient.email }],
          ...rendered.email,
        }),
        signal: AbortSignal.timeout(15_000),
      });
      if (response.status === 429) {
        return { kind: "retryable", code: "provider_rate_limited" };
      }
      if (!response.ok) {
        return { kind: "failed", code: `provider_rejected_${response.status}` };
      }
      let responseData;
      try {
        responseData = await response.json();
      } catch {
        responseData = null;
      }
      return {
        kind: "accepted",
        messageId: typeof responseData?.messageId === "string"
          ? responseData.messageId.slice(0, 200)
          : null,
      };
    } catch {
      return { kind: "failed", code: "provider_outcome_uncertain" };
    }
  };
}
