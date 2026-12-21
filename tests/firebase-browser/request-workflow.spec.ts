import { expect, test, type Page } from "@playwright/test";
import { deleteApp, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore, Timestamp } from "firebase-admin/firestore";
import { randomUUID } from "node:crypto";
import { allowedEmulatorPorts, authEmulatorUrl } from "./emulator-endpoints";

const projectId = "demo-bu-blood-bank";
const password = "Synthetic-request-password-123!";
const allowedHosts = new Set(["127.0.0.1", "localhost"]);
const allowedPorts = new Set(["4175", ...allowedEmulatorPorts].map(String));
let externalRequests: string[] = [];

function isUnapprovedExternalRequest(url: URL) {
  return (!allowedHosts.has(url.hostname) || !allowedPorts.has(url.port))
    && url.hostname !== "images.unsplash.com";
}

async function seedMember(role: "member" | "admin", donor = false) {
  const app = initializeApp(
    { projectId },
    `firebase-request-e2e-${Date.now()}-${Math.random()}`,
  );
  const auth = getAuth(app);
  const firestore = getFirestore(app);
  const email = `request-${Date.now()}-${Math.random().toString(36).slice(2)}@example.invalid`;
  const user = await auth.createUser({
    email,
    password,
    emailVerified: true,
    displayName: "Synthetic request workflow member",
  });
  const now = Timestamp.now();
  await firestore.collection("users").doc(user.uid).set({
    email,
    fullName: `Synthetic ${role} ${user.uid.slice(-6)}`,
    phone: "01912345678",
    studentId: "REQUEST-E2E",
    department: "Computer Science",
    program: "BSc CSE",
    batch: null,
    semester: null,
    memberType: "student",
    avatarPath: null,
    bio: null,
    role,
    membershipStatus: "approved",
    emailVerified: true,
    emailVerifiedAt: now,
    emailVerificationSource: "firebase",
    createdAt: now,
    updatedAt: now,
  });
  if (donor) {
    await firestore.collection("donorProfiles").doc(user.uid).set({
      bloodGroup: "O+",
      lastDonationDate: null,
      availabilityStatus: "available",
      availabilityNote: null,
      preferredLocation: null,
      eligibilityStatus: "unknown",
      preferredContactMethod: "platform",
      createdAt: now,
      updatedAt: now,
    });
  }
  return { app, auth, firestore, email, uid: user.uid };
}

async function signIn(page: Page, account: Awaited<ReturnType<typeof seedMember>>) {
  const response = await fetch(
    authEmulatorUrl("/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-api-key"),
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        email: account.email,
        password,
        returnSecureToken: true,
      }),
    },
  );
  if (!response.ok) throw new Error(`Firebase Auth Emulator sign-in failed (${response.status}).`);
  const { idToken } = await response.json() as { idToken: string };
  const session = await page.request.post("/api/auth/session", {
    data: { idToken },
    headers: { Origin: "http://127.0.0.1:4175" },
  });
  expect(session.ok()).toBe(true);
}

async function signOut(page: Page) {
  const response = await page.request.delete("/api/auth/session", {
    headers: { Origin: "http://127.0.0.1:4175" },
  });
  expect(response.ok()).toBe(true);
}

test.beforeEach(async ({ page }) => {
  externalRequests = [];
  await page.route("https://**/*", (route) => {
    const url = new URL(route.request().url());
    if (isUnapprovedExternalRequest(url)) externalRequests.push(url.href);
    return route.abort();
  });
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (isUnapprovedExternalRequest(url)) externalRequests.push(url.href);
  });
});

test.afterEach(() => {
  expect(externalRequests).toEqual([]);
});

