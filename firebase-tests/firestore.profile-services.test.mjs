import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { deleteApp, initializeApp } from "firebase-admin/app";
import { getFirestore, Timestamp } from "firebase-admin/firestore";
import {
  createMyFirestoreDonorProfile,
  getAdminFirestoreDonorProfile,
  getAdminFirestoreProfile,
  getMyFirestoreAccess,
  getMyFirestoreDonorProfile,
  getMyFirestoreProfile,
  listAdminFirestoreProfiles,
  synchronizeFirestoreMemberIdentity,
  updateAdminFirestoreDonorEligibility,
  updateAdminFirestoreMemberAccess,
  updateMyFirestoreDonorPreferences,
  updateMyFirestoreProfile,
} from "../src/services/firestore/profile-operations.ts";
import { FirestoreServiceError } from "../src/lib/firebase/firestore-errors.ts";
import { provisionFirebaseRegistration } from "../src/services/firebase/registration-provisioning.ts";

if (!process.env.FIRESTORE_EMULATOR_HOST) {
  throw new Error("Profile service tests require FIRESTORE_EMULATOR_HOST.");
}

const projectId = process.env.GCLOUD_PROJECT || "demo-bu-blood-bank";
const app = initializeApp({ projectId }, `profile-service-tests-${randomUUID()}`);
const db = getFirestore(app);
const testPrefix = `service-${randomUUID().replaceAll("-", "")}`;
const createdUserIds = new Set();
const createdDonorIds = new Set();

function actor(uid, role = "member", membershipStatus = "approved") {
  return {
    uid,
    email: `${uid}@example.invalid`,
    emailVerified: true,
    emailVerifiedAt: new Date().toISOString(),
    role,
    membershipStatus,
  };
}

