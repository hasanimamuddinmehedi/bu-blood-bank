import { createHash } from "node:crypto";
import {
  FieldPath,
  Timestamp,
  type DocumentSnapshot,
  type Firestore,
  type QueryDocumentSnapshot,
} from "firebase-admin/firestore";
import type { Bucket } from "@google-cloud/storage";
import { z } from "zod";
import { FIRESTORE_COLLECTIONS } from "../../lib/firebase/collections.ts";
import { parseFirestoreDocument } from "../../lib/firebase/converters.ts";
import {
  FirestoreServiceError,
  withFirestoreErrors,
} from "../../lib/firebase/firestore-errors.ts";
import { getValidatedImageExtension } from "../../lib/storage/validate-image.ts";
import { getNotificationBengaliCopy } from "./notification-copy.ts";
import { stageFirestoreNotificationEmailOutbox } from "./notification-operations.ts";
import {
  firestoreDonorProfileSchema,
  firestoreUidSchema,
} from "./profile-schemas.ts";
import {
  donationRecordIdSchema,
  donationProofSchema,
  donationReviewInputSchema,
  donationSubmissionKeySchema,
  donationSubmissionInputSchema,
  firestoreDonationRecordSchema,
  donationVerificationStatusSchema,
  type FirestoreDonationRecord,
} from "./donation-schemas.ts";
import type { FirebaseFirestoreActor } from "./actor-context";

const adminRoles = new Set(["admin", "super_admin"]);
const maxPageSize = 100;
const signedProofLifetimeMs = 5 * 60 * 1000;

function requireVerifiedActor(actor: FirebaseFirestoreActor) {
  const uid = firestoreUidSchema.safeParse(actor.uid);
  const email = z.string().email().safeParse(actor.email);
  if (!uid.success || !email.success || actor.emailVerified !== true) {
    throw new FirestoreServiceError(
      "unauthenticated",
      "A verified member session is required.",
    );
  }
}

function requireApprovedMember(actor: FirebaseFirestoreActor) {
  requireVerifiedActor(actor);
  if (actor.membershipStatus !== "approved") {
    throw new FirestoreServiceError(
      "permission-denied",
      "An approved membership is required for this operation.",
    );
  }
}

function requireAdmin(actor: FirebaseFirestoreActor) {
  requireVerifiedActor(actor);
  if (!adminRoles.has(actor.role) || actor.membershipStatus !== "approved") {
    throw new FirestoreServiceError(
      "permission-denied",
      "Administrator access is required for this operation.",
    );
  }
}

function getRecordReference(db: Firestore, donationId: string) {
  return db.collection(FIRESTORE_COLLECTIONS.donationRecords).doc(donationId);
}

function getNotificationReference(db: Firestore, recipientUid: string, dedupeKey: string) {
  const notificationId = createHash("sha256").update(dedupeKey).digest("hex");
  return db.collection(FIRESTORE_COLLECTIONS.notifications).doc(recipientUid)
    .collection("items").doc(notificationId);
}

