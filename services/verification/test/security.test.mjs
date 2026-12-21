import assert from "node:assert/strict";
import test from "node:test";
import {
  escapeHtml,
  getBearerToken,
  isAllowedOrigin,
  parseAllowedOrigins,
} from "../src/security.mjs";

test("origin allowlist accepts only exact HTTP(S) origins", () => {
  const origins = parseAllowedOrigins("https://bu.example");

  assert.equal(isAllowedOrigin("https://bu.example", origins), true);
  assert.equal(isAllowedOrigin("https://bu.example.attacker.test", origins), false);
  assert.equal(isAllowedOrigin("https://bu.example/path", origins), false);
  assert.throws(() => parseAllowedOrigins("https://bu.example/path"));
  assert.throws(() => parseAllowedOrigins("https://bu.example, http://localhost:3000"));
  assert.throws(() => parseAllowedOrigins("http://bu.example"));
  assert.throws(() => parseAllowedOrigins("*"));
  assert.equal(parseAllowedOrigins("http://localhost:3000").has("http://localhost:3000"), true);
});

test("bearer token parser rejects malformed authorization headers", () => {
  assert.equal(getBearerToken("Bearer token-value"), "token-value");
  assert.equal(getBearerToken("bearer token-value"), "token-value");
  assert.equal(getBearerToken("Basic token-value"), null);
  assert.equal(getBearerToken("Bearer token value"), null);
  assert.equal(getBearerToken(undefined), null);
});

test("HTML content is escaped before it is embedded in an email", () => {
  assert.equal(escapeHtml(`<script a="b">&'`), "&lt;script a=&quot;b&quot;&gt;&amp;&#39;");
});
