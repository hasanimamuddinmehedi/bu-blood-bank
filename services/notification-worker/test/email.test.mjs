import assert from "node:assert/strict";
import test from "node:test";
import { resolveEmailLocale } from "../src/email/language-resolver.mjs";
import { renderNotificationEmail } from "../src/email/render-email.mjs";
import { getNotificationTemplate } from "../src/email/template-registry.mjs";
import { buildEmailRecipient } from "../src/processor.mjs";
import { workerConfiguration } from "../src/server.mjs";

test("email locale uses the saved Bangla preference and falls back to English", () => {
  assert.equal(resolveEmailLocale("bn"), "bn");
  assert.equal(resolveEmailLocale("en"), "en");
  assert.equal(resolveEmailLocale(undefined), "en");
  assert.equal(resolveEmailLocale("fr"), "en");
});

test("request email is localized and excludes private notification details", () => {
  const result = renderNotificationEmail({
    notificationType: "request",
    notificationTitle: "Critical blood request",
    locale: "bn",
    recipientName: "\"<Test & Member>\nInjected 'line'",
    appOrigin: "https://bu.example",
    message: "Private hospital, patient phone, and full address",
    metadata: { patientIdentifier: "private-fixture" },
  });

  assert.equal(result.ok, true);
  assert.match(result.email.subject, /জরুরি রক্তের অনুরোধ/);
  assert.match(result.email.htmlContent, /<html lang="bn">/);
  assert.match(
    result.email.htmlContent,
    /&quot;&lt;Test &amp; Member&gt; Injected &#39;line&#39;/,
  );
  assert.match(result.email.htmlContent, /role="status"/);
  assert.match(result.email.htmlContent, /role="button"/);
  assert.match(result.email.htmlContent, /max-width:600px/);
  assert.match(result.email.htmlContent, /background:#A51C30/);
  assert.match(result.email.textContent, /প্রিয় "<Test & Member> Injected 'line',/);
  assert.match(result.email.textContent, /অবস্থা: অত্যন্ত জরুরি/);
  assert.match(result.email.htmlContent, /href="https:\/\/bu\.example\/notifications"/);
  assert.doesNotMatch(result.email.htmlContent, /Private hospital|patient phone|full address|private-fixture/);
  assert.doesNotMatch(result.email.textContent, /Private hospital|patient phone|full address|private-fixture/);
});

test("membership events have bilingual, status-specific copy without private review details", () => {
  const english = renderNotificationEmail({
    notificationType: "membership",
    notificationTitle: "Membership rejected",
    locale: "en",
    recipientName: "Synthetic Member",
    appOrigin: "https://bu.example",
    message: "private reviewer note",
    metadata: { reviewerEmail: "private@example.invalid" },
  });
  const bangla = renderNotificationEmail({
    notificationType: "membership",
    notificationTitle: "Membership restored",
    locale: "bn",
  });

  assert.equal(english.ok, true);
  assert.match(english.email.subject, /Membership application not approved/);
  assert.match(english.email.textContent, /Status: Not approved/);
  assert.match(english.email.htmlContent, /background:#A51C30/);
  assert.match(english.email.textContent, /Private review notes are not included/);
  assert.doesNotMatch(english.email.htmlContent, /private reviewer note|private@example\.invalid/);
  assert.equal(bangla.ok, true);
  assert.match(bangla.email.subject, /সদস্যপদ পুনর্বহাল হয়েছে/);
  assert.match(bangla.email.textContent, /অবস্থা: পুনর্বহাল/);
});

test("membership emails link to the recipient's current-state route", () => {
  const paths = [
    ["Membership application received", "/auth/pending"],
    ["Membership approved", "/dashboard"],
    ["Membership rejected", "/auth/membership-status?status=rejected"],
    ["Membership suspended", "/auth/membership-status?status=suspended"],
    ["Membership restored", "/dashboard"],
  ];

  for (const [title, path] of paths) {
    const result = renderNotificationEmail({
      notificationType: "membership",
      notificationTitle: title,
      locale: "en",
      appOrigin: "https://bu.example",
    });
    assert.equal(result.ok, true);
    assert.ok(
      result.email.htmlContent.includes(`href="https://bu.example${path}"`),
      `action route missing for ${title}`,
    );
  }
  const unknown = renderNotificationEmail({
    notificationType: "membership",
    notificationTitle: "toString",
    locale: "en",
    appOrigin: "https://bu.example",
  });
  assert.equal(unknown.ok, true);
  assert.match(unknown.email.htmlContent, /href="https:\/\/bu\.example\/notifications"/);
  assert.doesNotMatch(unknown.email.htmlContent, /function toString/);
});

test("all active request, donation, community-review, and membership events are explicitly mapped", () => {
  const events = [
    ["request", "Blood request submitted"],
    ["request", "New blood request awaiting review"],
    ["request", "Blood request approved"],
    ["request", "Blood request not approved"],
    ["request", "Blood request fulfilled"],
    ["request", "Blood request cancelled"],
    ["request", "Blood request expired"],
    ["request", "Blood request status changed"],
    ["request", "Critical blood request"],
    ["request", "Urgent blood request"],
    ["request", "Blood request near your preferred location"],
    ["request", "Donor response received"],
    ["request", "Request assigned to you"],
    ["request", "Moderator assigned to your request"],
    ["request", "Moderator accepted your request"],
    ["donation", "Donation received"],
    ["donation", "New donation awaiting verification"],
    ["donation", "Donation approved"],
    ["donation", "Donation not approved"],
    ["membership", "Membership application received"],
    ["membership", "Membership approved"],
    ["membership", "Membership rejected"],
    ["membership", "Membership suspended"],
    ["membership", "Membership restored"],
    ["membership", "Membership status updated"],
    ["system", "Post approved"],
    ["system", "Post not approved"],
  ];

  for (const [type, title] of events) {
    const english = getNotificationTemplate(type, title, "en");
    const bangla = getNotificationTemplate(type, title, "bn");
    assert.ok(english, `English template missing for ${title}`);
    assert.ok(bangla, `Bangla template missing for ${title}`);
    assert.notEqual(english.title, getNotificationTemplate(type, "unknown", "en").title);
    assert.notEqual(bangla.title, getNotificationTemplate(type, "unknown", "bn").title);
    assert.ok(english.body.length > 0);
    assert.ok(bangla.body.length > 0);
  }
});

test("missing language and application origin render the English template without a link", () => {
  const result = renderNotificationEmail({
    notificationType: "donation",
    notificationTitle: "unmapped notification title",
    locale: "invalid",
  });

  assert.equal(result.ok, true);
  assert.equal(result.email.subject, "Donation record update | BU Blood Bank");
  assert.match(result.email.htmlContent, /<html lang="en">/);
  assert.doesNotMatch(result.email.htmlContent, /unmapped notification title/);
  assert.doesNotMatch(result.email.htmlContent, /<a\b/);
});

test("worker recipient mapping uses notification preferences and only recipient profile data", () => {
  assert.deepEqual(buildEmailRecipient({
    identity: { email: "MEMBER@example.invalid" },
    uid: "recipient-uid",
    profile: { fullName: "Test Member", phone: "private-fixture" },
    notification: {
      type: "donation",
      title: "Donation approved",
      message: "private message",
    },
    preferences: { locale: "bn" },
  }), {
    email: "member@example.invalid",
    uid: "recipient-uid",
    notificationType: "donation",
    notificationTitle: "Donation approved",
    locale: "bn",
    recipientName: "Test Member",
  });
});

test("unsupported notification types and invalid application origins are rejected", () => {
  assert.deepEqual(renderNotificationEmail({
    notificationType: "unknown",
    locale: "en",
  }), { ok: false, code: "unsupported_notification_type" });

  assert.deepEqual(renderNotificationEmail({
    notificationType: "request",
    locale: "en",
    appOrigin: "https://bu.example/path?token=untrusted",
  }), { ok: false, code: "invalid_app_origin" });
});

test("worker test email readiness requires an explicit valid application origin", () => {
  const environment = {
    FIREBASE_PROJECT_ID: "bu-blood-bank-staging",
    APP_ORIGIN: "https://bu.example",
    FIREBASE_AUTH_EMULATOR_HOST: "127.0.0.1:9099",
    FIRESTORE_EMULATOR_HOST: "127.0.0.1:8080",
    NOTIFICATION_WORKER_TOKEN: "x".repeat(32),
    EMAIL_DELIVERY_MODE: "test",
    EMAIL_TEST_PROJECT_ID: "bu-blood-bank-staging",
    EMAIL_RECIPIENT_ALLOWLIST: "member@example.invalid",
    EMAIL_LIVE_SENDS_ENABLED: "false",
    BREVO_API_KEY: "mock-secret",
    BREVO_SENDER_EMAIL: "noreply@example.invalid",
    BREVO_SENDER_NAME: "BU Blood Bank",
  };

  assert.equal(workerConfiguration(environment).emailProviderConfigured, true);
  assert.equal(workerConfiguration(environment).emailDeliveryConfigured, true);
  assert.equal(workerConfiguration({
    ...environment,
    APP_ORIGIN: "https://bu.example/path",
  }).emailProviderConfigured, false);
  assert.equal(workerConfiguration({
    ...environment,
    APP_ORIGIN: "https://bu.example/path",
  }).emailDeliveryConfigured, false);
  assert.equal(workerConfiguration({
    ...environment,
    APP_ORIGIN: "https://bu.example",
  }).emailProviderConfigured, true);
  assert.equal(workerConfiguration({
    ...environment,
    APP_ORIGIN: undefined,
  }).emailProviderConfigured, false);
  assert.equal(workerConfiguration({
    ...environment,
    BREVO_SENDER_EMAIL: "not-an-email",
  }).emailDeliveryConfigured, false);

  const disabled = workerConfiguration({
    FIREBASE_PROJECT_ID: "demo-bu-blood-bank",
    FIREBASE_AUTH_EMULATOR_HOST: "127.0.0.1:9099",
    FIRESTORE_EMULATOR_HOST: "127.0.0.1:8080",
    NOTIFICATION_WORKER_TOKEN: "x".repeat(32),
    EMAIL_DELIVERY_MODE: "disabled",
  });
  assert.equal(disabled.emailDeliveryConfigured, true);
  assert.equal(disabled.emailProviderConfigured, false);
});
