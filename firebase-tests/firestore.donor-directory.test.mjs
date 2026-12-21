import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { deleteApp, initializeApp } from "firebase-admin/app";
import { getFirestore, Timestamp } from "firebase-admin/firestore";
import {
  getFirestoreDonorProfile,
  listFirestoreDonorDirectory,
} from "../src/services/firestore/donor-directory-operations.ts";
import { FirestoreServiceError } from "../src/lib/firebase/firestore-errors.ts";

if (!process.env.FIRESTORE_EMULATOR_HOST) {
  throw new Error("Donor directory tests require FIRESTORE_EMULATOR_HOST.");
}

const projectId = process.env.GCLOUD_PROJECT || "demo-bu-blood-bank";
const app = initializeApp({ projectId }, `donor-directory-tests-${randomUUID()}`);
const db = getFirestore(app);
const testPrefix = `directory-${randomUUID().replaceAll("-", "")}`;
const userIds = new Set();
const donationIds = new Set();

function actor(uid, membershipStatus = "approved", role = "member", emailVerified = true) {
  return {
    uid,
    email: `${uid}@example.invalid`,
    emailVerified,
    emailVerifiedAt: emailVerified ? new Date().toISOString() : null,
    role,
    membershipStatus,
  };
}

function user(uid, overrides = {}) {
  const now = Timestamp.now();
  return {
    email: `${uid}@example.invalid`,
    fullName: uid,
    phone: "PRIVATE-PHONE",
    studentId: "BU-001",
    department: "Computer Science",
    program: "BSc CSE",
    batch: null,
    semester: "6",
    memberType: "student",
    avatarPath: null,
    bio: "Public donor biography",
    role: "member",
    membershipStatus: "approved",
    emailVerified: true,
    emailVerifiedAt: now,
    emailVerificationSource: "firebase",
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function donor(overrides = {}) {
  const now = Timestamp.now();
  return {
    bloodGroup: "O+",
    lastDonationDate: "2026-01-14",
    availabilityStatus: "available",
    availabilityNote: "PRIVATE-AVAILABILITY-NOTE",
    preferredLocation: "PRIVATE-LOCATION",
    eligibilityStatus: "deferred",
    preferredContactMethod: "phone",
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

async function seedMember(uid, memberData = user(uid), donorData = donor()) {
  userIds.add(uid);
  await db.collection("users").doc(uid).set(memberData);
  if (donorData) await db.collection("donorProfiles").doc(uid).set(donorData);
}

async function seedDonation(uid, date, verificationStatus = "approved") {
  const ref = db.collection("donationRecords").doc();
  donationIds.add(ref.id);
  const now = Timestamp.now();
  await ref.set({
    userId: uid,
    donationDate: date,
    donationLocation: "Test Hospital",
    donationType: "Whole blood",
    description: null,
    proof: {
      storagePath: `donation-proofs/${uid}/synthetic.jpg`,
      contentType: "image/jpeg",
      sizeBytes: 120,
    },
    verificationStatus,
    verifiedBy: verificationStatus === "pending" ? null : "test-reviewer",
    verificationDate: verificationStatus === "pending" ? null : now,
    adminNote: null,
    createdAt: now,
    updatedAt: now,
  });
}

after(async () => {
  await Promise.all([
    ...[...donationIds].map((id) => db.collection("donationRecords").doc(id).delete()),
    ...[...userIds].flatMap((uid) => [
      db.collection("users").doc(uid).delete(),
      db.collection("donorProfiles").doc(uid).delete(),
    ]),
  ]);
  await deleteApp(app);
});

test("directory returns only public fields for approved non-hidden donor profiles", async () => {
  const viewerUid = `${testPrefix}-viewer`;
  const availableUid = `${testPrefix}-available`;
  const unavailableUid = `${testPrefix}-unavailable`;
  const hiddenUid = `${testPrefix}-hidden`;
  const pendingUid = `${testPrefix}-pending`;
  await seedMember(viewerUid, user(viewerUid), null);
  await seedMember(availableUid, user(availableUid), donor());
  await seedMember(unavailableUid, user(unavailableUid), donor({
    bloodGroup: "A-",
    availabilityStatus: "unavailable",
  }));
  await seedMember(hiddenUid, user(hiddenUid), donor({ availabilityStatus: "hidden" }));
  await seedMember(
    pendingUid,
    user(pendingUid, { membershipStatus: "pending" }),
    donor(),
  );

  const result = await listFirestoreDonorDirectory(db, actor(viewerUid));
  assert.deepEqual(result.map(({ id }) => id).sort(), [availableUid, unavailableUid].sort());
  assert.deepEqual(Object.keys(result[0]).sort(), [
    "availability_status",
    "blood_group",
    "department",
    "full_name",
    "id",
    "last_donation_date",
    "program",
  ]);
  assert.ok(result.every((item) =>
    !JSON.stringify(item).includes("PRIVATE-") &&
    !("email" in item) &&
    !("phone" in item) &&
    !("eligibilityStatus" in item) &&
    !("preferredContactMethod" in item),
  ));
});

test("directory rejects missing, unverified, pending, rejected, and suspended actors", async () => {
  const uid = `${testPrefix}-eligible`;
  await seedMember(uid);
  for (const membershipStatus of ["pending", "rejected", "suspended"]) {
    await assert.rejects(
      listFirestoreDonorDirectory(db, actor(uid, membershipStatus)),
      (error) => error instanceof FirestoreServiceError && error.code === "permission-denied",
    );
  }
  await assert.rejects(
    listFirestoreDonorDirectory(db, actor(uid, "approved", "member", false)),
    (error) => error instanceof FirestoreServiceError && error.code === "unauthenticated",
  );
});

test("donor details expose approved donation statistics but hide hidden profiles from other members", async () => {
  const viewerUid = `${testPrefix}-viewer-details`;
  const donorUid = `${testPrefix}-donor-details`;
  const hiddenUid = `${testPrefix}-hidden-details`;
  await seedMember(viewerUid, user(viewerUid), null);
  await seedMember(donorUid, user(donorUid), donor({ lastDonationDate: "2026-02-20" }));
  await seedMember(hiddenUid, user(hiddenUid), donor({ availabilityStatus: "hidden" }));
  await seedDonation(donorUid, "2024-03-05");
  await seedDonation(donorUid, "2025-08-12");
  await seedDonation(donorUid, "2026-02-20");
  await seedDonation(donorUid, "2026-03-10", "pending");

  const detail = await getFirestoreDonorProfile(db, actor(viewerUid), donorUid);
  assert.equal(detail.donor.verified_donation_count, 3);
  assert.equal(detail.donor.first_verified_donation_date, "2024-03-05");
  assert.equal(detail.donor.last_donation_date, "2026-02-20");
  assert.equal(detail.profile.membership_status, "approved");
  assert.equal(JSON.stringify(detail).includes("PRIVATE-"), false);
  assert.equal("email" in detail.profile, false);
  assert.equal("phone" in detail.profile, false);

  await assert.rejects(
    getFirestoreDonorProfile(db, actor(viewerUid), hiddenUid),
    (error) => error instanceof FirestoreServiceError && error.code === "not-found",
  );
  const ownHidden = await getFirestoreDonorProfile(db, actor(hiddenUid), hiddenUid);
  assert.equal(ownHidden.donor.availability_status, "hidden");
});
