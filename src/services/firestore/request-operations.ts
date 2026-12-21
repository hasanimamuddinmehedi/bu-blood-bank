import { createHash, randomUUID } from "node:crypto";
import {
  FieldValue,
  Timestamp,
  type DocumentSnapshot,
  type Firestore,
  type QueryDocumentSnapshot,
} from "firebase-admin/firestore";
import { z } from "zod";
import { FIRESTORE_COLLECTIONS } from "../../lib/firebase/collections.ts";
import { parseFirestoreDocument } from "../../lib/firebase/converters.ts";
import { FirestoreServiceError } from "../../lib/firebase/firestore-errors.ts";
import {
  getBloodRequestMatchMessageBn,
  getNotificationBengaliCopy,
} from "./notification-copy.ts";
import { stageFirestoreNotificationEmailOutbox } from "./notification-operations.ts";
import {
  createRequestInputSchema,
  firestoreBloodRequestSchema,
  firestoreDonorResponseSchema,
  firestoreModeratorAssignmentSchema,
  firestoreRequestMatchSchema,
  firestoreRequestPrivateDetailsSchema,
  adminRequestListingFiltersSchema,
  requestAssignmentInputSchema,
  requestIdSchema,
  requestListingFiltersSchema,
  requestResponseInputSchema,
  requestReviewInputSchema,
  requestStatusInputSchema,
  type FirestoreBloodRequest,
  type FirestoreDonorResponse,
  type FirestoreModeratorAssignment,
  type FirestoreRequestMatch,
  type FirestoreRequestPrivateDetails,
} from "./request-schemas.ts";
import {
  firestoreDonorProfileSchema,
  firestoreUidSchema,
} from "./profile-schemas.ts";
import type { FirebaseFirestoreActor } from "./actor-context";

const activeStatuses = ["finding_donors", "donors_contacted"] as const;
const adminRoles = new Set(["admin", "super_admin"]);
const maxPageSize = 100;
const matchScanLimit = 200;
const preliminaryMatchReason =
  "Preliminary ABO/Rh blood-group filter and donor availability/location preference matched. Clinical compatibility and donation eligibility are unconfirmed.";

type RequestDocument = FirestoreBloodRequest & { id: string };
type PrivateDocument = FirestoreRequestPrivateDetails;
type MatchDocument = FirestoreRequestMatch & { id: string };
type ResponseDocument = FirestoreDonorResponse & { id: string };
type AssignmentDocument = FirestoreModeratorAssignment & { id: string };

function requireVerifiedActor(actor: FirebaseFirestoreActor) {
  if (
    !firestoreUidSchema.safeParse(actor.uid).success ||
    !z.string().email().safeParse(actor.email).success ||
    actor.emailVerified !== true
  ) {
    throw new FirestoreServiceError("unauthenticated", "A verified member session is required.");
  }
}

function requireApprovedMember(actor: FirebaseFirestoreActor) {
  requireVerifiedActor(actor);
  if (actor.membershipStatus !== "approved") {
    throw new FirestoreServiceError("permission-denied", "An approved membership is required.");
  }
}

function requireAdmin(actor: FirebaseFirestoreActor) {
  requireVerifiedActor(actor);
  if (!adminRoles.has(actor.role) || actor.membershipStatus !== "approved") {
    throw new FirestoreServiceError("permission-denied", "Administrator access is required.");
  }
}

function requireRequestId(value: string) {
  const parsed = requestIdSchema.safeParse(value);
  if (!parsed.success) throw new FirestoreServiceError("invalid-argument", "The request ID is invalid.");
  return parsed.data;
}

function requestRef(db: Firestore, id: string) {
  return db.collection(FIRESTORE_COLLECTIONS.bloodRequests).doc(id);
}

function parseRequest(snapshot: DocumentSnapshot | QueryDocumentSnapshot): RequestDocument {
  const record = parseFirestoreDocument(
    snapshot,
    firestoreBloodRequestSchema,
    FIRESTORE_COLLECTIONS.bloodRequests,
  );
  return { ...record, id: snapshot.id };
}

function parsePrivate(snapshot: DocumentSnapshot): PrivateDocument {
  return parseFirestoreDocument(
    snapshot,
    firestoreRequestPrivateDetailsSchema,
    FIRESTORE_COLLECTIONS.bloodRequestPrivateDetails,
  );
}

function parseMatch(snapshot: DocumentSnapshot | QueryDocumentSnapshot): MatchDocument {
  const record = parseFirestoreDocument(
    snapshot,
    firestoreRequestMatchSchema,
    FIRESTORE_COLLECTIONS.bloodRequestMatches,
  );
  return { ...record, id: snapshot.id };
}

function parseResponse(snapshot: DocumentSnapshot | QueryDocumentSnapshot): ResponseDocument {
  const record = parseFirestoreDocument(
    snapshot,
    firestoreDonorResponseSchema,
    FIRESTORE_COLLECTIONS.donorResponses,
  );
  return { ...record, id: snapshot.id };
}

function parseAssignment(snapshot: DocumentSnapshot | QueryDocumentSnapshot): AssignmentDocument {
  const record = parseFirestoreDocument(
    snapshot,
    firestoreModeratorAssignmentSchema,
    FIRESTORE_COLLECTIONS.moderatorAssignments,
  );
  return { ...record, id: snapshot.id };
}

function assignmentRef(db: Firestore, requestId: string, moderatorId: string) {
  return db.collection(FIRESTORE_COLLECTIONS.moderatorAssignments)
    .doc(`${requestId}_${moderatorId}`);
}

function matchRef(db: Firestore, requestId: string, donorId: string) {
  return db.collection(FIRESTORE_COLLECTIONS.bloodRequestMatches)
    .doc(`${requestId}_${donorId}`);
}

function responseRef(db: Firestore, requestId: string, donorId: string) {
  return db.collection(FIRESTORE_COLLECTIONS.donorResponses)
    .doc(`${requestId}_${donorId}`);
}

function auditRef(db: Firestore) {
  return db.collection(FIRESTORE_COLLECTIONS.auditLogs).doc();
}

function notificationRef(db: Firestore, recipientId: string, dedupeKey: string) {
  const id = createHash("sha256").update(dedupeKey).digest("hex");
  return db.collection(FIRESTORE_COLLECTIONS.notifications).doc(recipientId)
    .collection("items").doc(id);
}

async function transactionNotification(
  transaction: FirebaseFirestore.Transaction,
  db: Firestore,
  recipientId: string,
  title: string,
  message: string,
  dedupeKey: string,
  requestId: string,
  request?: FirestoreBloodRequest,
) {
  await transactionNotifications(transaction, db, [{
    recipientId,
    title,
    message,
    dedupeKey,
    requestId,
    ...(request ? { request } : {}),
  }]);
}

