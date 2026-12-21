import { expect, test } from "@playwright/test";

const memberEmail = "member@example.invalid";
const moderatorEmail = "moderator@example.invalid";
const adminEmail = "admin@example.invalid";
const testPassword = "Test-only-password-123!";
const memberId = "00000000-0000-4000-8000-000000000101";
const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const pixelPng = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lV8AAAAASUVORK5CYII=",
  "base64",
);
let unexpectedBrowserRequests: string[] = [];
let notificationStreamRequests: string[] = [];

async function resetMock() {
  const response = await fetch("http://127.0.0.1:4174/__test/reset", { method: "POST" });
  expect(response.ok).toBeTruthy();
}

async function mockState() {
  const response = await fetch("http://127.0.0.1:4174/__test/state");
  expect(response.ok).toBeTruthy();
  return response.json() as Promise<{
    signupCount: number;
    donationUploads: number;
    donationInserts: number;
    bloodRequestCalls: number;
    profileUpdates: number;
    donorUpdates: number;
    notificationUpdates: number;
    notifications: Array<{ is_read: boolean; is_dismissed: boolean }>;
    routeNames: string[];
  }>;
}

async function goto(page: import("@playwright/test").Page, path: string) {
  await page.goto(path, { waitUntil: "load" });
}

async function signIn(page: import("@playwright/test").Page, email = memberEmail) {
  await goto(page, "/login");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(testPassword);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect.poll(
    async () => (await mockState()).routeNames.includes("POST /auth/v1/token"),
    { timeout: 30_000 },
  ).toBeTruthy();
  const expectedHeading = email === adminEmail
    ? "Review dashboard"
    : `Welcome, Synthetic ${email === moderatorEmail ? "moderator" : "member"}`;
  await expect(page).toHaveURL(/\/account$/, { timeout: 30_000 });
  await expect(page.getByRole("heading", { name: expectedHeading })).toBeVisible({ timeout: 30_000 });
}

test.beforeEach(async ({ page }) => {
  unexpectedBrowserRequests = [];
  notificationStreamRequests = [];
  await page.route("https://**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.hostname === "images.unsplash.com") {
      return route.fulfill({ status: 200, contentType: "image/png", body: pixelPng });
    }
    unexpectedBrowserRequests.push(url.href);
    return route.abort();
  });
  await page.route("**/_next/image?**", (route) =>
    route.fulfill({ status: 200, contentType: "image/png", body: pixelPng }),
  );
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (
      url.hostname !== "images.unsplash.com"
      && (!["127.0.0.1", "localhost"].includes(url.hostname) || !["4173", "4174"].includes(url.port))
    ) {
      unexpectedBrowserRequests.push(url.href);
    }
    if (url.pathname === "/api/notifications/stream") {
      notificationStreamRequests.push(url.href);
    }
  });
  await resetMock();
});

test.afterEach(() => {
  expect(unexpectedBrowserRequests).toEqual([]);
});

test("homepage and bilingual login render; registration stays a synthetic Supabase flow", async ({ page }) => {
  await goto(page, "/");
  await expect(page).toHaveTitle(/BU Blood Bank/);
  await expect(page.getByText("A university-wide digital blood donation community", { exact: false }))
    .toBeVisible({ timeout: 15_000 });

  await goto(page, "/login");
  await expect(page.getByRole("heading", { name: "Welcome back" })).toBeVisible();
  await page.getByRole("button", { name: "বাংলা" }).click();
  await expect(page.getByRole("heading", { name: "আবার স্বাগতম" })).toBeVisible();
  await page.getByRole("button", { name: "English" }).click();

  await goto(page, "/register");
  const email = `e2e-${Date.now()}@example.invalid`;
  await page.getByLabel("Full name").fill("Synthetic Browser Member");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(testPassword);
  await page.getByLabel("Confirm password").fill(testPassword);
  await page.getByLabel("Phone number").fill("01900000002");
  await page.getByLabel("Department").fill("Computer Science");
  await page.getByLabel("Program").fill("BSc CSE");
  await page.getByLabel("Student ID").fill("E2E-001");
  await page.getByLabel("Blood group").selectOption("O+");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("status")).toContainText("Membership remains pending until reviewed.");
  expect((await mockState()).signupCount).toBe(1);
});

