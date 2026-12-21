import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { deleteApp, initializeApp } from "firebase-admin/app";
import { getFirestore, Timestamp } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import {
  getAdminFirestoreDonationHistory,
  getFirestoreDonationHistory,
  getFirestoreDonationProofUrl,
  getFirestoreDonationProofUrls,
  listAdminFirestoreDonations,
  listPendingFirestoreDonations,
  reviewFirestoreDonation,
  submitFirestoreDonation,
} from "../src/services/firestore/donation-operations.ts";
import { FirestoreServiceError } from "../src/lib/firebase/firestore-errors.ts";

if (!process.env.FIRESTORE_EMULATOR_HOST || !process.env.FIREBASE_STORAGE_EMULATOR_HOST) {
  throw new Error("Donation service tests require Firestore and Storage emulators.");
}

const projectId = process.env.GCLOUD_PROJECT || "demo-bu-blood-bank";
const app = initializeApp({ projectId }, `donation-service-tests-${randomUUID()}`);
const db = getFirestore(app);
const bucket = getStorage(app).bucket(`${projectId}.firebasestorage.app`);
const prefix = `donation-${randomUUID().replaceAll("-", "")}`;
const userIds = new Set();
const donationIds = new Set();
const storagePaths = new Set();

function actor(uid, role = "member", membershipStatus = "approved") {
  return {
    uid,
    email: `${uid}@example.invalid`,
    emailVerified: true,
    role,
    membershipStatus,
  };
}

function donor(overrides = {}) {
  const now = Timestamp.now();
  return {
    bloodGroup: "O+",
    lastDonationDate: null,
    availabilityStatus: "unavailable",
    availabilityNote: null,
    preferredLocation: null,
    eligibilityStatus: "unknown",
    preferredContactMethod: "platform",
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

async function seedDonor(uid, data = donor()) {
  userIds.add(uid);
  await db.collection("donorProfiles").doc(uid).set(data);
}

async function seedMember(uid, role = "member") {
  userIds.add(uid);
  await db.collection("users").doc(uid).set({
    email: `${uid}@example.invalid`,
    role,
    membershipStatus: "approved",
  });
}

async function submit(uid, donationDate = "2024-06-01", submissionKey) {
  const record = await submitFirestoreDonation(
    db,
    bucket,
    actor(uid),
    {
      donationDate,
      donationLocation: "Bandarban General Hospital",
      donationType: "Whole blood",
      description: "",
    },
    new File(
      [Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10])],
      "proof.png",
      { type: "image/png" },
    ),
    submissionKey,
  );
  donationIds.add(record.id);
  storagePaths.add(`donation-proofs/${record.proof.storagePath}`);
  return record;
}

before(async () => {
  assert.ok(process.env.FIRESTORE_EMULATOR_HOST);
  assert.ok(process.env.FIREBASE_STORAGE_EMULATOR_HOST);
});

after(async () => {
  const audits = await db.collection("auditLogs").where("entityType", "==", "donation_record").get();
  await Promise.all(audits.docs
    .filter((document) => donationIds.has(document.get("entityId")))
    .map((document) => document.ref.delete()));
  await Promise.all([...donationIds].map((id) =>
    db.collection("donationRecords").doc(id).delete()));
  await Promise.all([...userIds].map(async (uid) => {
    const submissions = await db.collection("donationSubmissionKeys")
      .where("userId", "==", uid)
      .get();
    await Promise.all(submissions.docs.map((document) => document.ref.delete()));
  }));
  await Promise.all([...donationIds].map(async (id) => {
    const notifications = await db.collectionGroup("items")
      .where("relatedEntityId", "==", id)
      .get();
    await Promise.all(notifications.docs.map((document) => document.ref.delete()));
  }));
  await Promise.all([...userIds].map((uid) =>
    db.collection("donorProfiles").doc(uid).delete()));
  await Promise.all([...userIds].map((uid) =>
    db.collection("users").doc(uid).delete()));
  await Promise.all([...storagePaths].map(async (path) => {
    await bucket.file(path).delete({ ignoreNotFound: true });
  }));
  await deleteApp(app);
});

