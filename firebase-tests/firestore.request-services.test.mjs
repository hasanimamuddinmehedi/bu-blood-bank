import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { deleteApp, initializeApp } from "firebase-admin/app";
import { getFirestore, Timestamp } from "firebase-admin/firestore";
import {
  acceptFirestoreBloodRequestAssignment,
  assignFirestoreBloodRequestModerator,
  cancelFirestoreBloodRequest,
  createFirestoreBloodRequest,
  getFirestoreBloodRequest,
  listAdminFirestoreBloodRequests,
  listAssignedFirestoreBloodRequests,
  listFirestoreBloodRequestAuditHistory,
  listFirestoreBloodRequests,
  listMyFirestoreBloodRequests,
  reviewFirestoreBloodRequest,
  submitFirestoreBloodRequestResponse,
  updateFirestoreBloodRequestStatus,
} from "../src/services/firestore/request-operations.ts";
import { FirestoreServiceError } from "../src/lib/firebase/firestore-errors.ts";

if (!process.env.FIRESTORE_EMULATOR_HOST) {
  throw new Error("Request service tests require the Firestore Emulator.");
}

const projectId = process.env.GCLOUD_PROJECT || "demo-bu-blood-bank";
if (projectId !== "demo-bu-blood-bank") {
  throw new Error(`Request service tests refuse non-demo Firebase project ${projectId}.`);
}

const app = initializeApp({ projectId }, `request-service-tests-${randomUUID()}`);
const db = getFirestore(app);
const prefix = randomUUID();
const userIds = new Set();
const requestIds = new Set();

function actor(uid, role = "member", membershipStatus = "approved") {
  return {
    uid,
    email: `${uid}@example.invalid`,
    emailVerified: true,
    emailVerificationSource: "firebase",
    role,
    membershipStatus,
  };
}

function user(uid, overrides = {}) {
  userIds.add(uid);
  return db.collection("users").doc(uid).set({
    email: `${uid}@example.invalid`,
    emailVerified: true,
    emailVerificationSource: "firebase",
    fullName: `Member ${uid}`,
    phone: "0123456789",
    role: "member",
    membershipStatus: "approved",
    updatedAt: Timestamp.now(),
    ...overrides,
  });
}

function donor(uid, overrides = {}) {
  userIds.add(uid);
  return Promise.all([
    db.collection("users").doc(uid).set({
      email: `${uid}@example.invalid`,
      emailVerified: true,
      emailVerificationSource: "firebase",
      fullName: `Donor ${uid}`,
      phone: "01987654321",
      role: "member",
      membershipStatus: "approved",
      updatedAt: Timestamp.now(),
    }),
    db.collection("donorProfiles").doc(uid).set({
      bloodGroup: "O+",
      lastDonationDate: null,
      availabilityStatus: "available",
      availabilityNote: null,
      preferredLocation: null,
      eligibilityStatus: "unknown",
      preferredContactMethod: "platform",
      createdAt: Timestamp.now(),
      updatedAt: Timestamp.now(),
      ...overrides,
    }),
  ]);
}

async function createRequest(uid, overrides = {}) {
  await user(uid);
  const record = await createFirestoreBloodRequest(db, actor(uid), {
    group: "O+",
    units: 2,
    hospital: "Bandarban General Hospital",
    location: "Bandarban",
    neededBy: new Date(Date.now() + 86_400_000).toISOString(),
    urgency: "urgent",
    urgent: true,
    patientIdentifier: "",
    patientCondition: "",
    instructions: "",
    ...overrides,
  });
  requestIds.add(record.id);
  return record;
}

before(async () => {
  assert.equal(projectId, "demo-bu-blood-bank");
});