async function transactionNotifications(
  transaction: FirebaseFirestore.Transaction,
  db: Firestore,
  notifications: Array<{
    recipientId: string;
    title: string;
    message: string;
    dedupeKey: string;
    requestId: string;
    request?: FirestoreBloodRequest;
  }>,
) {
  const refs = notifications.map(({ recipientId, dedupeKey }) =>
    notificationRef(db, recipientId, dedupeKey),
  );
  const preferenceRefs = notifications.map(({ recipientId }) =>
    db.collection(FIRESTORE_COLLECTIONS.notificationPreferences).doc(recipientId),
  );
  const recipientRefs = notifications.map(({ recipientId }) =>
    db.collection(FIRESTORE_COLLECTIONS.users).doc(recipientId),
  );
  const snapshots = await Promise.all([
    ...refs.map((ref) => transaction.get(ref)),
    ...preferenceRefs.map((ref) => transaction.get(ref)),
    ...recipientRefs.map((ref) => transaction.get(ref)),
  ]);
  const existingSnapshots = snapshots.slice(0, refs.length);
  const preferenceSnapshots = snapshots.slice(refs.length);
  const recipientSnapshots = snapshots.slice(refs.length + preferenceRefs.length);
  const now = Timestamp.now();
  notifications.forEach((notification, index) => {
    if (existingSnapshots[index].exists) return;
    const preference = preferenceSnapshots[index].data();
    if (
      preference &&
      (
        ["inAppEnabled", "emailEnabled", "bloodRequestEnabled", "donationEnabled", "communityEnabled"]
          .some((key) => preference[key] !== undefined && typeof preference[key] !== "boolean")
        || (preference.locale !== undefined && preference.locale !== "en" && preference.locale !== "bn")
      )
    ) {
      throw new FirestoreServiceError(
        "failed-precondition",
        "The recipient's notification preferences are invalid.",
      );
    }
    const bengaliCopy = getNotificationBengaliCopy(
      "request",
      notification.title,
      notification.request
        ? getBloodRequestMatchMessageBn(notification.request)
        : undefined,
    );
    const type = "request" as const;
    const normalizedPreferences = {
      locale: preference?.locale === "bn" ? "bn" as const : "en" as const,
      inAppEnabled: preference?.inAppEnabled !== false,
      emailEnabled: preference?.emailEnabled === true,
      bloodRequestEnabled: preference?.bloodRequestEnabled !== false,
      donationEnabled: preference?.donationEnabled !== false,
      communityEnabled: preference?.communityEnabled !== false,
    };
    transaction.create(refs[index], {
      userId: notification.recipientId,
      title: notification.title,
      titleBn: bengaliCopy.titleBn,
      message: notification.message,
      messageBn: bengaliCopy.messageBn,
      type,
      relatedEntityType: "blood_request",
      relatedEntityId: notification.requestId,
      dedupeKey: notification.dedupeKey,
      isRead: false,
      isDismissed: !normalizedPreferences.inAppEnabled
        || !normalizedPreferences.bloodRequestEnabled,
      createdAt: now,
      readAt: null,
      expiresAt: Timestamp.fromMillis(now.toMillis() + 30 * 24 * 60 * 60 * 1000),
    });
    stageFirestoreNotificationEmailOutbox(transaction, db, {
      recipientUid: notification.recipientId,
      notificationId: refs[index].id,
      notificationType: type,
      recipient: recipientSnapshots[index].data(),
      preferences: normalizedPreferences,
      now,
    });
  });
}

function toUiRequest(id: string, request: FirestoreBloodRequest) {
  return {
    id,
    requester_id: request.requesterId,
    blood_group: request.bloodGroup,
    units: request.units,
    hospital: request.hospital,
    location: request.location,
    needed_by: request.neededBy.toDate().toISOString(),
    urgency: request.urgency,
    is_urgent: request.isUrgent,
    status: request.status,
    reviewed_by: request.reviewedBy,
    reviewed_at: request.reviewedAt?.toDate().toISOString() ?? null,
    created_at: request.createdAt.toDate().toISOString(),
    updated_at: request.updatedAt.toDate().toISOString(),
  };
}

function toUiPrivate(detail: PrivateDocument) {
  return {
    patient_identifier: detail.patientIdentifier,
    patient_condition: detail.patientCondition,
    requester_name: detail.requesterName,
    requester_contact: detail.requesterContact,
    instructions: detail.instructions,
    admin_note: detail.adminNote,
    created_at: detail.createdAt.toDate().toISOString(),
    updated_at: detail.updatedAt.toDate().toISOString(),
  };
}

function requireRequestActor(actor: FirebaseFirestoreActor) {
  requireApprovedMember(actor);
  return actor.uid;
}

async function loadRequest(db: Firestore, id: string) {
  const snapshot = await requestRef(db, id).get();
  if (!snapshot.exists) throw new FirestoreServiceError("not-found", "The blood request was not found.");
  return parseRequest(snapshot);
}

async function getAssignment(db: Firestore, requestId: string, uid: string) {
  const snapshot = await assignmentRef(db, requestId, uid).get();
  if (!snapshot.exists) return null;
  const assignment = parseAssignment(snapshot);
  return assignment.moderatorId === uid ? assignment : null;
}

function compatibleBloodGroup(recipient: string, donor: string) {
  const compatibility: Record<string, readonly string[]> = {
    "O-": ["O-"],
    "O+": ["O-", "O+"],
    "A-": ["O-", "A-"],
    "A+": ["O-", "O+", "A-", "A+"],
    "B-": ["O-", "B-"],
    "B+": ["O-", "O+", "B-", "B+"],
    "AB-": ["O-", "A-", "B-", "AB-"],
    "AB+": ["O-", "O+", "A-", "A+", "B-", "B+", "AB-", "AB+"],
  };
  return compatibility[recipient]?.includes(donor) ?? false;
}

function isActiveRequest(request: FirestoreBloodRequest) {
  return activeStatuses.includes(request.status as typeof activeStatuses[number])
    && request.neededBy.toMillis() > Date.now();
}

function statusNotification(status: string) {
  switch (status) {
    case "fulfilled":
      return {
        title: "Blood request fulfilled",
        message: "This request has been marked fulfilled. Donors can no longer respond.",
      };
    case "cancelled":
      return {
        title: "Blood request cancelled",
        message: "This request has been cancelled and is no longer active.",
      };
    case "expired":
      return {
        title: "Blood request expired",
        message: "The requested deadline passed. This request is no longer active.",
      };
    default:
      return {
        title: "Blood request status changed",
        message: "The status of your blood request changed.",
      };
  }
}