test("members submit private pending donations and can read only their own history", async () => {
  const ownerUid = `${prefix}-owner`;
  const otherUid = `${prefix}-other`;
  await seedDonor(ownerUid);
  await seedDonor(otherUid);

  const record = await submit(ownerUid);
  assert.equal(record.verificationStatus, "pending");
  assert.equal(record.verifiedBy, null);
  assert.equal(record.verificationDate, null);
  assert.equal((await db.collection("donorProfiles").doc(ownerUid).get())
    .get("lastDonationDate"), null);
  const memberNotification = await db.collection("notifications").doc(ownerUid)
    .collection("items").where("relatedEntityId", "==", record.id).get();
  assert.equal(memberNotification.size, 1);
  assert.equal(memberNotification.docs[0].get("title"), "Donation received");
  assert.equal(memberNotification.docs[0].get("titleBn"), "রক্তদানের তথ্য জমা হয়েছে");

  const ownHistory = await getFirestoreDonationHistory(db, actor(ownerUid));
  assert.deepEqual(ownHistory.records.map(({ id }) => id), [record.id]);
  assert.deepEqual((await getFirestoreDonationHistory(db, actor(otherUid))).records, []);
  assert.deepEqual(
    (await getAdminFirestoreDonationHistory(db, actor(`${prefix}-admin`, "admin"), ownerUid))
      .records.map(({ id }) => id),
    [record.id],
  );
  await assert.rejects(
    submitFirestoreDonation(db, bucket, actor(`${prefix}-pending`, "member", "pending"), {}, new File([], "x.png", { type: "image/png" })),
    (error) => error instanceof FirestoreServiceError && error.code === "permission-denied",
  );
  for (const membershipStatus of ["pending", "rejected", "suspended"]) {
    await assert.rejects(
      getFirestoreDonationHistory(db, actor(ownerUid, "member", membershipStatus)),
      (error) => error instanceof FirestoreServiceError && error.code === "permission-denied",
    );
  }
  await assert.rejects(
    submitFirestoreDonation(db, bucket, actor(ownerUid), {
      donationDate: "2999-01-01",
      donationLocation: "Bandarban General Hospital",
      donationType: "Whole blood",
      description: "",
    }, new File([], "x.png", { type: "image/png" })),
    (error) => error instanceof FirestoreServiceError && error.code === "invalid-argument",
  );
  await assert.rejects(
    submitFirestoreDonation(db, bucket, actor(ownerUid), {
      donationDate: "2024-06-01",
      donationLocation: "Bandarban General Hospital",
      donationType: "Whole blood",
      description: "",
    }, new File([new Uint8Array(5 * 1024 * 1024 + 1)], "large.png", { type: "image/png" })),
    (error) => error instanceof FirestoreServiceError && error.code === "invalid-argument",
  );
  await assert.rejects(
    submitFirestoreDonation(db, bucket, actor(ownerUid), {
      donationDate: "2024-06-01",
      donationLocation: "Bandarban General Hospital",
      donationType: "Whole blood",
      description: "",
    }, new File([Uint8Array.from([1, 2, 3])], "proof.txt", { type: "text/plain" })),
    (error) => error instanceof FirestoreServiceError && error.code === "invalid-argument",
  );
  await assert.rejects(
    submitFirestoreDonation(db, bucket, actor(ownerUid), {
      donationDate: "2024-06-01",
      donationLocation: "Bandarban General Hospital",
      donationType: "Whole blood",
      description: "",
    }, new File([Uint8Array.from([1, 2, 3])], "proof.png", { type: "image/png" })),
    (error) => error instanceof FirestoreServiceError && error.code === "invalid-argument",
  );
});