async function transactionDonationNotifications(
  transaction: FirebaseFirestore.Transaction,
  db: Firestore,
  notifications: Array<{
    recipientUid: string;
    title: string;
    message: string;
    dedupeKey: string;
    donationId: string;
  }>,
) {
  const notificationRefs = notifications.map(({ recipientUid, dedupeKey }) =>
    getNotificationReference(db, recipientUid, dedupeKey),
  );
  const preferenceRefs = notifications.map(({ recipientUid }) =>
    db.collection(FIRESTORE_COLLECTIONS.notificationPreferences).doc(recipientUid),
  );
  const recipientRefs = notifications.map(({ recipientUid }) =>
    db.collection(FIRESTORE_COLLECTIONS.users).doc(recipientUid),
  );
  const snapshots = await Promise.all([
    ...notificationRefs.map((ref) => transaction.get(ref)),
    ...preferenceRefs.map((ref) => transaction.get(ref)),
    ...recipientRefs.map((ref) => transaction.get(ref)),
  ]);
  const recipientSnapshots = snapshots.slice(
    notificationRefs.length + preferenceRefs.length,
  );
  const now = Timestamp.now();
  notifications.forEach((notification, index) => {
    if (snapshots[index].exists) return;
    const preference = snapshots[notificationRefs.length + index].data();
    if (
      preference &&
      ((preference.inAppEnabled !== undefined &&
        typeof preference.inAppEnabled !== "boolean") ||
        (preference.emailEnabled !== undefined &&
          typeof preference.emailEnabled !== "boolean") ||
        (preference.donationEnabled !== undefined &&
          typeof preference.donationEnabled !== "boolean") ||
        (preference.locale !== undefined &&
          preference.locale !== "en" &&
          preference.locale !== "bn"))
    ) {
      throw new FirestoreServiceError(
        "failed-precondition",
        "The recipient's notification preferences are invalid.",
      );
    }
    const normalizedPreferences = {
      locale: preference?.locale === "bn" ? "bn" as const : "en" as const,
      inAppEnabled: preference?.inAppEnabled !== false,
      emailEnabled: preference?.emailEnabled === true,
      bloodRequestEnabled: preference?.bloodRequestEnabled !== false,
      donationEnabled: preference?.donationEnabled !== false,
      communityEnabled: preference?.communityEnabled !== false,
    };
    const bengaliCopy = getNotificationBengaliCopy("donation", notification.title);
    transaction.create(notificationRefs[index], {
      userId: notification.recipientUid,
      title: notification.title,
      titleBn: bengaliCopy.titleBn,
      message: notification.message,
      messageBn: bengaliCopy.messageBn,
      type: "donation",
      relatedEntityType: "donation",
      relatedEntityId: notification.donationId,
      dedupeKey: notification.dedupeKey,
      metadata: {},
      isRead: false,
      readAt: null,
      isDismissed: !normalizedPreferences.inAppEnabled
        || !normalizedPreferences.donationEnabled,
      createdAt: now,
      expiresAt: Timestamp.fromMillis(now.toMillis() + 30 * 24 * 60 * 60 * 1000),
    });
    stageFirestoreNotificationEmailOutbox(transaction, db, {
      recipientUid: notification.recipientUid,
      notificationId: notificationRefs[index].id,
      notificationType: "donation",
      recipient: recipientSnapshots[index].data(),
      preferences: normalizedPreferences,
      now,
    });
  });
}

function parseRecord(snapshot: DocumentSnapshot): FirestoreDonationRecord {
  const record = parseFirestoreDocument(
    snapshot,
    firestoreDonationRecordSchema,
    FIRESTORE_COLLECTIONS.donationRecords,
  );
  const extensionByContentType = {
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
  } as const;
  const proofPathPrefix = `${record.userId}/${snapshot.id}-`;
  const proofObjectName = record.proof.storagePath.startsWith(proofPathPrefix)
    ? record.proof.storagePath.slice(proofPathPrefix.length)
    : "";
  const expectedSuffix = `.${extensionByContentType[record.proof.contentType]}`;
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$/.test(proofObjectName) ||
    !proofObjectName.endsWith(expectedSuffix)
  ) {
    throw new FirestoreServiceError(
      "failed-precondition",
      "The donation proof reference is invalid.",
    );
  }
  return { ...record, id: snapshot.id };
}

function parsePageOptions(options: { limit?: number; after?: string }) {
  const limit = z.number().int().min(1).max(maxPageSize).default(25).safeParse(options.limit);
  const cursor = options.after === undefined
    ? undefined
    : donationRecordIdSchema.safeParse(options.after);
  if (!limit.success || (cursor && !cursor.success)) {
    throw new FirestoreServiceError(
      "invalid-argument",
      "The donation page options are invalid.",
    );
  }
  return { limit: limit.data, cursor: cursor?.success ? cursor.data : undefined };
}

async function getCursorSnapshot(
  db: Firestore,
  donationId: string | undefined,
  ownerUid?: string,
  verificationStatus?: string,
) {
  if (!donationId) return undefined;
  const snapshot = await getRecordReference(db, donationId).get();
  if (
    !snapshot.exists ||
    (ownerUid && snapshot.get("userId") !== ownerUid) ||
    (verificationStatus &&
      snapshot.get("verificationStatus") !== verificationStatus)
  ) {
    throw new FirestoreServiceError(
      "invalid-argument",
      "The donation page cursor is no longer available.",
    );
  }
  return snapshot;
}

function getPage<T extends { id: string }>(
  snapshots: QueryDocumentSnapshot[],
  limit: number,
  parse: (snapshot: QueryDocumentSnapshot) => T,
) {
  const page = snapshots.slice(0, limit);
  return {
    records: page.map(parse),
    nextCursor: snapshots.length > limit ? page.at(-1)?.id ?? null : null,
  };
}