async function refreshRequestMatches(db: Firestore, requestId: string) {
  const request = await loadRequest(db, requestId);
  const matchesCollection = db.collection(FIRESTORE_COLLECTIONS.bloodRequestMatches);
  if (!isActiveRequest(request)) {
    const existing = await matchesCollection.where("requestId", "==", requestId)
      .where("isActive", "==", true).limit(matchScanLimit).get();
    const batch = db.batch();
    existing.docs.forEach((snapshot) => batch.update(snapshot.ref, { isActive: false }));
    if (!existing.empty) await batch.commit();
    return [];
  }

  const donors = await db.collection(FIRESTORE_COLLECTIONS.donorProfiles)
    .where("availabilityStatus", "==", "available")
    .limit(matchScanLimit)
    .get();
  const donorIds = donors.docs.map(({ id }) => id);
  const users = donorIds.length
    ? await db.getAll(...donorIds.map((uid) => db.collection(FIRESTORE_COLLECTIONS.users).doc(uid)))
    : [];
  const userById = new Map(users.map((snapshot) => [snapshot.id, snapshot]));
  const eligibleDonorIds = donors.docs.flatMap((snapshot) => {
    const user = userById.get(snapshot.id);
    if (!user?.exists) return [];
    const donor = firestoreDonorProfileSchema.safeParse(snapshot.data());
    const profile = user.data();
    if (
      !donor.success ||
      profile?.membershipStatus !== "approved" ||
      profile?.emailVerified !== true ||
      profile?.emailVerificationSource !== "firebase" ||
      donor.data.eligibilityStatus === "deferred" ||
      snapshot.id === request.requesterId ||
      !compatibleBloodGroup(request.bloodGroup, donor.data.bloodGroup)
    ) return [];
    const preferredLocation = donor.data.preferredLocation?.trim().toLocaleLowerCase();
    return !preferredLocation || preferredLocation === request.location.trim().toLocaleLowerCase()
      ? [snapshot.id]
      : [];
  });

  const currentMatches = await matchesCollection
    .where("requestId", "==", requestId)
    .limit(matchScanLimit)
    .get();
  const activeSet = new Set(eligibleDonorIds);
  const staleMatches = currentMatches.docs.filter((snapshot) =>
    snapshot.get("isActive") === true && !activeSet.has(snapshot.get("donorId") as string),
  );
  for (let offset = 0; offset < staleMatches.length; offset += 400) {
    const batch = db.batch();
    staleMatches.slice(offset, offset + 400).forEach(({ ref }) => batch.update(ref, { isActive: false }));
    await batch.commit();
  }
  const newlyCreated: string[] = [];
  for (const donorId of eligibleDonorIds) {
    const ref = matchRef(db, requestId, donorId);
    const created = await db.runTransaction(async (transaction) => {
      const [requestSnapshot, donorSnapshot, userSnapshot, matchSnapshot] = await Promise.all([
        transaction.get(requestRef(db, requestId)),
        transaction.get(db.collection(FIRESTORE_COLLECTIONS.donorProfiles).doc(donorId)),
        transaction.get(db.collection(FIRESTORE_COLLECTIONS.users).doc(donorId)),
        transaction.get(ref),
      ]);
      if (!requestSnapshot.exists || !donorSnapshot.exists || !userSnapshot.exists) return false;
      const currentRequest = parseRequest(requestSnapshot);
      const currentDonor = firestoreDonorProfileSchema.safeParse(donorSnapshot.data());
      const currentUser = userSnapshot.data();
      const preferredLocation = currentDonor.success
        ? currentDonor.data.preferredLocation
        : null;
      if (
        !currentDonor.success ||
        currentUser?.membershipStatus !== "approved" ||
        currentUser?.emailVerified !== true ||
        currentUser?.emailVerificationSource !== "firebase" ||
        currentDonor.data.availabilityStatus !== "available" ||
        currentDonor.data.eligibilityStatus === "deferred" ||
        !isActiveRequest(currentRequest) ||
        currentRequest.requesterId === donorId ||
        !compatibleBloodGroup(currentRequest.bloodGroup, currentDonor.data.bloodGroup) ||
        (preferredLocation !== null &&
          preferredLocation.trim().toLocaleLowerCase() !== currentRequest.location.trim().toLocaleLowerCase())
      ) return false;
      if (matchSnapshot.exists) {
        const existing = parseMatch(matchSnapshot);
        if (!existing.isActive) transaction.update(ref, { isActive: true });
        return false;
      }
      const dedupeKey = `blood-request-match:${requestId}:${donorId}`;
      await transactionNotification(transaction, db, donorId,
        currentRequest.urgency === "critical"
          ? "Critical blood request"
          : currentRequest.urgency === "urgent"
            ? "Urgent blood request"
            : "Blood request near your preferred location",
        `${currentRequest.bloodGroup} requested · ${currentRequest.units} unit(s) · ${currentRequest.hospital}, ${currentRequest.location}. A preliminary match is not a medical compatibility or eligibility decision.`,
        dedupeKey,
        requestId,
        currentRequest,
      );
      transaction.create(ref, {
        requestId,
        donorId,
        compatibilityReason: preliminaryMatchReason,
        isActive: true,
        matchedAt: FieldValue.serverTimestamp(),
      });
      return true;
    });
    if (created) newlyCreated.push(donorId);
  }
  return newlyCreated;
}

export async function createFirestoreBloodRequest(
  db: Firestore,
  actor: FirebaseFirestoreActor,
  input: unknown,
) {
  requireRequestActor(actor);
  const parsed = createRequestInputSchema.safeParse(input);
  if (!parsed.success) throw new FirestoreServiceError("invalid-argument", "The blood request details are invalid.");
  const requestId = randomUUID();
  const now = Timestamp.now();
  const neededBy = Timestamp.fromDate(new Date(parsed.data.neededBy));
  const request = {
    requesterId: actor.uid,
    bloodGroup: parsed.data.group,
    units: parsed.data.units,
    hospital: parsed.data.hospital.trim(),
    location: (parsed.data.location || parsed.data.hospital).trim(),
    locationKey: (parsed.data.location || parsed.data.hospital).trim().toLocaleLowerCase(),
    neededBy,
    urgency: parsed.data.urgency ?? (parsed.data.urgent ? "urgent" : "normal"),
    isUrgent: (parsed.data.urgency ?? (parsed.data.urgent ? "urgent" : "normal")) !== "normal",
    status: "pending_review",
    reviewedBy: null,
    reviewedAt: null,
    createdAt: now,
    updatedAt: now,
  } satisfies FirestoreBloodRequest;
  await db.runTransaction(async (transaction) => {
    const [userSnapshot, adminsSnapshot] = await Promise.all([
      transaction.get(db.collection(FIRESTORE_COLLECTIONS.users).doc(actor.uid)),
      transaction.get(db.collection(FIRESTORE_COLLECTIONS.users)
        .where("role", "in", ["admin", "super_admin"])
        .where("membershipStatus", "==", "approved")
        .limit(100)),
    ]);
    const user = userSnapshot.data();
    if (
      !userSnapshot.exists ||
      typeof user?.fullName !== "string" ||
      typeof user.phone !== "string" ||
      user.fullName.trim().length < 2 ||
      user.fullName.trim().length > 120 ||
      user.phone.trim().length < 5 ||
      user.phone.trim().length > 32
    ) {
      throw new FirestoreServiceError("failed-precondition", "A complete member profile with a valid phone number is required.");
    }
    const notifications = [
      {
        recipientId: actor.uid,
        title: "Blood request submitted",
        message: "Your request is private while administrators review it.",
        dedupeKey: `blood-request-submitted:${requestId}`,
        requestId,
      },
      ...adminsSnapshot.docs.map(({ id }) => ({
        recipientId: id,
        title: "New blood request awaiting review",
        message: "A member submitted a blood request for administrative review.",
        dedupeKey: `blood-request-review-queue:${requestId}:${id}`,
        requestId,
      })),
    ];
    await transactionNotifications(transaction, db, notifications);
    transaction.create(requestRef(db, requestId), request);
    transaction.create(db.collection(FIRESTORE_COLLECTIONS.bloodRequestPrivateDetails).doc(requestId), {
      patientIdentifier: parsed.data.patientIdentifier || null,
      patientCondition: parsed.data.patientCondition || null,
      requesterName: user.fullName.trim(),
      requesterContact: user.phone.trim(),
      instructions: parsed.data.instructions || null,
      adminNote: null,
      createdAt: now,
      updatedAt: now,
    });
  });
  return { id: requestId, ...request };
}

