import { expect, test } from "@playwright/test";
import { deleteApp, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore, Timestamp } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import { randomUUID } from "node:crypto";
import { listAdminFirestoreDonations } from "../../src/services/firestore/donation-operations.ts";
import { allowedEmulatorPorts, authEmulatorUrl } from "./emulator-endpoints";

const projectId = "demo-bu-blood-bank";
const password = "Synthetic-browser-password-123!";
const nextPassword = "Synthetic-browser-password-456!";
const allowedHosts = new Set(["127.0.0.1", "localhost"]);
const allowedPorts = new Set(["4175", ...allowedEmulatorPorts].map(String));
const blockedDecorativeImageHost = "images.unsplash.com";
let externalRequests: string[] = [];

function isUnapprovedExternalRequest(url: URL) {
  return (
    !allowedHosts.has(url.hostname) ||
    !allowedPorts.has(url.port)
  ) && url.hostname !== blockedDecorativeImageHost;
}

async function getOobCode(email: string, requestType: string) {
  const endpoint = authEmulatorUrl(`/emulator/v1/projects/${projectId}/oobCodes`);
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    const response = await fetch(endpoint);
    if (!response.ok) throw new Error(`Auth Emulator OOB-code listing failed (${response.status}).`);
    const body = await response.json() as {
      oobCodes?: Array<{ email?: string; requestType?: string; oobCode?: string }>;
    };
    const match = body.oobCodes?.findLast(
      (item) => item.email?.toLowerCase() === email.toLowerCase()
        && item.requestType === requestType
        && typeof item.oobCode === "string",
    );
    if (match?.oobCode) return match.oobCode;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error(`No ${requestType} action code was created for the synthetic account.`);
}

async function fillRegistration(
  page: import("@playwright/test").Page,
  email: string,
) {
  await page.goto("/register");
  await page.getByLabel("Full name").fill("Synthetic Firebase Member");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByLabel("Confirm password").fill(password);
  await page.getByLabel("Phone number").fill("01900000002");
  await page.getByLabel("Department").fill("Computer Science");
  await page.getByLabel("Program").fill("BSc CSE");
  await page.getByLabel("Student ID").fill(`E2E-${Date.now()}`);
  await page.getByLabel("Blood group").selectOption("O+");
}

async function seedAdminMember(role: "admin" | "moderator" | "member" | "super_admin") {
  const app = initializeApp(
    { projectId },
    `firebase-browser-admin-${Date.now()}-${Math.random()}`,
  );
  const auth = getAuth(app);
  const firestore = getFirestore(app);
  const email = `firebase-admin-${Date.now()}-${Math.random().toString(36).slice(2)}@example.invalid`;
  const user = await auth.createUser({
    email,
    password,
    emailVerified: true,
    displayName: "Synthetic Firebase Admin",
  });
  const now = Timestamp.now();
  await firestore.collection("users").doc(user.uid).set({
    email,
    fullName: "Synthetic Firebase Admin",
    phone: "01900000001",
    studentId: "ADMIN-E2E",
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
  return { app, auth, firestore, email, uid: user.uid };
}

async function seedAdminTarget(
  firestore: ReturnType<typeof getFirestore>,
  uid: string,
  role: "member" | "admin" | "super_admin",
  membershipStatus: "pending" | "approved" = "pending",
) {
  const now = Timestamp.now();
  const email = `${uid}@example.invalid`;
  await firestore.collection("users").doc(uid).set({
    email,
    fullName: uid,
    phone: "01900000003",
    studentId: "TARGET-E2E",
    department: "Computer Science",
    program: "BSc CSE",
    batch: null,
    semester: null,
    memberType: "student",
    avatarPath: null,
    bio: null,
    role,
    membershipStatus,
    emailVerified: true,
    emailVerifiedAt: now,
    emailVerificationSource: "firebase",
    createdAt: now,
    updatedAt: now,
  });
  return email;
}

test.beforeEach(async ({ page }) => {
  externalRequests = [];
  await page.route("https://**/*", (route) => {
    if (isUnapprovedExternalRequest(new URL(route.request().url()))) {
      externalRequests.push(route.request().url());
    }
    return route.abort();
  });
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (isUnapprovedExternalRequest(url)) {
      externalRequests.push(url.href);
    }
  });
});

test.afterEach(() => {
  expect(externalRequests).toEqual([]);
});

test("Firebase Emulator registration, verification, login, profile editing, reset, and logout", async ({ page }) => {
  test.setTimeout(180_000);
  const email = `firebase-browser-${Date.now()}@example.invalid`;
  await fillRegistration(page, email);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("status")).toContainText("Membership remains pending until reviewed.");

  const verifyCode = await getOobCode(email, "VERIFY_EMAIL");
  await page.goto(`/auth/verified?oobCode=${encodeURIComponent(verifyCode)}`);
  await expect(page.getByRole("heading", { name: "Your email is verified" })).toBeVisible();

  await fillRegistration(page, email);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.locator(".auth-message--error")).toContainText("An account already exists");

  await page.goto("/login");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/auth\/pending$/);

  await page.goto("/account");
  await expect(page.getByRole("heading", { name: "Synthetic Firebase Member" })).toBeVisible();
  await expect(page.getByText("Role: member. Membership: pending.")).toBeVisible();
  await expect(page.getByText("Donor profile details and preferences are available only after membership approval."))
    .toBeVisible();
  await page.getByLabel("Full name").fill("Updated Synthetic Firebase Member");
  await page.locator('form.account-form').evaluate((form) => {
    for (const [name, value] of [["role", "super_admin"], ["membershipStatus", "approved"], ["uid", "someone-else"]]) {
      const field = document.createElement("input");
      field.type = "hidden";
      field.name = name;
      field.value = value;
      form.append(field);
    }
  });
  await page.getByRole("button", { name: "Save profile" }).click();
  await expect(page.getByText("Profile updated.", { exact: true })).toBeVisible();
  await expect(page.getByText("Role: member. Membership: pending.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Updated Synthetic Firebase Member" })).toBeVisible();

  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login$/);

  await page.goto("/forgot-password");
  await page.getByLabel("Email address").fill(email);
  await page.getByRole("button", { name: "Send reset link" }).click();
  await expect(page.getByRole("status")).toContainText("password reset instructions");
  const resetCode = await getOobCode(email, "PASSWORD_RESET");
  await page.goto(`/auth/reset-password?oobCode=${encodeURIComponent(resetCode)}`);
  await page.getByLabel("Password", { exact: true }).fill(nextPassword);
  await page.getByLabel("Confirm password").fill(nextPassword);
  await page.getByRole("button", { name: "Update password" }).click();
  await expect(page).toHaveURL(/\/auth\/password-updated$/);

  const updatedPasswordResponse = await fetch(
    authEmulatorUrl("/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-api-key"),
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, password: nextPassword, returnSecureToken: true }),
    },
  );
  expect(updatedPasswordResponse.ok).toBe(true);
});