after(async () => {
  const query = await db.collection("auditLogs").where("entityType", "==", "blood_request").get();
  await Promise.all(query.docs
    .filter((snapshot) => requestIds.has(snapshot.get("entityId")))
    .map((snapshot) => snapshot.ref.delete()));
  const notificationRefs = [];
  for (const uid of userIds) {
    const snapshot = await db.collection("notifications").doc(uid).collection("items").get();
    notificationRefs.push(...snapshot.docs.map(({ ref }) => ref));
  }
  await Promise.all(notificationRefs.map((ref) => ref.delete()));
  await Promise.all([...requestIds].flatMap((id) => [
    db.collection("bloodRequests").doc(id).delete(),
    db.collection("bloodRequestPrivateDetails").doc(id).delete(),
  ]));
  const [matches, responses, assignments] = await Promise.all([
    db.collection("bloodRequestMatches").get(),
    db.collection("donorResponses").get(),
    db.collection("moderatorAssignments").get(),
  ]);
  await Promise.all([
    ...matches.docs.filter((snapshot) => requestIds.has(snapshot.get("requestId"))).map(({ ref }) => ref.delete()),
    ...responses.docs.filter((snapshot) => requestIds.has(snapshot.get("requestId"))).map(({ ref }) => ref.delete()),
    ...assignments.docs.filter((snapshot) => requestIds.has(snapshot.get("requestId"))).map(({ ref }) => ref.delete()),
  ]);
  await Promise.all([...userIds].flatMap((uid) => [
    db.collection("users").doc(uid).delete(),
    db.collection("donorProfiles").doc(uid).delete(),
    db.collection("notificationPreferences").doc(uid).delete(),
  ]));
  await deleteApp(app);
});

test("members create private requests, see own history, and cannot access another request's private data", async () => {
  const ownerId = `${prefix}-owner`;
  const otherId = `${prefix}-other`;
  const request = await createRequest(ownerId, {
    patientIdentifier: "patient-ref",
    patientCondition: "Condition",
  });
  await user(otherId);

  const own = await getFirestoreBloodRequest(db, actor(ownerId), request.id);
  assert.equal(own.privateDetails.patient_identifier, "patient-ref");
  assert.equal(own.canCoordinate, true);
  assert.equal((await listMyFirestoreBloodRequests(db, actor(ownerId))).length, 1);
  assert.ok((await db.collection("notifications").doc(ownerId).collection("items").get())
    .docs.some((snapshot) => snapshot.get("title") === "Blood request submitted"));
  await assert.rejects(
    getFirestoreBloodRequest(db, actor(otherId), request.id),
    (error) => error instanceof FirestoreServiceError && error.code === "not-found",
  );
  for (const membershipStatus of ["pending", "rejected", "suspended"]) {
    await assert.rejects(
      createFirestoreBloodRequest(db, actor(`${prefix}-${membershipStatus}`, "member", membershipStatus), {}),
      (error) => error instanceof FirestoreServiceError && error.code === "permission-denied",
    );
  }
  await assert.rejects(
    createFirestoreBloodRequest(db, actor(ownerId), { ...request, units: 11 }),
    (error) => error instanceof FirestoreServiceError && error.code === "invalid-argument",
  );
});

test("admin review enforces ownership, status transitions, audit, and matching filters", async () => {
  const ownerId = `${prefix}-review-owner`;
  const adminId = `${prefix}-review-admin`;
  const compatibleId = `${prefix}-compatible`;
  const hiddenId = `${prefix}-hidden`;
  await user(adminId, { role: "admin" });
  await db.collection("notificationPreferences").doc(adminId).set({
    inAppEnabled: true,
    bloodRequestEnabled: false,
  });
  await donor(compatibleId);
  await donor(hiddenId, { availabilityStatus: "unavailable" });
  const request = await createRequest(ownerId);
  const adminNotifications = await db.collection("notifications").doc(adminId).collection("items").get();
  const reviewNotification = adminNotifications.docs.find(
    (document) => document.get("relatedEntityId") === request.id,
  );
  assert.ok(reviewNotification);
  assert.equal(reviewNotification.get("isDismissed"), true);
  assert.equal(reviewNotification.get("title"), "New blood request awaiting review");

  await assert.rejects(
    reviewFirestoreBloodRequest(db, actor(ownerId), request.id, { status: "finding_donors" }),
    (error) => error instanceof FirestoreServiceError && error.code === "permission-denied",
  );
  await assert.rejects(
    reviewFirestoreBloodRequest(db, actor(adminId, "admin"), request.id, { status: "invalid" }),
    (error) => error instanceof FirestoreServiceError && error.code === "invalid-argument",
  );
  await assert.rejects(
    reviewFirestoreBloodRequest(db, actor(adminId, "admin", "suspended"), request.id, { status: "rejected" }),
    (error) => error instanceof FirestoreServiceError && error.code === "permission-denied",
  );
  await assert.rejects(
    listAdminFirestoreBloodRequests(db, actor(adminId, "admin", "rejected")),
    (error) => error instanceof FirestoreServiceError && error.code === "permission-denied",
  );
  await reviewFirestoreBloodRequest(db, actor(adminId, "admin"), request.id, { status: "finding_donors", note: "" });
  const activeMatches = await db.collection("bloodRequestMatches")
    .where("requestId", "==", request.id).where("isActive", "==", true).get();
  assert.deepEqual(activeMatches.docs.map((snapshot) => snapshot.get("donorId")), [compatibleId]);
  const matchNotice = await db.collection("notifications").doc(compatibleId)
    .collection("items").where("relatedEntityId", "==", request.id).get();
  assert.equal(matchNotice.size, 1);
  assert.equal(matchNotice.docs[0].get("titleBn"), "জরুরি রক্তের অনুরোধ");
  assert.ok(matchNotice.docs[0].get("messageBn").includes("প্রাথমিক মিল"));
  assert.ok(matchNotice.docs[0].get("expiresAt").toMillis() > Date.now());
  const audit = await db.collection("auditLogs")
    .where("entityType", "==", "blood_request").where("entityId", "==", request.id).get();
  assert.ok(audit.docs.some((snapshot) => snapshot.get("action") === "blood_request_finding_donors"));
  assert.ok((await listFirestoreBloodRequestAuditHistory(db, actor(adminId, "admin"), request.id))
    .some((event) => event.action === "blood_request_finding_donors"));

  await assert.rejects(
    reviewFirestoreBloodRequest(db, actor(adminId, "admin"), request.id, { status: "rejected" }),
    (error) => error instanceof FirestoreServiceError && error.code === "failed-precondition",
  );
  const requestList = await listFirestoreBloodRequests(db, actor(compatibleId));
  const listedRequest = requestList.find(({ request: item }) => item.id === request.id);
  assert.equal(listedRequest?.matchedCount, 1);
});