export async function updateFirestorePendingBloodRequest(
  db: Firestore,
  actor: FirebaseFirestoreActor,
  requestIdInput: string,
  input: unknown,
) {
  const uid = requireRequestActor(actor);
  const requestId = requireRequestId(requestIdInput);
  const parsed = createRequestInputSchema.safeParse(input);
  if (!parsed.success) throw new FirestoreServiceError("invalid-argument", "The blood request details are invalid.");
  const requestDocument = requestRef(db, requestId);
  const privateRef = db.collection(FIRESTORE_COLLECTIONS.bloodRequestPrivateDetails).doc(requestId);
  await db.runTransaction(async (transaction) => {
    const [requestSnapshot, userSnapshot, privateSnapshot] = await Promise.all([
      transaction.get(requestDocument),
      transaction.get(db.collection(FIRESTORE_COLLECTIONS.users).doc(uid)),
      transaction.get(privateRef),
    ]);
    if (!requestSnapshot.exists) throw new FirestoreServiceError("not-found", "The blood request was not found.");
    const request = parseRequest(requestSnapshot);
    if (request.requesterId !== uid || request.status !== "pending_review") {
      throw new FirestoreServiceError("permission-denied", "Only your pending requests can be edited.");
    }
    if (!userSnapshot.exists || typeof userSnapshot.get("phone") !== "string" || userSnapshot.get("phone").trim().length < 5) {
      throw new FirestoreServiceError("failed-precondition", "A valid requester contact phone is required.");
    }
    if (!privateSnapshot.exists) throw new FirestoreServiceError("failed-precondition", "Private request details are missing.");
    const urgency = parsed.data.urgency ?? (parsed.data.urgent ? "urgent" : "normal");
    const now = Timestamp.now();
    transaction.update(requestDocument, {
      bloodGroup: parsed.data.group,
      units: parsed.data.units,
      hospital: parsed.data.hospital.trim(),
      location: (parsed.data.location || parsed.data.hospital).trim(),
      locationKey: (parsed.data.location || parsed.data.hospital).trim().toLocaleLowerCase(),
      neededBy: Timestamp.fromDate(new Date(parsed.data.neededBy)),
      urgency,
      isUrgent: urgency !== "normal",
      updatedAt: now,
    });
    transaction.update(privateRef, {
      patientIdentifier: parsed.data.patientIdentifier || null,
      patientCondition: parsed.data.patientCondition || null,
      instructions: parsed.data.instructions || null,
      updatedAt: now,
    });
    transaction.create(auditRef(db), {
      actorId: uid,
      action: "blood_request_updated",
      entityType: "blood_request",
      entityId: requestId,
      metadata: {},
      createdAt: now,
    });
  });
}

export async function getFirestoreBloodRequest(
  db: Firestore,
  actor: FirebaseFirestoreActor,
  requestIdInput: string,
) {
  const uid = requireRequestActor(actor);
  const requestId = requireRequestId(requestIdInput);
  const request = await loadRequest(db, requestId);
  const isOwner = request.requesterId === uid;
  const isAdmin = adminRoles.has(actor.role);
  const moderatorAssignment = actor.role === "moderator"
    ? await getAssignment(db, requestId, uid)
    : null;
  const assigned = Boolean(moderatorAssignment);
  if (!isOwner && !isAdmin && !assigned && !isActiveRequest(request)) {
    throw new FirestoreServiceError("not-found", "The blood request was not found.");
  }
  const canCoordinate = isOwner || isAdmin || Boolean(moderatorAssignment);
  const detailSnapshot = canCoordinate
    ? await db.collection(FIRESTORE_COLLECTIONS.bloodRequestPrivateDetails).doc(requestId).get()
    : null;
  const matchesSnapshot = isActiveRequest(request)
    ? await db.collection(FIRESTORE_COLLECTIONS.bloodRequestMatches)
      .where("requestId", "==", requestId).where("isActive", "==", true).limit(matchScanLimit).get()
    : null;
  const matches = matchesSnapshot?.docs.map(parseMatch) ?? [];
  const myMatch = matches.find(({ donorId }) => donorId === uid);
  const responseSnapshot = myMatch
    ? await responseRef(db, requestId, uid).get()
    : null;
  const response = responseSnapshot?.exists ? parseResponse(responseSnapshot) : null;
  const [responsesSnapshot, assignmentSnapshots] = canCoordinate
    ? await Promise.all([
        db.collection(FIRESTORE_COLLECTIONS.donorResponses).where("requestId", "==", requestId).limit(matchScanLimit).get(),
        db.collection(FIRESTORE_COLLECTIONS.moderatorAssignments).where("requestId", "==", requestId).limit(100).get(),
      ])
    : [null, null];
  const responses = responsesSnapshot?.docs.map(parseResponse) ?? [];
  const donors = responses.length ? await db.getAll(...responses.map(({ donorId }) => db.collection(FIRESTORE_COLLECTIONS.users).doc(donorId))) : [];
  const donorById = new Map(donors.map((snapshot) => [snapshot.id, snapshot.data()]));
  const donorProfiles = responses.length ? await db.getAll(...responses.map(({ donorId }) => db.collection(FIRESTORE_COLLECTIONS.donorProfiles).doc(donorId))) : [];
  const donorProfileById = new Map(donorProfiles.map((snapshot) => [snapshot.id, snapshot.data()]));
  const coordination = responses.map((item) => {
    const profile = donorById.get(item.donorId);
    const donor = firestoreDonorProfileSchema.safeParse(donorProfileById.get(item.donorId));
    if (!donor.success) {
      throw new FirestoreServiceError("failed-precondition", "A matched donor profile could not be loaded.");
    }
    return {
      request_id: item.requestId,
      response: item.response,
      contact_consent: item.contactConsent,
      created_at: item.createdAt.toDate().toISOString(),
      updated_at: item.updatedAt.toDate().toISOString(),
      user_id: item.donorId,
      donor_name: typeof profile?.fullName === "string" ? profile.fullName : "Donor",
      blood_group: donor.data.bloodGroup,
      donor_phone: item.response === "contact_me" && item.contactConsent && typeof profile?.phone === "string" ? profile.phone : null,
      last_donation_date: donor.data.lastDonationDate,
    };
  });
  const assignments = assignmentSnapshots?.docs.map(parseAssignment) ?? [];
  return {
    request: toUiRequest(requestId, request),
    privateDetails: detailSnapshot?.exists
      ? { request_id: requestId, ...toUiPrivate(parsePrivate(detailSnapshot)) }
      : null,
    canCoordinate,
    isOwner,
    active: isActiveRequest(request),
    stats: {
      request_id: requestId,
      matched_donor_count: matches.length,
      interested_donor_count: responses.filter(({ response: value }) => value === "interested" || value === "contact_me").length,
    },
    ownMatch: myMatch ? {
      id: myMatch.id,
      request_id: myMatch.requestId,
      donor_id: myMatch.donorId,
      compatibility_reason: myMatch.compatibilityReason,
      is_active: myMatch.isActive,
      matched_at: myMatch.matchedAt.toDate().toISOString(),
    } : undefined,
    currentResponse: response ? {
      id: response.id,
      request_id: response.requestId,
      donor_id: response.donorId,
      match_id: response.matchId,
      response: response.response,
      contact_consent: response.contactConsent,
      created_at: response.createdAt.toDate().toISOString(),
      updated_at: response.updatedAt.toDate().toISOString(),
    } : null,
    coordination,
    assignments,
  };
}