function profile(uid, overrides = {}) {
  const now = Timestamp.now();
  return {
    email: `${uid}@example.invalid`,
    fullName: uid,
    phone: "0123456789",
    studentId: "BU-001",
    department: "CSE",
    program: "BSc",
    batch: "2024",
    semester: "1",
    memberType: "student",
    avatarPath: null,
    bio: null,
    role: "member",
    membershipStatus: "approved",
    emailVerified: true,
    emailVerifiedAt: Timestamp.now(),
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

async function seedUser(uid, data = profile(uid)) {
  createdUserIds.add(uid);
  await db.collection("users").doc(uid).set(data);
}

async function seedDonor(uid, data = donor()) {
  createdDonorIds.add(uid);
  await db.collection("donorProfiles").doc(uid).set(data);
}

before(async () => {
  assert.ok(process.env.FIRESTORE_EMULATOR_HOST);
});

after(async () => {
  for (const uid of createdUserIds) {
    const history = await db.collection("donorAvailabilityHistory")
      .where("userId", "==", uid)
      .get();
    const [notifications, outbox, audits, emailIndexes] = await Promise.all([
      db.collection("notifications").doc(uid).collection("items").get(),
      db.collection("notificationEmailOutbox").where("userId", "==", uid).get(),
      db.collection("auditLogs").where("entityId", "==", uid).get(),
      db.collection("emailIndex").where("uid", "==", uid).get(),
    ]);
    await Promise.all([
      ...history.docs.map((document) => document.ref.delete()),
      ...notifications.docs.map((document) => document.ref.delete()),
      ...outbox.docs.map((document) => document.ref.delete()),
      ...audits.docs.map((document) => document.ref.delete()),
      ...emailIndexes.docs.map((document) => document.ref.delete()),
      db.collection("notificationPreferences").doc(uid).delete(),
    ]);
  }
  await Promise.all([
    ...[...createdUserIds].map((uid) => db.collection("users").doc(uid).delete()),
    ...[...createdDonorIds].map((uid) => db.collection("donorProfiles").doc(uid).delete()),
  ]);
  await deleteApp(app);
});

test("members read and update only their profile's allow-listed fields", async () => {
  const uid = `${testPrefix}-owner`;
  const otherUid = `${testPrefix}-other`;
  await seedUser(uid);
  await seedUser(otherUid);

  const own = await getMyFirestoreProfile(db, actor(uid));
  assert.equal(own.role, "member");
  assert.equal(own.membershipStatus, "approved");

  const updated = await updateMyFirestoreProfile(db, actor(uid), {
    fullName: "Updated Member",
    phone: "01987654321",
    bio: "A short profile bio",
    uid: otherUid,
    role: "super_admin",
    membershipStatus: "approved",
  });

  assert.equal(updated.fullName, "Updated Member");
  assert.equal(updated.role, "member");
  assert.equal(updated.membershipStatus, "approved");
  assert.equal((await db.collection("users").doc(uid).get()).get("role"), "member");
  assert.equal((await db.collection("users").doc(otherUid).get()).get("fullName"), otherUid);

  assert.equal((await getMyFirestoreProfile(db, actor(otherUid))).uid, otherUid);
  await assert.rejects(
    updateMyFirestoreProfile(db, actor(uid), {
      fullName: "x",
      phone: "1",
      bio: "",
    }),
    (error) => error instanceof FirestoreServiceError && error.code === "invalid-argument",
  );
  await assert.rejects(
    updateMyFirestoreProfile(db, actor(uid), {
      fullName: "Updated Member",
      phone: "01987654321",
      bio: "",
    }, `profile-avatars/${otherUid}/forged.png`),
    (error) => error instanceof FirestoreServiceError && error.code === "invalid-argument",
  );
});

test("registration creates one pending membership event only with a successful new profile", async () => {
  const uid = `${testPrefix}-registration`;
  const email = `${uid}@example.invalid`;
  createdUserIds.add(uid);
  createdDonorIds.add(uid);

  const input = {
    fullName: "Synthetic Registration Applicant",
    email,
    password: "Synthetic-test-password-2026!",
    confirmPassword: "Synthetic-test-password-2026!",
    phone: "01234567890",
    memberType: "student",
    department: "Computer Science",
    program: "BSc CSE",
    studentId: `SYN-${randomUUID()}`,
    batch: "",
    semester: "",
    bloodGroup: "O+",
  };
  const registration = await provisionFirebaseRegistration(
    db,
    { uid, email, emailVerified: false },
    input,
  );
  assert.equal(registration.created, true);

  const [profileSnapshot, notifications, outbox] = await Promise.all([
    db.collection("users").doc(uid).get(),
    db.collection("notifications").doc(uid).collection("items").get(),
    db.collection("notificationEmailOutbox").where("userId", "==", uid).get(),
  ]);
  assert.equal(profileSnapshot.get("role"), "member");
  assert.equal(profileSnapshot.get("membershipStatus"), "pending");
  assert.equal(notifications.size, 1);
  assert.equal(notifications.docs[0].get("title"), "Membership application received");
  assert.deepEqual(notifications.docs[0].get("metadata"), { status: "pending" });
  assert.equal(outbox.size, 0, "an unverified registration must not stage email delivery");

  const duplicate = await provisionFirebaseRegistration(
    db,
    { uid, email, emailVerified: false },
    input,
  );
  assert.equal(duplicate.created, false);
  assert.equal(
    (await db.collection("notifications").doc(uid).collection("items").get()).size,
    1,
  );
});

test("pending members cannot set an avatar path through profile updates", async () => {
  const uid = `${testPrefix}-pending-avatar`;
  await seedUser(uid, profile(uid, { membershipStatus: "pending" }));
  await assert.rejects(
    updateMyFirestoreProfile(
      db,
      actor(uid, "member", "pending"),
      { fullName: uid, phone: "0123456789", bio: "" },
      `profile-avatars/${uid}/avatar.png`,
    ),
    (error) => error instanceof FirestoreServiceError && error.code === "permission-denied",
  );
});

test("membership and role are read from the verified Firebase identity bridge", () => {
  const pending = getMyFirestoreAccess(
    actor(`${testPrefix}-pending`, "moderator", "pending"),
  );
  assert.deepEqual(
    {
      role: pending.role,
      membershipStatus: pending.membershipStatus,
      source: pending.source,
    },
    {
      role: "moderator",
      membershipStatus: "pending",
      source: "firebase",
    },
  );
  assert.throws(
    () => getMyFirestoreAccess({
      ...actor(`${testPrefix}-unverified`),
      emailVerified: false,
    }),
    (error) => error instanceof FirestoreServiceError && error.code === "unauthenticated",
  );
});

test("trusted Firebase identity sync is UID-bound, normalizes email, and clears stale verification", async () => {
  const uid = `${testPrefix}-identity-sync`;
  await seedUser(uid, profile(uid, {
    role: "admin",
    email: "old@example.invalid",
    emailVerified: true,
    emailVerifiedAt: Timestamp.now(),
    emailVerificationSource: "firebase",
  }));
  const changedEmail = await synchronizeFirestoreMemberIdentity(db, {
    ...actor(uid, "admin"),
    email: " New@Example.Invalid ",
    emailVerified: false,
    emailVerifiedAt: null,
  });
  assert.equal(changedEmail.email, "new@example.invalid");
  assert.equal(changedEmail.emailVerified, false);
  const afterChange = await db.collection("users").doc(uid).get();
  assert.equal(afterChange.get("email"), "new@example.invalid");
  assert.equal(afterChange.get("emailVerified"), false);
  assert.equal(afterChange.get("emailVerifiedAt"), null);
  assert.equal(afterChange.get("role"), "admin");

  await synchronizeFirestoreMemberIdentity(db, {
    ...actor(uid, "admin"),
    email: "new@example.invalid",
    emailVerified: true,
    emailVerifiedAt: new Date().toISOString(),
  });
  const afterVerification = await db.collection("users").doc(uid).get();
  assert.equal(afterVerification.get("emailVerified"), true);
  assert.equal(afterVerification.get("emailVerificationSource"), "firebase");
  assert.ok(afterVerification.get("emailVerifiedAt") instanceof Timestamp);

  await assert.rejects(
    synchronizeFirestoreMemberIdentity(db, {
      ...actor(`${testPrefix}-missing`),
      emailVerified: false,
      emailVerifiedAt: null,
    }),
    (error) => error instanceof FirestoreServiceError && error.code === "not-found",
  );
});

test("pending members can create one default donor profile but cannot read or update it before approval", async () => {
  const uid = `${testPrefix}-new-donor`;
  await seedUser(uid, profile(uid, { membershipStatus: "pending" }));

  const attempts = await Promise.allSettled([
    createMyFirestoreDonorProfile(db, actor(uid, "member", "pending"), "AB-"),
    createMyFirestoreDonorProfile(db, actor(uid, "member", "pending"), "AB-"),
  ]);
  const createdResult = attempts.find((attempt) => attempt.status === "fulfilled");
  const duplicateResult = attempts.find((attempt) => attempt.status === "rejected");
  assert.ok(createdResult && createdResult.status === "fulfilled");
  assert.ok(duplicateResult && duplicateResult.status === "rejected");
  assert.ok(
    duplicateResult.reason instanceof FirestoreServiceError &&
      duplicateResult.reason.code === "already-exists",
  );
  const created = createdResult.value;
  createdDonorIds.add(uid);
  assert.equal(created.bloodGroup, "AB-");
  assert.equal(created.availabilityStatus, "unavailable");
  assert.equal(created.eligibilityStatus, "unknown");
  assert.equal(created.lastDonationDate, null);

  await assert.rejects(
    getMyFirestoreDonorProfile(db, actor(uid, "member", "pending")),
    (error) => error instanceof FirestoreServiceError && error.code === "permission-denied",
  );
  await assert.rejects(
    updateMyFirestoreDonorPreferences(db, actor(uid, "member", "pending"), {
      availabilityStatus: "available",
      availabilityNote: "",
      preferredLocation: "",
      bloodGroup: "AB-",
      preferredContactMethod: "platform",
    }),
    (error) => error instanceof FirestoreServiceError && error.code === "permission-denied",
  );
});

test("rejected and suspended members cannot create or change donor profiles", async () => {
  for (const membershipStatus of ["rejected", "suspended"]) {
    const uid = `${testPrefix}-${membershipStatus}-donor`;
    await seedUser(uid, profile(uid, { membershipStatus }));
    await assert.rejects(
      createMyFirestoreDonorProfile(db, actor(uid, "member", membershipStatus), "O+"),
      (error) => error instanceof FirestoreServiceError && error.code === "permission-denied",
    );
    await seedDonor(uid);
    await assert.rejects(
      updateMyFirestoreDonorPreferences(db, actor(uid, "member", membershipStatus), {
        availabilityStatus: "available",
        availabilityNote: "",
        preferredLocation: "",
        bloodGroup: "O+",
        preferredContactMethod: "platform",
      }),
      (error) => error instanceof FirestoreServiceError && error.code === "permission-denied",
    );
  }
});

test("approved donors can update preferences atomically without changing eligibility dates", async () => {
  const uid = `${testPrefix}-donor-update`;
  await seedUser(uid);
  await seedDonor(
    uid,
    donor({ lastDonationDate: "2025-01-02", eligibilityStatus: "deferred" }),
  );

  const updated = await updateMyFirestoreDonorPreferences(db, actor(uid), {
    availabilityStatus: "available",
    availabilityNote: "Available on weekends",
    preferredLocation: "Bandarban",
    bloodGroup: "A+",
    preferredContactMethod: "phone",
    eligibilityStatus: "eligible",
    lastDonationDate: "2026-01-01",
  });
  assert.equal(updated.availabilityStatus, "available");
  assert.equal(updated.eligibilityStatus, "deferred");
  assert.equal(updated.lastDonationDate, "2025-01-02");

  const history = await db.collection("donorAvailabilityHistory")
    .where("userId", "==", uid)
    .get();
  assert.equal(history.size, 1);
  assert.equal(history.docs[0].get("previousStatus"), "unavailable");
  assert.equal(history.docs[0].get("newStatus"), "available");
  assert.equal(history.docs[0].get("note"), "Available on weekends");

  await updateMyFirestoreDonorPreferences(db, actor(uid), {
    availabilityStatus: "available",
    availabilityNote: "New note",
    preferredLocation: "Bandarban",
    bloodGroup: "A+",
    preferredContactMethod: "phone",
  });
  assert.equal(
    (await db.collection("donorAvailabilityHistory").where("userId", "==", uid).get()).size,
    2,
  );
});

test("admins can update another donor's eligibility with audit while self-change is denied", async () => {
  const adminUid = `${testPrefix}-eligibility-admin`;
  const donorUid = `${testPrefix}-eligibility-donor`;
  await seedUser(adminUid, profile(adminUid, { role: "admin" }));
  await seedUser(donorUid);
  await seedDonor(donorUid, donor({ lastDonationDate: "2025-02-01" }));
  await seedDonor(adminUid);

  await assert.rejects(
    updateAdminFirestoreDonorEligibility(db, actor(donorUid), donorUid, "deferred"),
    (error) => error instanceof FirestoreServiceError && error.code === "permission-denied",
  );
  await assert.rejects(
    updateAdminFirestoreDonorEligibility(db, actor(adminUid, "admin"), adminUid, "deferred"),
    (error) => error instanceof FirestoreServiceError && error.code === "permission-denied",
  );
  await assert.rejects(
    updateAdminFirestoreDonorEligibility(db, actor(adminUid, "admin"), donorUid, "invalid"),
    (error) => error instanceof FirestoreServiceError && error.code === "invalid-argument",
  );
  const updated = await updateAdminFirestoreDonorEligibility(
    db,
    actor(adminUid, "admin"),
    donorUid,
    "deferred",
  );
  assert.equal(updated.eligibilityStatus, "deferred");
  assert.equal(updated.lastDonationDate, "2025-02-01");
  const audit = await db.collection("auditLogs")
    .where("entityType", "==", "donor_profile")
    .where("entityId", "==", donorUid)
    .get();
  assert.equal(audit.size, 1);
  assert.equal(audit.docs[0].get("action"), "donor_eligibility_updated");
  await audit.docs[0].ref.delete();
});

test("only approved admins and Super Admin can read other member and donor records", async () => {
  const targetUid = `${testPrefix}-admin-target`;
  await seedUser(targetUid);
  await seedDonor(targetUid);

  const admin = actor(`${testPrefix}-admin`, "admin");
  const superAdmin = actor(`${testPrefix}-super-admin`, "super_admin", "approved");
  const moderator = actor(`${testPrefix}-moderator`, "moderator");
  assert.equal((await getAdminFirestoreProfile(db, admin, targetUid)).fullName, targetUid);
  assert.equal((await getAdminFirestoreDonorProfile(db, admin, targetUid)).bloodGroup, "O+");
  assert.equal((await getAdminFirestoreDonorProfile(db, superAdmin, targetUid)).bloodGroup, "O+");
  await assert.rejects(
    getAdminFirestoreProfile(db, moderator, targetUid),
    (error) => error instanceof FirestoreServiceError && error.code === "permission-denied",
  );
  await assert.rejects(
    getAdminFirestoreProfile(db, actor(`${testPrefix}-ordinary-member`), targetUid),
    (error) => error instanceof FirestoreServiceError && error.code === "permission-denied",
  );
  await assert.rejects(
    getAdminFirestoreProfile(db, actor(`${testPrefix}-pending-admin`, "admin", "pending"), targetUid),
    (error) => error instanceof FirestoreServiceError && error.code === "permission-denied",
  );
  await assert.rejects(
    getAdminFirestoreProfile(db, actor(`${testPrefix}-suspended-super-admin`, "super_admin", "suspended"), targetUid),
    (error) => error instanceof FirestoreServiceError && error.code === "permission-denied",
  );
});

test("member-access changes enforce admin authorization and protect privileged accounts", async () => {
  const adminUid = `${testPrefix}-access-admin`;
  const targetUid = `${testPrefix}-access-target`;
  const ownerUid = `${testPrefix}-access-owner`;
  const secondOwnerUid = `${testPrefix}-access-second-owner`;
  const pendingAdminUid = `${testPrefix}-access-pending-admin`;
  const secondAdminUid = `${testPrefix}-access-second-admin`;
  await seedUser(adminUid, profile(adminUid, { role: "admin" }));
  await seedUser(targetUid);
  await seedUser(ownerUid, profile(ownerUid, { role: "super_admin" }));
  await seedUser(secondOwnerUid, profile(secondOwnerUid, { role: "super_admin" }));
  await seedUser(secondAdminUid, profile(secondAdminUid, { role: "admin" }));
  await seedUser(pendingAdminUid, profile(pendingAdminUid, {
    role: "admin",
    membershipStatus: "pending",
  }));

  await assert.rejects(
    updateAdminFirestoreMemberAccess(db, actor(targetUid), targetUid, {
      role: "admin",
      membershipStatus: "approved",
    }),
    (error) => error instanceof FirestoreServiceError && error.code === "permission-denied",
  );
  await assert.rejects(
    updateAdminFirestoreMemberAccess(db, actor(pendingAdminUid, "admin", "pending"), targetUid, {
      role: "admin",
      membershipStatus: "approved",
    }),
    (error) => error instanceof FirestoreServiceError && error.code === "permission-denied",
  );
  await assert.rejects(
    updateAdminFirestoreMemberAccess(db, actor(adminUid, "admin"), adminUid, {
      role: "member",
      membershipStatus: "suspended",
    }),
    (error) => error instanceof FirestoreServiceError && error.code === "permission-denied",
  );
  await assert.rejects(
    updateAdminFirestoreMemberAccess(db, actor(adminUid, "admin"), ownerUid, {
      role: "member",
      membershipStatus: "suspended",
    }),
    (error) => error instanceof FirestoreServiceError && error.code === "permission-denied",
  );
  await assert.rejects(
    updateAdminFirestoreMemberAccess(db, actor(ownerUid, "super_admin", "approved"), ownerUid, {
      role: "member",
      membershipStatus: "suspended",
    }),
    (error) => error instanceof FirestoreServiceError && error.code === "permission-denied",
  );
  await assert.rejects(
    updateAdminFirestoreMemberAccess(db, actor(ownerUid, "super_admin", "approved"), secondOwnerUid, {
      role: "member",
      membershipStatus: "suspended",
    }),
    (error) => error instanceof FirestoreServiceError && error.code === "permission-denied",
  );
  await assert.rejects(
    updateAdminFirestoreMemberAccess(db, actor(ownerUid, "super_admin", "approved"), ownerUid, {
      role: "admin",
      membershipStatus: "approved",
    }),
    (error) => error instanceof FirestoreServiceError && error.code === "permission-denied",
  );
  await assert.rejects(
    updateAdminFirestoreMemberAccess(db, actor(adminUid, "admin"), secondAdminUid, {
      role: "member",
      membershipStatus: "suspended",
    }),
    (error) => error instanceof FirestoreServiceError && error.code === "permission-denied",
  );
  await assert.rejects(
    updateAdminFirestoreMemberAccess(db, actor(`${testPrefix}-moderator`, "moderator"), targetUid, {
      role: "member",
      membershipStatus: "approved",
    }),
    (error) => error instanceof FirestoreServiceError && error.code === "permission-denied",
  );
  await assert.rejects(
    updateAdminFirestoreMemberAccess(db, actor(adminUid, "admin"), targetUid, {
      role: "super_admin",
      membershipStatus: "approved",
    }),
    (error) => error instanceof FirestoreServiceError && error.code === "invalid-argument",
  );

  const updated = await updateAdminFirestoreMemberAccess(
    db,
    actor(adminUid, "admin"),
    targetUid,
    { role: "moderator", membershipStatus: "suspended" },
  );
  assert.equal(updated.role, "moderator");
  assert.equal(updated.membershipStatus, "suspended");
  assert.equal((await db.collection("users").doc(targetUid).get()).get("role"), "moderator");
  const audit = await db.collection("auditLogs")
    .where("entityType", "==", "profile")
    .where("entityId", "==", targetUid)
    .get();
  assert.equal(audit.size, 1);
  assert.equal(audit.docs[0].get("actorId"), adminUid);
  assert.deepEqual(audit.docs[0].get("metadata"), {
    before: { role: "member", membershipStatus: "approved" },
    after: { role: "moderator", membershipStatus: "suspended" },
  });
  await audit.docs[0].ref.delete();

  const elevatedByOwner = await updateAdminFirestoreMemberAccess(
    db,
    actor(ownerUid, "super_admin", "approved"),
    secondAdminUid,
    { role: "admin", membershipStatus: "approved" },
  );
  assert.equal(elevatedByOwner.role, "admin");
  assert.equal(
    (await db.collection("users").doc(secondAdminUid).get()).get("membershipStatus"),
    "approved",
  );
});

test("membership status transitions create deduplicated, preference-aware notifications", async () => {
  const adminUid = `${testPrefix}-membership-admin`;
  const targetUid = `${testPrefix}-membership-target`;
  const rejectedUid = `${testPrefix}-membership-rejected`;
  const optedOutUid = `${testPrefix}-membership-opted-out`;
  await seedUser(adminUid, profile(adminUid, { role: "admin" }));
  await seedUser(targetUid, profile(targetUid, { membershipStatus: "pending" }));
  await seedUser(rejectedUid, profile(rejectedUid, { membershipStatus: "pending" }));
  await seedUser(optedOutUid, profile(optedOutUid, { membershipStatus: "pending" }));
  const preferences = {
    locale: "bn",
    inAppEnabled: true,
    emailEnabled: true,
    bloodRequestEnabled: true,
    donationEnabled: true,
    communityEnabled: true,
  };
  await Promise.all([
    db.collection("notificationPreferences").doc(targetUid).set(preferences),
    db.collection("notificationPreferences").doc(rejectedUid).set(preferences),
    db.collection("notificationPreferences").doc(optedOutUid).set({
      ...preferences,
      emailEnabled: false,
    }),
  ]);
  const admin = actor(adminUid, "admin");

  await updateAdminFirestoreMemberAccess(db, admin, targetUid, {
    role: "member",
    membershipStatus: "approved",
  });
  let notifications = await db.collection("notifications").doc(targetUid)
    .collection("items").get();
  let outbox = await db.collection("notificationEmailOutbox")
    .where("userId", "==", targetUid).get();
  assert.equal(notifications.size, 1);
  assert.equal(notifications.docs[0].get("title"), "Membership approved");
  assert.deepEqual(notifications.docs[0].get("metadata"), { status: "approved" });
  assert.equal(notifications.docs[0].get("titleBn"), "সদস্যপদ অনুমোদিত হয়েছে");
  assert.equal(outbox.size, 1);

  await updateAdminFirestoreMemberAccess(db, admin, targetUid, {
    role: "moderator",
    membershipStatus: "approved",
  });
  assert.equal(
    (await db.collection("notifications").doc(targetUid).collection("items").get()).size,
    1,
    "role-only changes must not generate a membership status event",
  );
  assert.equal(
    (await db.collection("notificationEmailOutbox").where("userId", "==", targetUid).get()).size,
    1,
  );

  await updateAdminFirestoreMemberAccess(db, admin, targetUid, {
    role: "moderator",
    membershipStatus: "suspended",
  });
  await updateAdminFirestoreMemberAccess(db, admin, targetUid, {
    role: "moderator",
    membershipStatus: "approved",
  });
  notifications = await db.collection("notifications").doc(targetUid)
    .collection("items").get();
  outbox = await db.collection("notificationEmailOutbox")
    .where("userId", "==", targetUid).get();
  assert.deepEqual(
    notifications.docs.map((document) => document.get("title")).sort(),
    ["Membership approved", "Membership restored", "Membership suspended"].sort(),
  );
  assert.equal(outbox.size, 3);

  await updateAdminFirestoreMemberAccess(db, admin, rejectedUid, {
    role: "member",
    membershipStatus: "rejected",
  });
  const rejectedNotification = await db.collection("notifications").doc(rejectedUid)
    .collection("items").get();
  assert.equal(rejectedNotification.size, 1);
  assert.equal(rejectedNotification.docs[0].get("title"), "Membership rejected");
  assert.deepEqual(rejectedNotification.docs[0].get("metadata"), { status: "rejected" });
  assert.equal(
    (await db.collection("notificationEmailOutbox").where("userId", "==", rejectedUid).get()).size,
    1,
  );
  await updateAdminFirestoreMemberAccess(db, admin, rejectedUid, {
    role: "member",
    membershipStatus: "pending",
  });
  const resetNotifications = await db.collection("notifications").doc(rejectedUid)
    .collection("items").get();
  assert.equal(resetNotifications.size, 2);
  assert.ok(resetNotifications.docs.some((document) =>
    document.get("title") === "Membership status updated"
      && document.get("metadata")?.status === "pending"));
  assert.equal(
    (await db.collection("notificationEmailOutbox").where("userId", "==", rejectedUid).get()).size,
    2,
  );

  await updateAdminFirestoreMemberAccess(db, admin, optedOutUid, {
    role: "member",
    membershipStatus: "approved",
  });
  assert.equal(
    (await db.collection("notifications").doc(optedOutUid).collection("items").get()).size,
    1,
  );
  assert.equal(
    (await db.collection("notificationEmailOutbox").where("userId", "==", optedOutUid).get()).size,
    0,
    "membership emails must respect the recipient's global email preference",
  );
});

test("admin profile listing validates filters and paginates without unbounded reads", async () => {
  const ids = [`${testPrefix}-page-a`, `${testPrefix}-page-b`, `${testPrefix}-page-c`];
  const department = `Department ${testPrefix}`;
  await Promise.all(ids.map((uid, index) =>
    seedUser(uid, profile(uid, {
      fullName: `Page Member ${index}`,
      department,
      membershipStatus: "pending",
    })),
  ));
  const admin = actor(`${testPrefix}-list-admin`, "admin");
  const first = await listAdminFirestoreProfiles(db, admin, {
    membershipStatus: "pending",
    role: "member",
    department,
    limit: 2,
  });
  assert.equal(first.profiles.length, 2);
  assert.ok(first.nextCursor);
  const second = await listAdminFirestoreProfiles(db, admin, {
    membershipStatus: "pending",
    role: "member",
    department,
    limit: 2,
    after: first.nextCursor,
  });
  assert.equal(second.profiles.length, 1);
  assert.equal(second.nextCursor, null);
  await assert.rejects(
    listAdminFirestoreProfiles(db, admin, { limit: 101 }),
    (error) => error instanceof FirestoreServiceError && error.code === "invalid-argument",
  );
  await assert.rejects(
    listAdminFirestoreProfiles(db, actor(`${testPrefix}-moderator`, "moderator"), {}),
    (error) => error instanceof FirestoreServiceError && error.code === "permission-denied",
  );
});

test("admin member-access decisions support approval, rejection, and suspension with before/after audits", async () => {
  const adminUid = `${testPrefix}-status-admin`;
  const targetUid = `${testPrefix}-status-target`;
  await seedUser(adminUid, profile(adminUid, { role: "admin" }));
  await seedUser(targetUid, profile(targetUid, { membershipStatus: "pending" }));

  for (const membershipStatus of ["approved", "rejected", "suspended"]) {
    await updateAdminFirestoreMemberAccess(
      db,
      actor(adminUid, "admin"),
      targetUid,
      { role: "member", membershipStatus },
    );
    const stored = await db.collection("users").doc(targetUid).get();
    assert.equal(stored.get("membershipStatus"), membershipStatus);
  }

  const audit = await db.collection("auditLogs")
    .where("entityType", "==", "profile")
    .where("entityId", "==", targetUid)
    .get();
  assert.equal(audit.size, 3);
  assert.deepEqual(
    audit.docs.map((entry) => entry.get("metadata").after.membershipStatus).sort(),
    ["approved", "rejected", "suspended"],
  );
  assert.ok(audit.docs.every((entry) => entry.get("actorId") === adminUid));
  await Promise.all(audit.docs.map((entry) => entry.ref.delete()));
});
