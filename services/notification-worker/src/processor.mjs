import { createHash, randomUUID } from "node:crypto";
import { Timestamp } from "firebase-admin/firestore";
import { resolveEmailLocale } from "./email/language-resolver.mjs";
import { notificationTypes } from "./email/template-registry.mjs";

const collectionName = "notificationEmailOutbox";
const maxAttempts = 5;
const maxBatchSize = 400;
const staleProcessingMs = 20 * 60 * 1000;
const retryBaseMs = 60 * 1000;
const retryMaxMs = 6 * 60 * 60 * 1000;
const requestExpirationStatuses = ["draft", "pending_review", "finding_donors", "donors_contacted"];
const requestExpirationMatchLimit = 200;
const requestExpirationAssignmentLimit = 100;
const requestExpirationNoticeChunkSize = 100;
const membershipEmailStatuses = Object.freeze({
  "Membership application received": "pending",
  "Membership approved": "approved",
  "Membership rejected": "rejected",
  "Membership suspended": "suspended",
  "Membership restored": "approved",
  "Membership status updated": "pending",
});

function outboxId(uid, notificationId) {
  return createHash("sha256")
    .update(`notification-email:${uid}:${notificationId}`)
    .digest("hex");
}

function validEmail(value) {
  return typeof value === "string"
    && value.length <= 254
    && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

export async function quarantineStaleProcessingJobs(db, now = Timestamp.now(), userId) {
  const staleBefore = Timestamp.fromMillis(now.toMillis() - staleProcessingMs);
  let query = db.collection(collectionName)
    .where("status", "in", ["processing", "sending"]);
  if (userId) query = query.where("userId", "==", userId);
  const snapshot = await query
    .where("processingStartedAt", "<=", staleBefore)
    .limit(maxBatchSize)
    .get();
  if (snapshot.empty) return 0;
  const batch = db.batch();
  snapshot.docs.forEach((document) => {
    batch.update(document.ref, {
      status: "quarantined",
      lastError: "delivery_outcome_uncertain",
      completedAt: now,
      quarantinedAt: now,
      updatedAt: now,
    });
  });
  await batch.commit();
  return snapshot.size;
}

async function claimPendingJob(db, document, now, workerId) {
  return db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(document.ref);
    if (!snapshot.exists) return null;
    const data = snapshot.data();
    if (
      data.status !== "pending"
      || !(data.nextAttemptAt instanceof Timestamp)
      || data.nextAttemptAt.toMillis() > now.toMillis()
    ) {
      return null;
    }

    const attempts = Number.isSafeInteger(data.attempts) && data.attempts >= 0
      ? data.attempts
      : 0;
    if (attempts >= maxAttempts) {
      transaction.update(document.ref, {
        status: "failed",
        lastError: "retry_limit_reached",
        completedAt: now,
        updatedAt: now,
      });
      return { result: "failed" };
    }

    const claimedAt = Timestamp.now();
    transaction.update(document.ref, {
      status: "processing",
      attempts: attempts + 1,
      workerId,
      processingStartedAt: claimedAt,
      sendAuthorizedAt: null,
      updatedAt: claimedAt,
      lastError: null,
    });
    return {
      result: "claimed",
      id: document.id,
      attempts: attempts + 1,
      workerId,
      data,
    };
  });
}

async function setClaimedJobState(db, id, workerId, expectedStatus, fields) {
  const ref = db.collection(collectionName).doc(id);
  return db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(ref);
    if (
      !snapshot.exists
      || snapshot.get("status") !== expectedStatus
      || snapshot.get("workerId") !== workerId
    ) {
      return false;
    }
    transaction.update(ref, {
      ...fields,
      updatedAt: Timestamp.now(),
    });
    return true;
  });
}

function getJobRecipient(job) {
  if (
    typeof job.data.userId !== "string"
    || !/^[A-Za-z0-9_-]{1,128}$/.test(job.data.userId)
    || typeof job.data.notificationPath !== "string"
  ) {
    return null;
  }
  const [userId, notificationId] = job.data.notificationPath
    .match(/^notifications\/([A-Za-z0-9_-]{1,128})\/items\/([0-9a-f]{64})$/)
    ?.slice(1) ?? [];
  if (userId !== job.data.userId || !notificationId) return null;
  const expectedOutboxId = outboxId(userId, notificationId);
  if (expectedOutboxId !== job.id) return null;
  return { uid: userId, notificationId };
}

