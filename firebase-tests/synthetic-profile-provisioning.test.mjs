import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { deleteApp, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import {
  provisionSyntheticProfiles,
  SyntheticProvisioningError,
  validateSyntheticProfileManifest,
} from "../scripts/synthetic-profile-provisioning.mjs";

if (!process.env.FIRESTORE_EMULATOR_HOST) {
  throw new Error("Synthetic profile provisioning tests require the Firestore Emulator.");
}
const projectId = process.env.GCLOUD_PROJECT || "demo-bu-blood-bank";
if (projectId !== "demo-bu-blood-bank") {
  throw new Error(`Synthetic profile tests refuse non-demo Firebase project ${projectId}.`);
}

const app = initializeApp({ projectId }, `synthetic-profile-tests-${randomUUID()}`);
const db = getFirestore(app);
const prefix = randomUUID().replaceAll("-", "");
const createdUids = new Set();

function profile(overrides = {}) {
  return {
    email: `${prefix}@example.invalid`,
    fullName: "Synthetic Member",
    phone: "+8801700000000",
    studentId: "SYN-001",
    department: "Computer Science",
    program: "BSc",
    batch: null,
    semester: null,
    memberType: "student",
    avatarPath: null,
    bio: null,
    role: "member",
    membershipStatus: "pending",
    emailVerified: false,
    ...overrides,
  };
}

function mapping(label, overrides = {}) {
  const uid = `${prefix}-${label}`;
  createdUids.add(uid);
  return {
    firebaseUid: uid,
    firestoreUid: uid,
    profile: profile({ email: `${uid}@example.invalid`, ...overrides }),
  };
}

after(async () => {
  await Promise.all([...createdUids].map((uid) => db.collection("users").doc(uid).delete()));
  await deleteApp(app);
});

test("synthetic profile provisioning is dry-run by default and creates only pending member identities", async () => {
  const entry = mapping("dry-run");
  const preview = await provisionSyntheticProfiles(db, [entry]);
  assert.equal(preview.dryRun, true);
  assert.equal(preview.count, 1);
  assert.equal((await db.collection("users").doc(entry.firestoreUid).get()).exists, false);

  const applied = await provisionSyntheticProfiles(db, [entry], { apply: true });
  assert.equal(applied.dryRun, false);
  const saved = await db.collection("users").doc(entry.firestoreUid).get();
  assert.equal(saved.get("email"), entry.profile.email);
  assert.equal(saved.get("role"), "member");
  assert.equal(saved.get("membershipStatus"), "pending");
  assert.equal(saved.get("emailVerified"), false);
  assert.equal(saved.get("emailVerifiedAt"), null);
});

test("synthetic provisioning rejects mismatched or duplicate UID mappings and normalized emails", () => {
  const first = mapping("duplicate-one");
  assert.throws(
    () => validateSyntheticProfileManifest([{ ...first, firestoreUid: `${prefix}-different` }]),
    (error) => error instanceof SyntheticProvisioningError && error.code === "uid_mismatch",
  );
  assert.throws(
    () => validateSyntheticProfileManifest([first, { ...first }]),
    (error) => error instanceof SyntheticProvisioningError && error.code === "duplicate_uid",
  );
  const second = mapping("duplicate-email");
  second.profile.email = first.profile.email;
  assert.throws(
    () => validateSyntheticProfileManifest([first, second]),
    (error) => error instanceof SyntheticProvisioningError && error.code === "duplicate_email",
  );
  assert.throws(
    () => validateSyntheticProfileManifest([mapping("not-normalized", { email: " Mixed@Example.invalid " })]),
    (error) => error instanceof SyntheticProvisioningError && error.code === "invalid_email",
  );
});

test("synthetic provisioning rejects elevated access and refuses to overwrite an existing profile", async () => {
  const elevated = mapping("elevated", {
    role: "admin",
    membershipStatus: "approved",
  });
  assert.throws(
    () => validateSyntheticProfileManifest([elevated]),
    (error) => error instanceof SyntheticProvisioningError && error.code === "privileged_profile",
  );

  const entry = mapping("existing");
  await db.collection("users").doc(entry.firestoreUid).set({
    email: "preserve@example.invalid",
    fullName: "Existing synthetic profile",
    role: "super_admin",
    membershipStatus: "approved",
  });
  await assert.rejects(
    provisionSyntheticProfiles(db, [entry], { apply: true }),
    (error) => error instanceof SyntheticProvisioningError && error.code === "existing_profile",
  );
  const existing = await db.collection("users").doc(entry.firestoreUid).get();
  assert.equal(existing.get("email"), "preserve@example.invalid");
  assert.equal(existing.get("fullName"), "Existing synthetic profile");
  assert.equal(existing.get("role"), "super_admin");
  assert.equal(existing.get("membershipStatus"), "approved");
});