export async function submitFirestoreBloodRequestResponse(
  db: Firestore,
  actor: FirebaseFirestoreActor,
  requestIdInput: string,
  input: unknown,
) {
  const uid = requireRequestActor(actor);
  const requestId = requireRequestId(requestIdInput);
  const parsed = requestResponseInputSchema.safeParse(input);
  if (!parsed.success) throw new FirestoreServiceError("invalid-argument", "The donor response is invalid.");
  const requestDocument = requestRef(db, requestId);
  const donorDocument = db.collection(FIRESTORE_COLLECTIONS.donorProfiles).doc(uid);
  const userDocument = db.collection(FIRESTORE_COLLECTIONS.users).doc(uid);
  const matchDocument = matchRef(db, requestId, uid);
  const responseDocument = responseRef(db, requestId, uid);
  await db.runTransaction(async (transaction) => {
    const [requestSnapshot, donorSnapshot, userSnapshot, matchSnapshot, responseSnapshot] = await Promise.all([
      transaction.get(requestDocument),
      transaction.get(donorDocument),
      transaction.get(userDocument),
      transaction.get(matchDocument),
      transaction.get(responseDocument),
    ]);
    if (!requestSnapshot.exists || !donorSnapshot.exists || !userSnapshot.exists || !matchSnapshot.exists) {
      throw new FirestoreServiceError("permission-denied", "An active preliminary match is required.");
    }
    const request = parseRequest(requestSnapshot);
    const user = userSnapshot.data();
    const donor = firestoreDonorProfileSchema.safeParse(donorSnapshot.data());
    const match = parseMatch(matchSnapshot);
    if (
      user?.membershipStatus !== "approved" ||
      user?.emailVerified !== true ||
      user?.emailVerificationSource !== "firebase" ||
      !donor.success ||
      !match.isActive ||
      !isActiveRequest(request) ||
      match.donorId !== uid ||
      donor.data.availabilityStatus !== "available" ||
      donor.data.eligibilityStatus === "deferred" ||
      !compatibleBloodGroup(request.bloodGroup, donor.data.bloodGroup) ||
      (donor.data.preferredLocation !== null &&
        donor.data.preferredLocation.trim().toLocaleLowerCase() !== request.location.trim().toLocaleLowerCase())
    ) {
      throw new FirestoreServiceError("permission-denied", "An active preliminary match is required.");
    }
    const now = Timestamp.now();
    const shouldNotifyStatusChange =
      ["interested", "contact_me"].includes(parsed.data.response) &&
      request.status === "finding_donors";
    const notifications = [{
      recipientId: request.requesterId,
      title: "Donor response received",
      message: "A preliminarily matched donor responded to your blood request. Sign in to view the coordination details.",
      dedupeKey: `blood-request-response:${requestId}:${uid}:${parsed.data.response}`,
      requestId,
    }];
    if (shouldNotifyStatusChange) {
      const notice = statusNotification("donors_contacted");
      notifications.push({
        recipientId: request.requesterId,
        ...notice,
        dedupeKey: `blood-request-status:${requestId}:donors_contacted:${request.requesterId}:${now.toMillis()}`,
        requestId,
      });
    }
    await transactionNotifications(transaction, db, notifications);
    if (responseSnapshot.exists) {
      transaction.update(responseDocument, {
        response: parsed.data.response,
        contactConsent: parsed.data.contactConsent,
        updatedAt: now,
      });
    } else {
      transaction.create(responseDocument, {
        requestId,
        donorId: uid,
        matchId: matchSnapshot.id,
        response: parsed.data.response,
        contactConsent: parsed.data.contactConsent,
        createdAt: now,
        updatedAt: now,
      });
    }
    if (shouldNotifyStatusChange) {
      transaction.update(requestDocument, { status: "donors_contacted", updatedAt: now });
    }
    if (!responseSnapshot.exists) {
      transaction.create(auditRef(db), {
        actorId: uid,
        action: "blood_request_response_submitted",
        entityType: "blood_request",
        entityId: requestId,
        metadata: { response: parsed.data.response },
        createdAt: now,
      });
    }
  });
}

export async function cancelFirestoreBloodRequest(
  db: Firestore,
  actor: FirebaseFirestoreActor,
  requestIdInput: string,
) {
  const uid = requireRequestActor(actor);
  const requestId = requireRequestId(requestIdInput);
  const ref = requestRef(db, requestId);
  await db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(ref);
    if (!snapshot.exists) throw new FirestoreServiceError("not-found", "The blood request was not found.");
    const request = parseRequest(snapshot);
    if (request.requesterId !== uid || !["draft", "pending_review", ...activeStatuses].includes(request.status)) {
      throw new FirestoreServiceError("failed-precondition", "This request can no longer be cancelled.");
    }
    const now = Timestamp.now();
    const [assignments, matches] = await Promise.all([
      transaction.get(db.collection(FIRESTORE_COLLECTIONS.moderatorAssignments).where("requestId", "==", requestId).limit(100)),
      transaction.get(db.collection(FIRESTORE_COLLECTIONS.bloodRequestMatches).where("requestId", "==", requestId).limit(matchScanLimit)),
    ]);
    const recipients = new Set([request.requesterId]);
    assignments.docs.forEach((item) => recipients.add(parseAssignment(item).moderatorId));
    matches.docs.forEach((item) => recipients.add(parseMatch(item).donorId));
    const notice = statusNotification("cancelled");
    await transactionNotifications(transaction, db, [...recipients].map((recipientId) => ({
      recipientId,
      ...notice,
      dedupeKey: `blood-request-status:${requestId}:cancelled:${recipientId}:${now.toMillis()}`,
      requestId,
    })));
    transaction.update(ref, { status: "cancelled", updatedAt: now });
    transaction.create(auditRef(db), {
      actorId: uid,
      action: "blood_request_cancelled",
      entityType: "blood_request",
      entityId: requestId,
      metadata: {},
      createdAt: now,
    });
  });
  await deactivateRequestMatches(db, requestId);
}