function preferenceAllowsEmail(preferences, type) {
  if (preferences.emailEnabled !== true) {
    return { allowed: false, reason: "email_opted_out" };
  }
  const categoryField = {
    request: "bloodRequestEnabled",
    donation: "donationEnabled",
    campaign: "communityEnabled",
  }[type];
  if (categoryField && preferences[categoryField] === false) {
    return { allowed: false, reason: "notification_category_disabled" };
  }
  return { allowed: true };
}

export function buildEmailRecipient({ identity, uid, profile, notification, preferences }) {
  return {
    email: identity.email.toLowerCase(),
    uid,
    notificationType: notification.type,
    notificationTitle: notification.title,
    locale: resolveEmailLocale(preferences.locale),
    recipientName: typeof profile.fullName === "string" ? profile.fullName : null,
  };
}

async function authorizeDelivery(db, job, workerId, identity, now) {
  const target = getJobRecipient(job);
  const jobRef = db.collection(collectionName).doc(job.id);
  return db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(jobRef);
    if (
      !snapshot.exists
      || snapshot.get("status") !== "processing"
      || snapshot.get("workerId") !== workerId
    ) {
      return { result: "claim_lost" };
    }

    const skip = (reason) => {
      transaction.update(jobRef, {
        status: "skipped",
        lastError: reason,
        completedAt: now,
        updatedAt: now,
      });
      return { result: "skipped", reason };
    };
    const fail = (reason) => {
      transaction.update(jobRef, {
        status: "failed",
        lastError: reason,
        completedAt: now,
        updatedAt: now,
      });
      return { result: "failed", reason };
    };

    if (!target) return fail("invalid_outbox_target");

    const userRef = db.collection("users").doc(target.uid);
    const notificationRef = db.collection("notifications")
      .doc(target.uid)
      .collection("items")
      .doc(target.notificationId);
    const preferencesRef = db.collection("notificationPreferences").doc(target.uid);
    const [userSnapshot, notificationSnapshot, preferencesSnapshot] = await Promise.all([
      transaction.get(userRef),
      transaction.get(notificationRef),
      transaction.get(preferencesRef),
    ]);

    if (!userSnapshot.exists || !identity || identity.disabled === true) {
      return skip("recipient_unavailable");
    }
    if (!notificationSnapshot.exists) return skip("notification_unavailable");

    const profile = userSnapshot.data();
    const notification = notificationSnapshot.data();
    if (
      notification.userId !== target.uid
      || typeof notification.type !== "string"
      || !notificationTypes.includes(notification.type)
      || typeof notification.title !== "string"
      || !notification.title.trim()
    ) {
      return fail("notification_recipient_invalid");
    }
    if (notification.type === "membership") {
      const expectedStatus = Object.hasOwn(membershipEmailStatuses, notification.title)
        ? membershipEmailStatuses[notification.title]
        : null;
      if (!expectedStatus) return skip("membership_event_unsupported");
      if (
        notification.metadata?.status !== expectedStatus
        || profile.membershipStatus !== expectedStatus
      ) {
        return skip("membership_status_changed");
      }
    } else if (profile.membershipStatus !== "approved") {
      return skip("recipient_not_eligible");
    }
    if (
      identity.id !== target.uid
      || !validEmail(identity.email)
      || identity.emailVerified !== true
      || profile.emailVerified !== true
      || profile.emailVerificationSource !== "firebase"
      || !validEmail(profile.email)
      || identity.email.trim().toLowerCase() !== profile.email
    ) {
      return skip("recipient_not_eligible");
    }

    const storedPreferences = preferencesSnapshot.data() ?? {};
    for (const field of ["emailEnabled", "bloodRequestEnabled", "donationEnabled", "communityEnabled"]) {
      if (storedPreferences[field] !== undefined && typeof storedPreferences[field] !== "boolean") {
        return fail("notification_preferences_invalid");
      }
    }
    const preferenceResult = preferenceAllowsEmail({
      emailEnabled: storedPreferences.emailEnabled ?? false,
      bloodRequestEnabled: storedPreferences.bloodRequestEnabled ?? true,
      donationEnabled: storedPreferences.donationEnabled ?? true,
      communityEnabled: storedPreferences.communityEnabled ?? true,
    }, notification.type);
    if (!preferenceResult.allowed) return skip(preferenceResult.reason);

    transaction.update(jobRef, {
      status: "sending",
      sendAuthorizedAt: now,
      updatedAt: now,
      lastError: null,
    });
    return {
      result: "ready",
      recipient: buildEmailRecipient({
        identity,
        uid: target.uid,
        profile,
        notification,
        preferences: storedPreferences,
      }),
    };
  });
}

