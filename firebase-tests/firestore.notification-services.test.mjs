import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { deleteApp, initializeApp } from "firebase-admin/app";
import { getFirestore, Timestamp } from "firebase-admin/firestore";
import {
  createFirestoreNotification,
  getMyFirestoreNotificationPreferences,
  listMyFirestoreNotifications,
  markAllMyFirestoreNotificationsRead,
  updateMyFirestoreNotification,
  updateMyFirestoreNotificationPreferences,
} from "../src/services/firestore/notification-operations.ts";
import { FirestoreServiceError } from "../src/lib/firebase/firestore-errors.ts";

if (!process.env.FIRESTORE_EMULATOR_HOST) {
  throw new Error("Notification service tests require the Firestore Emulator.");
}

const projectId = process.env.GCLOUD_PROJECT || "demo-bu-blood-bank";
if (projectId !== "demo-bu-blood-bank") {
  throw new Error(`Notification tests refuse non-demo Firebase project ${projectId}.`);
}

const app = initializeApp({ projectId }, `notification-service-tests-${randomUUID()}`);
const db = getFirestore(app);
const prefix = randomUUID().replaceAll("-", "");
const createdUids = new Set();

function actor(uid, role = "member") {
  return {
    uid,
    email: `${uid}@example.invalid`,
    emailVerified: true,
    emailVerifiedAt: new Date().toISOString(),
    role,
    membershipStatus: "approved",
  };
}

async function seedUser(uid) {
  createdUids.add(uid);
  await db.collection("users").doc(uid).set({
    uid,
    email: `${uid}@example.invalid`,
    emailVerified: true,
    emailVerificationSource: "firebase",
  });
}

function input(recipientUid, dedupeKey, overrides = {}) {
  return {
    recipientUid,
    title: "Donation update",
    titleBn: "রক্তদানের হালনাগাদ",
    message: "Your donation record has an update.",
    messageBn: "আপনার রক্তদানের তথ্য হালনাগাদ হয়েছে।",
    type: "donation",
    relatedEntityType: "donation",
    relatedEntityId: "donation-record-id",
    dedupeKey,
    ...overrides,
  };
}

after(async () => {
  const outboxSnapshots = await Promise.all([...createdUids].map((uid) =>
    db.collection("notificationEmailOutbox").where("userId", "==", uid).get()));
  await Promise.all(outboxSnapshots.flatMap(({ docs }) =>
    docs.map((document) => document.ref.delete())));
  const deletions = [...createdUids].flatMap((uid) => [
    db.collection("users").doc(uid).delete(),
    db.collection("notificationPreferences").doc(uid).delete(),
    db.collection("notifications").doc(uid).collection("items").get()
      .then(({ docs }) => Promise.all(docs.map((document) => document.ref.delete()))),
  ]);
  await Promise.all(deletions);
  await deleteApp(app);
});

test("notification creation is authorized, recipient-private, deduplicated, and expires after 30 days", async () => {
  const adminUid = `${prefix}-admin`;
  const ownerUid = `${prefix}-owner`;
  const otherUid = `${prefix}-other`;
  await Promise.all([seedUser(adminUid), seedUser(ownerUid), seedUser(otherUid)]);
  const createInput = input(ownerUid, `${prefix}:donation:one`);
  assert.equal(await createFirestoreNotification(db, actor(adminUid, "admin"), createInput), true);
  assert.equal(await createFirestoreNotification(db, actor(adminUid, "admin"), createInput), false);
  await assert.rejects(
    createFirestoreNotification(db, actor(ownerUid), input(otherUid, `${prefix}:unauthorized`)),
    (error) => error instanceof FirestoreServiceError && error.code === "permission-denied",
  );
  await assert.rejects(
    createFirestoreNotification(db, actor(adminUid, "admin"), input(`${prefix}-missing`, `${prefix}:missing`)),
    (error) => error instanceof FirestoreServiceError && error.code === "not-found",
  );

  const own = await listMyFirestoreNotifications(db, actor(ownerUid));
  assert.equal(own.notifications.length, 1);
  assert.equal(own.notifications[0].title_bn, "রক্তদানের হালনাগাদ");
  assert.equal(own.unreadCount, 1);
  assert.equal((await listMyFirestoreNotifications(db, actor(otherUid))).notifications.length, 0);
  const notificationPath = db.collection("notifications").doc(ownerUid)
    .collection("items").doc(createHash("sha256").update(createInput.dedupeKey).digest("hex"));
  const notification = await notificationPath.get();
  const nowMs = Date.now();
  assert.ok(notification.get("expiresAt").toMillis() > nowMs + 29 * 24 * 60 * 60 * 1000);
  assert.ok(notification.get("expiresAt").toMillis() <= nowMs + 30 * 24 * 60 * 60 * 1000 + 5000);

  await notificationPath.update({ expiresAt: Timestamp.fromMillis(Date.now() - 1) });
  const afterExpiry = await listMyFirestoreNotifications(db, actor(ownerUid));
  assert.equal(afterExpiry.notifications.length, 0);
  assert.equal((await notificationPath.get()).exists, true);
});

