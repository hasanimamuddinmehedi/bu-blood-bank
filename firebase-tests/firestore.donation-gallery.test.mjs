import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { deleteApp, initializeApp } from "firebase-admin/app";
import { getFirestore, Timestamp } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import {
  addFirestoreDonationGalleryPhoto,
  deleteFirestoreDonationGalleryPhoto,
  downloadFirestoreDonationGalleryPhoto,
  listFirestoreDonationGallery,
} from "../src/services/firestore/donation-gallery-operations.ts";
import { FirestoreServiceError } from "../src/lib/firebase/firestore-errors.ts";

if (!process.env.FIRESTORE_EMULATOR_HOST || !process.env.FIREBASE_STORAGE_EMULATOR_HOST) {
  throw new Error("Donation gallery tests require Firestore and Storage emulators.");
}

const projectId = process.env.GCLOUD_PROJECT || "demo-bu-blood-bank";
const app = initializeApp({ projectId }, `donation-gallery-tests-${randomUUID()}`);
const db = getFirestore(app);
const bucket = getStorage(app).bucket(`${projectId}.firebasestorage.app`);
const prefix = `gallery-${randomUUID().replaceAll("-", "")}`;
const userIds = new Set();
const photoIds = new Set();
const donationIds = new Set();
const storagePaths = new Set();

function actor(uid, membershipStatus = "approved") {
  return {
    uid,
    email: `${uid}@example.invalid`,
    emailVerified: true,
    role: "member",
    membershipStatus,
  };
}

function donorProfile(overrides = {}) {
  const now = Timestamp.now();
  return {
    bloodGroup: "O+",
    lastDonationDate: null,
    availabilityStatus: "available",
    availabilityNote: null,
    preferredLocation: null,
    eligibilityStatus: "unknown",
    preferredContactMethod: "platform",
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

async function seedMember(uid, membershipStatus = "approved", donor = donorProfile()) {
  userIds.add(uid);
  await Promise.all([
    db.collection("users").doc(uid).set({
      email: `${uid}@example.invalid`,
      fullName: uid,
      role: "member",
      membershipStatus,
    }),
    db.collection("donorProfiles").doc(uid).set(donor),
  ]);
}

function imageFile() {
  return new File(
    [Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10])],
    "shared.png",
    { type: "image/png" },
  );
}

async function addPhoto(uid, input = { donationId: null, caption: "Shared memory", shareConsent: true }) {
  const photo = await addFirestoreDonationGalleryPhoto(
    db,
    bucket,
    actor(uid),
    input,
    imageFile(),
  );
  photoIds.add(photo.id);
  storagePaths.add(`donation-gallery/${photo.storagePath}`);
  return photo;
}

async function seedDonation(uid, status) {
  const id = randomUUID();
  donationIds.add(id);
  const now = Timestamp.now();
  await db.collection("donationRecords").doc(id).set({
    userId: uid,
    donationDate: "2025-02-01",
    donationLocation: "Bandarban General Hospital",
    donationType: "Whole blood",
    description: null,
    proof: {
      storagePath: `${uid}/${id}-${randomUUID()}.png`,
      contentType: "image/png",
      sizeBytes: 8,
    },
    verificationStatus: status,
    verifiedBy: status === "pending" ? null : `${prefix}-reviewer`,
    verificationDate: status === "pending" ? null : now,
    adminNote: null,
    createdAt: now,
    updatedAt: now,
  });
  return id;
}

before(() => {
  assert.ok(process.env.FIRESTORE_EMULATOR_HOST);
  assert.ok(process.env.FIREBASE_STORAGE_EMULATOR_HOST);
});

after(async () => {
  await Promise.all([...photoIds].map((id) =>
    db.collection("donationGallery").doc(id).delete()));
  await Promise.all([...donationIds].map((id) =>
    db.collection("donationRecords").doc(id).delete()));
  await Promise.all([...userIds].map((uid) =>
    db.collection("donorProfiles").doc(uid).delete()));
  await Promise.all([...userIds].map((uid) =>
    db.collection("users").doc(uid).delete()));
  await Promise.all([...storagePaths].map((path) =>
    bucket.file(path).delete({ ignoreNotFound: true })));
  await deleteApp(app);
});