async function validateProof(file: File) {
  const extension = await getValidatedImageExtension(file, 5 * 1024 * 1024);
  if (!extension) {
    throw new FirestoreServiceError(
      "invalid-argument",
      "Proof must be a JPEG, PNG, or WebP image no larger than 5 MB.",
    );
  }
  return extension;
}

async function removeOrphanedProof(bucket: Bucket, storagePath: string) {
  try {
    await bucket.file(storagePath).delete({ ignoreNotFound: true });
  } catch {
    throw new FirestoreServiceError(
      "failed-precondition",
      "Donation submission failed and the uploaded private proof could not be removed. Operator cleanup is required.",
    );
  }
}

export async function submitFirestoreDonation(
  db: Firestore,
  bucket: Bucket,
  actor: FirebaseFirestoreActor,
  input: unknown,
  proofFile: File,
  submissionKey?: unknown,
): Promise<FirestoreDonationRecord> {
  requireApprovedMember(actor);
  const parsedInput = donationSubmissionInputSchema.safeParse(input);
  if (!parsedInput.success) {
    throw new FirestoreServiceError(
      "invalid-argument",
      "The donation details are invalid.",
    );
  }
  const extension = await validateProof(proofFile);
  const parsedKey = donationSubmissionKeySchema.safeParse(
    submissionKey ?? crypto.randomUUID(),
  );
  if (!parsedKey.success) {
    throw new FirestoreServiceError(
      "invalid-argument",
      "The donation submission key is invalid.",
    );
  }
  const buffer = Buffer.from(await proofFile.arrayBuffer());
  const proofDigest = createHash("sha256").update(buffer).digest("hex");
  const requestDigest = createHash("sha256").update(JSON.stringify({
    ...parsedInput.data,
    proofDigest,
  })).digest("hex");

  const donorReference = db
    .collection(FIRESTORE_COLLECTIONS.donorProfiles)
    .doc(actor.uid);
  const donorSnapshot = await withFirestoreErrors(() => donorReference.get());
  parseFirestoreDocument(
    donorSnapshot,
    firestoreDonorProfileSchema,
    FIRESTORE_COLLECTIONS.donorProfiles,
  );
  const adminSnapshot = await withFirestoreErrors(() =>
    db.collection(FIRESTORE_COLLECTIONS.users)
      .where("role", "in", ["admin", "super_admin"])
      .limit(50)
      .get(),
  );
  const adminIds = adminSnapshot.docs.map(({ id }) => id);

  const donationReference = db
    .collection(FIRESTORE_COLLECTIONS.donationRecords)
    .doc();
  const submissionReference = db
    .collection(FIRESTORE_COLLECTIONS.donationSubmissionKeys)
    .doc(createHash("sha256").update(`${actor.uid}:${parsedKey.data}`).digest("hex"));
  const existingSubmission = await withFirestoreErrors(() => submissionReference.get());
  if (existingSubmission.exists) {
    const submission = existingSubmission.data();
    if (
      submission?.userId !== actor.uid ||
      submission?.requestDigest !== requestDigest ||
      typeof submission?.donationId !== "string"
    ) {
      throw new FirestoreServiceError(
        "failed-precondition",
        "This donation submission key was already used for different details.",
      );
    }
    const existingDonation = await withFirestoreErrors(() =>
      db.collection(FIRESTORE_COLLECTIONS.donationRecords).doc(submission.donationId).get(),
    );
    const record = parseRecord(existingDonation);
    if (record.userId !== actor.uid) {
      throw new FirestoreServiceError(
        "failed-precondition",
        "The existing donation submission does not belong to this member.",
      );
    }
    return record;
  }
  const storagePath =
    `${actor.uid}/${donationReference.id}-${crypto.randomUUID()}.${extension}`;

  try {
    await withFirestoreErrors(() =>
      bucket.file(`donation-proofs/${storagePath}`).save(buffer, {
        resumable: false,
        preconditionOpts: { ifGenerationMatch: 0 },
        metadata: {
          contentType: proofFile.type,
          cacheControl: "private, no-store",
          metadata: {
            ownerUid: actor.uid,
            donationId: donationReference.id,
          },
        },
      }),
    );
  } catch (error) {
    await removeOrphanedProof(bucket, `donation-proofs/${storagePath}`);
    throw error;
  }

  try {
    const submission = await db.runTransaction(async (transaction) => {
      const currentSubmission = await transaction.get(submissionReference);
      if (currentSubmission.exists) {
        const existing = currentSubmission.data();
        if (
          existing?.userId !== actor.uid ||
          existing?.requestDigest !== requestDigest ||
          typeof existing?.donationId !== "string"
        ) {
          throw new FirestoreServiceError(
            "failed-precondition",
            "This donation submission key was already used for different details.",
          );
        }
        const existingDonation = await transaction.get(
          db.collection(FIRESTORE_COLLECTIONS.donationRecords).doc(existing.donationId),
        );
        const record = parseRecord(existingDonation);
        if (record.userId !== actor.uid) {
          throw new FirestoreServiceError(
            "failed-precondition",
            "The existing donation submission does not belong to this member.",
          );
        }
        return { record, duplicate: true };
      }
      const currentDonor = await transaction.get(donorReference);
      parseFirestoreDocument(
        currentDonor,
        firestoreDonorProfileSchema,
        FIRESTORE_COLLECTIONS.donorProfiles,
      );
      const now = Timestamp.now();
      const nextRecord = {
        userId: actor.uid,
        donationDate: parsedInput.data.donationDate,
        donationLocation: parsedInput.data.donationLocation,
        donationType: parsedInput.data.donationType,
        description: parsedInput.data.description || null,
        proof: {
          storagePath,
          contentType: donationProofSchema.shape.contentType.parse(proofFile.type),
          sizeBytes: proofFile.size,
        },
        verificationStatus: "pending" as const,
        verifiedBy: null,
        verificationDate: null,
        adminNote: null,
        createdAt: now,
        updatedAt: now,
      };
      await transactionDonationNotifications(transaction, db, [
        {
          recipientUid: actor.uid,
          title: "Donation received",
          message: "Your donation record was submitted for verification.",
          dedupeKey: `donation-submitted:${donationReference.id}:${actor.uid}`,
          donationId: donationReference.id,
        },
        ...adminIds.map((recipientUid) => ({
          recipientUid,
          title: "New donation awaiting verification",
          message: "A member submitted a donation record for review.",
          dedupeKey: `donation-review-queue:${donationReference.id}:${recipientUid}`,
          donationId: donationReference.id,
        })),
      ]);
      transaction.create(donationReference, nextRecord);
      transaction.create(submissionReference, {
        userId: actor.uid,
        donationId: donationReference.id,
        requestDigest,
        createdAt: now,
      });
      return {
        record: { ...nextRecord, id: donationReference.id },
        duplicate: false,
      };
    });
    if (submission.duplicate) {
      await removeOrphanedProof(bucket, `donation-proofs/${storagePath}`);
    }
    return submission.record;
  } catch (error) {
    await removeOrphanedProof(bucket, `donation-proofs/${storagePath}`);
    throw error;
  }
}

