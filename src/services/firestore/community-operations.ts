import { createHash, randomUUID } from "node:crypto";
import {
  Timestamp,
  type DocumentSnapshot,
  type Firestore,
} from "firebase-admin/firestore";
import { z } from "zod";
import { FIRESTORE_COLLECTIONS } from "../../lib/firebase/collections.ts";
import { FirestoreServiceError, withFirestoreErrors } from "../../lib/firebase/firestore-errors.ts";
import type { FirebaseFirestoreActor } from "./actor-context";
import { firestoreUidSchema } from "./profile-schemas.ts";
import {
  communityPostIdSchema,
  communityPostInputSchema,
  communityPostReviewInputSchema,
  firestoreCommunityPostSchema,
  type FirestoreCommunityPost,
} from "./community-schemas.ts";

const pageSizeSchema = z.number().int().min(1).max(100);
const adminRoles = new Set(["admin", "super_admin"]);

export type CommunityPostDto = {
  id: string;
  author_id: string;
  kind: FirestoreCommunityPost["kind"];
  details: string;
  status: FirestoreCommunityPost["status"];
  created_at: string;
};

function assertVerifiedActor(actor: FirebaseFirestoreActor) {
  if (
    !firestoreUidSchema.safeParse(actor.uid).success ||
    !z.string().email().safeParse(actor.email).success ||
    actor.emailVerified !== true
  ) {
    throw new FirestoreServiceError("unauthenticated", "A verified Firebase session is required.");
  }
}

function assertApprovedMember(actor: FirebaseFirestoreActor) {
  assertVerifiedActor(actor);
  if (actor.membershipStatus !== "approved") {
    throw new FirestoreServiceError("permission-denied", "An approved membership is required.");
  }
}

function assertAdmin(actor: FirebaseFirestoreActor) {
  assertApprovedMember(actor);
  if (!adminRoles.has(actor.role)) {
    throw new FirestoreServiceError("permission-denied", "Administrator access is required.");
  }
}

function assertCurrentProfile(
  snapshot: DocumentSnapshot,
  actor: FirebaseFirestoreActor,
) {
  const profile = snapshot.data();
  if (
    !snapshot.exists ||
    !profile ||
    profile.email?.trim().toLowerCase() !== actor.email.trim().toLowerCase() ||
    profile.emailVerified !== true ||
    profile.emailVerificationSource !== "firebase" ||
    profile.role !== actor.role ||
    profile.membershipStatus !== actor.membershipStatus
  ) {
    throw new FirestoreServiceError("permission-denied", "The current Firebase member profile is not authorized.");
  }
}

function toPostDto(id: string, post: FirestoreCommunityPost): CommunityPostDto {
  return {
    id,
    author_id: post.authorId,
    kind: post.kind,
    details: post.details,
    status: post.status,
    created_at: post.createdAt.toDate().toISOString(),
  };
}

function parsePost(id: string, data: FirebaseFirestore.DocumentData | undefined) {
  const parsed = firestoreCommunityPostSchema.safeParse(data);
  if (!parsed.success) {
    throw new FirestoreServiceError("failed-precondition", "A community post has invalid data.");
  }
  return toPostDto(id, parsed.data);
}

async function assertCurrentApprovedProfile(db: Firestore, actor: FirebaseFirestoreActor) {
  assertApprovedMember(actor);
  const profile = await db.collection(FIRESTORE_COLLECTIONS.users).doc(actor.uid).get();
  assertCurrentProfile(profile, actor);
  return profile;
}

export async function createFirebaseCommunityPost(
  db: Firestore,
  actor: FirebaseFirestoreActor,
  input: unknown,
) {
  const parsed = communityPostInputSchema.safeParse(input);
  if (!parsed.success) {
    throw new FirestoreServiceError("invalid-argument", "The community post details are invalid.");
  }
  assertApprovedMember(actor);

  return withFirestoreErrors(async () => {
    const id = randomUUID();
    const postRef = db.collection(FIRESTORE_COLLECTIONS.communityPosts).doc(id);
    const actorRef = db.collection(FIRESTORE_COLLECTIONS.users).doc(actor.uid);
    const now = Timestamp.now();
    await db.runTransaction(async (transaction) => {
      const profile = await transaction.get(actorRef);
      assertCurrentProfile(profile, actor);
      transaction.create(postRef, {
        authorId: actor.uid,
        kind: parsed.data.kind,
        details: parsed.data.details,
        status: "pending",
        reviewedBy: null,
        reviewedAt: null,
        createdAt: now,
        updatedAt: now,
      } satisfies FirestoreCommunityPost);
    });
    return { id };
  });
}

export async function listFirebaseCommunityPosts(
  db: Firestore,
  actor: FirebaseFirestoreActor,
  limit = 40,
) {
  const parsedLimit = pageSizeSchema.safeParse(limit);
  if (!parsedLimit.success) {
    throw new FirestoreServiceError("invalid-argument", "The community page size is invalid.");
  }
  await assertCurrentApprovedProfile(db, actor);

  return withFirestoreErrors(async () => {
    const collection = db.collection(FIRESTORE_COLLECTIONS.communityPosts);
    if (adminRoles.has(actor.role)) {
      const result = await collection.orderBy("createdAt", "desc").limit(parsedLimit.data).get();
      return result.docs.map((document) => parsePost(document.id, document.data()));
    }

    const [approved, own] = await Promise.all([
      collection.where("status", "==", "approved")
        .orderBy("createdAt", "desc").limit(parsedLimit.data).get(),
      collection.where("authorId", "==", actor.uid)
        .orderBy("createdAt", "desc").limit(parsedLimit.data).get(),
    ]);
    const unique = new Map<string, CommunityPostDto>();
    for (const document of [...approved.docs, ...own.docs]) {
      unique.set(document.id, parsePost(document.id, document.data()));
    }
    return [...unique.values()]
      .sort((left, right) => right.created_at.localeCompare(left.created_at))
      .slice(0, parsedLimit.data);
  });
}