export async function processPendingJobs({
  db,
  deliver,
  getTrustedIdentity,
  limit = 20,
  now = Timestamp.now(),
  userId,
}) {
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
    throw new TypeError("Worker batch size must be between 1 and 100.");
  }
  if (userId && !/^[A-Za-z0-9_-]{1,128}$/.test(userId)) {
    throw new TypeError("Worker recipient filter is invalid.");
  }
  if (typeof getTrustedIdentity !== "function") {
    throw new TypeError("A trusted Firebase identity verifier is required.");
  }

  const quarantined = await quarantineStaleProcessingJobs(db, now, userId);
  let query = db.collection(collectionName).where("status", "==", "pending");
  if (userId) query = query.where("userId", "==", userId);
  const candidates = await query
    .where("nextAttemptAt", "<=", now)
    .orderBy("nextAttemptAt", "asc")
    .limit(limit)
    .get();
  const summary = { claimed: 0, sent: 0, retried: 0, skipped: 0, failed: 0, quarantined };

  for (const candidate of candidates.docs) {
    const claimed = await claimPendingJob(db, candidate, now, randomUUID());
    if (!claimed) continue;
    if (claimed.result === "failed") {
      summary.failed += 1;
      continue;
    }
    summary.claimed += 1;

    const job = {
      id: claimed.id,
      data: claimed.data,
    };
    const target = getJobRecipient(job);
    const identity = target ? await getTrustedIdentity(target.uid) : null;
    const authorization = await authorizeDelivery(
      db,
      job,
      claimed.workerId,
      identity,
      Timestamp.now(),
    );
    if (authorization.result === "skipped") {
      summary.skipped += 1;
      continue;
    }
    if (authorization.result === "failed") {
      summary.failed += 1;
      continue;
    }
    if (authorization.result !== "ready") continue;

    const delivery = await deliver(authorization.recipient);
    if (delivery.kind === "accepted") {
      const transitioned = await setClaimedJobState(db, claimed.id, claimed.workerId, "sending", {
        status: "sent",
        providerMessageId: delivery.messageId,
        lastError: null,
        completedAt: Timestamp.now(),
      });
      if (transitioned) summary.sent += 1;
      else summary.failed += 1;
      continue;
    }

    if (delivery.kind === "retryable" && claimed.attempts < maxAttempts) {
      const delay = Math.min(
        retryBaseMs * (2 ** (claimed.attempts - 1)),
        retryMaxMs,
      );
      const transitioned = await setClaimedJobState(db, claimed.id, claimed.workerId, "sending", {
        status: "pending",
        nextAttemptAt: Timestamp.fromMillis(now.toMillis() + delay),
        lastError: delivery.code,
        processingStartedAt: null,
        workerId: null,
        sendAuthorizedAt: null,
      });
      if (transitioned) summary.retried += 1;
      else summary.failed += 1;
      continue;
    }

    await setClaimedJobState(db, claimed.id, claimed.workerId, "sending", {
      status: "failed",
      lastError: delivery.code,
      completedAt: Timestamp.now(),
    });
    summary.failed += 1;
  }

  return summary;
}

export async function expireNotifications({
  db,
  dryRun = true,
  limit = maxBatchSize,
  now = Timestamp.now(),
  notificationUid,
}) {
  if (!Number.isInteger(limit) || limit < 1 || limit > maxBatchSize) {
    throw new TypeError(`Expiration batch size must be between 1 and ${maxBatchSize}.`);
  }
  if (notificationUid && !/^[A-Za-z0-9_-]{1,128}$/.test(notificationUid)) {
    throw new TypeError("Expiration recipient filter is invalid.");
  }
  let query = db.collectionGroup("items");
  if (notificationUid) query = query.where("userId", "==", notificationUid);
  const expired = await query
    .where("expiresAt", "<=", now)
    .limit(limit)
    .get();
  if (expired.empty) return { scanned: 0, deleted: 0, skippedActiveOutbox: 0 };

  const candidates = expired.docs.flatMap((document) => {
    const uid = document.ref.parent.parent?.id;
    if (!uid || document.ref.parent.parent?.parent.id !== "notifications") return [];
    return [{ document, uid }];
  });
  if (!candidates.length) {
    return { scanned: 0, deleted: 0, skippedActiveOutbox: 0 };
  }
  const outboxSnapshots = await db.getAll(...candidates.map(({ uid, document }) =>
    db.collection(collectionName).doc(outboxId(uid, document.id)),
  ));
  const deletable = candidates.filter((_, index) => {
    const data = outboxSnapshots[index]?.data();
    return !["pending", "processing", "sending"].includes(data?.status);
  });
  if (!dryRun && deletable.length) {
    const batch = db.batch();
    deletable.forEach(({ document }) => batch.delete(document.ref));
    await batch.commit();
  }
  return {
    scanned: candidates.length,
    deleted: dryRun ? 0 : deletable.length,
    wouldDelete: dryRun ? deletable.length : undefined,
    skippedActiveOutbox: candidates.length - deletable.length,
  };
}