export async function getFirestoreDonationHistory(
  db: Firestore,
  actor: FirebaseFirestoreActor,
  options: { limit?: number; after?: string } = {},
) {
  requireApprovedMember(actor);
  const { limit, cursor } = parsePageOptions(options);
  return withFirestoreErrors(async () => {
    const donations = db.collection(FIRESTORE_COLLECTIONS.donationRecords);
    let query = donations
      .where("userId", "==", actor.uid)
      .orderBy("donationDate", "desc")
      .orderBy(FieldPath.documentId(), "desc");
    const cursorSnapshot = await getCursorSnapshot(db, cursor, actor.uid);
    if (cursorSnapshot) query = query.startAfter(cursorSnapshot);
    const result = await query.limit(limit + 1).get();
    return getPage(result.docs, limit, parseRecord);
  });
}

export async function getAdminFirestoreDonationHistory(
  db: Firestore,
  actor: FirebaseFirestoreActor,
  targetUid: string,
  options: { limit?: number; after?: string } = {},
) {
  requireAdmin(actor);
  const uid = firestoreUidSchema.safeParse(targetUid);
  if (!uid.success) {
    throw new FirestoreServiceError("invalid-argument", "The member ID is invalid.");
  }
  const { limit, cursor } = parsePageOptions(options);
  return withFirestoreErrors(async () => {
    const donations = db.collection(FIRESTORE_COLLECTIONS.donationRecords);
    let query = donations
      .where("userId", "==", uid.data)
      .orderBy("donationDate", "desc")
      .orderBy(FieldPath.documentId(), "desc");
    const cursorSnapshot = await getCursorSnapshot(db, cursor, uid.data);
    if (cursorSnapshot) query = query.startAfter(cursorSnapshot);
    const result = await query.limit(limit + 1).get();
    return getPage(result.docs, limit, parseRecord);
  });
}

