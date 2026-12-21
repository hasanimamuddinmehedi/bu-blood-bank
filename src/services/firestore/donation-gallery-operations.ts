import { randomUUID } from "node:crypto";
import {
  Timestamp,
  type DocumentSnapshot,
  type Firestore,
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
import { firestoreDonationRecordSchema } from "./donation-schemas.ts";
import {
  donationGalleryIdSchema,
  donationGalleryInputSchema,
  firestoreDonationGalleryPhotoSchema,
  type FirestoreDonationGalleryPhoto,
} from "./donation-gallery-schemas.ts";
import {
  firestoreDonorProfileSchema,
  firestoreUidSchema,
} from "./profile-schemas.ts";
import type { FirebaseFirestoreActor } from "./actor-context";

const approvedMemberProfileSchema = z.object({
  membershipStatus: z.enum(["pending", "approved", "rejected", "suspended"]),
}).passthrough();

function requireApprovedMember(actor: FirebaseFirestoreActor) {
  const uid = firestoreUidSchema.safeParse(actor.uid);
  if (!uid.success || !z.string().email().safeParse(actor.email).success
    || actor.emailVerified !== true) {
    throw new FirestoreServiceError("unauthenticated", "A verified member session is required.");
  }
  if (actor.membershipStatus !== "approved") {
    throw new FirestoreServiceError("permission-denied", "Approved membership is required.");
  }
}

function galleryReference(db: Firestore, galleryId: string) {
  return db.collection(FIRESTORE_COLLECTIONS.donationGallery).doc(galleryId);
}

function parseGalleryPhoto(
  snapshot: DocumentSnapshot,
): FirestoreDonationGalleryPhoto {
  const photo = parseFirestoreDocument(
    snapshot,
    firestoreDonationGalleryPhotoSchema,
    FIRESTORE_COLLECTIONS.donationGallery,
  );
  const validPath = new RegExp(
    `^${photo.userId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}/${snapshot.id}\\.(jpg|png|webp)$`,
  );
  if (!validPath.test(photo.storagePath)) {
    throw new FirestoreServiceError(
      "failed-precondition",
      "The gallery photo reference is invalid.",
    );
  }
  return { ...photo, id: snapshot.id, donationDate: null };
}

async function assertVisibleDonor(
  db: Firestore,
  actor: FirebaseFirestoreActor,
  targetUid: string,
) {
  const uid = firestoreUidSchema.safeParse(targetUid);
  if (!uid.success) {
    throw new FirestoreServiceError("invalid-argument", "The member ID is invalid.");
  }
  const [userSnapshot, donorSnapshot] = await Promise.all([
    db.collection(FIRESTORE_COLLECTIONS.users).doc(uid.data).get(),
    db.collection(FIRESTORE_COLLECTIONS.donorProfiles).doc(uid.data).get(),
  ]);
  const profile = parseFirestoreDocument(
    userSnapshot,
    approvedMemberProfileSchema,
    FIRESTORE_COLLECTIONS.users,
  );
  const donor = parseFirestoreDocument(
    donorSnapshot,
    firestoreDonorProfileSchema,
    FIRESTORE_COLLECTIONS.donorProfiles,
  );
  if (
    profile.membershipStatus !== "approved" ||
    (donor.availabilityStatus === "hidden" && actor.uid !== uid.data)
  ) {
    throw new FirestoreServiceError("not-found", "The shared gallery is unavailable.");
  }
  return uid.data;
}

async function validateImage(file: File) {
  const extension = await getValidatedImageExtension(file, 5 * 1024 * 1024);
  if (!extension) {
    throw new FirestoreServiceError(
      "invalid-argument",
      "Gallery photos must be JPEG, PNG, or WebP and no larger than 5 MB.",
    );
  }
  return extension;
}

export async function listFirestoreDonationGallery(
  db: Firestore,
  actor: FirebaseFirestoreActor,
  targetUid: string,
): Promise<FirestoreDonationGalleryPhoto[]> {
  requireApprovedMember(actor);
  const uid = await assertVisibleDonor(db, actor, targetUid);
  return withFirestoreErrors(async () => {
    const snapshot = await db.collection(FIRESTORE_COLLECTIONS.donationGallery)
      .where("userId", "==", uid)
      .orderBy("createdAt", "desc")
      .limit(100)
      .get();
    const photos = snapshot.docs.map(parseGalleryPhoto);
    const linkedIds = photos.flatMap((photo) => photo.donationId ? [photo.donationId] : []);
    const linkedRecords = linkedIds.length
      ? await db.getAll(...linkedIds.map((id) =>
        db.collection(FIRESTORE_COLLECTIONS.donationRecords).doc(id),
      ))
      : [];
    const dateByDonationId = new Map<string, string>();
    for (const recordSnapshot of linkedRecords) {
      if (!recordSnapshot.exists) continue;
      const record = parseFirestoreDocument(
        recordSnapshot,
        firestoreDonationRecordSchema,
        FIRESTORE_COLLECTIONS.donationRecords,
      );
      if (record.userId !== uid) {
        throw new FirestoreServiceError(
          "failed-precondition",
          "A gallery photo references a donation owned by another member.",
        );
      }
      if (record.verificationStatus === "approved") {
        dateByDonationId.set(recordSnapshot.id, record.donationDate);
      }
    }
    return photos.map((photo) => ({
      ...photo,
      donationDate: photo.donationId
        ? dateByDonationId.get(photo.donationId) ?? null
        : null,
    }));
  });
}

export async function addFirestoreDonationGalleryPhoto(
  db: Firestore,
  bucket: Bucket,
  actor: FirebaseFirestoreActor,
  input: unknown,
  file: File,
): Promise<FirestoreDonationGalleryPhoto> {
  requireApprovedMember(actor);
  const parsedInput = donationGalleryInputSchema.safeParse(input);
  if (!parsedInput.success) {
    throw new FirestoreServiceError("invalid-argument", "Confirm the gallery sharing details.");
  }
  const extension = await validateImage(file);
  const photoId = randomUUID();
  const storagePath = `${actor.uid}/${photoId}.${extension}`;
  const reference = galleryReference(db, photoId);
  const now = Timestamp.now();
  const photo = {
    userId: actor.uid,
    donationId: parsedInput.data.donationId,
    storagePath,
    caption: parsedInput.data.caption || null,
    createdAt: now,
    isPublic: true as const,
    shareConsent: true as const,
    shareConsentAt: now,
  };
  const buffer = Buffer.from(await file.arrayBuffer());
  try {
    await withFirestoreErrors(() =>
      bucket.file(`donation-gallery/${storagePath}`).save(buffer, {
        resumable: false,
        preconditionOpts: { ifGenerationMatch: 0 },
        metadata: {
          contentType: file.type,
          cacheControl: "private, no-store",
          metadata: {
            ownerUid: actor.uid,
            galleryId: photoId,
            shareConsent: "true",
          },
        },
      }),
    );
  } catch (error) {
    await removeOrphanedPhoto(bucket, storagePath);
    throw error;
  }

  try {
    await withFirestoreErrors(() => db.runTransaction(async (transaction) => {
      const donorReference = db.collection(FIRESTORE_COLLECTIONS.donorProfiles).doc(actor.uid);
      const donorSnapshot = await transaction.get(donorReference);
      parseFirestoreDocument(
        donorSnapshot,
        firestoreDonorProfileSchema,
        FIRESTORE_COLLECTIONS.donorProfiles,
      );
      if (parsedInput.data.donationId) {
        const donationReference = db.collection(FIRESTORE_COLLECTIONS.donationRecords)
          .doc(parsedInput.data.donationId);
        const donationSnapshot = await transaction.get(donationReference);
        const donation = parseFirestoreDocument(
          donationSnapshot,
          firestoreDonationRecordSchema,
          FIRESTORE_COLLECTIONS.donationRecords,
        );
        if (
          donation.userId !== actor.uid ||
          donation.verificationStatus !== "approved"
        ) {
          throw new FirestoreServiceError(
            "permission-denied",
            "Only your verified donations can be linked to a gallery photo.",
          );
        }
      }
      transaction.create(reference, photo);
    }));
  } catch (error) {
    await removeOrphanedPhoto(bucket, storagePath);
    throw error;
  }
  return { ...photo, id: photoId, donationDate: null };
}

async function removeOrphanedPhoto(bucket: Bucket, storagePath: string) {
  try {
    await bucket.file(`donation-gallery/${storagePath}`).delete({ ignoreNotFound: true });
  } catch {
    throw new FirestoreServiceError(
      "failed-precondition",
      "The gallery photo could not be removed after a failed save. Operator cleanup is required.",
    );
  }
}

export async function deleteFirestoreDonationGalleryPhoto(
  db: Firestore,
  bucket: Bucket,
  actor: FirebaseFirestoreActor,
  galleryId: string,
) {
  requireApprovedMember(actor);
  const id = donationGalleryIdSchema.safeParse(galleryId);
  if (!id.success) {
    throw new FirestoreServiceError("invalid-argument", "The gallery item could not be identified.");
  }
  const reference = galleryReference(db, id.data);
  const snapshot = await withFirestoreErrors(() => reference.get());
  const photo = parseGalleryPhoto(snapshot);
  if (photo.userId !== actor.uid) {
    throw new FirestoreServiceError("permission-denied", "You can remove only your own gallery photos.");
  }
  await withFirestoreErrors(() =>
    bucket.file(`donation-gallery/${photo.storagePath}`).delete({ ignoreNotFound: true }),
  );
  await withFirestoreErrors(() => reference.delete());
}

export async function downloadFirestoreDonationGalleryPhoto(
  db: Firestore,
  bucket: Bucket,
  actor: FirebaseFirestoreActor,
  targetUid: string,
  galleryId: string,
) {
  requireApprovedMember(actor);
  const uid = await assertVisibleDonor(db, actor, targetUid);
  const id = donationGalleryIdSchema.safeParse(galleryId);
  if (!id.success) {
    throw new FirestoreServiceError("invalid-argument", "The gallery photo is invalid.");
  }
  const snapshot = await withFirestoreErrors(() => galleryReference(db, id.data).get());
  const photo = parseGalleryPhoto(snapshot);
  if (photo.userId !== uid) {
    throw new FirestoreServiceError("not-found", "The gallery photo is unavailable.");
  }
  const [buffer] = await withFirestoreErrors(() =>
    bucket.file(`donation-gallery/${photo.storagePath}`).download(),
  );
  const extension = photo.storagePath.split(".").at(-1);
  const contentType = extension === "jpg"
    ? "image/jpeg"
    : extension === "png"
      ? "image/png"
      : "image/webp";
  return { buffer, contentType, filename: `shared-donation-${photo.id}.${extension}` };
}
