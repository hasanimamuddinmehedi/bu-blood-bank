import { timingSafeEqual } from "node:crypto";

export const maxDuration = 60;

function matchesSecret(supplied: string | null, expected: string | undefined) {
  if (!supplied || !expected) return false;
  const suppliedBuffer = Buffer.from(supplied);
  const expectedBuffer = Buffer.from(expected);
  return suppliedBuffer.length === expectedBuffer.length
    && timingSafeEqual(suppliedBuffer, expectedBuffer);
}

function getWorkerEndpoint() {
  const rawUrl = process.env.NOTIFICATION_WORKER_URL;
  if (!rawUrl) throw new Error("NOTIFICATION_WORKER_URL is required.");
  const url = new URL(rawUrl);
  const localHost = ["localhost", "127.0.0.1", "::1"].includes(url.hostname);
  if (
    url.username
    || url.password
    || url.search
    || url.hash
    || url.pathname !== "/"
    || (url.protocol !== "https:" && !(url.protocol === "http:" && localHost))
  ) {
    throw new Error("NOTIFICATION_WORKER_URL must be an HTTPS origin or loopback HTTP origin.");
  }
  return new URL("/process", url);
}

async function processNotifications(request: Request) {
  const authorization = request.headers.get("authorization");
  const cronSecret = process.env.CRON_SECRET;
  if (
    !authorization?.startsWith("Bearer ")
    || !cronSecret
    || cronSecret.length < 32
    || !matchesSecret(authorization.slice(7), cronSecret)
  ) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const workerToken = process.env.NOTIFICATION_WORKER_TOKEN;
  if (
    !workerToken
    || workerToken.length < 32
    || matchesSecret(workerToken, cronSecret)
  ) {
    return Response.json({ error: "Notification worker configuration is incomplete." }, { status: 503 });
  }

  try {
    const response = await fetch(getWorkerEndpoint(), {
      method: "POST",
      headers: { authorization: `Bearer ${workerToken}` },
      cache: "no-store",
      signal: AbortSignal.timeout(55_000),
    });
    const body = await response.json() as unknown;
    return Response.json(body, { status: response.status });
  } catch {
    console.error("Firebase notification worker request failed.");
    return Response.json({ error: "Notification worker is unavailable." }, { status: 502 });
  }
}

export const GET = processNotifications;
export const POST = processNotifications;
