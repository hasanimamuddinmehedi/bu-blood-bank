import assert from "node:assert/strict";
import { afterEach, test } from "node:test";

const originalFetch = globalThis.fetch;
const originalEnvironment = {
  CRON_SECRET: process.env.CRON_SECRET,
  NOTIFICATION_WORKER_TOKEN: process.env.NOTIFICATION_WORKER_TOKEN,
  NOTIFICATION_WORKER_URL: process.env.NOTIFICATION_WORKER_URL,
};

afterEach(() => {
  globalThis.fetch = originalFetch;
  for (const [name, value] of Object.entries(originalEnvironment)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
});

async function loadRoute() {
  return import("../src/app/api/cron/notifications/route.ts");
}

test("notification cron proxy rejects callers without the cron bearer token", async () => {
  process.env.CRON_SECRET = "test-cron-secret-0123456789-abcdefghijk";
  let fetchCalled = false;
  globalThis.fetch = async () => {
    fetchCalled = true;
    throw new Error("unexpected fetch");
  };

  const { POST } = await loadRoute();
  const response = await POST(new Request("http://localhost/api/cron/notifications"));
  assert.equal(response.status, 401);
  assert.equal(fetchCalled, false);
});

test("notification cron proxy forwards only to the configured Firebase worker", async () => {
  process.env.CRON_SECRET = "test-cron-secret-0123456789-abcdefghijk";
  process.env.NOTIFICATION_WORKER_TOKEN = "test-worker-token-9876543210-abcdefgh";
  process.env.NOTIFICATION_WORKER_URL = "http://127.0.0.1:10000";
  let captured;
  globalThis.fetch = async (input, init) => {
    captured = { url: String(input), init };
    return Response.json({ claimed: 2, sent: 2 }, { status: 200 });
  };

  const { POST } = await loadRoute();
  const response = await POST(new Request("http://localhost/api/cron/notifications", {
    method: "POST",
    headers: { authorization: `Bearer ${process.env.CRON_SECRET}` },
  }));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { claimed: 2, sent: 2 });
  assert.equal(captured.url, "http://127.0.0.1:10000/process");
  assert.equal(captured.init.method, "POST");
  assert.equal(captured.init.headers.authorization, `Bearer ${process.env.NOTIFICATION_WORKER_TOKEN}`);
  assert.equal(captured.init.cache, "no-store");
});

test("notification cron proxy reports worker failures without a Supabase fallback", async () => {
  process.env.CRON_SECRET = "test-cron-secret-0123456789-abcdefghijk";
  process.env.NOTIFICATION_WORKER_TOKEN = "test-worker-token-9876543210-abcdefgh";
  process.env.NOTIFICATION_WORKER_URL = "https://worker.example.invalid";
  globalThis.fetch = async () => Response.json({ error: "worker_operation_failed" }, { status: 503 });

  const { POST } = await loadRoute();
  const response = await POST(new Request("http://localhost/api/cron/notifications", {
    method: "POST",
    headers: { authorization: `Bearer ${process.env.CRON_SECRET}` },
  }));
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: "worker_operation_failed" });
});

test("notification cron proxy refuses to forward when its two service tokens are equal", async () => {
  const sharedToken = "shared-cron-and-worker-token-0123456789";
  process.env.CRON_SECRET = sharedToken;
  process.env.NOTIFICATION_WORKER_TOKEN = sharedToken;
  let fetchCalled = false;
  globalThis.fetch = async () => {
    fetchCalled = true;
    throw new Error("unexpected fetch");
  };

  const { POST } = await loadRoute();
  const response = await POST(new Request("http://localhost/api/cron/notifications", {
    method: "POST",
    headers: { authorization: `Bearer ${sharedToken}` },
  }));
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), {
    error: "Notification worker configuration is incomplete.",
  });
  assert.equal(fetchCalled, false);
});