test("donors can update their own response only for an active match; consent and request state are enforced", async () => {
  const ownerId = `${prefix}-response-owner`;
  const donorId = `${prefix}-response-donor`;
  const outsiderId = `${prefix}-response-outsider`;
  const adminId = `${prefix}-response-admin`;
  await user(adminId, { role: "admin" });
  await user(outsiderId);
  await donor(donorId);
  const request = await createRequest(ownerId);
  await reviewFirestoreBloodRequest(db, actor(adminId, "admin"), request.id, { status: "finding_donors" });

  await assert.rejects(
    submitFirestoreBloodRequestResponse(db, actor(donorId), request.id, {
      response: "contact_me",
      contactConsent: false,
    }),
    (error) => error instanceof FirestoreServiceError && error.code === "invalid-argument",
  );
  await assert.rejects(
    submitFirestoreBloodRequestResponse(db, actor(outsiderId), request.id, {
      response: "interested",
      contactConsent: false,
    }),
    (error) => error instanceof FirestoreServiceError && error.code === "permission-denied",
  );
  await db.collection("donorProfiles").doc(donorId).update({ availabilityStatus: "unavailable" });
  await assert.rejects(
    submitFirestoreBloodRequestResponse(db, actor(donorId), request.id, {
      response: "interested",
      contactConsent: false,
    }),
    (error) => error instanceof FirestoreServiceError && error.code === "permission-denied",
  );
  await db.collection("donorProfiles").doc(donorId).update({ availabilityStatus: "available" });
  await submitFirestoreBloodRequestResponse(db, actor(donorId), request.id, {
    response: "contact_me",
    contactConsent: true,
  });
  const responseRef = db.collection("donorResponses").doc(`${request.id}_${donorId}`);
  const firstResponse = await responseRef.get();
  assert.equal(firstResponse.get("response"), "contact_me");
  await submitFirestoreBloodRequestResponse(db, actor(donorId), request.id, {
    response: "unable",
    contactConsent: false,
  });
  const response = await responseRef.get();
  assert.equal(response.get("response"), "unable");
  assert.equal(response.get("contactConsent"), false);
  assert.equal(response.get("createdAt").toMillis(), firstResponse.get("createdAt").toMillis());
  assert.equal((await db.collection("donorResponses").where("requestId", "==", request.id).get()).size, 1);
  const coordination = await getFirestoreBloodRequest(db, actor(ownerId), request.id);
  assert.equal(coordination.coordination[0].donor_phone, null);
  assert.equal((await db.collection("bloodRequests").doc(request.id).get()).get("status"), "donors_contacted");
  const ownerNotifications = await db.collection("notifications").doc(ownerId).collection("items").get();
  assert.ok(ownerNotifications.docs.some((snapshot) => snapshot.get("title") === "Donor response received"));
  assert.ok(ownerNotifications.docs.some((snapshot) => snapshot.get("title") === "Blood request status changed"));

  await updateFirestoreBloodRequestStatus(db, actor(adminId, "admin"), request.id, { status: "fulfilled", note: "" });
  const fulfilledNotifications = await db.collection("notifications").doc(donorId).collection("items").get();
  assert.ok(fulfilledNotifications.docs.some((snapshot) => snapshot.get("title") === "Blood request fulfilled"));
  await assert.rejects(
    submitFirestoreBloodRequestResponse(db, actor(donorId), request.id, {
      response: "unable",
      contactConsent: false,
    }),
    (error) => error instanceof FirestoreServiceError && error.code === "permission-denied",
  );
});