export async function closeFirestoreBloodRequest(
  db: Firestore,
  actor: FirebaseFirestoreActor,
  requestIdInput: string,
) {
  const uid = requireRequestActor(actor);
  const requestId = requireRequestId(requestIdInput);
  const ref = requestRef(db, requestId);
  await db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(ref);
    if (!snapshot.exists) throw new FirestoreServiceError("not-found", "The blood request was not found.");
    const request = parseRequest(snapshot);
    if (request.requesterId !== uid || !activeStatuses.includes(request.status as typeof activeStatuses[number])) {
      throw new FirestoreServiceError("failed-precondition", "An active blood request was not found.");
    }
    const now = Timestamp.now();
    const [assignments, matches] = await Promise.all([
      transaction.get(db.collection(FIRESTORE_COLLECTIONS.moderatorAssignments).where("requestId", "==", requestId).limit(100)),
      transaction.get(db.collection(FIRESTORE_COLLECTIONS.bloodRequestMatches).where("requestId", "==", requestId).limit(matchScanLimit)),
    ]);
    const recipients = new Set([request.requesterId]);
    assignments.docs.forEach((item) => recipients.add(parseAssignment(item).moderatorId));
    matches.docs.forEach((item) => recipients.add(parseMatch(item).donorId));
    const notice = statusNotification("fulfilled");
    await transactionNotifications(transaction, db, [...recipients].map((recipientId) => ({
      recipientId,
      ...notice,
      dedupeKey: `blood-request-status:${requestId}:fulfilled:${recipientId}:${now.toMillis()}`,
      requestId,
    })));
    transaction.update(ref, { status: "fulfilled", updatedAt: now });
    transaction.create(auditRef(db), {
      actorId: uid,
      action: "blood_request_fulfilled",
      entityType: "blood_request",
      entityId: requestId,
      metadata: {},
      createdAt: now,
    });
  });
  await deactivateRequestMatches(db, requestId);
}

async function deactivateRequestMatches(db: Firestore, requestId: string) {
  const snapshots = await db.collection(FIRESTORE_COLLECTIONS.bloodRequestMatches)
    .where("requestId", "==", requestId).where("isActive", "==", true).limit(matchScanLimit).get();
  for (let offset = 0; offset < snapshots.docs.length; offset += 400) {
    const batch = db.batch();
    snapshots.docs.slice(offset, offset + 400).forEach(({ ref }) => batch.update(ref, { isActive: false }));
    await batch.commit();
  }
}

export async function reviewFirestoreBloodRequest(
  db: Firestore,
  actor: FirebaseFirestoreActor,
  requestIdInput: string,
  input: unknown,
) {
  const requestId = requireRequestId(requestIdInput);
  requireApprovedMember(actor);
  const parsed = requestReviewInputSchema.safeParse(input);
  if (!parsed.success) throw new FirestoreServiceError("invalid-argument", "The request review is invalid.");
  const isAdmin = adminRoles.has(actor.role);
  const isModerator = actor.role === "moderator" && Boolean(await getAssignment(db, requestId, actor.uid));
  if (!isAdmin && !isModerator) throw new FirestoreServiceError("permission-denied", "Administrator or assigned moderator permission is required.");
  const requestDocument = requestRef(db, requestId);
  const privateRef = db.collection(FIRESTORE_COLLECTIONS.bloodRequestPrivateDetails).doc(requestId);
  await db.runTransaction(async (transaction) => {
    const [requestSnapshot, privateSnapshot] = await Promise.all([
      transaction.get(requestDocument),
      transaction.get(privateRef),
    ]);
    if (!requestSnapshot.exists) throw new FirestoreServiceError("not-found", "Pending blood request was not found.");
    const request = parseRequest(requestSnapshot);
    if (request.status !== "pending_review" || request.neededBy.toMillis() <= Date.now()) {
      throw new FirestoreServiceError("failed-precondition", "Pending blood request was not found.");
    }
    if (request.requesterId === actor.uid) throw new FirestoreServiceError("permission-denied", "Members cannot review their own blood requests.");
    if (!privateSnapshot.exists) throw new FirestoreServiceError("failed-precondition", "Private request details are missing.");
    const now = Timestamp.now();
    await transactionNotification(
      transaction,
      db,
      request.requesterId,
      parsed.data.status === "finding_donors" ? "Blood request approved" : "Blood request not approved",
      parsed.data.status === "finding_donors"
        ? "Your blood request was reviewed. We are finding preliminary donor matches."
        : "Your blood request was not approved. Sign in to view the review note.",
      `blood-request-review:${requestId}:${parsed.data.status}`,
      requestId,
    );
    transaction.update(requestDocument, {
      status: parsed.data.status,
      reviewedBy: actor.uid,
      reviewedAt: now,
      updatedAt: now,
    });
    transaction.update(privateRef, { adminNote: parsed.data.note.trim() || null, updatedAt: now });
    transaction.create(auditRef(db), {
      actorId: actor.uid,
      action: `blood_request_${parsed.data.status}`,
      entityType: "blood_request",
      entityId: requestId,
      metadata: { hasReviewNote: Boolean(parsed.data.note.trim()) },
      createdAt: now,
    });
  });
  if (parsed.data.status === "finding_donors") await refreshRequestMatches(db, requestId);
  else await deactivateRequestMatches(db, requestId);
}

export async function updateFirestoreBloodRequestStatus(
  db: Firestore,
  actor: FirebaseFirestoreActor,
  requestIdInput: string,
  input: unknown,
) {
  const requestId = requireRequestId(requestIdInput);
  requireApprovedMember(actor);
  const parsed = requestStatusInputSchema.safeParse(input);
  if (!parsed.success) throw new FirestoreServiceError("invalid-argument", "The request status update is invalid.");
  const isAdmin = adminRoles.has(actor.role);
  const isModerator = actor.role === "moderator" && Boolean(await getAssignment(db, requestId, actor.uid));
  if (!isAdmin && !isModerator) throw new FirestoreServiceError("permission-denied", "Administrator or assigned moderator permission is required.");
  const requestDocument = requestRef(db, requestId);
  const privateRef = db.collection(FIRESTORE_COLLECTIONS.bloodRequestPrivateDetails).doc(requestId);
  await db.runTransaction(async (transaction) => {
    const [requestSnapshot, privateSnapshot] = await Promise.all([
      transaction.get(requestDocument),
      transaction.get(privateRef),
    ]);
    if (!requestSnapshot.exists) throw new FirestoreServiceError("not-found", "The blood request was not found.");
    const request = parseRequest(requestSnapshot);
    if (!activeStatuses.includes(request.status as typeof activeStatuses[number])) {
      throw new FirestoreServiceError("failed-precondition", "Only active requests can be updated.");
    }
    if (parsed.data.note.trim() && !privateSnapshot.exists) {
      throw new FirestoreServiceError("failed-precondition", "Private request details are missing.");
    }
    const now = Timestamp.now();
    const assignments = await transaction.get(
      db.collection(FIRESTORE_COLLECTIONS.moderatorAssignments).where("requestId", "==", requestId).limit(100),
    );
    const recipients = new Set([request.requesterId]);
    if (["fulfilled", "cancelled", "expired"].includes(parsed.data.status)) {
      assignments.docs.forEach((item) => recipients.add(parseAssignment(item).moderatorId));
      const matches = await transaction.get(
        db.collection(FIRESTORE_COLLECTIONS.bloodRequestMatches).where("requestId", "==", requestId).limit(matchScanLimit),
      );
      matches.docs.forEach((item) => recipients.add(parseMatch(item).donorId));
    }
    const notice = statusNotification(parsed.data.status);
    await transactionNotifications(transaction, db, [...recipients].map((recipientId) => ({
      recipientId,
      ...notice,
      dedupeKey: `blood-request-status:${requestId}:${parsed.data.status}:${recipientId}:${now.toMillis()}`,
      requestId,
    })));
    transaction.update(requestDocument, {
      status: parsed.data.status,
      updatedAt: now,
      ...(parsed.data.status === "expired"
        ? {
            expiredAt: request.expiredAt ?? now,
            reviewedAt: request.reviewedAt ?? now,
          }
        : {}),
    });
    if (parsed.data.note.trim()) transaction.update(privateRef, { adminNote: parsed.data.note.trim(), updatedAt: now });
    transaction.create(auditRef(db), {
      actorId: actor.uid,
      action: `blood_request_status_${parsed.data.status}`,
      entityType: "blood_request",
      entityId: requestId,
      metadata: { hasNote: Boolean(parsed.data.note.trim()) },
      createdAt: now,
    });
  });
  if (!activeStatuses.includes(parsed.data.status as typeof activeStatuses[number])) {
    await deactivateRequestMatches(db, requestId);
  } else {
    await refreshRequestMatches(db, requestId);
  }
}

