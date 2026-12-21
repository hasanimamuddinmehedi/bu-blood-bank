import { timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";
import { resolve } from "node:path";
import { cert, getApps, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { fileURLToPath } from "node:url";
import { createBrevoDelivery } from "./brevo.mjs";
import { isValidApplicationOrigin } from "./email/render-email.mjs";
import {
  isEmailProviderConfigured,
  resolveEmailDeliveryPolicy,
} from "../../shared/email-delivery-policy.mjs";
import {
  expireNotifications,
  expireOverdueBloodRequests,
  processPendingJobs,
} from "./processor.mjs";

function isLoopbackHost(value, protocolAllowed = false) {
  if (typeof value !== "string") return false;
  try {
    const url = new URL(protocolAllowed || value.includes("://") ? value : `http://${value}`);
    return ["localhost", "127.0.0.1", "::1"].includes(url.hostname)
      && Number(url.port) > 0;
  } catch {
    return false;
  }
}

function firebaseApp() {
  if (getApps().length) return getApps()[0];
  const projectId = process.env.FIREBASE_PROJECT_ID;
  if (!projectId) throw new Error("FIREBASE_PROJECT_ID is required.");
  const firestoreEmulatorHost = process.env.FIRESTORE_EMULATOR_HOST;
  const authEmulatorHost = process.env.FIREBASE_AUTH_EMULATOR_HOST;
  if (firestoreEmulatorHost || authEmulatorHost) {
    if (!isLoopbackHost(firestoreEmulatorHost) || !isLoopbackHost(authEmulatorHost)) {
      throw new Error("Both Firebase Emulator hosts must be configured on loopback.");
    }
    return initializeApp({ projectId });
  }
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
  const privateKey = process.env.FIREBASE_PRIVATE_KEY;
  if (!clientEmail || !privateKey) {
    throw new Error("Firebase Admin credentials are required.");
  }
  return initializeApp({
    projectId,
    credential: cert({
      projectId,
      clientEmail,
      privateKey: privateKey.replace(/\\n/g, "\n"),
    }),
  });
}

export function workerConfiguration(environment = process.env) {
  const authEmulatorHost = environment.FIREBASE_AUTH_EMULATOR_HOST;
  const firestoreEmulatorHost = environment.FIRESTORE_EMULATOR_HOST;
  const anyEmulatorHost = Boolean(authEmulatorHost || firestoreEmulatorHost);
  const emulatorHostsValid = isLoopbackHost(authEmulatorHost)
    && isLoopbackHost(firestoreEmulatorHost);
  const credentialsConfigured = Boolean(
    typeof environment.FIREBASE_CLIENT_EMAIL === "string"
      && environment.FIREBASE_CLIENT_EMAIL.trim()
      && typeof environment.FIREBASE_PRIVATE_KEY === "string"
      && environment.FIREBASE_PRIVATE_KEY.trim(),
  );
  const clientEmail = typeof environment.FIREBASE_CLIENT_EMAIL === "string"
    ? environment.FIREBASE_CLIENT_EMAIL.trim()
    : "";
  const privateKey = typeof environment.FIREBASE_PRIVATE_KEY === "string"
    ? environment.FIREBASE_PRIVATE_KEY.trim()
    : "";
  const credentialPairValid = Boolean(clientEmail) === Boolean(privateKey);
  const appOrigin = typeof environment.APP_ORIGIN === "string"
    ? environment.APP_ORIGIN.trim()
    : "";
  const emailDeliveryPolicy = resolveEmailDeliveryPolicy(environment);
  const emailProviderConfigured = emailDeliveryPolicy.valid
    && emailDeliveryPolicy.mode !== "disabled"
    && isEmailProviderConfigured(environment)
    && isValidApplicationOrigin(appOrigin);
  const emailDeliveryConfigured = emailDeliveryPolicy.valid
    && (emailDeliveryPolicy.mode === "disabled" || emailProviderConfigured);
  return {
    firebaseAdminConfigured: Boolean(environment.FIREBASE_PROJECT_ID)
      && credentialPairValid
      && (anyEmulatorHost ? emulatorHostsValid : credentialsConfigured),
    workerTokenConfigured: typeof environment.NOTIFICATION_WORKER_TOKEN === "string"
      && environment.NOTIFICATION_WORKER_TOKEN.length >= 32,
    emailDeliveryMode: emailDeliveryPolicy.mode ?? "invalid",
    emailDeliveryConfigured,
    emailProviderConfigured,
  };
}

function authorized(request, expected) {
  const supplied = request.headers.authorization?.replace(/^Bearer\s+/i, "");
  if (
    typeof expected !== "string"
    || expected.length < 32
    || !supplied
  ) {
    return false;
  }
  const expectedBuffer = Buffer.from(expected);
  const suppliedBuffer = Buffer.from(supplied);
  return expectedBuffer.length === suppliedBuffer.length
    && timingSafeEqual(expectedBuffer, suppliedBuffer);
}

function getLimit(url, fallback) {
  const raw = url.searchParams.get("limit");
  if (raw === null) return fallback;
  const value = Number(raw);
  return Number.isInteger(value) ? value : Number.NaN;
}

async function getTrustedFirebaseIdentity(uid) {
  try {
    const user = await getAuth(firebaseApp()).getUser(uid);
    if (
      !user
      || user.uid !== uid
      || typeof user.email !== "string"
      || user.emailVerified !== true
    ) {
      return null;
    }
    return {
      id: user.uid,
      email: user.email,
      emailVerified: true,
      disabled: user.disabled,
    };
  } catch (error) {
    if (
      error &&
      typeof error === "object" &&
      "code" in error &&
      error.code === "auth/user-not-found"
    ) {
      return null;
    }
    throw error;
  }
}

const deliverWithBrevo = createBrevoDelivery({
  apiKey: process.env.BREVO_API_KEY,
  senderEmail: process.env.BREVO_SENDER_EMAIL,
  senderName: process.env.BREVO_SENDER_NAME,
  appOrigin: process.env.APP_ORIGIN?.trim() || undefined,
  deliveryPolicy: resolveEmailDeliveryPolicy(process.env),
});

function sendJson(response, status, value) {
  response.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  response.end(JSON.stringify(value));
}

export function createNotificationWorkerServer({
  getDb = () => getFirestore(firebaseApp()),
  token = process.env.NOTIFICATION_WORKER_TOKEN,
  configuration = workerConfiguration(),
  deliver = deliverWithBrevo,
  getTrustedIdentity = getTrustedFirebaseIdentity,
  logger = console,
} = {}) {
  return createServer(async (request, response) => {
    const url = new URL(request.url ?? "/", "http://localhost");
    if (request.method === "GET" && ["/healthz", "/livez"].includes(url.pathname)) {
      sendJson(response, 200, { status: "ok" });
      return;
    }
    if (request.method === "GET" && url.pathname === "/readyz") {
      const checks = {
        firebaseAdmin: configuration.firebaseAdminConfigured,
        workerToken: configuration.workerTokenConfigured,
        emailDelivery: configuration.emailDeliveryConfigured === true,
        emailProvider: configuration.emailProviderConfigured,
        firestore: false,
      };
      if (checks.firebaseAdmin) {
        try {
          await getDb().collection("systemSettings").limit(1).get();
          checks.firestore = true;
        } catch {
          checks.firestore = false;
        }
      }
      const ready = checks.firebaseAdmin
        && checks.workerToken
        && checks.emailDelivery
        && checks.firestore;
      sendJson(response, ready ? 200 : 503, {
        status: ready ? "ready" : "not_ready",
        emailDeliveryMode: configuration.emailDeliveryMode ?? "invalid",
        checks,
      });
      return;
    }
    if (!authorized(request, token)) {
      sendJson(response, 401, { error: "unauthorized" });
      return;
    }
    if (request.method !== "POST" || !["/process", "/expire"].includes(url.pathname)) {
      sendJson(response, 404, { error: "not_found" });
      return;
    }

    const operation = url.pathname === "/process" ? "process" : "expire";
    try {
      if (operation === "process") {
        if (configuration.emailDeliveryConfigured !== true) {
          sendJson(response, 503, { error: "email_delivery_configuration_invalid" });
          return;
        }
        if (configuration.emailDeliveryMode === "disabled") {
          sendJson(response, 503, { error: "email_delivery_disabled" });
          return;
        }
      }
      const db = getDb();
      if (operation === "process") {
        const limit = getLimit(url, 20);
        if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
          sendJson(response, 400, { error: "invalid_limit" });
          return;
        }
        const result = await processPendingJobs({
          db,
          deliver,
          getTrustedIdentity,
          limit,
        });
        logger.info(JSON.stringify({ event: "notification_batch_completed", ...result }));
        sendJson(response, 200, result);
        return;
      }

      const dryRun = url.searchParams.get("dryRun") !== "false";
      const limit = getLimit(url, 400);
      if (!Number.isInteger(limit) || limit < 1 || limit > 400) {
        sendJson(response, 400, { error: "invalid_limit" });
        return;
      }
      const [notifications, bloodRequests] = await Promise.all([
        expireNotifications({ db, dryRun, limit }),
        expireOverdueBloodRequests({ db, dryRun, limit }),
      ]);
      const result = { notifications, bloodRequests };
      logger.info(JSON.stringify({ event: "expiration_batch_completed", dryRun, ...result }));
      sendJson(response, 200, result);
    } catch {
      logger.error(JSON.stringify({ event: "worker_operation_failed", operation }));
      sendJson(response, 500, { error: "worker_operation_failed" });
    }
  });
}

const invokedPath = process.argv[1]
  ? resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))
  : false;
if (invokedPath) {
  const port = Number(process.env.PORT ?? 10000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("PORT must be a valid TCP port.");
  }
  createNotificationWorkerServer().listen(port, "0.0.0.0");
}