test("Firebase account page denies a browser with no Firebase session", async ({ page }) => {
  await page.goto("/account");
  await expect(page).toHaveURL(/\/login/);
  await expect(page.getByRole("heading", { name: "Welcome back" })).toBeVisible();
});

test("Firebase approved member login lands on profile and never shows admin navigation", async ({ page }) => {
  test.setTimeout(180_000);
  const member = await seedAdminMember("member");
  try {
    await page.goto("/login");
    await page.getByLabel("Email address").fill(member.email);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL(/\/account$/);
    await expect(page.getByRole("heading", { name: "Member profile" })).toBeVisible();
    await expect(page.getByRole("link", { name: /Admin Dashboard/ })).toHaveCount(0);

    await page.reload();
    await expect(page).toHaveURL(/\/account$/);
    await expect(page.getByRole("heading", { name: "Member profile" })).toBeVisible();
    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/dashboard$/);
    await page.goto("/account");
    await expect(page).toHaveURL(/\/account$/);

    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/login$/);
    await expect.poll(async () =>
      (await page.context().cookies()).some((cookie) => cookie.name === "__session"),
    ).toBe(false);
    await page.goto("/account");
    await expect(page).toHaveURL(/\/login/);

    await page.goto("/login");
    await page.getByLabel("Email address").fill(member.email);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL(/\/account$/);
    await member.firestore.collection("users").doc(member.uid).update({
      role: "super_admin",
      membershipStatus: "approved",
      updatedAt: Timestamp.now(),
    });
    await page.reload();
    await expect(page.getByRole("link", { name: /Admin Dashboard/ })).toBeVisible();
    await member.firestore.collection("users").doc(member.uid).update({
      membershipStatus: "suspended",
      updatedAt: Timestamp.now(),
    });
    await page.reload();
    await expect(page.getByRole("link", { name: /Admin Dashboard/ })).toHaveCount(0);
    await page.goto("/admin");
    await expect(page).not.toHaveURL(/\/admin$/);
  } finally {
    await member.firestore.collection("users").doc(member.uid).delete();
    await member.auth.deleteUser(member.uid);
    await deleteApp(member.app);
  }
});

test("Firebase pending, rejected, and suspended members cannot open admin directly", async ({ page }) => {
  for (const membershipStatus of ["pending", "rejected", "suspended"] as const) {
    const account = await seedAdminMember("member");
    await account.firestore.collection("users").doc(account.uid).update({
      membershipStatus,
    });
    await page.goto("/login");
    await page.getByLabel("Email address").fill(account.email);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.goto("/admin");
    await expect(page).not.toHaveURL(/\/admin$/);
    await expect(page.getByRole("heading", { name: "Member access management" })).toHaveCount(0);
    await account.firestore.collection("users").doc(account.uid).delete();
    await account.auth.deleteUser(account.uid);
    await deleteApp(account.app);
  }
});

test("Firebase pending, rejected, and suspended Super Admin profiles cannot open admin", async ({ page }) => {
  test.setTimeout(180_000);
  for (const membershipStatus of ["pending", "rejected", "suspended"] as const) {
    const account = await seedAdminMember("super_admin");
    await account.firestore.collection("users").doc(account.uid).update({
      membershipStatus,
    });
    await page.goto("/login");
    await page.getByLabel("Email address").fill(account.email);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.goto("/account");
    await expect(page.getByRole("link", { name: /Admin Dashboard/ })).toHaveCount(0);
    await page.goto("/admin");
    await expect(page).not.toHaveURL(/\/admin$/);
    expect([401, 403]).toContain((await page.request.get("/api/notifications/stream")).status());
    await expect(page.getByRole("heading", { name: "Member access management" })).toHaveCount(0);
    await account.firestore.collection("users").doc(account.uid).delete();
    await account.auth.deleteUser(account.uid);
    await deleteApp(account.app);
  }
});