export async function assignFirestoreBloodRequestModerator(
  db: Firestore,
  actor: FirebaseFirestoreActor,
  input: unknown,
) {
  requireAdmin(actor);
  const parsed = requestAssignmentInputSchema.safeParse(input);
  if (!parsed.success) throw new FirestoreServiceError("invalid-argument", "The moderator assignment is invalid.");
  const requestDocument = requestRef(db, parsed.data.requestId);
  const moderatorDocument = db.collection(FIRESTORE_COLLECTIONS.users).doc(parsed.data.moderatorId);
  const assignmentDocument = assignmentRef(db, parsed.data.requestId, parsed.data.moderatorId);
  await db.runTransaction(async (transaction) => {
    const [requestSnapshot, moderatorSnapshot, assignmentSnapshot] = await Promise.all([
      transaction.get(requestDocument),
      transaction.get(moderatorDocument),
      transaction.get(assignmentDocument),
    ]);
    if (!requestSnapshot.exists) throw new FirestoreServiceError("not-found", "The blood request was not found.");
    if (!moderatorSnapshot.exists || moderatorSnapshot.get("role") !== "moderator" || moderatorSnapshot.get("membershipStatus") !== "approved") {
      throw new FirestoreServiceError("failed-precondition", "An approved moderator account is required.");
    }
    if (assignmentSnapshot.exists) return;
    const now = Timestamp.now();
    await transactionNotifications(transaction, db, [
      {
        recipientId: parsed.data.moderatorId,
        title: "Request assigned to you",
        message: "A blood request was assigned to you for coordination.",
        dedupeKey: `blood-request-assigned:${parsed.data.requestId}:${parsed.data.moderatorId}`,
        requestId: parsed.data.requestId,
      },
      {
        recipientId: requestSnapshot.get("requesterId") as string,
        title: "Moderator assigned to your request",
        message: "A moderator is now assigned to help coordinate your blood request.",
        dedupeKey: `blood-request-moderator-assigned:${parsed.data.requestId}:${parsed.data.moderatorId}`,
        requestId: parsed.data.requestId,
      },
    ]);
    transaction.create(assignmentDocument, {
      requestId: parsed.data.requestId,
      moderatorId: parsed.data.moderatorId,
      assignedBy: actor.uid,
      assignedAt: now,
      acceptedAt: null,
    });
    transaction.create(auditRef(db), {
      actorId: actor.uid,
      action: "blood_request_moderator_assigned",
      entityType: "blood_request",
      entityId: parsed.data.requestId,
      metadata: { moderatorId: parsed.data.moderatorId },
      createdAt: now,
    });
  });
}

export async function acceptFirestoreBloodRequestAssignment(
  db: Firestore,
  actor: FirebaseFirestoreActor,
  requestIdInput: string,
) {
  const uid = requireRequestActor(actor);
  const requestId = requireRequestId(requestIdInput);
  if (actor.role !== "moderator") throw new FirestoreServiceError("permission-denied", "Only the assigned moderator can accept this request.");
  const ref = assignmentRef(db, requestId, uid);
  await db.runTransaction(async (transaction) => {
    const [assignmentSnapshot, requestSnapshot] = await Promise.all([
      transaction.get(ref),
      transaction.get(requestRef(db, requestId)),
    ]);
    if (!assignmentSnapshot.exists || !requestSnapshot.exists) throw new FirestoreServiceError("not-found", "The moderator assignment was not found.");
    const assignment = parseAssignment(assignmentSnapshot);
    if (assignment.moderatorId !== uid) throw new FirestoreServiceError("permission-denied", "Only the assigned moderator can accept this request.");
    if (assignment.acceptedAt) return;
    const now = Timestamp.now();
    await transactionNotification(transaction, db, requestSnapshot.get("requesterId"), "Moderator accepted your request", "The assigned moderator accepted the coordination assignment.", `blood-request-assignment-accepted:${requestId}:${uid}`, requestId);
    transaction.update(ref, { acceptedAt: now });
    transaction.create(auditRef(db), {
      actorId: uid,
      action: "blood_request_moderator_assignment_accepted",
      entityType: "blood_request",
      entityId: requestId,
      metadata: {},
      createdAt: now,
    });
  });
}

export async function listFirestoreBloodRequests(
  db: Firestore,
  actor: FirebaseFirestoreActor,
  filters: { group?: string; urgency?: string; location?: string } = {},
) {
  requireRequestActor(actor);
  const parsedFilters = requestListingFiltersSchema.safeParse(filters);
  if (!parsedFilters.success) throw new FirestoreServiceError("invalid-argument", "The request filters are invalid.");
  filters = parsedFilters.data;
  let query = db.collection(FIRESTORE_COLLECTIONS.bloodRequests)
    .where("status", "in", [...activeStatuses])
    .where("neededBy", ">", Timestamp.now())
    .orderBy("neededBy", "asc")
    .limit(100);
  if (filters.group) query = query.where("bloodGroup", "==", filters.group) as typeof query;
  if (filters.urgency) query = query.where("urgency", "==", filters.urgency) as typeof query;
  const snapshots = await query.get();
  const locationSearch = filters.location?.trim().toLocaleLowerCase() ?? "";
  const urgencyRank = { critical: 0, urgent: 1, normal: 2 };
  const items = snapshots.docs.map((snapshot) => {
    const request = parseRequest(snapshot);
    return { request, id: snapshot.id };
  }).filter(({ request }) =>
    (!locationSearch || `${request.location} ${request.hospital}`.toLocaleLowerCase().includes(locationSearch)),
  ).sort((left, right) =>
    urgencyRank[left.request.urgency] - urgencyRank[right.request.urgency]
    || left.request.neededBy.toMillis() - right.request.neededBy.toMillis(),
  );
  const stats = await Promise.all(items.map(async ({ request, id }) => {
    const matches = await db.collection(FIRESTORE_COLLECTIONS.bloodRequestMatches)
      .where("requestId", "==", id).where("isActive", "==", true).limit(matchScanLimit).get();
    const responses = matches.empty ? [] : await Promise.all(matches.docs.map(({ id: matchId }) =>
      responseRef(db, id, matchId.slice(id.length + 1)).get(),
    ));
    return {
      request: toUiRequest(id, request),
      matchedCount: matches.size,
      interestedCount: responses.filter((response) =>
        response.exists && ["interested", "contact_me"].includes(response.get("response")),
      ).length,
    };
  }));
  return stats;
}