test("gallery photos require explicit consent and are limited to approved visible profiles", async () => {
  const ownerUid = `${prefix}-owner`;
  const viewerUid = `${prefix}-viewer`;
  const hiddenUid = `${prefix}-hidden`;
  await seedMember(ownerUid);
  await seedMember(viewerUid);
  await seedMember(hiddenUid, "approved", donorProfile({ availabilityStatus: "hidden" }));

  const photo = await addPhoto(ownerUid);
  assert.equal(photo.userId, ownerUid);
  assert.equal(photo.shareConsent, true);
  assert.equal(photo.isPublic, true);
  const [metadata] = await bucket.file(`donation-gallery/${photo.storagePath}`).getMetadata();
  assert.equal(metadata.metadata.ownerUid, ownerUid);
  assert.equal(metadata.metadata.galleryId, photo.id);
  assert.equal(metadata.metadata.shareConsent, "true");

  assert.equal((await listFirestoreDonationGallery(db, actor(ownerUid), ownerUid)).length, 1);
  assert.equal((await listFirestoreDonationGallery(db, actor(viewerUid), ownerUid)).length, 1);
  await assert.rejects(
    listFirestoreDonationGallery(db, actor(viewerUid), hiddenUid),
    (error) => error instanceof FirestoreServiceError && error.code === "not-found",
  );
  const hiddenPhoto = await addPhoto(hiddenUid);
  photoIds.add(hiddenPhoto.id);
  storagePaths.add(`donation-gallery/${hiddenPhoto.storagePath}`);
  assert.equal((await listFirestoreDonationGallery(db, actor(hiddenUid), hiddenUid)).length, 1);
  await assert.rejects(
    downloadFirestoreDonationGalleryPhoto(db, bucket, actor(viewerUid), hiddenUid, hiddenPhoto.id),
    (error) => error instanceof FirestoreServiceError && error.code === "not-found",
  );
  const downloaded = await downloadFirestoreDonationGalleryPhoto(
    db,
    bucket,
    actor(ownerUid),
    ownerUid,
    photo.id,
  );
  assert.deepEqual([...downloaded.buffer], [137, 80, 78, 71, 13, 10, 26, 10]);
  assert.equal(downloaded.contentType, "image/png");

  await assert.rejects(
    addFirestoreDonationGalleryPhoto(db, bucket, actor(ownerUid), {
      donationId: null,
      caption: "No explicit consent",
      shareConsent: false,
    }, imageFile()),
    (error) => error instanceof FirestoreServiceError && error.code === "invalid-argument",
  );
});

test("only approved owners can upload or delete gallery photos, and linked donations must be approved", async () => {
  const ownerUid = `${prefix}-linked-owner`;
  const otherUid = `${prefix}-linked-other`;
  await seedMember(ownerUid);
  await seedMember(otherUid);
  const approvedDonationId = await seedDonation(ownerUid, "approved");
  const pendingDonationId = await seedDonation(ownerUid, "pending");
  const linkedPhoto = await addPhoto(ownerUid, {
    donationId: approvedDonationId,
    caption: null,
    shareConsent: true,
  });
  assert.equal(
    (await listFirestoreDonationGallery(db, actor(ownerUid), ownerUid))[0].donationDate,
    "2025-02-01",
  );
  await assert.rejects(
    addPhoto(ownerUid, { donationId: pendingDonationId, caption: null, shareConsent: true }),
    (error) => error instanceof FirestoreServiceError && error.code === "permission-denied",
  );
  await assert.rejects(
    deleteFirestoreDonationGalleryPhoto(db, bucket, actor(otherUid), linkedPhoto.id),
    (error) => error instanceof FirestoreServiceError && error.code === "permission-denied",
  );
  await deleteFirestoreDonationGalleryPhoto(db, bucket, actor(ownerUid), linkedPhoto.id);
  photoIds.delete(linkedPhoto.id);
  storagePaths.delete(`donation-gallery/${linkedPhoto.storagePath}`);
  const [exists] = await bucket.file(`donation-gallery/${linkedPhoto.storagePath}`).exists();
  assert.equal(exists, false);

  for (const membershipStatus of ["pending", "rejected", "suspended"]) {
    await assert.rejects(
      addFirestoreDonationGalleryPhoto(db, bucket, actor(ownerUid, membershipStatus), {
        donationId: null,
        caption: null,
        shareConsent: true,
      }, imageFile()),
      (error) => error instanceof FirestoreServiceError && error.code === "permission-denied",
    );
  }
  await assert.rejects(
    addFirestoreDonationGalleryPhoto(db, bucket, actor(ownerUid), {
      donationId: null,
      caption: null,
      shareConsent: true,
    }, new File([new Uint8Array(10)], "not-an-image.png", { type: "image/png" })),
    (error) => error instanceof FirestoreServiceError && error.code === "invalid-argument",
  );
});