test("only authorized admins review pending records and approval advances the latest donation date", async () => {
  const ownerUid = `${prefix}-review-owner`;
  const adminUid = `${prefix}-review-admin`;
  const outsiderUid = `${prefix}-review-outsider`;
  await seedDonor(ownerUid, donor({ lastDonationDate: "2025-01-01" }));
  await seedDonor(outsiderUid);
  await seedMember(adminUid, "admin");
  const record = await submit(ownerUid, "2024-12-01");

  assert.ok((await listPendingFirestoreDonations(db, actor(adminUid, "admin")))
    .records.some(({ id }) => id === record.id));
  await assert.rejects(
    listPendingFirestoreDonations(db, actor(outsiderUid)),
    (error) => error instanceof FirestoreServiceError && error.code === "permission-denied",
  );
  await assert.rejects(
    reviewFirestoreDonation(db, actor(ownerUid), record.id, { status: "approved" }),
    (error) => error instanceof FirestoreServiceError && error.code === "permission-denied",
  );
  await assert.rejects(
    reviewFirestoreDonation(db, actor(ownerUid), record.id, { status: "rejected" }),
    (error) => error instanceof FirestoreServiceError && error.code === "permission-denied",
  );
  await assert.rejects(
    reviewFirestoreDonation(db, actor(ownerUid, "admin"), record.id, { status: "approved" }),
    (error) => error instanceof FirestoreServiceError && error.code === "permission-denied",
  );
  await assert.rejects(
    reviewFirestoreDonation(db, actor(adminUid, "admin", "suspended"), record.id, { status: "approved" }),
    (error) => error instanceof FirestoreServiceError && error.code === "permission-denied",
  );
  await assert.rejects(
    listPendingFirestoreDonations(db, actor(adminUid, "admin", "rejected")),
    (error) => error instanceof FirestoreServiceError && error.code === "permission-denied",
  );
  await assert.rejects(
    reviewFirestoreDonation(db, actor(adminUid, "admin"), record.id, { status: "approved", reviewerId: outsiderUid }),
    (error) => error instanceof FirestoreServiceError && error.code === "invalid-argument",
  );

  const approved = await reviewFirestoreDonation(
    db,
    actor(adminUid, "admin"),
    record.id,
    { status: "approved", note: "" },
  );
  assert.equal(approved.verificationStatus, "approved");
  const donorNotification = await db.collection("notifications").doc(ownerUid)
    .collection("items").where("relatedEntityId", "==", record.id).get();
  assert.ok(donorNotification.docs.some((document) =>
    document.get("title") === "Donation approved"
      && document.get("titleBn") === "রক্তদানের তথ্য অনুমোদিত হয়েছে"));
  const adminNotification = await db.collection("notifications").doc(adminUid)
    .collection("items").where("relatedEntityId", "==", record.id).get();
  assert.ok(adminNotification.docs.some((document) =>
    document.get("title") === "New donation awaiting verification"));
  assert.ok((await listAdminFirestoreDonations(db, actor(adminUid, "admin"), {
    status: "approved",
  })).records.some(({ id }) => id === record.id));
  assert.equal((await db.collection("donorProfiles").doc(ownerUid).get())
    .get("lastDonationDate"), "2025-01-01");
  const audit = await db.collection("auditLogs")
    .where("entityId", "==", record.id)
    .get();
  assert.equal(audit.size, 1);
  assert.equal(audit.docs[0].get("action"), "donation_record_reviewed");

  await assert.rejects(
    reviewFirestoreDonation(db, actor(adminUid, "admin"), record.id, { status: "rejected" }),
    (error) => error instanceof FirestoreServiceError && error.code === "failed-precondition",
  );
  await assert.rejects(
    reviewFirestoreDonation(db, actor(ownerUid, "admin"), record.id, { status: "approved" }),
    (error) => error instanceof FirestoreServiceError && error.code === "permission-denied",
  );
});