export async function listAdminFirebaseCommunityPosts(
  db: Firestore,
  actor: FirebaseFirestoreActor,
  limit = 100,
) {
  const parsedLimit = pageSizeSchema.safeParse(limit);
  if (!parsedLimit.success) {
    throw new FirestoreServiceError("invalid-argument", "The community review page size is invalid.");
  }
  assertAdmin(actor);
  await assertCurrentApprovedProfile(db, actor);
  return withFirestoreErrors(async () => {
    const result = await db.collection(FIRESTORE_COLLECTIONS.communityPosts)
      .where("status", "==", "pending")
      .orderBy("createdAt", "asc")
      .limit(parsedLimit.data)
      .get();
    return result.docs.map((document) => parsePost(document.id, document.data()));
  });
}

export async function reviewFirebaseCommunityPost(
  db: Firestore,
  actor: FirebaseFirestoreActor,
  postId: string,
  input: unknown,
) {
  const parsedId = communityPostIdSchema.safeParse(postId);
  const parsedReview = communityPostReviewInputSchema.safeParse(input);
  if (!parsedId.success || !parsedReview.success) {
    throw new FirestoreServiceError("invalid-argument", "The community review details are invalid.");
  }
  assertAdmin(actor);

  return withFirestoreErrors(async () => {
    const postRef = db.collection(FIRESTORE_COLLECTIONS.communityPosts).doc(parsedId.data);
    const actorRef = db.collection(FIRESTORE_COLLECTIONS.users).doc(actor.uid);
    const auditRef = db.collection(FIRESTORE_COLLECTIONS.auditLogs).doc(randomUUID());
    const now = Timestamp.now();
    await db.runTransaction(async (transaction) => {
      const actorSnapshot = await transaction.get(actorRef);
      assertCurrentProfile(actorSnapshot, actor);
      const postSnapshot = await transaction.get(postRef);
      if (!postSnapshot.exists) {
        throw new FirestoreServiceError("not-found", "The community post was not found.");
      }
      const post = parsePost(postSnapshot.id, postSnapshot.data());
      if (post.author_id === actor.uid) {
        throw new FirestoreServiceError("permission-denied", "Administrators cannot review their own posts.");
      }
      if (post.status !== "pending") {
        throw new FirestoreServiceError("failed-precondition", "Only pending posts can be reviewed.");
      }
      const authorRef = db.collection(FIRESTORE_COLLECTIONS.users).doc(post.author_id);
      const authorSnapshot = await transaction.get(authorRef);
      if (!authorSnapshot.exists) {
        throw new FirestoreServiceError("failed-precondition", "The post author profile is unavailable.");
      }

      transaction.update(postRef, {
        status: parsedReview.data.status,
        reviewedBy: actor.uid,
        reviewedAt: now,
        updatedAt: now,
      });
      transaction.create(db.collection(FIRESTORE_COLLECTIONS.communityPostReviews).doc(postId), {
        authorId: post.author_id,
        reviewedBy: actor.uid,
        reviewedAt: now,
        adminNote: parsedReview.data.note || null,
      });
      transaction.create(auditRef, {
        actorId: actor.uid,
        action: `community_post_${parsedReview.data.status}`,
        entityType: "community_post",
        entityId: postId,
        metadata: { adminNote: parsedReview.data.note || null },
        createdAt: now,
      });

      const notificationId = createHash("sha256")
        .update(`community-post-review:${postId}:${parsedReview.data.status}`)
        .digest("hex");
      const notificationRef = db.collection(FIRESTORE_COLLECTIONS.notifications)
        .doc(post.author_id).collection("items").doc(notificationId);
      transaction.create(notificationRef, {
        userId: post.author_id,
        title: parsedReview.data.status === "approved" ? "Post approved" : "Post not approved",
        titleBn: parsedReview.data.status === "approved" ? "পোস্ট অনুমোদিত" : "পোস্ট অনুমোদিত হয়নি",
        message: parsedReview.data.status === "approved"
          ? "Your community post is now visible to approved members."
          : "Your community post was not approved. Contact an administrator if you need more information.",
        messageBn: parsedReview.data.status === "approved"
          ? "আপনার কমিউনিটি পোস্টটি অনুমোদিত সদস্যদের জন্য দৃশ্যমান।"
          : "আপনার কমিউনিটি পোস্টটি অনুমোদিত হয়নি। বিস্তারিত জানতে প্রশাসকের সঙ্গে যোগাযোগ করুন।",
        type: "system",
        relatedEntityType: "community_post",
        relatedEntityId: postId,
        dedupeKey: `community-post-review:${postId}:${parsedReview.data.status}`,
        metadata: {},
        isRead: false,
        readAt: null,
        isDismissed: false,
        createdAt: now,
        expiresAt: Timestamp.fromMillis(now.toMillis() + 30 * 24 * 60 * 60 * 1000),
      });
    });
  });
}