test("notification preferences, read state, mark-all, and nondismissible notices are enforced", async () => {
  const adminUid = `${prefix}-admin-pref`;
  const ownerUid = `${prefix}-pref-owner`;
  const optedOutUid = `${prefix}-email-opted-out`;
  await Promise.all([seedUser(adminUid), seedUser(ownerUid), seedUser(optedOutUid)]);
  const prefs = await updateMyFirestoreNotificationPreferences(db, actor(ownerUid), {
    locale: "bn",
    inAppEnabled: false,
    emailEnabled: true,
    bloodRequestEnabled: true,
    donationEnabled: false,
    communityEnabled: true,
  });
  assert.equal(prefs.locale, "bn");
  assert.deepEqual(await getMyFirestoreNotificationPreferences(db, actor(ownerUid)), prefs);

  await createFirestoreNotification(
    db,
    actor(adminUid, "admin"),
    input(ownerUid, `${prefix}:suppressed`, { type: "donation" }),
  );
  await createFirestoreNotification(
    db,
    actor(adminUid, "admin"),
    input(ownerUid, `${prefix}:essential`, {
      type: "system",
      relatedEntityType: "system",
      title: "System notice",
    }),
  );
  let list = await listMyFirestoreNotifications(db, actor(ownerUid));
  assert.equal(list.notifications.length, 1);
  assert.equal(list.notifications[0].notification_type, "system");
  assert.equal(list.notifications[0].is_read, false);
  assert.equal(list.unreadCount, 1);
  const outbox = await db.collection("notificationEmailOutbox")
    .where("userId", "==", ownerUid).get();
  assert.equal(outbox.size, 1);
  assert.equal(outbox.docs[0].get("status"), "pending");
  assert.equal(outbox.docs[0].get("attempts"), 0);
  assert.equal(outbox.docs[0].get("email"), undefined);

  await createFirestoreNotification(
    db,
    actor(adminUid, "admin"),
    input(optedOutUid, `${prefix}:essential-opted-out`, {
      type: "system",
      relatedEntityType: "system",
      title: "System notice",
    }),
  );
  assert.equal(
    (await db.collection("notificationEmailOutbox")
      .where("userId", "==", optedOutUid).get()).size,
    0,
  );

  const systemId = list.notifications[0].id;
  await assert.rejects(
    updateMyFirestoreNotification(db, actor(ownerUid), systemId, { isDismissed: true }),
    (error) => error instanceof FirestoreServiceError && error.code === "permission-denied",
  );
  await updateMyFirestoreNotification(db, actor(ownerUid), systemId, { isRead: true });
  list = await listMyFirestoreNotifications(db, actor(ownerUid));
  assert.equal(list.unreadCount, 0);
  const systemPath = db.collection("notifications").doc(ownerUid)
    .collection("items").doc(systemId);
  assert.ok((await systemPath.get()).get("readAt") instanceof Timestamp);

  await updateMyFirestoreNotification(db, actor(ownerUid), systemId, { isRead: false });
  assert.equal((await systemPath.get()).get("readAt"), null);
  await createFirestoreNotification(
    db,
    actor(adminUid, "admin"),
    input(ownerUid, `${prefix}:another-system`, {
      type: "membership",
      relatedEntityType: "membership",
      title: "Membership notice",
    }),
  );
  assert.equal(await markAllMyFirestoreNotificationsRead(db, actor(ownerUid)), 2);
  list = await listMyFirestoreNotifications(db, actor(ownerUid));
  assert.equal(list.unreadCount, 0);
  assert.ok(list.notifications.every((notification) => notification.is_read));
  assert.equal(
    (await db.collection("notificationEmailOutbox").where("userId", "==", ownerUid).get()).size,
    2,
  );
});

