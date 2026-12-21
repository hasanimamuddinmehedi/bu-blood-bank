import assert from "node:assert/strict";
import { test } from "node:test";
import { hasSameOriginRequest } from "../src/lib/firebase/request-security.ts";
import { getFirebaseSessionCookieOptions } from "../src/lib/firebase/session-core.ts";

function request({ origin, fetchSite } = {}) {
  const values = new Map();
  if (origin) values.set("origin", origin);
  if (fetchSite) values.set("sec-fetch-site", fetchSite);
  return {
    nextUrl: { origin: "http://localhost:3000" },
    headers: { get: (name) => values.get(name) ?? null },
  };
}

test("session-changing requests require same origin and reject cross-site fetches", () => {
  assert.equal(hasSameOriginRequest(request({ origin: "http://localhost:3000" })), true);
  assert.equal(hasSameOriginRequest(request()), false);
  assert.equal(hasSameOriginRequest(request({ origin: "https://attacker.invalid" })), false);
  assert.equal(
    hasSameOriginRequest(request({
      origin: "http://localhost:3000",
      fetchSite: "cross-site",
    })),
    false,
  );
});

test("Firebase session cookies are HTTP-only, scoped, short-lived, and secure in production", () => {
  const previousNodeEnv = process.env.NODE_ENV;
  try {
    process.env.NODE_ENV = "test";
    const development = getFirebaseSessionCookieOptions();
    assert.equal(development.httpOnly, true);
    assert.equal(development.secure, false);
    assert.equal(development.sameSite, "lax");
    assert.equal(development.path, "/");
    assert.equal(development.maxAge, 5 * 24 * 60 * 60);

    process.env.NODE_ENV = "production";
    assert.equal(getFirebaseSessionCookieOptions().secure, true);
  } finally {
    if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousNodeEnv;
  }
});
