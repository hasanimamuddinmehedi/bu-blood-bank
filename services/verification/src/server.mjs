import { applicationDefault, cert, getApps, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { createVerificationApp } from "./app.mjs";
import { createVerificationEmailSender } from "./email.mjs";
import { parseAllowedOrigins } from "./security.mjs";
import {
  isEmailProviderConfigured,
  resolveEmailDeliveryPolicy,
} from "../../shared/email-delivery-policy.mjs";

const requiredEnvironment = [
  "APP_ORIGIN",
  "FIREBASE_PROJECT_ID",
];

for (const name of requiredEnvironment) {
  if (!process.env[name]?.trim()) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
}

const emailDeliveryPolicy = resolveEmailDeliveryPolicy(process.env);
if (!emailDeliveryPolicy.valid) {
  throw new Error(`Email delivery configuration is invalid: ${emailDeliveryPolicy.reason}.`);
}
if (
  emailDeliveryPolicy.mode !== "disabled"
  && !isEmailProviderConfigured(process.env, { requireSenderName: false })
) {
  throw new Error("Brevo configuration is incomplete.");
}

const allowedOrigins = parseAllowedOrigins(process.env.APP_ORIGIN);
const appOrigin = [...allowedOrigins][0];
const hasFirebaseClientEmail = Boolean(process.env.FIREBASE_CLIENT_EMAIL);
const hasFirebasePrivateKey = Boolean(process.env.FIREBASE_PRIVATE_KEY);
if (hasFirebaseClientEmail !== hasFirebasePrivateKey) {
  throw new Error("Configure both Firebase service-account fields or neither.");
}

const firebaseApp =
  getApps()[0] ??
  initializeApp(
    hasFirebaseClientEmail
      ? {
          credential: cert({
            projectId: process.env.FIREBASE_PROJECT_ID,
            clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
            privateKey: process.env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, "\n"),
          }),
          projectId: process.env.FIREBASE_PROJECT_ID,
        }
      : {
          credential: applicationDefault(),
          projectId: process.env.FIREBASE_PROJECT_ID,
        },
  );
const auth = getAuth(firebaseApp);
const sendVerificationEmail = createVerificationEmailSender({
  auth,
  appOrigin,
  apiKey: process.env.BREVO_API_KEY,
  senderEmail: process.env.BREVO_SENDER_EMAIL,
  senderName: process.env.BREVO_SENDER_NAME || "BU Blood Bank",
  deliveryPolicy: emailDeliveryPolicy,
});
const app = createVerificationApp({
  auth,
  allowedOrigins,
  sendVerificationEmail,
  emailDeliveryPolicy,
});

const port = Number(process.env.PORT || 10000);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error("PORT must be a valid TCP port.");
}

app.listen(port, () => {
  console.log(`BU Blood Bank verification service listening on port ${port}.`);
});