function requestExpiryNotificationId(uid, requestId) {
  const dedupeKey = `blood-request-status:${requestId}:expired:${uid}`;
  const id = createHash("sha256").update(dedupeKey).digest("hex");
  return { id, dedupeKey };
}

async function expireRequest(db, candidate, now) {
  return db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(candidate.ref);
    if (!snapshot.exists) return null;
    const request = snapshot.data();
    if (
      !requestExpirationStatuses.includes(request.status)
      || !(request.neededBy instanceof Timestamp)
      || request.neededBy.toMillis() > now.toMillis()
    ) {
      return null;
    }

    const [matches, assignments] = await Promise.all([
      transaction.get(
        db.collection("bloodRequestMatches")
          .where("requestId", "==", snapshot.id)
          .where("isActive", "==", true)
          .limit(requestExpirationMatchLimit),
      ),
      transaction.get(
        db.collection("moderatorAssignments")
          .where("requestId", "==", snapshot.id)
          .limit(requestExpirationAssignmentLimit),
      ),
    ]);

    transaction.update(candidate.ref, {
      status: "expired",
      expiredAt: request.expiredAt instanceof Timestamp ? request.expiredAt : now,
      reviewedAt: request.reviewedAt instanceof Timestamp ? request.reviewedAt : now,
      updatedAt: now,
      expirationNotificationsPending: true,
    });
    matches.docs.forEach((match) => transaction.update(match.ref, { isActive: false }));
    transaction.create(db.collection("auditLogs").doc(), {
      actorId: "system",
      action: "blood_request_expired",
      entityType: "blood_request",
      entityId: snapshot.id,
      metadata: { source: "scheduled_expiration" },
      createdAt: now,
    });
    return {
      id: snapshot.id,
      request,
      recipientIds: [
        request.requesterId,
        ...matches.docs.map((match) => match.get("donorId")),
        ...assignments.docs.map((assignment) => assignment.get("moderatorId")),
      ],
    };
  });
}