export async function listMyFirestoreBloodRequests(db: Firestore, actor: FirebaseFirestoreActor) {
  const uid = requireRequestActor(actor);
  const snapshots = await db.collection(FIRESTORE_COLLECTIONS.bloodRequests)
    .where("requesterId", "==", uid).orderBy("createdAt", "desc").limit(maxPageSize).get();
  return Promise.all(snapshots.docs.map(async (snapshot) => {
    const request = parseRequest(snapshot);
    const detailSnapshot = await db.collection(FIRESTORE_COLLECTIONS.bloodRequestPrivateDetails).doc(snapshot.id).get();
    const matches = await db.collection(FIRESTORE_COLLECTIONS.bloodRequestMatches)
      .where("requestId", "==", snapshot.id).where("isActive", "==", true).limit(matchScanLimit).get();
    const responses = matches.empty ? [] : await Promise.all(matches.docs.map(({ id: matchId }) =>
      responseRef(db, snapshot.id, matchId.slice(snapshot.id.length + 1)).get(),
    ));
    return {
      request: toUiRequest(snapshot.id, request),
      detail: detailSnapshot.exists ? toUiPrivate(parsePrivate(detailSnapshot)) : null,
      stats: {
        request_id: snapshot.id,
        matched_donor_count: matches.size,
        interested_donor_count: responses.filter((response) =>
          response.exists && ["interested", "contact_me"].includes(response.get("response")),
        ).length,
      },
    };
  }));
}

export async function listAssignedFirestoreBloodRequests(
  db: Firestore,
  actor: FirebaseFirestoreActor,
) {
  requireRequestActor(actor);
  if (actor.role !== "moderator" && !adminRoles.has(actor.role)) {
    throw new FirestoreServiceError("permission-denied", "Moderator access is required.");
  }
  const assignmentQuery = db.collection(FIRESTORE_COLLECTIONS.moderatorAssignments)
    .where("moderatorId", "==", actor.uid).orderBy("assignedAt", "desc").limit(maxPageSize);
  const assignments = actor.role === "moderator" ? (await assignmentQuery.get()).docs.map(parseAssignment) : [];
  const requests = actor.role === "moderator"
    ? (await Promise.all(assignments.map(({ requestId }) => requestRef(db, requestId).get())))
      .filter((snapshot) => snapshot.exists)
    : (await db.collection(FIRESTORE_COLLECTIONS.bloodRequests).orderBy("createdAt", "desc").limit(500).get()).docs;
  return Promise.all(requests.map(async (snapshot) => {
    const request = parseRequest(snapshot);
    const assignment = assignments.find(({ requestId }) => requestId === snapshot.id);
    const canCoordinate = actor.role !== "moderator" || Boolean(assignment);
    const detail = canCoordinate
      ? await db.collection(FIRESTORE_COLLECTIONS.bloodRequestPrivateDetails).doc(snapshot.id).get()
      : null;
    return {
      request: toUiRequest(snapshot.id, request),
      privateDetails: detail?.exists ? { request_id: snapshot.id, ...toUiPrivate(parsePrivate(detail)) } : null,
      requesterName: detail?.exists ? parsePrivate(detail).requesterName : null,
      acceptedAt: assignment?.acceptedAt?.toDate().toISOString() ?? null,
    };
  }));
}

export async function listAdminFirestoreBloodRequests(
  db: Firestore,
  actor: FirebaseFirestoreActor,
  filters: { status?: string; urgency?: string } = {},
) {
  requireAdmin(actor);
  const parsedFilters = adminRequestListingFiltersSchema.safeParse(filters);
  if (!parsedFilters.success) throw new FirestoreServiceError("invalid-argument", "The request filters are invalid.");
  filters = parsedFilters.data;
  let query = db.collection(FIRESTORE_COLLECTIONS.bloodRequests)
    .orderBy("createdAt", "desc").limit(500);
  if (filters.status) query = db.collection(FIRESTORE_COLLECTIONS.bloodRequests)
    .where("status", "==", filters.status).orderBy("createdAt", "desc").limit(500);
  const snapshots = await query.get();
  const allModerators = await db.collection(FIRESTORE_COLLECTIONS.users)
    .where("role", "==", "moderator").where("membershipStatus", "==", "approved")
    .orderBy("fullName", "asc").limit(100).get();
  const moderators = allModerators.docs.map((item) => ({
    id: item.id,
    full_name: item.get("fullName") as string,
  }));
  const items = await Promise.all(snapshots.docs
    .map(async (snapshot) => {
      const request = parseRequest(snapshot);
      if (filters.urgency && request.urgency !== filters.urgency) return null;
      const detail = await db.collection(FIRESTORE_COLLECTIONS.bloodRequestPrivateDetails).doc(snapshot.id).get();
      return {
        request: toUiRequest(snapshot.id, request),
        requesterName: detail.exists ? parsePrivate(detail).requesterName : null,
        privateDetails: detail.exists ? { request_id: snapshot.id, ...toUiPrivate(parsePrivate(detail)) } : null,
      };
    }));
  return { items: items.filter((item): item is NonNullable<typeof item> => item !== null), moderators };
}

export async function getFirestorePendingRequestForEdit(
  db: Firestore,
  actor: FirebaseFirestoreActor,
  requestIdInput: string,
) {
  const uid = requireRequestActor(actor);
  const requestId = requireRequestId(requestIdInput);
  const request = await loadRequest(db, requestId);
  if (request.requesterId !== uid || request.status !== "pending_review") {
    throw new FirestoreServiceError("not-found", "The pending request was not found.");
  }
  const detail = await db.collection(FIRESTORE_COLLECTIONS.bloodRequestPrivateDetails).doc(requestId).get();
  return {
    request: toUiRequest(requestId, request),
    privateDetails: detail.exists ? {
      patient_identifier: detail.get("patientIdentifier") as string | null,
      patient_condition: detail.get("patientCondition") as string | null,
      instructions: detail.get("instructions") as string | null,
    } : null,
  };
}

export async function listFirestoreBloodRequestAuditHistory(
  db: Firestore,
  actor: FirebaseFirestoreActor,
  requestIdInput: string,
) {
  requireAdmin(actor);
  const requestId = requireRequestId(requestIdInput);
  const snapshot = await db.collection(FIRESTORE_COLLECTIONS.auditLogs)
    .where("entityType", "==", "blood_request")
    .where("entityId", "==", requestId)
    .orderBy("createdAt", "desc")
    .limit(50)
    .get();
  return snapshot.docs.map((event) => {
    const data = event.data();
    const metadata = z.record(z.string(), z.unknown()).safeParse(data.metadata);
    if (
      typeof data.actorId !== "string" ||
      typeof data.action !== "string" ||
      !(data.createdAt instanceof Timestamp) ||
      !metadata.success
    ) {
      throw new FirestoreServiceError("failed-precondition", "A request audit event is invalid.");
    }
    return {
      id: event.id,
      actorId: data.actorId,
      action: data.action,
      createdAt: data.createdAt.toDate().toISOString(),
      metadata: metadata.data,
    };
  });
}
