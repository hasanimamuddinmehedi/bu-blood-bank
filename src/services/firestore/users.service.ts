import "server-only";

import { getFirebaseAdminFirestore, getFirebaseAdminStorageBucket } from "@/lib/firebase/admin";
import { FirestoreServiceError } from "@/lib/firebase/firestore-errors";
import {
  getCurrentFirebaseFirestoreActor,
  getCurrentFirebaseFirestoreIdentity,
} from "./actor-context";
import {
  getAdminFirestoreProfile,
  getAdminFirestoreProfilesByIds as getAdminProfilesByIdsOperation,
  getMyFirestoreAccess,
  getMyFirestoreProfile,
  listAdminFirestoreDonors as listAdminDonorsOperation,
  listAdminFirestoreProfiles,
  synchronizeFirestoreMemberIdentity,
  updateAdminFirestoreDonorEligibility,
  updateAdminFirestoreMemberAccess as updateAdminMemberAccess,
  updateMyFirestoreProfile,
} from "./profile-operations";

export async function synchronizeMyFirestoreIdentity() {
  const identity = await getCurrentFirebaseFirestoreIdentity();
  return synchronizeFirestoreMemberIdentity(
    getFirebaseAdminFirestore(),
    identity,
  );
}

export async function getMyFirestoreMembershipAndRole() {
  const actor = await getCurrentFirebaseFirestoreActor();
  return getMyFirestoreAccess(actor);
}

export async function getMyFirestoreUserProfile() {
  const actor = await getCurrentFirebaseFirestoreActor();
  return getMyFirestoreProfile(getFirebaseAdminFirestore(), actor);
}

export async function updateMyFirestoreUserProfile(
  input: unknown,
  avatar?: { data: Uint8Array; contentType: string; extension: string },
) {
  const actor = await getCurrentFirebaseFirestoreActor();
  if (!avatar) {
    return updateMyFirestoreProfile(getFirebaseAdminFirestore(), actor, input);
  }
  if (actor.membershipStatus !== "approved") {
    throw new FirestoreServiceError(
      "permission-denied",
      "Approved membership is required to upload a profile avatar.",
    );
  }
  const allowedExtensions: Record<string, string> = {
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
  };
  if (allowedExtensions[avatar.contentType] !== avatar.extension) {
    throw new Error("The profile avatar format is invalid.");
  }
  const avatarPath = `profile-avatars/${actor.uid}/${crypto.randomUUID()}.${avatar.extension}`;
  const file = getFirebaseAdminStorageBucket().file(avatarPath);
  await file.save(Buffer.from(avatar.data), {
    resumable: false,
    metadata: { contentType: avatar.contentType },
  });
  try {
    return await updateMyFirestoreProfile(
      getFirebaseAdminFirestore(),
      actor,
      input,
      avatarPath,
    );
  } catch (error) {
    try {
      await file.delete({ ignoreNotFound: true });
    } catch (cleanupError) {
      throw new AggregateError(
        [error, cleanupError],
        "Profile update failed and the uploaded avatar could not be removed.",
      );
    }
    throw error;
  }
}

export async function getMyFirebaseProfileAvatarUrl() {
  const actor = await getCurrentFirebaseFirestoreActor();
  if (actor.membershipStatus !== "approved") {
    throw new FirestoreServiceError(
      "permission-denied",
      "Approved membership is required to access a profile avatar.",
    );
  }
  const profile = await getMyFirestoreProfile(getFirebaseAdminFirestore(), actor);
  if (!profile.avatarPath) return null;
  const expectedPrefix = `profile-avatars/${actor.uid}/`;
  if (!profile.avatarPath.startsWith(expectedPrefix)) {
    throw new Error("The profile avatar path is invalid.");
  }
  const [url] = await getFirebaseAdminStorageBucket()
    .file(profile.avatarPath)
    .getSignedUrl({ action: "read", expires: Date.now() + 60 * 60 * 1000 });
  return url;
}

export async function getAdminFirestoreUserProfile(targetUid: string) {
  const actor = await getCurrentFirebaseFirestoreActor();
  return getAdminFirestoreProfile(getFirebaseAdminFirestore(), actor, targetUid);
}

export async function getAdminFirestoreUserProfilesByIds(targetUids: string[]) {
  const actor = await getCurrentFirebaseFirestoreActor();
  return getAdminProfilesByIdsOperation(
    getFirebaseAdminFirestore(),
    actor,
    targetUids,
  );
}

export async function updateAdminFirestoreDonorEligibilityStatus(
  targetUid: string,
  eligibilityStatus: unknown,
) {
  const actor = await getCurrentFirebaseFirestoreActor();
  return updateAdminFirestoreDonorEligibility(
    getFirebaseAdminFirestore(),
    actor,
    targetUid,
    eligibilityStatus,
  );
}

export async function updateAdminFirestoreMemberAccess(
  targetUid: string,
  input: { role: unknown; membershipStatus: unknown },
) {
  const actor = await getCurrentFirebaseFirestoreActor();
  return updateAdminMemberAccess(
    getFirebaseAdminFirestore(),
    actor,
    targetUid,
    input,
  );
}

export async function listAdminFirestoreUserProfiles(options?: {
  role?: string;
  membershipStatus?: string;
  department?: string;
  limit?: number;
  after?: string;
}) {
  const actor = await getCurrentFirebaseFirestoreActor();
  return listAdminFirestoreProfiles(
    getFirebaseAdminFirestore(),
    actor,
    options,
  );
}

export async function listAdminFirestoreDonors(limit = 100) {
  const actor = await getCurrentFirebaseFirestoreActor();
  return listAdminDonorsOperation(getFirebaseAdminFirestore(), actor, limit);
}