export async function listPendingFirestoreDonations(
  db: Firestore,
  actor: FirebaseFirestoreActor,
  options: { limit?: number; after?: string } = {},
) {
  return listAdminFirestoreDonations(db, actor, {
    ...options,
    status: "pending",
  });
}

export async function listAdminFirestoreDonations(
  db: Firestore,
  actor: FirebaseFirestoreActor,
  options: {
    status: "pending" | "approved" | "rejected";
    limit?: number;
    after?: string;
    createdAfter?: Date;
    createdBefore?: Date;
  },
) {
  requireAdmin(actor);
  const status = donationVerificationStatusSchema.safeParse(options.status);
  const validDate = (date: Date | undefined) =>
    date === undefined || (date instanceof Date && !Number.isNaN(date.getTime()));
  if (
    !status.success ||
    !validDate(options.createdAfter) ||
    !validDate(options.createdBefore) ||
    (options.createdAfter && options.createdBefore &&
      options.createdAfter > options.createdBefore)
  ) {
    throw new FirestoreServiceError(
      "invalid-argument",
      "The donation verification filters are invalid.",
    );
  }
  const { limit, cursor } = parsePageOptions(options);
  return withFirestoreErrors(async () => {
    const donations = db.collection(FIRESTORE_COLLECTIONS.donationRecords);
    let query = donations.where("verificationStatus", "==", status.data);
    if (options.createdAfter) {
      query = query.where("createdAt", ">=", Timestamp.fromDate(options.createdAfter));
    }
    if (options.createdBefore) {
      query = query.where("createdAt", "<=", Timestamp.fromDate(options.createdBefore));
    }
    query = query.orderBy("createdAt", "asc")
      .orderBy(FieldPath.documentId(), "asc");
    const cursorSnapshot = await getCursorSnapshot(db, cursor, undefined, status.data);
    if (cursorSnapshot) query = query.startAfter(cursorSnapshot);
    const result = await query.limit(limit + 1).get();
    return getPage(result.docs, limit, parseRecord);
  });
}

export async function getFirestoreDonation(
  db: Firestore,
  actor: FirebaseFirestoreActor,
  donationId: string,
): Promise<FirestoreDonationRecord> {
  requireApprovedMember(actor);
  const id = donationRecordIdSchema.safeParse(donationId);
  if (!id.success) {
    throw new FirestoreServiceError("invalid-argument", "The donation ID is invalid.");
  }

  return withFirestoreErrors(async () => {
    const snapshot = await getRecordReference(db, id.data).get();
    const donation = parseRecord(snapshot);
    if (donation.userId !== actor.uid && !adminRoles.has(actor.role)) {
      throw new FirestoreServiceError(
        "permission-denied",
        "This donation record is not available to the current member.",
      );
    }
    if (adminRoles.has(actor.role) && actor.membershipStatus !== "approved") {
      throw new FirestoreServiceError(
        "permission-denied",
        "Administrator access is required for this operation.",
      );
    }
    return donation;
  });
}