async function finishRequestExpirationNotifications(db, requestId, recipients, now) {
  const uniqueRecipients = [...new Set(recipients)];
  if (uniqueRecipients.some((uid) => typeof uid !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(uid))) {
    throw new TypeError("An expired request has an invalid notification recipient.");
  }

  for (let offset = 0; offset < uniqueRecipients.length; offset += requestExpirationNoticeChunkSize) {
    const chunk = uniqueRecipients.slice(offset, offset + requestExpirationNoticeChunkSize);
    const entries = chunk.map((uid) => {
      const { id, dedupeKey } = requestExpiryNotificationId(uid, requestId);
      return {
        uid,
        id,
        dedupeKey,
        notificationRef: db.collection("notifications").doc(uid).collection("items").doc(id),
        preferencesRef: db.collection("notificationPreferences").doc(uid),
        userRef: db.collection("users").doc(uid),
        outboxRef: db.collection("notificationEmailOutbox")
          .doc(outboxId(uid, id)),
      };
    });
    const snapshots = await db.getAll(
      ...entries.flatMap(({ notificationRef, preferencesRef, userRef, outboxRef }) =>
        [notificationRef, preferencesRef, userRef, outboxRef]),
    );
    const batch = db.batch();
    let writes = 0;
    entries.forEach((entry, index) => {
      const [notification, preferences, user, outbox] = snapshots.slice(index * 4, index * 4 + 4);
      if (notification.exists) return;
      const preference = preferences.data() ?? {};
      if (
        ["inAppEnabled", "emailEnabled", "bloodRequestEnabled"].some(
          (field) => preference[field] !== undefined && typeof preference[field] !== "boolean",
        )
        || (preference.locale !== undefined && !["en", "bn"].includes(preference.locale))
      ) {
        throw new TypeError("A request notification preference is invalid.");
      }
      batch.create(entry.notificationRef, {
        userId: entry.uid,
        title: "Blood request expired",
        titleBn: "রক্তের অনুরোধের সময় শেষ হয়েছে",
        message: "The requested deadline passed. This request is no longer active.",
        messageBn: "অনুরোধের সময়সীমা পেরিয়ে গেছে। এই অনুরোধটি আর সক্রিয় নেই।",
        type: "request",
        relatedEntityType: "blood_request",
        relatedEntityId: requestId,
        dedupeKey: entry.dedupeKey,
        metadata: { status: "expired" },
        isRead: false,
        isDismissed: preference.inAppEnabled === false || preference.bloodRequestEnabled === false,
        createdAt: now,
        readAt: null,
        expiresAt: Timestamp.fromMillis(now.toMillis() + 30 * 24 * 60 * 60 * 1000),
      });
      writes += 1;

      const emailEnabled = preference.emailEnabled === true
        && preference.bloodRequestEnabled !== false
        && user.get("emailVerified") === true
        && user.get("emailVerificationSource") === "firebase";
      if (emailEnabled && !outbox.exists) {
        batch.create(entry.outboxRef, {
          userId: entry.uid,
          notificationPath: `notifications/${entry.uid}/items/${entry.id}`,
          status: "pending",
          attempts: 0,
          nextAttemptAt: now,
          providerMessageId: null,
          lastError: null,
          createdAt: now,
          updatedAt: now,
        });
        writes += 1;
      }
    });
    if (writes) await batch.commit();
  }

  await db.collection("bloodRequests").doc(requestId).update({
    expirationNotificationsPending: false,
  });
}

export async function expireOverdueBloodRequests({
  db,
  dryRun = true,
  limit = maxBatchSize,
  now = Timestamp.now(),
}) {
  if (!Number.isInteger(limit) || limit < 1 || limit > maxBatchSize) {
    throw new TypeError(`Request expiration batch size must be between 1 and ${maxBatchSize}.`);
  }
  if (!(now instanceof Timestamp)) {
    throw new TypeError("Request expiration time must be a Firestore timestamp.");
  }

  const pending = await db.collection("bloodRequests")
    .where("status", "==", "expired")
    .where("expirationNotificationsPending", "==", true)
    .limit(limit)
    .get();
  const remaining = limit - pending.size;
  const overdue = remaining > 0
    ? await db.collection("bloodRequests")
      .where("status", "in", requestExpirationStatuses)
      .where("neededBy", "<=", now)
      .orderBy("neededBy", "asc")
      .limit(remaining)
      .get()
    : null;
  const scanned = pending.size + (overdue?.size ?? 0);
  if (dryRun) {
    return {
      scanned,
      expired: 0,
      wouldExpire: overdue?.size ?? 0,
      pendingNotifications: pending.size,
      notificationsProcessed: 0,
    };
  }

  let expired = 0;
  let notificationsProcessed = 0;
  for (const candidate of pending.docs) {
    const request = candidate.data();
    const [matches, assignments] = await Promise.all([
      db.collection("bloodRequestMatches")
        .where("requestId", "==", candidate.id)
        .limit(requestExpirationMatchLimit)
        .get(),
      db.collection("moderatorAssignments")
        .where("requestId", "==", candidate.id)
        .limit(requestExpirationAssignmentLimit)
        .get(),
    ]);
    await finishRequestExpirationNotifications(
      db,
      candidate.id,
      [
        request.requesterId,
        ...matches.docs.map((match) => match.get("donorId")),
        ...assignments.docs.map((assignment) => assignment.get("moderatorId")),
      ],
      now,
    );
    notificationsProcessed += 1;
  }

  for (const candidate of overdue?.docs ?? []) {
    const transitioned = await expireRequest(db, candidate, now);
    if (!transitioned) continue;
    expired += 1;
    await finishRequestExpirationNotifications(
      db,
      transitioned.id,
      transitioned.recipientIds,
      now,
    );
    notificationsProcessed += 1;
  }

  return { scanned, expired, notificationsProcessed, pendingNotifications: 0 };
}