test("recipient-scoped notification listeners observe creation, read state, dismissal, and preferences", async () => {
  const adminUid = `${prefix}-admin-realtime`;
  const ownerUid = `${prefix}-realtime-owner`;
  const otherUid = `${prefix}-realtime-other`;
  await Promise.all([seedUser(adminUid), seedUser(ownerUid), seedUser(otherUid)]);
  const ownerEvents = [];
  const otherEvents = [];
  const ownerItems = db.collection("notifications").doc(ownerUid).collection("items");
  const otherItems = db.collection("notifications").doc(otherUid).collection("items");
  const ownerUnsubscribe = ownerItems.onSnapshot((snapshot) => ownerEvents.push(snapshot));
  const ownerUnreadEvents = [];
  const ownerUnreadUnsubscribe = ownerItems
    .where("isRead", "==", false)
    .where("isDismissed", "==", false)
    .onSnapshot((snapshot) => ownerUnreadEvents.push(snapshot));
  const otherUnsubscribe = otherItems.onSnapshot((snapshot) => otherEvents.push(snapshot));
  const ownerPreferences = db.collection("notificationPreferences").doc(ownerUid);
  const preferenceEvents = [];
  const preferenceUnsubscribe = ownerPreferences.onSnapshot((snapshot) => preferenceEvents.push(snapshot));

  const waitFor = async (condition) => {
    const deadline = Date.now() + 5000;
    while (!condition()) {
      if (Date.now() > deadline) throw new Error("Firestore listener update timed out.");
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
  };
  try {
    await waitFor(() =>
      ownerEvents.length > 0
      && ownerUnreadEvents.length > 0
      && otherEvents.length > 0
      && preferenceEvents.length > 0
    );
    await createFirestoreNotification(
      db,
      actor(adminUid, "admin"),
      input(ownerUid, `${prefix}:realtime`),
    );
    await waitFor(() => ownerEvents.some((snapshot) => snapshot.size === 1));
    await waitFor(() => ownerUnreadEvents.some((snapshot) => snapshot.size === 1));
    assert.ok(otherEvents.every((snapshot) => snapshot.empty));
    const notificationId = ownerEvents.find((snapshot) => snapshot.size === 1).docs[0].id;

    await updateMyFirestoreNotification(db, actor(ownerUid), notificationId, { isRead: true });
    await waitFor(() => ownerEvents.some((snapshot) =>
      snapshot.docs.some((document) => document.id === notificationId && document.get("isRead") === true)
    ));
    await waitFor(() => ownerUnreadEvents.some((snapshot) => snapshot.empty));
    await updateMyFirestoreNotification(db, actor(ownerUid), notificationId, { isDismissed: true });
    await waitFor(() => ownerEvents.some((snapshot) =>
      snapshot.docs.some((document) => document.id === notificationId && document.get("isDismissed") === true)
    ));
    await updateMyFirestoreNotificationPreferences(db, actor(ownerUid), {
      locale: "bn",
      inAppEnabled: true,
      emailEnabled: false,
      bloodRequestEnabled: true,
      donationEnabled: false,
      communityEnabled: true,
    });
    await waitFor(() => preferenceEvents.some((snapshot) => snapshot.get("locale") === "bn"));
    assert.equal(otherEvents.length, 1);
  } finally {
    ownerUnsubscribe();
    ownerUnreadUnsubscribe();
    otherUnsubscribe();
    preferenceUnsubscribe();
  }
});