test("moderator assignment and acceptance are scoped, idempotent, and auditable", async () => {
  const ownerId = `${prefix}-assigned-owner`;
  const adminId = `${prefix}-assigned-admin`;
  const moderatorId = `${prefix}-assigned-moderator`;
  const otherId = `${prefix}-unassigned-moderator`;
  await user(adminId, { role: "admin" });
  await user(moderatorId, { role: "moderator" });
  await user(otherId, { role: "moderator" });
  const request = await createRequest(ownerId);
  await assignFirestoreBloodRequestModerator(db, actor(adminId, "admin"), {
    requestId: request.id,
    moderatorId,
  });
  await assignFirestoreBloodRequestModerator(db, actor(adminId, "admin"), {
    requestId: request.id,
    moderatorId,
  });
  const assignedBeforeAcceptance = await listAssignedFirestoreBloodRequests(db, actor(moderatorId, "moderator"));
  assert.equal(assignedBeforeAcceptance.length, 1);
  assert.notEqual(assignedBeforeAcceptance[0].privateDetails, null);
  assert.equal(assignedBeforeAcceptance[0].requesterName, `Member ${ownerId}`);
  assert.equal(assignedBeforeAcceptance[0].acceptedAt, null);
  const requestBeforeAcceptance = await getFirestoreBloodRequest(db, actor(moderatorId, "moderator"), request.id);
  assert.equal(requestBeforeAcceptance.canCoordinate, true);
  assert.notEqual(requestBeforeAcceptance.privateDetails, null);
  assert.deepEqual(requestBeforeAcceptance.coordination, []);
  await assert.rejects(
    getFirestoreBloodRequest(db, actor(otherId, "moderator"), request.id),
    (error) => error instanceof FirestoreServiceError && error.code === "not-found",
  );
  await assert.rejects(
    reviewFirestoreBloodRequest(db, actor(otherId, "moderator"), request.id, { status: "rejected" }),
    (error) => error instanceof FirestoreServiceError && error.code === "permission-denied",
  );
  await reviewFirestoreBloodRequest(db, actor(moderatorId, "moderator"), request.id, { status: "finding_donors" });
  await updateFirestoreBloodRequestStatus(db, actor(moderatorId, "moderator"), request.id, {
    status: "donors_contacted",
  });
  assert.equal((await db.collection("bloodRequests").doc(request.id).get()).get("status"), "donors_contacted");
  await acceptFirestoreBloodRequestAssignment(db, actor(moderatorId, "moderator"), request.id);
  await acceptFirestoreBloodRequestAssignment(db, actor(moderatorId, "moderator"), request.id);
  const assigned = await getFirestoreBloodRequest(db, actor(moderatorId, "moderator"), request.id);
  assert.equal(assigned.canCoordinate, true);
  assert.notEqual(assigned.privateDetails, null);
  const assignedAfterAcceptance = await listAssignedFirestoreBloodRequests(db, actor(moderatorId, "moderator"));
  assert.notEqual(assignedAfterAcceptance[0].privateDetails, null);
  assert.equal(assignedAfterAcceptance[0].requesterName, `Member ${ownerId}`);
  const assignments = await db.collection("moderatorAssignments")
    .where("requestId", "==", request.id).get();
  assert.equal(assignments.size, 1);
  assert.equal((await db.collection("notifications").doc(moderatorId).collection("items").get()).size, 1);
  const audit = await db.collection("auditLogs")
    .where("entityType", "==", "blood_request").where("entityId", "==", request.id).get();
  assert.ok(audit.docs.some((snapshot) => snapshot.get("action") === "blood_request_moderator_assigned"));
  await assert.rejects(
    assignFirestoreBloodRequestModerator(db, actor(moderatorId, "moderator"), {
      requestId: request.id,
      moderatorId: otherId,
    }),
    (error) => error instanceof FirestoreServiceError && error.code === "permission-denied",
  );
});

