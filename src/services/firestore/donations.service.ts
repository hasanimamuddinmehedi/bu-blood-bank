import "server-only";

import { getFirebaseAdminFirestore, getFirebaseAdminStorageBucket } from "@/lib/firebase/admin";
import { FirestoreServiceError } from "@/lib/firebase/firestore-errors";
import { getCurrentFirebaseFirestoreActor } from "./actor-context";
import {
  addFirestoreDonationGalleryPhoto,
  deleteFirestoreDonationGalleryPhoto,
  downloadFirestoreDonationGalleryPhoto as downloadDonationGalleryPhoto,
  listFirestoreDonationGallery,
} from "./donation-gallery-operations";
import {
  getAdminFirestoreDonationHistory,
  getFirestoreDonation,
  getFirestoreDonationHistory,
  getFirestoreDonationProofUrl,
  listAdminFirestoreDonations,
  listPendingFirestoreDonations,
  reviewFirestoreDonation,
  submitFirestoreDonation,
} from "./donation-operations";

export async function submitMyFirestoreDonation(
  input: unknown,
  proof: File,
  submissionKey?: unknown,
) {
  const actor = await getCurrentFirebaseFirestoreActor();
  return submitFirestoreDonation(
    getFirebaseAdminFirestore(),
    getFirebaseAdminStorageBucket(),
    actor,
    input,
    proof,
    submissionKey,
  );
}

export async function getMyFirestoreDonationHistory(options?: {
  limit?: number;
  after?: string;
}) {
  const actor = await getCurrentFirebaseFirestoreActor();
  return getFirestoreDonationHistory(
    getFirebaseAdminFirestore(),
    actor,
    options,
  );
}

export async function getAdminFirestoreDonationHistoryForMember(
  targetUid: string,
  options?: { limit?: number; after?: string },
) {
  const actor = await getCurrentFirebaseFirestoreActor();
  return getAdminFirestoreDonationHistory(
    getFirebaseAdminFirestore(),
    actor,
    targetUid,
    options,
  );
}

export async function getPendingFirestoreDonations(options?: {
  limit?: number;
  after?: string;
}) {
  const actor = await getCurrentFirebaseFirestoreActor();
  return listPendingFirestoreDonations(
    getFirebaseAdminFirestore(),
    actor,
    options,
  );
}

export async function getAdminFirestoreDonationQueue(options: {
  status: "pending" | "approved" | "rejected";
  limit?: number;
  after?: string;
  createdAfter?: Date;
  createdBefore?: Date;
}) {
  const actor = await getCurrentFirebaseFirestoreActor();
  const page = await listAdminFirestoreDonations(
    getFirebaseAdminFirestore(),
    actor,
    options,
  );
  const proofUrls = Object.fromEntries(
    page.records.map(({ id }) => [
      id,
      `/api/admin/donations/${encodeURIComponent(id)}/proof`,
    ]),
  );
  return { ...page, proofUrls };
}

export async function getFirestoreDonationDetails(donationId: string) {
  const actor = await getCurrentFirebaseFirestoreActor();
  return getFirestoreDonation(
    getFirebaseAdminFirestore(),
    actor,
    donationId,
  );
}

export async function reviewFirestoreDonationRecord(
  donationId: string,
  input: unknown,
) {
  const actor = await getCurrentFirebaseFirestoreActor();
  return reviewFirestoreDonation(
    getFirebaseAdminFirestore(),
    actor,
    donationId,
    input,
  );
}

export async function getFirestoreDonationProofDownloadUrl(
  donationId: string,
) {
  const actor = await getCurrentFirebaseFirestoreActor();
  return getFirestoreDonationProofUrl(
    getFirebaseAdminFirestore(),
    getFirebaseAdminStorageBucket(),
    actor,
    donationId,
  );
}

export async function downloadFirestoreDonationProof(donationId: string) {
  const actor = await getCurrentFirebaseFirestoreActor();
  const donation = await getFirestoreDonation(
    getFirebaseAdminFirestore(),
    actor,
    donationId,
  );
  const [buffer] = await getFirebaseAdminStorageBucket()
    .file(`donation-proofs/${donation.proof.storagePath}`)
    .download();
  return {
    buffer,
    contentType: donation.proof.contentType,
    filename: `donation-proof-${donation.id}.${donation.proof.contentType.split("/")[1]}`,
  };
}

export async function getMyFirestoreDonationProofUrls(donationIds: string[]) {
  const actor = await getCurrentFirebaseFirestoreActor();
  const db = getFirebaseAdminFirestore();
  if (donationIds.length > 100) {
    throw new FirestoreServiceError("invalid-argument", "The donation proof request is invalid.");
  }
  const records = await Promise.all(donationIds.map((id) =>
    getFirestoreDonation(db, actor, id),
  ));
  return Object.fromEntries(records.map(({ id }) => [
    id,
    `/api/donations/${encodeURIComponent(id)}/proof`,
  ]));
}

export async function getFirestoreDonationGalleryForMember(targetUid: string) {
  const actor = await getCurrentFirebaseFirestoreActor();
  return listFirestoreDonationGallery(getFirebaseAdminFirestore(), actor, targetUid);
}

export async function addMyFirestoreDonationGalleryPhoto(
  input: unknown,
  photo: File,
) {
  const actor = await getCurrentFirebaseFirestoreActor();
  return addFirestoreDonationGalleryPhoto(
    getFirebaseAdminFirestore(),
    getFirebaseAdminStorageBucket(),
    actor,
    input,
    photo,
  );
}

export async function deleteMyFirestoreDonationGalleryPhoto(galleryId: string) {
  const actor = await getCurrentFirebaseFirestoreActor();
  return deleteFirestoreDonationGalleryPhoto(
    getFirebaseAdminFirestore(),
    getFirebaseAdminStorageBucket(),
    actor,
    galleryId,
  );
}

export async function downloadFirestoreDonationGalleryPhoto(
  targetUid: string,
  galleryId: string,
) {
  const actor = await getCurrentFirebaseFirestoreActor();
  return downloadDonationGalleryPhoto(
    getFirebaseAdminFirestore(),
    getFirebaseAdminStorageBucket(),
    actor,
    targetUid,
    galleryId,
  );
}