test("rejection leaves donor history unchanged and proof URLs are limited to authorized members", async () => {
  const ownerUid = `${prefix}-reject-owner`;
  const adminUid = `${prefix}-reject-admin`;
  const outsiderUid = `${prefix}-reject-outsider`;
  await seedDonor(ownerUid);
  await seedDonor(outsiderUid);
  const record = await submit(ownerUid, "2024-08-15");

  await reviewFirestoreDonation(
    db,
    actor(adminUid, "admin"),
    record.id,
    { status: "rejected" },
  );
  assert.equal((await db.collection("donorProfiles").doc(ownerUid).get())
    .get("lastDonationDate"), null);
  await assert.rejects(
    getFirestoreDonationProofUrl(db, bucket, actor(outsiderUid), record.id),
    (error) => error instanceof FirestoreServiceError && error.code === "permission-denied",
  );
  const [proofExists] = await bucket.file(`donation-proofs/${record.proof.storagePath}`).exists();
  assert.equal(proofExists, true);
  let signingOptions;
  const emulatorBucket = {
    file(path) {
      assert.equal(path, `donation-proofs/${record.proof.storagePath}`);
      return {
        async getSignedUrl(options) {
          signingOptions = options;
          return [`http://127.0.0.1:9199/test-signed-proof`];
        },
      };
    },
  };
  const before = Date.now();
  const url = await getFirestoreDonationProofUrl(
    db,
    emulatorBucket,
    actor(ownerUid),
    record.id,
  );
  assert.equal(url, "http://127.0.0.1:9199/test-signed-proof");
  assert.equal(signingOptions.action, "read");
  assert.ok(signingOptions.expires >= before + 5 * 60 * 1000 - 100);
  assert.ok(signingOptions.expires <= Date.now() + 5 * 60 * 1000);
  const proofUrls = await getFirestoreDonationProofUrls(
    db,
    emulatorBucket,
    actor(ownerUid),
    [record.id],
  );
  assert.equal(proofUrls[record.id], url);
  await assert.rejects(
    getFirestoreDonationProofUrls(db, emulatorBucket, actor(outsiderUid), [record.id]),
    (error) => error instanceof FirestoreServiceError && error.code === "permission-denied",
  );
});

test("concurrent donation reviews cannot overwrite an existing decision", async () => {
  const ownerUid = `${prefix}-concurrent-owner`;
  const adminUid = `${prefix}-concurrent-admin`;
  await seedDonor(ownerUid);
  const record = await submit(ownerUid);

  const outcomes = await Promise.allSettled([
    reviewFirestoreDonation(db, actor(adminUid, "admin"), record.id, { status: "approved" }),
    reviewFirestoreDonation(db, actor(`${adminUid}-second`, "admin"), record.id, { status: "rejected" }),
  ]);
  assert.equal(outcomes.filter((result) => result.status === "fulfilled").length, 1);
  assert.equal(outcomes.filter((result) => result.status === "rejected").length, 1);
  const finalRecord = await db.collection("donationRecords").doc(record.id).get();
  assert.notEqual(finalRecord.get("verificationStatus"), "pending");
  assert.ok(finalRecord.get("verifiedBy"));
});

test("approval advances lastDonationDate without moving it backwards", async () => {
  const ownerUid = `${prefix}-date-owner`;
  const adminUid = `${prefix}-date-admin`;
  await seedDonor(ownerUid, donor({ lastDonationDate: "2020-01-01" }));
  const newer = await submit(ownerUid, "2022-03-01");
  await reviewFirestoreDonation(db, actor(adminUid, "admin"), newer.id, { status: "approved" });
  assert.equal((await db.collection("donorProfiles").doc(ownerUid).get())
    .get("lastDonationDate"), "2022-03-01");

  const older = await submit(ownerUid, "2021-03-01");
  await reviewFirestoreDonation(db, actor(adminUid, "admin"), older.id, { status: "approved" });
  assert.equal((await db.collection("donorProfiles").doc(ownerUid).get())
    .get("lastDonationDate"), "2022-03-01");
});

test("retries with the same submission key do not create duplicate donation records", async () => {
  const ownerUid = `${prefix}-idempotent-owner`;
  const submissionKey = randomUUID();
  await seedDonor(ownerUid);

  const first = await submit(ownerUid, "2024-06-01", submissionKey);
  const retried = await submit(ownerUid, "2024-06-01", submissionKey);

  assert.equal(retried.id, first.id);
  const records = await db.collection("donationRecords")
    .where("userId", "==", ownerUid)
    .get();
  assert.equal(records.size, 1);
  const objects = await bucket.getFiles({ prefix: `donation-proofs/${ownerUid}/` });
  assert.equal(objects[0].length, 1);
  await assert.rejects(
    submit(ownerUid, "2024-06-02", submissionKey),
    (error) => error instanceof FirestoreServiceError && error.code === "failed-precondition",
  );
  assert.equal((await db.collection("donationRecords").where("userId", "==", ownerUid).get()).size, 1);
});