test("Firebase members submit private requests, admins approve, and matched donors respond", async ({ page }) => {
  test.setTimeout(180_000);
  const requester = await seedMember("member");
  const donor = await seedMember("member", true);
  const admin = await seedMember("admin");
  const hospital = `Firebase request ${randomUUID().slice(0, 8)}`;
  let requestId: string | null = null;
  const accounts = [requester, donor, admin];

  try {
    await signIn(page, requester);
    await page.goto("/blood-requests/new");
    await expect(page.getByRole("heading", { name: "Create a blood request" })).toBeVisible();
    await page.getByLabel("Blood group").selectOption("O+");
    await page.getByLabel("Quantity (bags / units)").fill("1");
    await page.getByLabel("Hospital / medical facility").fill(hospital);
    await page.getByLabel("Location").fill("Bandarban");
    const futureLocalTime = new Date(
      Date.now() + 24 * 60 * 60 * 1000 - new Date().getTimezoneOffset() * 60_000,
    ).toISOString().slice(0, 16);
    await page.getByLabel("Required date and time").fill(futureLocalTime);
    await page.getByLabel("Patient identifier (optional; kept private)").fill("PRIVATE-CASE-77");
    await page.getByRole("button", { name: "Submit for review" }).click();
    await expect(page).toHaveURL(/\/blood-requests\/mine$/);
    await expect(page.getByText(hospital)).toBeVisible();

    const created = await requester.firestore.collection("bloodRequests")
      .where("requesterId", "==", requester.uid)
      .where("hospital", "==", hospital)
      .get();
    expect(created.size).toBe(1);
    requestId = created.docs[0].id;
    expect(created.docs[0].get("status")).toBe("pending_review");
    const privateDetails = await requester.firestore.collection("bloodRequestPrivateDetails")
      .doc(requestId).get();
    expect(privateDetails.get("patientIdentifier")).toBe("PRIVATE-CASE-77");
    expect(privateDetails.get("requesterContact")).toBe("01912345678");

    await signOut(page);
    await signIn(page, donor);
    await page.goto("/blood-requests");
    await expect(page.getByText(hospital, { exact: false })).toHaveCount(0);
    await page.goto(`/blood-requests/${requestId}`);
    await expect(page.getByRole("heading", { name: "Blood request not found" })).toBeVisible();
    await expect(page.getByText("PRIVATE-CASE-77")).toHaveCount(0);
    await expect(page.getByText("01912345678")).toHaveCount(0);

    await signOut(page);
    await signIn(page, admin);
    await page.goto("/admin");
    const reviewCard = page.locator(".admin-review-card").filter({ hasText: requestId });
    await expect(reviewCard).toBeVisible();
    await reviewCard.locator('select[name="decision"]').selectOption("approved");
    page.on("dialog", (dialog) => dialog.accept());
    await reviewCard.getByRole("button", { name: /Review request/ }).click();
    await expect(page).toHaveURL(/\/admin\?updated=community$/);
    const reviewed = await requester.firestore.collection("bloodRequests").doc(requestId).get();
    expect(reviewed.get("status")).toBe("finding_donors");
    expect(reviewed.get("reviewedBy")).toBe(admin.uid);
    expect((await requester.firestore.collection("bloodRequestMatches")
      .doc(`${requestId}_${donor.uid}`).get()).get("isActive")).toBe(true);
    expect((await requester.firestore.collection("auditLogs")
      .where("entityId", "==", requestId)
      .where("action", "==", "blood_request_finding_donors").get()).size).toBe(1);

    await signOut(page);
    await signIn(page, donor);
    await page.goto("/blood-requests");
    await expect(page.getByText(hospital, { exact: false })).toBeVisible();
    await page.goto(`/blood-requests/${requestId}`);
    await expect(page.getByRole("heading", { name: "You are a preliminary match" })).toBeVisible();
    const responseForm = page.locator(".blood-request-response");
    await responseForm.locator("select").selectOption("interested");
    await responseForm.getByRole("button", { name: "Send response" }).click();
    await expect(responseForm.getByRole("status")).toContainText("Your response has been sent");
    expect((await requester.firestore.collection("donorResponses")
      .doc(`${requestId}_${donor.uid}`).get()).get("response")).toBe("interested");

    await signOut(page);
    await signIn(page, requester);
    await page.goto(`/blood-requests/${requestId}`);
    await expect(page.getByText("01912345678")).toBeVisible();
    await expect(page.getByText("PRIVATE-CASE-77")).toBeVisible();
  } finally {
    if (requestId) {
      const [matches, responses, assignments, audits] = await Promise.all([
        requester.firestore.collection("bloodRequestMatches").where("requestId", "==", requestId).get(),
        requester.firestore.collection("donorResponses").where("requestId", "==", requestId).get(),
        requester.firestore.collection("moderatorAssignments").where("requestId", "==", requestId).get(),
        requester.firestore.collection("auditLogs").where("entityId", "==", requestId).get(),
      ]);
      await Promise.all([
        requester.firestore.collection("bloodRequests").doc(requestId).delete(),
        requester.firestore.collection("bloodRequestPrivateDetails").doc(requestId).delete(),
        ...matches.docs.map((document) => document.ref.delete()),
        ...responses.docs.map((document) => document.ref.delete()),
        ...assignments.docs.map((document) => document.ref.delete()),
        ...audits.docs.map((document) => document.ref.delete()),
      ]);
    }
    await Promise.all(accounts.map(async (account) => {
      const notifications = await account.firestore.collection("notifications")
        .doc(account.uid).collection("items").get();
      await Promise.all([
        ...notifications.docs.map((document) => document.ref.delete()),
        account.firestore.collection("donorProfiles").doc(account.uid).delete(),
        account.firestore.collection("users").doc(account.uid).delete(),
        account.auth.deleteUser(account.uid),
      ]);
      await deleteApp(account.app);
    }));
    await page.request.delete("/api/auth/session", {
      headers: { Origin: "http://127.0.0.1:4175" },
    });
  }
});
