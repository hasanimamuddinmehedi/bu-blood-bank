import { createHash, randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { deleteApp, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore, Timestamp } from "firebase-admin/firestore";
import { createFirestoreNotification } from "../../src/services/firestore/notification-operations.ts";

const projectId = "demo-bu-blood-bank";
const password = "Synthetic-notification-password-123!";

test.beforeEach(async ({ page }) => {
  await page.route("https://**/*", (route) => route.abort());
});

test("Firebase notification center reads, updates and isolates recipient data", async ({ page }) => {
  const app = initializeApp({ projectId }, `notification-browser-${randomUUID()}`);
  const auth = getAuth(app);
  const db = getFirestore(app);
  const suffix = randomUUID().replaceAll("-", "");
  const adminEmail = `notice-admin-${suffix}@example.invalid`;
  const memberEmail = `notice-member-${suffix}@example.invalid`;
  const admin = await auth.createUser({ email: adminEmail, password, emailVerified: true });
  const member = await auth.createUser({ email: memberEmail, password, emailVerified: true });
  const now = Timestamp.now();
  for (const [user, role] of [[admin, "admin"], [member, "member"]] as const) {
    await db.collection("users").doc(user.uid).set({
      email: user.email,
      fullName: "Synthetic Notification Member",
      phone: "01900000001",
      studentId: null,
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
  }

  const dedupeKey = `browser-notification:${suffix}`;
  try {
    await createFirestoreNotification(db, {
      uid: admin.uid,
      email: adminEmail,
      emailVerified: true,
      emailVerifiedAt: now.toDate().toISOString(),
      role: "admin",
      membershipStatus: "approved",
    }, {
      recipientUid: member.uid,
      title: "Donation review update",
      titleBn: "রক্তদানের যাচাইয়ের আপডেট",
      message: "Your donation record has been reviewed.",
      messageBn: "আপনার রক্তদানের তথ্য যাচাই করা হয়েছে।",
      type: "donation",
      relatedEntityType: "donation",
      relatedEntityId: `record-${suffix}`,
      dedupeKey,
    });
    await createFirestoreNotification(db, {
      uid: admin.uid,
      email: adminEmail,
      emailVerified: true,
      emailVerifiedAt: now.toDate().toISOString(),
      role: "admin",
      membershipStatus: "approved",
    }, {
      recipientUid: admin.uid,
      title: "Admin private alert",
      message: "This notice must not be visible to another recipient.",
      type: "system",
      relatedEntityType: "system",
      dedupeKey: `${dedupeKey}:admin`,
    });

    await page.goto("/login");
    await page.getByLabel("Email address").fill(memberEmail);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL(/\/account$/);

    await page.goto("/notifications");
    await expect(page.getByText("Admin private alert")).toHaveCount(0);
    const notice = page.locator(".notification-card").filter({ hasText: "Donation review update" });
    await expect(notice).toBeVisible();
    await notice.getByRole("button", { name: "Mark as read" }).click();
    await expect(notice).toHaveClass(/notification-card--read/);
    await notice.getByRole("button", { name: "Dismiss notification" }).click();
    await expect(notice).toHaveCount(0);

    await page.goto("/notifications/preferences");
    await page.getByLabel("Language").selectOption("bn");
    await page.getByRole("button", { name: "Save preferences" }).click();
    await expect(page).toHaveURL(/updated=1/);
    const preferences = await db.collection("notificationPreferences").doc(member.uid).get();
    expect(preferences.get("locale")).toBe("bn");
  } finally {
    const notificationId = createHash("sha256").update(dedupeKey).digest("hex");
    const adminNotificationId = createHash("sha256").update(`${dedupeKey}:admin`).digest("hex");
    const adminOutboxId = createHash("sha256")
      .update(`notification-email:${admin.uid}:${adminNotificationId}`)
      .digest("hex");
    await db.collection("notifications").doc(member.uid).collection("items").doc(notificationId).delete();
    await db.collection("notifications").doc(admin.uid).collection("items").doc(adminNotificationId).delete();
    await db.collection("notificationEmailOutbox").doc(adminOutboxId).delete();
    await db.collection("notificationPreferences").doc(member.uid).delete();
    await Promise.all([auth.deleteUser(admin.uid), auth.deleteUser(member.uid)]);
    await Promise.all([
      db.collection("users").doc(admin.uid).delete(),
      db.collection("users").doc(member.uid).delete(),
    ]);
    await deleteApp(app);
  }
});

test("Firebase notification stream denies pending, rejected, and suspended accounts", async ({ page }) => {
  const app = initializeApp({ projectId }, `notification-status-${randomUUID()}`);
  const auth = getAuth(app);
  const db = getFirestore(app);
  const suffix = randomUUID().replaceAll("-", "");
  const users = [];

  try {
    for (const membershipStatus of ["pending", "rejected", "suspended"] as const) {
      const email = `notice-${membershipStatus}-${suffix}@example.invalid`;
      const user = await auth.createUser({ email, password, emailVerified: true });
      users.push(user);
      const now = Timestamp.now();
      await db.collection("users").doc(user.uid).set({
        email,
        fullName: `Synthetic ${membershipStatus} Member`,
        phone: "01900000003",
        studentId: null,
        department: "Computer Science",
        program: "BSc CSE",
        batch: null,
        semester: null,
        memberType: "student",
        avatarPath: null,
        bio: null,
        role: "super_admin",
        membershipStatus,
        emailVerified: true,
        emailVerifiedAt: now,
        emailVerificationSource: "firebase",
        createdAt: now,
        updatedAt: now,
      });
      await page.goto("/login");
      await page.getByLabel("Email address").fill(email);
      await page.getByLabel("Password", { exact: true }).fill(password);
      await page.getByRole("button", { name: "Sign in" }).click();
      const status = await page.evaluate(async () => {
        const response = await fetch("/api/notifications/stream", { cache: "no-store" });
        return response.status;
      });
      expect([401, 403]).toContain(status);
    }
  } finally {
    await Promise.all(users.map(async (user) => {
      await db.collection("users").doc(user.uid).delete();
      await auth.deleteUser(user.uid);
    }));
    await deleteApp(app);
  }
});

test("Firebase notification SSE closes after Super Admin membership becomes unapproved", async ({ page }) => {
  const app = initializeApp({ projectId }, `notification-sse-${randomUUID()}`);
  const auth = getAuth(app);
  const db = getFirestore(app);
  const suffix = randomUUID().replaceAll("-", "");
  const email = `notice-sse-${suffix}@example.invalid`;
  const user = await auth.createUser({ email, password, emailVerified: true });
  const now = Timestamp.now();
  await db.collection("users").doc(user.uid).set({
    email,
    fullName: "Synthetic Notification SSE Member",
    phone: "01900000002",
    studentId: null,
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
    await page.goto("/login");
    await page.getByLabel("Email address").fill(email);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL(/\/account$/);

    const streamRead = page.evaluate(async () => {
      const controller = new AbortController();
      const timeout = window.setTimeout(() => controller.abort(), 30_000);
      const response = await fetch("/api/notifications/stream", {
        cache: "no-store",
        signal: controller.signal,
      });
      if (!response.ok) {
        window.clearTimeout(timeout);
        return { status: response.status, closed: false };
      }
      if (!response.body) {
        window.clearTimeout(timeout);
        return { status: response.status, closed: false };
      }
      const reader = response.body.getReader();
      let chunks = 0;
      while (true) {
        const result = await reader.read();
        if (result.done) {
          window.clearTimeout(timeout);
          return { status: response.status, closed: true, chunks };
        }
        if (result.value) chunks += 1;
      }
    });

    await new Promise((resolve) => setTimeout(resolve, 1_000));
    await db.collection("users").doc(user.uid).update({
      role: "super_admin",
      updatedAt: Timestamp.now(),
    });
    await new Promise((resolve) => setTimeout(resolve, 1_000));
    await db.collection("users").doc(user.uid).update({
      membershipStatus: "suspended",
      updatedAt: Timestamp.now(),
    });

    const result = await streamRead;
    expect(result.status).toBe(200);
    expect(result.closed).toBe(true);
  } finally {
    await db.collection("users").doc(user.uid).delete();
    await auth.deleteUser(user.uid);
    await deleteApp(app);
  }
});
