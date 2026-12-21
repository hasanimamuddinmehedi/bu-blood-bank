import "server-only";

import { getFirebaseAdminFirestore } from "@/lib/firebase/admin";
import { getCurrentFirebaseFirestoreActor } from "./actor-context";
import {
  createFirebaseCommunityPost,
  listAdminFirebaseCommunityPosts,
  listFirebaseCommunityPosts,
  reviewFirebaseCommunityPost,
} from "./community-operations";

export async function createMyFirebaseCommunityPost(input: unknown) {
  const actor = await getCurrentFirebaseFirestoreActor();
  return createFirebaseCommunityPost(getFirebaseAdminFirestore(), actor, input);
}

export async function listCurrentFirebaseCommunityPosts(limit = 40) {
  const actor = await getCurrentFirebaseFirestoreActor();
  return listFirebaseCommunityPosts(getFirebaseAdminFirestore(), actor, limit);
}

export async function listAdminFirebaseCommunityPostsForCurrentActor(limit = 100) {
  const actor = await getCurrentFirebaseFirestoreActor();
  return listAdminFirebaseCommunityPosts(getFirebaseAdminFirestore(), actor, limit);
}

export async function reviewAdminFirebaseCommunityPost(postId: string, input: unknown) {
  const actor = await getCurrentFirebaseFirestoreActor();
  return reviewFirebaseCommunityPost(getFirebaseAdminFirestore(), actor, postId, input);
}