test("Firebase admin member management authorizes from Firestore and rejects forged privileged edits", async ({ page }) => {
  const seeded = await seedAdminMember("admin");
  const memberUid = `target-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const escalationUid = `escalation-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const adminUid = `protected-admin-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const memberEmail = await seedAdminTarget(seeded.firestore, memberUid, "member");
  const escalationEmail = await seedAdminTarget(seeded.firestore, escalationUid, "member");
  const protectedAdminEmail = await seedAdminTarget(
    seeded.firestore,
    adminUid,
    "admin",
    "approved",
  );

  try {
    await page.goto("/login");
    await page.getByLabel("Email address").fill(seeded.email);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL(/\/account$/);
    await expect(page.getByRole("link", { name: /Admin Dashboard/ })).toBeVisible();
    await page.getByRole("link", { name: /Admin Dashboard/ }).click();
    await expect(page).toHaveURL(/\/admin$/);
    await expect(page.getByRole("heading", { name: "Member access management" })).toBeVisible();
    await expect(page.getByText(memberEmail)).toBeVisible();
    await expect(page.getByText(protectedAdminEmail)).toBeVisible();

    const memberCard = page.locator(".admin-review-card").filter({ hasText: memberEmail });
    await memberCard.locator('select[name="role"]').selectOption("moderator");
    await memberCard.locator('select[name="membershipStatus"]').selectOption("approved");
    await memberCard.getByRole("button", { name: "Save access" }).click();
    await expect(page).toHaveURL(/\/admin\?updated=member$/);
    const updatedMember = await seeded.firestore.collection("users").doc(memberUid).get();
    expect(updatedMember.get("role")).toBe("moderator");
    expect(updatedMember.get("membershipStatus")).toBe("approved");

    const escalationCard = page.locator(".admin-review-card").filter({ hasText: escalationEmail });
    await escalationCard.evaluate((card) => {
      const form = card.querySelector("form");
      if (!(form instanceof HTMLFormElement)) throw new Error("Member access form was not rendered.");
      const role = form.querySelector<HTMLSelectElement>('select[name="role"]');
      const membership = form.querySelector<HTMLSelectElement>('select[name="membershipStatus"]');
      if (!role || !membership) throw new Error("Member access controls are missing.");
      role.add(new Option("Super Admin", "super_admin"));
      role.value = "super_admin";
      membership.value = "approved";
      const forgedActor = document.createElement("input");
      forgedActor.type = "hidden";
      forgedActor.name = "actorUid";
      forgedActor.value = "forged-super-admin";
      form.append(forgedActor);
      form.requestSubmit();
    });
    await expect(page).toHaveURL(/\/admin\?error=invalid_member$/);
    const unchangedMember = await seeded.firestore.collection("users").doc(escalationUid).get();
    expect(unchangedMember.get("role")).toBe("member");
    expect(unchangedMember.get("membershipStatus")).toBe("pending");

    const protectedAdminCard = page.locator(".admin-review-card").filter({ hasText: protectedAdminEmail });
    await protectedAdminCard.evaluate((card) => {
      const form = card.querySelector("form");
      if (!(form instanceof HTMLFormElement)) throw new Error("Member access form was not rendered.");
      for (const control of form.querySelectorAll("select, button")) {
        if (control instanceof HTMLSelectElement || control instanceof HTMLButtonElement) {
          control.disabled = false;
        }
      }
      const role = form.querySelector<HTMLSelectElement>('select[name="role"]');
      const membership = form.querySelector<HTMLSelectElement>('select[name="membershipStatus"]');
      if (!role || !membership) throw new Error("Member access controls are missing.");
      role.value = "member";
      membership.value = "suspended";
      form.requestSubmit();
    });
    await expect(page).toHaveURL(/\/admin\?error=forbidden$/);
    const unchangedAdmin = await seeded.firestore.collection("users").doc(adminUid).get();
    expect(unchangedAdmin.get("role")).toBe("admin");
    expect(unchangedAdmin.get("membershipStatus")).toBe("approved");
  } finally {
    await Promise.all([
      seeded.firestore.collection("users").doc(memberUid).delete(),
      seeded.firestore.collection("users").doc(escalationUid).delete(),
      seeded.firestore.collection("users").doc(adminUid).delete(),
    ]);
    await seeded.auth.deleteUser(seeded.uid);
    await deleteApp(seeded.app);
  }
});

test("Firebase moderators are denied access to the admin member-management page", async ({ page }) => {
  const seeded = await seedAdminMember("moderator");
  try {
    await page.goto("/login");
    await page.getByLabel("Email address").fill(seeded.email);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect.poll(async () =>
      (await page.context().cookies()).some((cookie) => cookie.name === "__session"),
    ).toBe(true);
    await expect(page).toHaveURL(/\/account$/);
    await expect(page.getByRole("link", { name: /Admin Dashboard/ })).toHaveCount(0);
    await page.goto("/admin");
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.getByRole("heading", { name: "Member access management" })).toHaveCount(0);
  } finally {
    await seeded.firestore.collection("users").doc(seeded.uid).delete();
    await seeded.auth.deleteUser(seeded.uid);
    await deleteApp(seeded.app);
  }
});

test("Firebase Super Admin can use the member account and protected admin workflows", async ({ page }) => {
  const seeded = await seedAdminMember("super_admin");
  const targetUid = `super-admin-target-${randomUUID()}`;
  const targetEmail = await seedAdminTarget(seeded.firestore, targetUid, "member");
  const now = Timestamp.now();
  await seeded.firestore.collection("donorProfiles").doc(seeded.uid).set({
    bloodGroup: "O+",
    lastDonationDate: null,
    availabilityStatus: "unavailable",
    availabilityNote: null,
    preferredLocation: null,
    eligibilityStatus: "unknown",
    preferredContactMethod: "platform",
    createdAt: now,
    updatedAt: now,
  });

  try {
    await page.goto("/login");
    await page.getByLabel("Email address").fill(seeded.email);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL(/\/account$/);
    await expect(page.getByRole("link", { name: /Admin Dashboard/ })).toBeVisible();
    await page.getByRole("link", { name: /Admin Dashboard/ }).click();
    await expect(page).toHaveURL(/\/admin$/);

    await page.goto("/account");
    await expect(page.getByRole("heading", { name: "Member profile" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Donation history" })).toBeVisible();
    await expect(page.getByText("No donation submissions yet.")).toBeVisible();
    await page.getByLabel("Full name").fill("Updated Synthetic Super Admin");
    await page.getByRole("button", { name: "Save profile" }).click();
    await expect(page.getByText("Profile updated.", { exact: true })).toBeVisible();
    const updatedOwnProfile = await seeded.firestore.collection("users").doc(seeded.uid).get();
    expect(updatedOwnProfile.get("fullName")).toBe("Updated Synthetic Super Admin");
    expect(updatedOwnProfile.get("role")).toBe("super_admin");
    expect(updatedOwnProfile.get("membershipStatus")).toBe("approved");

    await page.goto("/admin");
    await expect(page.getByRole("heading", { name: "Review dashboard" })).toBeVisible();
    await expect(page.getByRole("status").filter({ hasText: "SUPER ADMIN · PLATFORM OWNER" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Operational overview" })).toBeVisible();
    await expect(page.getByRole("heading", { name: /Member access management/ })).toBeVisible();
    await expect(page.getByRole("heading", { name: /Donation verification/ })).toBeVisible();
    await expect(page.getByRole("heading", { name: /Blood request management/ })).toBeVisible();
    await expect(page.getByRole("heading", { name: /Firebase community posts/ })).toBeVisible();

    const memberCard = page.locator(".admin-review-card").filter({ hasText: targetEmail });
    await memberCard.locator('select[name="role"]').selectOption("moderator");
    await memberCard.locator('select[name="membershipStatus"]').selectOption("approved");
    await memberCard.getByRole("button", { name: "Save access" }).click();
    await expect(page).toHaveURL(/\/admin\?updated=member$/);
    const updatedTarget = await seeded.firestore.collection("users").doc(targetUid).get();
    expect(updatedTarget.get("role")).toBe("moderator");
    expect(updatedTarget.get("membershipStatus")).toBe("approved");
  } finally {
    await Promise.all([
      seeded.firestore.collection("users").doc(targetUid).delete(),
      seeded.firestore.collection("users").doc(seeded.uid).delete(),
      seeded.firestore.collection("donorProfiles").doc(seeded.uid).delete(),
    ]);
    const audits = await seeded.firestore.collection("auditLogs")
      .where("actorId", "==", seeded.uid)
      .get();
    await Promise.all(audits.docs.map((document) => document.ref.delete()));
    await seeded.auth.deleteUser(seeded.uid);
    await deleteApp(seeded.app);
  }
});

test("Firebase community post submission and moderation use Auth and Firestore Emulator sessions", async ({ page }) => {
  const member = await seedAdminMember("member");
  const admin = await seedAdminMember("admin");
  const reader = await seedAdminMember("member");
  const postDetails = `Firebase browser community post ${randomUUID()}`;
  let postId: string | null = null;
  const notificationUser = member.uid;

  async function signIn(account: typeof member) {
    const authResponse = await fetch(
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
    expect(authResponse.ok).toBe(true);
    const authData = await authResponse.json() as { idToken: string };
    const cookieResponse = await page.request.post("/api/auth/session", {
      data: { idToken: authData.idToken },
      headers: { Origin: "http://127.0.0.1:4175" },
    });
    expect(cookieResponse.ok()).toBe(true);
    const sessionResponse = await page.request.get("/api/auth/session");
    expect(sessionResponse.ok()).toBe(true);
    const sessionData = await sessionResponse.json() as {
      userId: string;
      email: string;
      profile: { membershipStatus: string; role: string } | null;
    };
    expect(sessionData.profile?.membershipStatus).toBe("approved");
    const storedProfile = await account.firestore.collection("users").doc(sessionData.userId).get();
    expect(sessionData.userId).toBe(account.uid);
    expect(sessionData.email.toLowerCase()).toBe(account.email.toLowerCase());
    expect(storedProfile.get("email")).toBe(sessionData.email.toLowerCase());
    expect(storedProfile.get("emailVerified")).toBe(true);
    expect(storedProfile.get("emailVerificationSource")).toBe("firebase");
    expect(storedProfile.get("role")).toBe(sessionData.profile?.role);
    expect(storedProfile.get("membershipStatus")).toBe(sessionData.profile?.membershipStatus);
  }

  async function signOut() {
    await page.goto("/login");
    const response = await page.request.delete("/api/auth/session", {
      headers: { Origin: "http://127.0.0.1:4175" },
    });
    expect(response.ok()).toBe(true);
    await expect.poll(async () =>
      (await page.context().cookies()).some((cookie) => cookie.name === "__session"),
    ).toBe(false);
  }

  try {
    await signIn(member);
    await page.goto("/");
    await page.getByRole("button", { name: "Create Post" }).click();
    await page.getByLabel("Details").fill(postDetails);
    await page.getByRole("button", { name: "Submit post" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByText(
      "Submitted for administrator review. It will not be public until approved.",
      { exact: true },
    )).toBeVisible();
    await expect.poll(async () => {
      const snapshot = await member.firestore.collection("communityPosts")
        .where("authorId", "==", member.uid)
        .where("details", "==", postDetails)
        .get();
      postId = snapshot.docs[0]?.id ?? null;
      return snapshot.size;
    }).toBe(1);
    expect((await member.firestore.collection("communityPosts").doc(postId!).get()).get("status"))
      .toBe("pending");
    await signOut();

    await signIn(admin);
    await page.goto("/admin");
    await expect(page.getByRole("heading", { name: /Firebase community posts/ })).toBeVisible();
    const reviewCard = page.locator(".admin-review-card").filter({ hasText: postDetails });
    await expect(reviewCard).toBeVisible();
    await reviewCard.locator('select[name="decision"]').selectOption("approved");
    await reviewCard.locator('input[name="note"]').fill("Reviewed in the local Emulator browser test.");
    await reviewCard.getByRole("button", { name: "Review post" }).click();
    await expect(page).toHaveURL(/\/admin\?updated=community_post$/);
    expect((await member.firestore.collection("communityPosts").doc(postId!).get()).get("status"))
      .toBe("approved");
    expect((await member.firestore.collection("communityPostReviews").doc(postId!).get())
      .get("adminNote")).toBe("Reviewed in the local Emulator browser test.");
    expect((await member.firestore.collection("auditLogs")
      .where("entityId", "==", postId).get()).size).toBe(1);
    expect((await member.firestore.collection("notifications").doc(member.uid)
      .collection("items").where("relatedEntityId", "==", postId).get()).size).toBe(1);
    await signOut();

    await signIn(reader);
    await page.goto("/");
    await expect(page.getByText(postDetails, { exact: true })).toBeVisible();
    await signOut();
  } finally {
    if (postId) {
      await Promise.all([
        member.firestore.collection("communityPosts").doc(postId).delete(),
        member.firestore.collection("communityPostReviews").doc(postId).delete(),
        member.firestore.collection("auditLogs").where("entityId", "==", postId).get()
          .then((snapshot) => Promise.all(snapshot.docs.map((document) => document.ref.delete()))),
        member.firestore.collection("notifications").doc(notificationUser).collection("items")
          .where("relatedEntityId", "==", postId).get()
          .then((snapshot) => Promise.all(snapshot.docs.map((document) => document.ref.delete()))),
      ]);
    }
    for (const seeded of [member, admin, reader]) {
      await seeded.firestore.collection("users").doc(seeded.uid).delete();
      await seeded.auth.deleteUser(seeded.uid);
      await deleteApp(seeded.app);
    }
  }
});

test("Firebase admin dashboard reviews private donations and requests through authorized actions", async ({ page }) => {
  const seeded = await seedAdminMember("admin");
  const donorUid = `donor-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const requesterUid = `requester-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const donationId = randomUUID();
  const requestId = randomUUID();
  const proofStoragePath = `${donorUid}/${donationId}-${randomUUID()}.png`;
  const bucket = getStorage(seeded.app).bucket(`${projectId}.appspot.com`);
  const now = Timestamp.now();
  const donationDate = new Date().toISOString().slice(0, 10);
  const requestCreatedAt = Timestamp.fromMillis(Date.now() - 60_000);
  const privateContact = "01912345678";
  const testNotifications: Array<{ userId: string; relatedEntityId: string }> = [];
  const donorUser = `dashboard-donor-${Date.now()}`;
  const requestUser = `dashboard-request-${Date.now()}`;
  const proofObject = bucket.file(`donation-proofs/${proofStoragePath}`);

  const userProfile = (email: string, fullName: string) => ({
    email,
    fullName,
    phone: "01900000003",
    studentId: "E2E-ADMIN-QUEUE",
    department: "Computer Science",
    program: "BSc CSE",
    batch: null,
    semester: null,
    memberType: "student",
    avatarPath: null,
    bio: null,
    role: "member",
    membershipStatus: "approved",
    emailVerified: true,
    emailVerifiedAt: now,
    emailVerificationSource: "firebase",
    createdAt: now,
    updatedAt: now,
  });

  try {
    await Promise.all([
      seeded.firestore.collection("users").doc(donorUid).set(
        userProfile(`${donorUser}@example.invalid`, "Firebase Queue Donor"),
      ),
      seeded.firestore.collection("users").doc(requesterUid).set(
        userProfile(`${requestUser}@example.invalid`, "Firebase Queue Requester"),
      ),
    ]);
    await seeded.firestore.collection("donorProfiles").doc(donorUid).set({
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
    await proofObject.save(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), {
      resumable: false,
      metadata: { contentType: "image/png" },
    });
    await seeded.firestore.collection("donationRecords").doc(donationId).set({
      userId: donorUid,
      donationDate,
      donationLocation: "Bandarban General Hospital",
      donationType: "Whole blood",
      description: "Synthetic browser review record",
      proof: {
        storagePath: proofStoragePath,
        contentType: "image/png",
        sizeBytes: 8,
      },
      verificationStatus: "pending",
      verifiedBy: null,
      verificationDate: null,
      adminNote: null,
      createdAt: now,
      updatedAt: now,
    });
    const seededPendingDonations = await listAdminFirestoreDonations(
      seeded.firestore,
      {
        uid: seeded.uid,
        email: seeded.email,
        emailVerified: true,
        emailVerifiedAt: new Date().toISOString(),
        role: "admin",
        membershipStatus: "approved",
      },
      { status: "pending" },
    );
    expect(seededPendingDonations.records.some(({ id }) => id === donationId)).toBe(true);
    await seeded.firestore.collection("bloodRequests").doc(requestId).set({
      requesterId: requesterUid,
      bloodGroup: "O+",
      units: 1,
      hospital: "Bandarban General Hospital",
      location: "Bandarban",
      locationKey: "bandarban",
      neededBy: Timestamp.fromMillis(Date.now() + 24 * 60 * 60 * 1000),
      urgency: "urgent",
      isUrgent: true,
      status: "pending_review",
      reviewedBy: null,
      reviewedAt: null,
      createdAt: requestCreatedAt,
      updatedAt: requestCreatedAt,
    });
    await seeded.firestore.collection("bloodRequestPrivateDetails").doc(requestId).set({
      patientIdentifier: "E2E-PATIENT-REF",
      patientCondition: "Synthetic test condition",
      requesterName: "Firebase Queue Requester",
      requesterContact: privateContact,
      instructions: "Synthetic private request instructions",
      adminNote: null,
      createdAt: requestCreatedAt,
      updatedAt: requestCreatedAt,
    });

    await page.goto("/login");
    await page.getByLabel("Email address").fill(seeded.email);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL(/\/account$/);
    await expect(page.getByRole("link", { name: /Admin Dashboard/ })).toBeVisible();
    await page.getByRole("link", { name: /Admin Dashboard/ }).click();
    await expect(page).toHaveURL(/\/admin$/);

    const donationSection = page.locator("section.account-panel")
      .filter({ has: page.getByRole("heading", { name: /Donation verification/ }) });
    const donationCard = donationSection.locator(".admin-review-card")
      .filter({ hasText: "Firebase Queue Donor" });
    const proofLink = donationCard.getByRole("link", { name: "Download private proof" });
    await expect(proofLink).toBeVisible();
    const proofHref = await proofLink.getAttribute("href");
    if (!proofHref) throw new Error("The donation proof download route was not rendered.");
    const anonymousProofResponse = await fetch(new URL(proofHref, page.url()));
    expect(anonymousProofResponse.status).toBe(401);
    const proofResponse = await page.request.get(proofHref);
    expect(proofResponse.status()).toBe(200);
    expect(proofResponse.headers()["cache-control"]).toContain("no-store");
    expect((await proofResponse.body()).byteLength).toBe(8);
    page.on("dialog", (dialog) => dialog.accept());
    await donationCard.getByRole("button", { name: "Review Firebase donation" }).click();
    await expect.poll(async () =>
      (await seeded.firestore.collection("donationRecords").doc(donationId).get())
        .get("verificationStatus"),
    ).toBe("approved");
    const reviewedDonation = await seeded.firestore.collection("donationRecords").doc(donationId).get();
    expect(reviewedDonation.get("verificationStatus")).toBe("approved");
    expect(reviewedDonation.get("verifiedBy")).toBe(seeded.uid);
    expect((await seeded.firestore.collection("donorProfiles").doc(donorUid).get())
      .get("lastDonationDate")).toBe(donationDate);

    const requestCard = page.locator(".admin-review-card").filter({ hasText: requestId });
    await expect(requestCard.getByText(privateContact)).toBeVisible();
    await requestCard.locator('select[name="decision"]').selectOption("rejected");
    await requestCard.getByRole("button", { name: /Review request/ }).click();
    await expect(page).toHaveURL(/\/admin\?updated=community$/);
    const reviewedRequest = await seeded.firestore.collection("bloodRequests").doc(requestId).get();
    expect(reviewedRequest.get("status")).toBe("rejected");
    expect(reviewedRequest.get("reviewedBy")).toBe(seeded.uid);
    const requestAudit = await seeded.firestore.collection("auditLogs")
      .where("entityId", "==", requestId).get();
    expect(requestAudit.docs.some((document) =>
      document.get("action") === "blood_request_rejected",
    )).toBe(true);
    const donorNotification = await seeded.firestore.collection("notifications")
      .doc(donorUid).collection("items").get();
    testNotifications.push(...donorNotification.docs.map((document) => ({
      userId: donorUid,
      relatedEntityId: String(document.get("relatedEntityId")),
    })));
    const requesterNotification = await seeded.firestore.collection("notifications")
      .doc(requesterUid).collection("items").get();
    testNotifications.push(...requesterNotification.docs.map((document) => ({
      userId: requesterUid,
      relatedEntityId: String(document.get("relatedEntityId")),
    })));
  } finally {
    await Promise.all([
      seeded.firestore.collection("users").doc(donorUid).delete(),
      seeded.firestore.collection("users").doc(requesterUid).delete(),
      seeded.firestore.collection("donorProfiles").doc(donorUid).delete(),
      seeded.firestore.collection("donationRecords").doc(donationId).delete(),
      seeded.firestore.collection("bloodRequests").doc(requestId).delete(),
      seeded.firestore.collection("bloodRequestPrivateDetails").doc(requestId).delete(),
      proofObject.delete({ ignoreNotFound: true }),
      ...testNotifications.map(({ userId, relatedEntityId }) =>
        seeded.firestore.collection("notifications").doc(userId).collection("items")
          .where("relatedEntityId", "==", relatedEntityId).get()
          .then((snapshot) => Promise.all(snapshot.docs.map((document) => document.ref.delete()))),
      ),
    ]);
    const audits = await seeded.firestore.collection("auditLogs")
      .where("entityId", "in", [donationId, requestId]).get();
    await Promise.all(audits.docs.map((document) => document.ref.delete()));
    await seeded.auth.deleteUser(seeded.uid);
    await deleteApp(seeded.app);
  }
});

test("Firebase donor directory filters approved profiles without exposing private donor data", async ({ page }) => {
  const viewer = await seedAdminMember("member");
  const donorPrefix = `directory-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const donorUids = {
    available: `${donorPrefix}-available`,
    unavailable: `${donorPrefix}-unavailable`,
    hidden: `${donorPrefix}-hidden`,
    pending: `${donorPrefix}-pending`,
  };
  const donationId = `${donorPrefix}-verified-donation`;
  const now = Timestamp.now();
  const privatePhone = "PRIVATE-DIRECTORY-PHONE";
  const privateNote = "PRIVATE-DIRECTORY-NOTE";
  const memberProfile = (
    uid: string,
    membershipStatus: "approved" | "pending",
    department: string,
    fullName: string,
  ) => ({
    email: `${uid}@example.invalid`,
    fullName,
    phone: privatePhone,
    studentId: "BU-DIRECTORY-TEST",
    department,
    program: "BSc CSE",
    batch: null,
    semester: "6",
    memberType: "student",
    avatarPath: null,
    bio: null,
    role: "member",
    membershipStatus,
    emailVerified: true,
    emailVerifiedAt: now,
    emailVerificationSource: "firebase",
    createdAt: now,
    updatedAt: now,
  });
  const donorProfile = (
    bloodGroup: string,
    availabilityStatus: "available" | "unavailable" | "hidden",
  ) => ({
    bloodGroup,
    lastDonationDate: "2026-02-20",
    availabilityStatus,
    availabilityNote: privateNote,
    preferredLocation: privateNote,
    eligibilityStatus: "deferred",
    preferredContactMethod: "phone",
    createdAt: now,
    updatedAt: now,
  });

  try {
    await Promise.all([
      viewer.firestore.collection("users").doc(donorUids.available).set(
        memberProfile(donorUids.available, "approved", "Computer Science", "Ready Directory Donor"),
      ),
      viewer.firestore.collection("users").doc(donorUids.unavailable).set(
        memberProfile(donorUids.unavailable, "approved", "Business", "Unavailable Directory Donor"),
      ),
      viewer.firestore.collection("users").doc(donorUids.hidden).set(
        memberProfile(donorUids.hidden, "approved", "English", "Hidden Directory Donor"),
      ),
      viewer.firestore.collection("users").doc(donorUids.pending).set(
        memberProfile(donorUids.pending, "pending", "Computer Science", "Pending Directory Donor"),
      ),
      viewer.firestore.collection("donorProfiles").doc(donorUids.available).set(
        donorProfile("O+", "available"),
      ),
      viewer.firestore.collection("donorProfiles").doc(donorUids.unavailable).set(
        donorProfile("A-", "unavailable"),
      ),
      viewer.firestore.collection("donorProfiles").doc(donorUids.hidden).set(
        donorProfile("O+", "hidden"),
      ),
      viewer.firestore.collection("donorProfiles").doc(donorUids.pending).set(
        donorProfile("O+", "available"),
      ),
      viewer.firestore.collection("donationRecords").doc(donationId).set({
        userId: donorUids.available,
        donationDate: "2024-01-11",
        donationLocation: "Test Hospital",
        donationType: "Whole blood",
        description: null,
        proof: {
          storagePath: `donation-proofs/${donorUids.available}/private.png`,
          contentType: "image/png",
          sizeBytes: 120,
        },
        verificationStatus: "approved",
        verifiedBy: viewer.uid,
        verificationDate: now,
        adminNote: privateNote,
        createdAt: now,
        updatedAt: now,
      }),
    ]);

    await page.goto("/login");
    await page.getByLabel("Email address").fill(viewer.email);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL(/\/account$/);
    await expect(page.getByRole("heading", { name: "Member profile" })).toBeVisible();
    await page.goto("/");
    await page.getByRole("button", { name: "Find Donors", exact: true }).first().click();

    await expect(page.getByText("Ready Directory Donor", { exact: true })).toBeVisible();
    await expect(page.getByText("Unavailable Directory Donor", { exact: true })).toBeVisible();
    await expect(page.getByText("Hidden Directory Donor", { exact: true })).toHaveCount(0);
    await expect(page.getByText("Pending Directory Donor", { exact: true })).toHaveCount(0);
    await expect(page.getByText(privatePhone)).toHaveCount(0);
    await expect(page.getByText(privateNote)).toHaveCount(0);

    await page.getByText("Available donors only", { exact: true }).click();
    await expect(page.getByLabel("Available donors only")).toBeChecked();
    await expect(page.getByText("Ready Directory Donor", { exact: true })).toBeVisible();
    await expect(page.getByText("Unavailable Directory Donor", { exact: true })).toHaveCount(0);
    await page.getByText("Available donors only", { exact: true }).click();
    await expect(page.getByLabel("Available donors only")).not.toBeChecked();

    await page.getByLabel("Blood Group").selectOption("A-");
    await expect(page.getByText("Unavailable Directory Donor", { exact: true })).toBeVisible();
    await page.getByLabel("Department").selectOption("Business");
    await expect(page.getByText("Ready Directory Donor", { exact: true })).toHaveCount(0);
    await page.getByLabel("Blood Group").selectOption("All");
    await page.getByLabel("Department").selectOption("All");
    await page.getByLabel("Search donors, posts, or anything...").fill("Ready Directory");
    await expect(page.getByText("Ready Directory Donor", { exact: true })).toBeVisible();
    await expect(page.getByText("Unavailable Directory Donor", { exact: true })).toHaveCount(0);

    await page.getByRole("link", { name: "View profile", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Ready Directory Donor" })).toBeVisible();
    await expect(page.locator(".donation-stat-grid > div").first().locator("strong")).toHaveText("1");
    await expect(page.getByText("Most recent verified donation", { exact: true })).toBeVisible();
    await expect(page.getByText("2026-02-20", { exact: true })).toBeVisible();
    await expect(page.getByText(privatePhone)).toHaveCount(0);
    await expect(page.getByText(privateNote)).toHaveCount(0);
  } finally {
    await Promise.all([
      ...Object.values(donorUids).flatMap((uid) => [
        viewer.firestore.collection("users").doc(uid).delete(),
        viewer.firestore.collection("donorProfiles").doc(uid).delete(),
      ]),
      viewer.firestore.collection("donationRecords").doc(donationId).delete(),
    ]);
    await viewer.auth.deleteUser(viewer.uid);
    await deleteApp(viewer.app);
  }
});

test("Firebase members submit donations, view private history and consented gallery photos", async ({ page }) => {
  test.setTimeout(180_000);
  const owner = await seedAdminMember("member");
  const viewer = await seedAdminMember("member");
  const now = Timestamp.now();
  const donationDate = new Date().toISOString().slice(0, 10);
  const caption = `Emulator gallery ${randomUUID()}`;
  const bucket = getStorage(owner.app).bucket(`${projectId}.firebasestorage.app`);
  let donationId: string | null = null;
  let galleryId: string | null = null;

  const seedDonor = async (account: typeof owner) => {
    await account.firestore.collection("donorProfiles").doc(account.uid).set({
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
  };
  const signIn = async (account: typeof owner) => {
    await page.goto("/login");
    await page.getByLabel("Email address").fill(account.email);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL(/\/account$/);
  };
  const signOut = async () => {
    await page.goto("/account", { waitUntil: "domcontentloaded" });
    const signOutButton = page.getByRole("button", { name: "Sign out" });
    await expect(signOutButton).toBeVisible();
    await signOutButton.click();
    await expect(page).toHaveURL(/\/login$/);
  };

  try {
    await seedDonor(owner);
    await seedDonor(viewer);
    await signIn(owner);
    await page.goto("/account");
    await expect(page.getByRole("heading", { name: "Donation activity" })).toBeVisible();
    await expect(page.locator('input[name="submissionKey"]')).toHaveValue(/^[0-9a-f-]{36}$/i);
    await page.locator('input[name="donationDate"]').fill(donationDate);
    await page.locator('input[name="donationLocation"]').fill("Bandarban General Hospital");
    await page.locator('input[name="donationType"]').fill("Whole blood");
    await page.locator('input[name="proof"]').setInputFiles({
      name: "donation-proof.png",
      mimeType: "image/png",
      buffer: Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    });
    await page.getByRole("button", { name: "Submit for verification" }).click();
    await expect(page.getByText("Donation submitted for administrator verification.", { exact: true }))
      .toBeVisible();
    await expect.poll(async () => {
      const records = await owner.firestore.collection("donationRecords")
        .where("userId", "==", owner.uid)
        .get();
      donationId = records.docs[0]?.id ?? null;
      return records.size;
    }).toBe(1);
    const pendingDonation = await owner.firestore.collection("donationRecords").doc(donationId!).get();
    expect(pendingDonation.get("verificationStatus")).toBe("pending");
    expect((await owner.firestore.collection("donorProfiles").doc(owner.uid).get())
      .get("lastDonationDate")).toBeNull();
    await expect(page.getByText("pending", { exact: true })).toBeVisible();
    const proofHref = await page.getByRole("link", { name: "View private proof" }).getAttribute("href");
    expect(proofHref).toBe(`/api/donations/${donationId}/proof`);
    const proofResponse = await page.request.get(proofHref!);
    expect(proofResponse.status()).toBe(200);
    expect(proofResponse.headers()["cache-control"]).toContain("no-store");
    expect((await proofResponse.body()).byteLength).toBe(8);

    await page.locator('input[name="photo"]').setInputFiles({
      name: "shared-donation-photo.png",
      mimeType: "image/png",
      buffer: Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    });
    await page.locator('input[name="caption"]').fill(caption);
    await page.locator('input[name="shareConsent"]').check();
    await page.getByRole("button", { name: "Share photo on profile" }).click();
    await expect(page.getByText("Photo added to your shareable donor profile. Donation proof remains private.", {
      exact: true,
    })).toBeVisible();
    await expect.poll(async () => {
      const photos = await owner.firestore.collection("donationGallery")
        .where("userId", "==", owner.uid)
        .get();
      galleryId = photos.docs[0]?.id ?? null;
      return photos.size;
    }).toBe(1);
    const galleryRecord = await owner.firestore.collection("donationGallery").doc(galleryId!).get();
    expect(galleryRecord.get("shareConsent")).toBe(true);
    expect(galleryRecord.get("isPublic")).toBe(true);
    expect(galleryRecord.get("donationId")).toBeNull();
    await expect(page.getByText(caption, { exact: true })).toBeVisible();
    const galleryRoute = `/api/donors/${owner.uid}/gallery/${galleryId}`;
    expect((await page.request.get(galleryRoute)).status()).toBe(200);

    await signOut();
    await signIn(viewer);
    const proofDenied = await page.request.get(proofHref!);
    expect(proofDenied.status()).toBe(403);
    await page.goto(`/donors/${owner.uid}`);
    await expect(page.getByRole("heading", { name: "Synthetic Firebase Admin" })).toBeVisible();
    await expect(page.getByText(caption, { exact: true })).toBeVisible();
    expect((await page.request.get(galleryRoute)).status()).toBe(200);

    await owner.firestore.collection("donorProfiles").doc(owner.uid).update({
      availabilityStatus: "hidden",
      updatedAt: Timestamp.now(),
    });
    expect((await page.request.get(galleryRoute)).status()).toBe(404);
    await signOut();
    expect((await page.request.get(proofHref!)).status()).toBe(401);
  } finally {
    if (owner.uid) {
      const [donations, photos, submissionKeys] = await Promise.all([
        owner.firestore.collection("donationRecords").where("userId", "==", owner.uid).get(),
        owner.firestore.collection("donationGallery").where("userId", "==", owner.uid).get(),
        owner.firestore.collection("donationSubmissionKeys").where("userId", "==", owner.uid).get(),
      ]);
      await Promise.all([
        ...donations.docs.map((document) => document.ref.delete()),
        ...photos.docs.map((document) => document.ref.delete()),
        ...submissionKeys.docs.map((document) => document.ref.delete()),
        ...donations.docs.map(async (document) => {
          const path = document.get("proof.storagePath");
          if (typeof path === "string") {
            await bucket.file(`donation-proofs/${path}`).delete({ ignoreNotFound: true });
          }
          const notifications = await owner.firestore.collection("notifications")
            .doc(owner.uid).collection("items")
            .where("relatedEntityId", "==", document.id)
            .get();
          await Promise.all(notifications.docs.map((item) => item.ref.delete()));
        }),
        ...photos.docs.map((document) => {
          const path = document.get("storagePath");
          return typeof path === "string"
            ? bucket.file(`donation-gallery/${path}`).delete({ ignoreNotFound: true })
            : Promise.resolve();
        }),
      ]);
      await Promise.all([
        owner.firestore.collection("donorProfiles").doc(owner.uid).delete(),
        viewer.firestore.collection("donorProfiles").doc(viewer.uid).delete(),
        owner.firestore.collection("users").doc(owner.uid).delete(),
        viewer.firestore.collection("users").doc(viewer.uid).delete(),
      ]);
    }
    for (const account of [owner, viewer]) {
      await account.auth.deleteUser(account.uid);
      await deleteApp(account.app);
    }
  }
});