test("owners cancel only allowed states and admins cannot review their own requests", async () => {
  const ownerId = `${prefix}-cancel-owner`;
  const adminId = `${prefix}-self-admin`;
  const cancellable = await createRequest(ownerId);
  await cancelFirestoreBloodRequest(db, actor(ownerId), cancellable.id);
  assert.equal((await db.collection("bloodRequests").doc(cancellable.id).get()).get("status"), "cancelled");
  await assert.rejects(
    cancelFirestoreBloodRequest(db, actor(ownerId), cancellable.id),
    (error) => error instanceof FirestoreServiceError && error.code === "failed-precondition",
  );

  await user(adminId, { role: "admin" });
  const ownRequest = await createRequest(adminId);
  await assert.rejects(
    reviewFirestoreBloodRequest(db, actor(adminId, "admin"), ownRequest.id, { status: "rejected" }),
    (error) => error instanceof FirestoreServiceError && error.code === "permission-denied",
  );
  const queue = await listAdminFirestoreBloodRequests(db, actor(adminId, "admin"), { status: "pending_review" });
  assert.ok(queue.items.some(({ request }) => request.id === ownRequest.id));
});

test("concurrent request reviews preserve the first transaction's decision", async () => {
  const ownerId = `${prefix}-concurrent-owner`;
  const adminA = `${prefix}-concurrent-admin-a`;
  const adminB = `${prefix}-concurrent-admin-b`;
  await user(adminA, { role: "admin" });
  await user(adminB, { role: "admin" });
  const request = await createRequest(ownerId);
  const results = await Promise.allSettled([
    reviewFirestoreBloodRequest(db, actor(adminA, "admin"), request.id, { status: "finding_donors" }),
    reviewFirestoreBloodRequest(db, actor(adminB, "admin"), request.id, { status: "rejected" }),
  ]);
  assert.equal(results.filter(({ status }) => status === "fulfilled").length, 1);
  assert.equal(results.filter(({ status }) => status === "rejected").length, 1);
  const stored = await db.collection("bloodRequests").doc(request.id).get();
  assert.ok(["finding_donors", "rejected"].includes(stored.get("status")));
  assert.ok(stored.get("reviewedBy") === adminA || stored.get("reviewedBy") === adminB);
});

test("manual expiration records timestamps, disables matches, notifies participants, and audits", async () => {
  const ownerId = `${prefix}-manual-expiry-owner`;
  const adminId = `${prefix}-manual-expiry-admin`;
  const donorId = `${prefix}-manual-expiry-donor`;
  await user(adminId, { role: "admin" });
  await donor(donorId);
  const request = await createRequest(ownerId);
  await reviewFirestoreBloodRequest(db, actor(adminId, "admin"), request.id, {
    status: "finding_donors",
  });
  await updateFirestoreBloodRequestStatus(db, actor(adminId, "admin"), request.id, {
    status: "expired",
    note: "",
  });

  const expired = await db.collection("bloodRequests").doc(request.id).get();
  assert.equal(expired.get("status"), "expired");
  assert.ok(expired.get("expiredAt") instanceof Timestamp);
  assert.ok(expired.get("reviewedAt") instanceof Timestamp);
  const matches = await db.collection("bloodRequestMatches")
    .where("requestId", "==", request.id).get();
  assert.ok(matches.docs.every((match) => match.get("isActive") === false));
  for (const uid of [ownerId, donorId]) {
    assert.ok((await db.collection("notifications").doc(uid).collection("items")
      .where("relatedEntityId", "==", request.id).get()).docs
      .some((notice) => notice.get("title") === "Blood request expired"));
  }
  const audit = await db.collection("auditLogs")
    .where("entityType", "==", "blood_request")
    .where("entityId", "==", request.id).get();
  assert.ok(audit.docs.some((event) => event.get("action") === "blood_request_status_expired"));
});
