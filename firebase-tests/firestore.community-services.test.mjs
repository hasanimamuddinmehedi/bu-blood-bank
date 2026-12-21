import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { deleteApp, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { FirestoreServiceError } from "../src/lib/firebase/firestore-errors.ts";
import {
  createFirebaseCommunityPost,
  listAdminFirebaseCommunityPosts,
  listFirebaseCommunityPosts,
  reviewFirebaseCommunityPost,
} from "../src/services/firestore/community-operations.ts";

if (!process.env.FIRESTORE_EMULATOR_HOST) {
  throw new Error("Community service tests require the Firestore Emulator.");
}

const projectId = process.env.GCLOUD_PROJECT || "demo-bu-blood-bank";
if (projectId !== "demo-bu-blood-bank") {
  throw new Error(`Community tests refuse non-demo Firebase project ${projectId}.`);
}

const app = initializeApp({ projectId }, `community-tests-${randomUUID()}`);
const db = getFirestore(app);
const prefix = randomUUID();
const uids = {
  member: `${prefix}-member`,
  other: `${prefix}-other`,
  admin: `${prefix}-admin`,
  moderator: `${prefix}-moderator`,
  pending: `${prefix}-pending`,
  rejected: `${prefix}-rejected`,
  suspended: `${prefix}-suspended`,
};
const createdPosts = [];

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

async function seedProfile(uid, role = "member", membershipStatus = "approved") {
  await db.collection("users").doc(uid).set({
    email: `${uid}@example.invalid`,
    role,
    membershipStatus,
    emailVerified: true,
    emailVerificationSource: "firebase",
  });
}

async function createPost(asActor, details) {
  const post = await createFirebaseCommunityPost(db, asActor, {
    kind: "awareness",
    details,
  });
  createdPosts.push(post.id);
  return post.id;
}

after(async () => {
  await Promise.all([
    ...createdPosts.flatMap((id) => [
      db.collection("communityPosts").doc(id).delete(),
      db.collection("communityPostReviews").doc(id).delete(),
      db.collection("notifications").doc(uids.member).collection("items")
        .where("relatedEntityId", "==", id).get()
        .then((snapshot) => Promise.all(snapshot.docs.map((document) => document.ref.delete()))),
      db.collection("auditLogs").where("entityId", "==", id).get()
        .then((snapshot) => Promise.all(snapshot.docs.map((document) => document.ref.delete()))),
    ]),
    ...Object.values(uids).map((uid) => db.collection("users").doc(uid).delete()),
  ]);
  await deleteApp(app);
});

test("community posts are pending, owner-scoped, moderated, audited, and notified", async () => {
  await Promise.all([
    seedProfile(uids.member),
    seedProfile(uids.other),
    seedProfile(uids.admin, "admin"),
    seedProfile(uids.moderator, "moderator"),
    seedProfile(uids.pending, "member", "pending"),
    seedProfile(uids.rejected, "member", "rejected"),
    seedProfile(uids.suspended, "member", "suspended"),
  ]);

  const member = actor(uids.member);
  const other = actor(uids.other);
  const admin = actor(uids.admin, "admin");
  const moderator = actor(uids.moderator, "moderator");
  const ownPostId = await createPost(member, "Synthetic community post");
  const adminPostId = await createPost(admin, "Synthetic admin-authored post");

  await assert.rejects(
    createFirebaseCommunityPost(db, actor(uids.pending, "member", "pending"), {
      kind: "awareness",
      details: "Pending members cannot publish.",
    }),
    (error) => error instanceof FirestoreServiceError && error.code === "permission-denied",
  );
  for (const [uid, status] of [[uids.rejected, "rejected"], [uids.suspended, "suspended"]]) {
    await assert.rejects(
      createFirebaseCommunityPost(db, actor(uid, "member", status), {
        kind: "awareness",
        details: "Ineligible members cannot publish.",
      }),
      (error) => error instanceof FirestoreServiceError && error.code === "permission-denied",
    );
  }
  await assert.rejects(
    createFirebaseCommunityPost(db, member, {
      kind: "awareness",
      details: "forged identity",
      authorId: uids.admin,
    }),
    (error) => error instanceof FirestoreServiceError && error.code === "invalid-argument",
  );

  const created = await db.collection("communityPosts").doc(ownPostId).get();
  assert.equal(created.get("authorId"), uids.member);
  assert.equal(created.get("status"), "pending");
  assert.deepEqual(
    (await listFirebaseCommunityPosts(db, member)).map(({ id }) => id),
    [ownPostId],
  );
  assert.deepEqual(await listFirebaseCommunityPosts(db, other), []);

  await assert.rejects(
    listAdminFirebaseCommunityPosts(db, other),
    (error) => error instanceof FirestoreServiceError && error.code === "permission-denied",
  );
  await assert.rejects(
    reviewFirebaseCommunityPost(db, other, ownPostId, { status: "approved", note: "" }),
    (error) => error instanceof FirestoreServiceError && error.code === "permission-denied",
  );
  await assert.rejects(
    reviewFirebaseCommunityPost(db, moderator, ownPostId, { status: "approved", note: "" }),
    (error) => error instanceof FirestoreServiceError && error.code === "permission-denied",
  );
  await assert.rejects(
    reviewFirebaseCommunityPost(db, actor(uids.admin, "admin", "suspended"), ownPostId, {
      status: "approved",
      note: "",
    }),
    (error) => error instanceof FirestoreServiceError && error.code === "permission-denied",
  );
  await assert.rejects(
    reviewFirebaseCommunityPost(db, actor(uids.admin, "super_admin"), ownPostId, {
      status: "approved",
      note: "",
    }),
    (error) => error instanceof FirestoreServiceError && error.code === "permission-denied",
  );
  await assert.rejects(
    reviewFirebaseCommunityPost(db, admin, adminPostId, { status: "approved", note: "" }),
    (error) => error instanceof FirestoreServiceError && error.code === "permission-denied",
  );
  assert.equal((await listAdminFirebaseCommunityPosts(db, admin)).length, 2);

  await reviewFirebaseCommunityPost(db, admin, ownPostId, {
    status: "approved",
    note: "Reviewed by synthetic admin",
  });
  assert.equal((await db.collection("communityPosts").doc(ownPostId).get()).get("status"), "approved");
  assert.equal((await listFirebaseCommunityPosts(db, other)).length, 1);
  const privateReview = await db.collection("communityPostReviews").doc(ownPostId).get();
  assert.equal(privateReview.get("adminNote"), "Reviewed by synthetic admin");
  const audit = await db.collection("auditLogs").where("entityId", "==", ownPostId).get();
  assert.equal(audit.size, 1);
  assert.equal(audit.docs[0].get("actorId"), uids.admin);
  const notification = await db.collection("notifications").doc(uids.member)
    .collection("items").where("relatedEntityId", "==", ownPostId).get();
  assert.equal(notification.size, 1);
  assert.equal(notification.docs[0].get("relatedEntityType"), "community_post");

  await assert.rejects(
    reviewFirebaseCommunityPost(db, admin, ownPostId, { status: "rejected", note: "" }),
    (error) => error instanceof FirestoreServiceError && error.code === "failed-precondition",
  );
});

test("community service authorization compares actor claims with the current Firestore profile", async () => {
  const claimedAdmin = actor(uids.member, "admin");
  await assert.rejects(
    listAdminFirebaseCommunityPosts(db, claimedAdmin),
    (error) => error instanceof FirestoreServiceError && error.code === "permission-denied",
  );
});

test("administrators can reject community posts without making them public", async () => {
  await Promise.all([
    seedProfile(uids.member),
    seedProfile(uids.other),
    seedProfile(uids.admin, "admin"),
  ]);
  const postId = await createPost(actor(uids.member), "Post requiring rejection");

  await reviewFirebaseCommunityPost(db, actor(uids.admin, "admin"), postId, {
    status: "rejected",
    note: "Does not meet community guidelines.",
  });

  assert.equal((await db.collection("communityPosts").doc(postId).get()).get("status"), "rejected");
  const publicPosts = await listFirebaseCommunityPosts(db, actor(uids.other));
  assert.equal(publicPosts.some((post) => post.id === postId), false);
  const review = await db.collection("communityPostReviews").doc(postId).get();
  assert.equal(review.get("adminNote"), "Does not meet community guidelines.");
  const audit = await db.collection("auditLogs").where("entityId", "==", postId).get();
  assert.equal(audit.size, 1);
  assert.equal(audit.docs[0].get("action"), "community_post_rejected");
});
