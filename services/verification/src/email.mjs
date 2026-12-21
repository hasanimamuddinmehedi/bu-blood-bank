import { escapeHtml } from "./security.mjs";
import {
  isEmailProviderConfigured,
  isEmailRecipientAllowed,
} from "../../shared/email-delivery-policy.mjs";

export function createVerificationEmailSender({
  auth,
  appOrigin,
  apiKey,
  senderEmail,
  senderName = "BU Blood Bank",
  deliveryPolicy,
  fetchImpl = fetch,
}) {
  return async (email) => {
    if (!deliveryPolicy?.valid) {
      throw new Error("Email delivery configuration is invalid.");
    }
    if (deliveryPolicy.mode === "disabled") {
      throw new Error("Email delivery is disabled.");
    }
    if (!isEmailRecipientAllowed(deliveryPolicy, email)) {
      throw new Error("The recipient is not allowlisted.");
    }
    if (!isEmailProviderConfigured({
      BREVO_API_KEY: apiKey,
      BREVO_SENDER_EMAIL: senderEmail,
      BREVO_SENDER_NAME: senderName,
    }, { requireSenderName: false })) {
      throw new Error("Brevo configuration is incomplete.");
    }
    const verificationLink = await auth.generateEmailVerificationLink(email, {
      url: `${appOrigin}/auth/verified`,
    });
    const response = await fetchImpl("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: {
        accept: "application/json",
        "api-key": apiKey,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        sender: { email: senderEmail, name: senderName },
        to: [{ email }],
        subject: "Verify your BU Blood Bank email",
        textContent: `Verify your email address (${email}) to continue using BU Blood Bank: ${verificationLink}`,
        htmlContent: `<main><h1>Verify your email</h1><p>Confirm ${escapeHtml(email)} to continue using BU Blood Bank.</p><p><a href="${escapeHtml(verificationLink)}">Verify email address</a></p><p>If you did not create this account, you can ignore this message.</p><p>${escapeHtml(senderName)}</p></main>`,
      }),
      signal: AbortSignal.timeout(10_000),
    });

    if (!response.ok) {
      throw new Error(`Brevo rejected a verification message (${response.status}).`);
    }
  };
}