test("all-flags-off Supabase member flow covers account, donor profile, donation, persistence, and logout", async ({ page }) => {
  await signIn(page);
  await expect(page.getByRole("heading", { name: "Welcome, Synthetic member" })).toBeVisible({ timeout: 30_000 });

  await goto(page, "/account");
  await expect(page.getByRole("heading", { name: "Synthetic member" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Member profile" })).toBeVisible();
  await expect(page.locator('select[name="availabilityStatus"]')).toHaveValue("available");
  await expect(page.getByRole("heading", { name: "Submit a donation" })).toBeVisible();

  await page.getByLabel("Full name").fill("Synthetic member updated");
  await page.getByRole("button", { name: "Save profile" }).click();
  await expect(page.getByText("Profile updated.", { exact: true })).toBeVisible();
  await page.locator('select[name="availabilityStatus"]').selectOption("unavailable");
  await page.getByRole("button", { name: "Save donor preferences" }).click();
  await expect(page.getByText("Donor preferences updated.", { exact: true })).toBeVisible();

  await page.getByLabel("Donation date").fill(new Date().toISOString().slice(0, 10));
  await page.getByLabel("Donation location", { exact: true }).fill("Synthetic Test Center");
  await page.getByLabel("Donation type", { exact: true }).fill("Whole blood");
  await page.getByLabel("Proof image (private, max 5 MB)").setInputFiles({
    name: "synthetic-proof.png",
    mimeType: "image/png",
    buffer: pngSignature,
  });
  await page.getByRole("button", { name: "Submit for verification" }).click();
  await expect(page.getByText("Donation submitted for administrator verification.", { exact: true })).toBeVisible();
  const state = await mockState();
  expect(state.donationUploads).toBe(1);
  expect(state.donationInserts).toBe(1);
  expect(state.profileUpdates).toBe(1);
  expect(state.donorUpdates).toBe(1);

  await goto(page, `/donors/${memberId}`);
  await expect(page.getByRole("heading", { name: "Synthetic member updated" })).toBeVisible();
  await expect(page.locator("main")).not.toContainText("01900000001");

  await page.reload();
  await expect(page.getByRole("heading", { name: "Synthetic member updated" })).toBeVisible();
  await goto(page, "/dashboard");
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("heading", { name: "Welcome back" })).toBeVisible({ timeout: 30_000 });
  expect((await mockState()).routeNames).toContain("POST /auth/v1/logout");
});

test("member can submit a synthetic blood request through the Supabase-backed path", async ({ page }) => {
  await signIn(page);
  await goto(page, "/blood-requests/new");
  await expect(page.locator("form.blood-request-form")).toBeVisible();
  await page.getByRole("button", { name: "Switch language to Bangla" }).click();
  await expect(page.getByRole("heading", { name: "রক্তের অনুরোধ তৈরি করুন" })).toBeVisible();
  await page.getByRole("button", { name: "ইংরেজিতে ভাষা পরিবর্তন করুন" }).click();
  await page.locator('select[name="group"]').selectOption("O+");
  await page.locator('input[name="units"]').fill("1");
  await page.locator('input[name="hospital"]').fill("Synthetic Test Hospital");
  await page.locator('input[name="location"]').fill("Bandarban");
  const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000);
  const localDate = new Date(tomorrow.getTime() - tomorrow.getTimezoneOffset() * 60_000)
    .toISOString()
    .slice(0, 16);
  await page.locator('input[name="neededBy"]').fill(localDate);
  await page.locator('select[name="urgency"]').selectOption("normal");
  await page.locator('input[name="patientIdentifier"]').fill("SYNTHETIC-CASE-001");
  await page.locator("form.blood-request-form button[type=submit]").click();

  await expect(page.getByRole("heading", { name: "My blood requests" })).toBeVisible();
  expect((await mockState()).bloodRequestCalls).toBe(1);
});

test("admin and moderator pages enforce their roles while notifications stay Supabase-backed", async ({ page }) => {
  await signIn(page, adminEmail);
  await expect(page.getByRole("heading", { name: "Review dashboard" })).toBeVisible();

  await signIn(page, moderatorEmail);
  await goto(page, "/moderation/requests");
  await expect(page.getByText("No requests have been assigned to you.", { exact: false })).toBeVisible();

  await signIn(page, memberEmail);
  await expect(page.getByRole("heading", { name: "Welcome, Synthetic member" })).toBeVisible();
  await goto(page, "/admin");
  await expect(page.getByRole("heading", { name: "Welcome, Synthetic member" })).toBeVisible();
  await goto(page, "/notifications");
  await expect(page.getByRole("heading", { name: /Notifications/ })).toBeVisible();
  await expect(page.getByText("Synthetic donation notice")).toBeVisible();
  await page.getByRole("button", { name: "Mark as read" }).click();
  await expect(page.getByText("Read", { exact: true })).toBeVisible();

  const state = await mockState();
  expect(state.notificationUpdates).toBeGreaterThan(0);
  expect(state.routeNames).toContain("GET /rest/v1/notifications");
  expect(notificationStreamRequests).toEqual([]);
});
