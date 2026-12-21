import "server-only";

import { getFirebaseAdminFirestore, getFirebaseAdminStorageBucket } from "@/lib/firebase/admin";
import { getCurrentFirebaseFirestoreActor } from "./actor-context";
import {
  createMyFirestoreDonorProfile,
  getAdminFirestoreDonorProfile,
  getMyFirestoreDonorProfile,
  updateMyFirestoreDonorPreferences,
} from "./profile-operations";
import {
  getFirestoreDonorProfile,
  listFirestoreDonorDirectory,
} from "./donor-directory-operations";

export async function getMyFirestoreDonor() {
  const actor = await getCurrentFirebaseFirestoreActor();
  return getMyFirestoreDonorProfile(getFirebaseAdminFirestore(), actor);
}

export async function createMyFirestoreDonor(input: unknown) {
  const actor = await getCurrentFirebaseFirestoreActor();
  return createMyFirestoreDonorProfile(
    getFirebaseAdminFirestore(),
    actor,
    input,
  );
}

export async function updateMyFirestoreDonor(input: unknown) {
  const actor = await getCurrentFirebaseFirestoreActor();
  return updateMyFirestoreDonorPreferences(
    getFirebaseAdminFirestore(),
    actor,
    input,
  );
}

export async function getAdminFirestoreDonor(targetUid: string) {
  const actor = await getCurrentFirebaseFirestoreActor();
  return getAdminFirestoreDonorProfile(
    getFirebaseAdminFirestore(),
    actor,
    targetUid,
  );
}

export async function getFirebaseDonorDirectory() {
  const actor = await getCurrentFirebaseFirestoreActor();
  return listFirestoreDonorDirectory(getFirebaseAdminFirestore(), actor);
}

export async function getFirebaseDonorProfile(targetUid: string) {
  const actor = await getCurrentFirebaseFirestoreActor();
  const result = await getFirestoreDonorProfile(
    getFirebaseAdminFirestore(),
    actor,
    targetUid,
  );
  const { avatar_path: avatarPath, ...profile } = result.profile;
  let avatarUrl: string | null = null;
  if (avatarPath) {
    if (!avatarPath.startsWith(`profile-avatars/${targetUid}/`)) {
      throw new Error("The donor profile picture path is invalid.");
    }
    const [url] = await getFirebaseAdminStorageBucket()
      .file(avatarPath)
      .getSignedUrl({ action: "read", expires: Date.now() + 60 * 60 * 1000 });
    avatarUrl = url;
  }
  return { ...result, profile: { ...profile, avatar_url: avatarUrl } };
}
