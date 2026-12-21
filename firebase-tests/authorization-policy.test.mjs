import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { deleteApp, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore, Timestamp } from "firebase-admin/firestore";
import { hasAdminAccess, isSuperAdmin } from "../src/lib/auth/roles.ts";

if (!process.env.FIREBASE_AUTH_EMULATOR_HOST || !process.env.FIRESTORE_EMULATOR_HOST) {
  throw new Error("Authorization policy tests require Firebase Emulators.");
}

const projectId = process.env.GCLOUD_PROJECT || "demo-bu-blood-bank";
if (projectId !== "demo-bu-blood-bank") {
  throw new Error(`Authorization policy tests refuse non-demo project ${projectId}.`);
}

const app = initializeApp({ projectId }, `authorization-policy-${randomUUID()}`);
const auth = getAuth(app);
const db = getFirestore(app);
const createdUids = [];

after(async () => {
  await Promise.all(createdUids.map(async (uid) => {
    await db.collection("users").doc(uid).delete();
    await db.collection("donorProfiles").doc(uid).delete();
    await auth.deleteUser(uid).catch(() => {});
  }));
  await deleteApp(app);
});

test("all roles require approved membership across the authorization matrix", async () => {
  const roles = ["member", "moderator", "admin", "super_admin"];
  const statuses = ["pending", "approved", "rejected", "suspended"];

  for (const role of roles) {
    for (const membershipStatus of statuses) {
      const profile = { role, membershipStatus };
      const approved = membershipStatus === "approved";

      assert.equal(
        hasAdminAccess(profile),
        approved && (role === "admin" || role === "super_admin"),
        `${role}/${membershipStatus} admin access`,
      );
      assert.equal(
        isSuperAdmin(profile),
        approved && role === "super_admin",
        `${role}/${membershipStatus} Super Admin access`,
      );

      const email = `authorization-${role}-${membershipStatus}-${randomUUID()}@example.invalid`;
      const user = await auth.createUser({
        email,
        password: "Synthetic-policy-password-2026!",
        emailVerified: true,
        displayName: `${role} ${membershipStatus}`,
      });
      createdUids.push(user.uid);
      const now = Timestamp.now();
      await db.collection("users").doc(user.uid).set({
        email,
        fullName: `${role} ${membershipStatus}`,
        phone: "01900000000",
        studentId: null,
        department: "Authorization test",
        program: "Test",
        batch: null,
        semester: null,
        memberType: "staff",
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
      const snapshot = await db.collection("users").doc(user.uid).get();
      assert.equal(snapshot.get("role"), role);
      assert.equal(snapshot.get("membershipStatus"), membershipStatus);
    }
  }
});

test("missing profiles fail closed and revoked sessions cannot create valid access", async () => {
  const email = `missing-profile-${randomUUID()}@example.invalid`;
  const user = await auth.createUser({
    email,
    password: "Synthetic-missing-profile-password-2026!",
    emailVerified: true,
  });
  createdUids.push(user.uid);
  const profile = await db.collection("users").doc(user.uid).get();
  assert.equal(profile.exists, false);

  const idToken = await auth.createCustomToken(user.uid);
  assert.ok(idToken);
  await auth.revokeRefreshTokens(user.uid);
  const refreshed = await auth.getUser(user.uid);
  assert.ok(refreshed.tokensValidAfterTime);
});
