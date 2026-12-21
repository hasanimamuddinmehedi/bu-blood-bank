import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { deleteApp, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore, Timestamp } from "firebase-admin/firestore";
import {
  assertEmulatorOnlyEnvironment,
  EmulatorSuperAdminProvisioningError,
  provisionEmulatorSuperAdmin,
} from "../scripts/provision-emulator-super-admin.mjs";

if (!process.env.FIRESTORE_EMULATOR_HOST || !process.env.FIREBASE_AUTH_EMULATOR_HOST) {
  throw new Error("Super Admin provisioning tests require the Auth and Firestore Emulators.");
}
const projectId = process.env.GCLOUD_PROJECT || "demo-bu-blood-bank";
if (projectId !== "demo-bu-blood-bank") {
  throw new Error(`Super Admin provisioning tests refuse non-demo Firebase project ${projectId}.`);
}

const app = initializeApp({ projectId }, `emulator-super-admin-${randomUUID()}`);
const auth = getAuth(app);
const db = getFirestore(app);
const createdUids = new Set();
const createdEmails = new Map();

function emailIndexId(email) {
  return createHash("sha256").update(email).digest("hex");
}

after(async () => {
  await Promise.all([...createdUids].map(async (uid) => {
    try {
      await auth.deleteUser(uid);
    } catch (error) {
      if (error?.code !== "auth/user-not-found") throw error;
    }
    await Promise.all([
      db.collection("users").doc(uid).delete(),
      db.collection("donorProfiles").doc(uid).delete(),
      db.collection("emailIndex").doc(emailIndexId(createdEmails.get(uid))).delete(),
    ]);
  }));
  const audits = await db.collection("auditLogs")
    .where("actorId", "==", "emulator-test-provisioning")
    .get();
  await Promise.all(audits.docs
    .filter((document) => createdUids.has(document.get("entityId")))
    .map((document) => document.ref.delete()));
  await deleteApp(app);
});

test("the provisioning guard refuses any non-loopback or incomplete emulator environment", () => {
  const safe = {
    NODE_ENV: "test",
    FIREBASE_EMULATORS_REQUIRED: "true",
    NEXT_PUBLIC_FIREBASE_USE_EMULATORS: "true",
    FIREBASE_PROJECT_ID: "demo-bu-blood-bank",
    NEXT_PUBLIC_FIREBASE_PROJECT_ID: "demo-bu-blood-bank",
    FIREBASE_AUTH_EMULATOR_HOST: "127.0.0.1:9099",
    FIRESTORE_EMULATOR_HOST: "127.0.0.1:8080",
    FIREBASE_STORAGE_EMULATOR_HOST: "127.0.0.1:9199",
    STORAGE_EMULATOR_HOST: "http://127.0.0.1:9199",
  };
  assert.doesNotThrow(() => assertEmulatorOnlyEnvironment(safe));
  assert.throws(
    () => assertEmulatorOnlyEnvironment({
      ...safe,
      FIRESTORE_EMULATOR_HOST: "firestore.googleapis.com:443",
    }),
    (error) => error instanceof EmulatorSuperAdminProvisioningError
      && error.code === "emulator_endpoint_invalid",
  );
});

test("emulator Super Admin provisioning creates matching user/donor profiles and is idempotent", async () => {
  const suffix = randomUUID().replaceAll("-", "");
  const email = `emulator-super-admin-${suffix}@example.invalid`;
  const user = await auth.createUser({
    email,
    emailVerified: true,
    displayName: "Local Emulator Admin",
  });
  createdUids.add(user.uid);
  createdEmails.set(user.uid, email);

  const first = await provisionEmulatorSuperAdmin(auth, db, email);
  assert.equal(first.authAndProfileUidMatch, true);
  assert.equal(first.donorProfileUidMatch, true);
  assert.equal(first.role, "super_admin");
  assert.equal(first.membershipStatus, "approved");
  assert.equal(first.changed, true);

  const profileRef = db.collection("users").doc(user.uid);
  await profileRef.update({ bio: "Keep existing local profile data." });
  const second = await provisionEmulatorSuperAdmin(auth, db, email);
  assert.equal(second.authAndProfileUidMatch, true);
  assert.equal(second.changed, false);
  const [profile, donor, audits] = await Promise.all([
    profileRef.get(),
    db.collection("donorProfiles").doc(user.uid).get(),
    db.collection("auditLogs").where("entityId", "==", user.uid).get(),
  ]);
  assert.equal(profile.get("bio"), "Keep existing local profile data.");
  assert.equal(profile.get("role"), "super_admin");
  assert.equal(profile.get("membershipStatus"), "approved");
  assert.equal(donor.get("availabilityStatus"), "unavailable");
  assert.equal(donor.get("eligibilityStatus"), "unknown");
  assert.equal(audits.docs.filter((document) =>
    document.get("action") === "emulator_super_admin_provisioned").length, 1);
});

test("existing profile fields and donor records are preserved during role promotion", async () => {
  const suffix = randomUUID().replaceAll("-", "");
  const email = `emulator-existing-${suffix}@example.invalid`;
  const user = await auth.createUser({
    email,
    emailVerified: true,
    displayName: "Existing Local Member",
  });
  createdUids.add(user.uid);
  createdEmails.set(user.uid, email);
  const now = Timestamp.now();
  await Promise.all([
    db.collection("users").doc(user.uid).set({
      email,
      fullName: "Existing Local Member",
      phone: "01900000000",
      studentId: null,
      department: "Computer Science",
      program: "BSc CSE",
      batch: null,
      semester: null,
      memberType: "staff",
      avatarPath: null,
      bio: "Preserve me",
      role: "member",
      membershipStatus: "pending",
      emailVerified: true,
      emailVerifiedAt: now,
      emailVerificationSource: "firebase",
      createdAt: now,
      updatedAt: now,
    }),
    db.collection("donorProfiles").doc(user.uid).set({
      bloodGroup: "A+",
      lastDonationDate: null,
      availabilityStatus: "hidden",
      availabilityNote: "Existing test note",
      preferredLocation: null,
      eligibilityStatus: "unknown",
      preferredContactMethod: "platform",
      createdAt: now,
      updatedAt: now,
    }),
  ]);

  const result = await provisionEmulatorSuperAdmin(auth, db, email);
  const [profile, donor] = await Promise.all([
    db.collection("users").doc(user.uid).get(),
    db.collection("donorProfiles").doc(user.uid).get(),
  ]);
  assert.equal(result.changed, true);
  assert.deepEqual(result.changedFields, ["role", "membershipStatus", "emailIndex"]);
  assert.equal(profile.get("phone"), "01900000000");
  assert.equal(profile.get("bio"), "Preserve me");
  assert.equal(profile.get("role"), "super_admin");
  assert.equal(profile.get("membershipStatus"), "approved");
  assert.equal(donor.get("bloodGroup"), "A+");
  assert.equal(donor.get("availabilityStatus"), "hidden");
  assert.equal(donor.get("availabilityNote"), "Existing test note");
});
