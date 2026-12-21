import express from "express";
import { rateLimit } from "express-rate-limit";
import helmet from "helmet";
import { getBearerToken, isAllowedOrigin } from "./security.mjs";
import { isEmailRecipientAllowed } from "../../shared/email-delivery-policy.mjs";

export function createVerificationApp({
  auth,
  allowedOrigins,
  sendVerificationEmail,
  emailDeliveryPolicy,
  logger = console,
}) {
  const app = express();
  app.set("trust proxy", 1);
  app.disable("x-powered-by");
  app.use(helmet());
  app.use(express.json({ limit: "16kb", strict: true }));
  app.use((request, response, next) => {
    const origin = request.get("origin");
    if (origin && !isAllowedOrigin(origin, allowedOrigins)) {
      response.status(403).json({ error: "origin_not_allowed" });
      return;
    }
    if (origin) {
      response.setHeader("Access-Control-Allow-Origin", origin);
      response.setHeader("Vary", "Origin");
      response.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
      response.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
    }
    if (request.method === "OPTIONS") {
      response.sendStatus(origin ? 204 : 403);
      return;
    }
    next();
  });

  app.get("/health", (_request, response) => {
    response.status(200).json({ status: "ok" });
  });

  const verificationLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 3,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    keyGenerator: (request) => request.auth.uid,
  });
  const verificationIpLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 30,
    standardHeaders: "draft-8",
    legacyHeaders: false,
  });

  app.post(
    "/send-verification-email",
    verificationIpLimiter,
    async (request, response, next) => {
      const token = getBearerToken(request.get("authorization"));
      if (!token) {
        response.status(401).json({ error: "authentication_required" });
        return;
      }

      try {
        const decoded = await auth.verifyIdToken(token, true);
        const user = await auth.getUser(decoded.uid);
        if (user.disabled || !user.email) {
          response.status(403).json({ error: "account_not_eligible" });
          return;
        }
        if (user.emailVerified) {
          response.status(204).end();
          return;
        }

        request.auth = { uid: user.uid, email: user.email };
        next();
      } catch {
        response.status(401).json({ error: "authentication_required" });
      }
    },
    verificationLimiter,
    async (request, response) => {
      if (!emailDeliveryPolicy?.valid) {
        response.status(503).json({ error: "email_delivery_configuration_invalid" });
        return;
      }
      if (emailDeliveryPolicy.mode === "disabled") {
        response.status(503).json({ error: "email_delivery_disabled" });
        return;
      }
      if (!isEmailRecipientAllowed(emailDeliveryPolicy, request.auth.email)) {
        response.status(403).json({ error: "recipient_not_allowlisted" });
        return;
      }
      try {
        await sendVerificationEmail(request.auth.email);
        response.status(202).json({ status: "accepted" });
      } catch {
        logger.error("Verification message delivery failed.", { code: "delivery_failed" });
        response.status(502).json({ error: "verification_email_unavailable" });
      }
    },
  );

  app.use((error, _request, response, _next) => {
    void _next;
    if (error?.type === "entity.too.large") {
      response.status(413).json({ error: "request_too_large" });
      return;
    }
    const category = error?.type === "entity.too.large"
      ? "request_too_large"
      : "internal_error";
    logger.error("Unhandled verification service error.", { category });
    response.status(500).json({ error: "internal_error" });
  });

  return app;
}