export async function reviewFirestoreDonation(
  db: Firestore,
  actor: FirebaseFirestoreActor,
  donationId: string,
  input: unknown,
): Promise<FirestoreDonationRecord> {
  requireAdmin(actor);
  const id = donationRecordIdSchema.safeParse(donationId);
  if (!id.success) {
    throw new FirestoreServiceError("invalid-argument", "The donation ID is invalid.");
  }
  const review = donationReviewInputSchema.safeParse(input);
  if (!review.success) {
    throw new FirestoreServiceError(
      "invalid-argument",
      "The donation review details are invalid.",
    );
  }

  return withFirestoreErrors(async () => {
    const donationReference = getRecordReference(db, id.data);
    const auditReference = db.collection(FIRESTORE_COLLECTIONS.auditLogs).doc();
    return db.runTransaction(async (transaction) => {
      const currentSnapshot = await transaction.get(donationReference);
      const current = parseRecord(currentSnapshot);
      if (current.userId === actor.uid) {
        throw new FirestoreServiceError(
          "permission-denied",
          "Administrators cannot review their own donation records.",
        );
      }
      if (current.verificationStatus !== "pending") {
        throw new FirestoreServiceError(
          "failed-precondition",
          "Only pending donation records can be reviewed.",
        );
      }
      const donorReference = db
        .collection(FIRESTORE_COLLECTIONS.donorProfiles)
        .doc(current.userId);
      const donorSnapshot = await transaction.get(donorReference);
      const donor = parseFirestoreDocument(
        donorSnapshot,
        firestoreDonorProfileSchema,
        FIRESTORE_COLLECTIONS.donorProfiles,
      );
      const reviewedAt = Timestamp.now();
      const adminNote = review.data.note || null;
      const updatedRecord = {
        ...current,
        verificationStatus: review.data.status,
        verifiedBy: actor.uid,
        verificationDate: reviewedAt,
        adminNote,
        updatedAt: reviewedAt,
      };

      await transactionDonationNotifications(transaction, db, [{
        recipientUid: current.userId,
        title: review.data.status === "approved" ? "Donation approved" : "Donation not approved",
        message: review.data.status === "approved"
          ? "Your donation record was approved."
          : "Your donation record was not approved. Review the details in your donation history.",
        dedupeKey: `donation-reviewed:${id.data}:${review.data.status}`,
        donationId: id.data,
      }]);
      transaction.update(donationReference, {
        verificationStatus: updatedRecord.verificationStatus,
        verifiedBy: updatedRecord.verifiedBy,
        verificationDate: updatedRecord.verificationDate,
        adminNote: updatedRecord.adminNote,
        updatedAt: updatedRecord.updatedAt,
      });
      if (
        review.data.status === "approved" &&
        (!donor.lastDonationDate ||
          current.donationDate > donor.lastDonationDate)
      ) {
        transaction.update(donorReference, {
          lastDonationDate: current.donationDate,
          updatedAt: reviewedAt,
        });
      }
      transaction.create(auditReference, {
        actorId: actor.uid,
        action: "donation_record_reviewed",
        entityType: "donation_record",
        entityId: id.data,
        metadata: {
          previousStatus: current.verificationStatus,
          verificationStatus: review.data.status,
          hasAdminNote: Boolean(adminNote),
        },
        createdAt: reviewedAt,
      });
      return updatedRecord;
    });
  });
}

export async function getFirestoreDonationProofUrl(
  db: Firestore,
  bucket: Bucket,
  actor: FirebaseFirestoreActor,
  donationId: string,
): Promise<string> {
  const donation = await getFirestoreDonation(db, actor, donationId);
  const [url] = await withFirestoreErrors(() =>
    bucket.file(`donation-proofs/${donation.proof.storagePath}`).getSignedUrl({
      action: "read",
      expires: Date.now() + signedProofLifetimeMs,
      responseDisposition: `attachment; filename="donation-proof-${donation.id}.${donation.proof.contentType.split("/")[1]}"`,
    }),
  );
  return url;
}

export async function getFirestoreDonationProofUrls(
  db: Firestore,
  bucket: Bucket,
  actor: FirebaseFirestoreActor,
  donationIds: string[],
): Promise<Record<string, string>> {
  requireApprovedMember(actor);
  const ids = z.array(donationRecordIdSchema).max(maxPageSize).safeParse(donationIds);
  if (!ids.success) {
    throw new FirestoreServiceError(
      "invalid-argument",
      "The donation proof request is invalid.",
    );
  }
  if (ids.data.length === 0) return {};

  return withFirestoreErrors(async () => {
    const snapshots = await db.getAll(
      ...ids.data.map((id) => getRecordReference(db, id)),
    );
    const records = snapshots.map(parseRecord);
    if (records.some((record) =>
      record.userId !== actor.uid && !adminRoles.has(actor.role)
    )) {
      throw new FirestoreServiceError(
        "permission-denied",
        "One or more donation proofs are not available to the current member.",
      );
    }
    const entries = await Promise.all(records.map(async (record) => {
      const [url] = await bucket.file(
        `donation-proofs/${record.proof.storagePath}`,
      ).getSignedUrl({
        action: "read",
        expires: Date.now() + signedProofLifetimeMs,
        responseDisposition:
          `attachment; filename="donation-proof-${record.id}.${record.proof.contentType.split("/")[1]}"`,
      });
      return [record.id, url] as const;
    }));
    return Object.fromEntries(entries);
  });
}
