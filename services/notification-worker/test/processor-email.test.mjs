import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { Timestamp } from "firebase-admin/firestore";
import { processPendingJobs } from "../src/processor.mjs";

class Snapshot {
  constructor(ref, data) {
    this.ref = ref;
    this.id = ref.id;
    this.exists = data !== undefined;
    this.value = data;
  }

  data() {
    return this.value;
  }

  get(field) {
    return this.value?.[field];
  }
}

class Query {
  constructor(db, collectionName, filters = [], ordering = null, maxResults = Infinity) {
    this.db = db;
    this.collectionName = collectionName;
    this.filters = filters;
    this.ordering = ordering;
    this.maxResults = maxResults;
  }

  where(field, operator, value) {
    return new Query(
      this.db,
      this.collectionName,
      [...this.filters, { field, operator, value }],
      this.ordering,
      this.maxResults,
    );
  }

  orderBy(field, direction) {
    return new Query(this.db, this.collectionName, this.filters, { field, direction }, this.maxResults);
  }

  limit(value) {
    return new Query(this.db, this.collectionName, this.filters, this.ordering, value);
  }

  async get() {
    const records = [...(this.db.records.get(this.collectionName) ?? new Map()).entries()]
      .filter(([, data]) => this.filters.every(({ field, operator, value }) => {
        const actual = data[field];
        if (operator === "in") return value.includes(actual);
        if (operator === "==") return actual === value;
        if (operator === "<=") {
          const actualValue = actual instanceof Timestamp ? actual.toMillis() : actual;
          const filterValue = value instanceof Timestamp ? value.toMillis() : value;
          return actualValue !== undefined && actualValue <= filterValue;
        }
        return false;
      }));
    if (this.ordering) {
      const { field, direction } = this.ordering;
      records.sort((left, right) => {
        const leftValue = left[1][field].toMillis();
        const rightValue = right[1][field].toMillis();
        return (leftValue - rightValue) * (direction === "desc" ? -1 : 1);
      });
    }
    const docs = records.slice(0, this.maxResults).map(([id, data]) =>
      new Snapshot(this.db.collection(this.collectionName).doc(id), data),
    );
    return { docs, empty: docs.length === 0, size: docs.length };
  }
}

class Collection {
  constructor(db, name) {
    this.db = db;
    this.name = name;
  }

  doc(id) {
    const ref = {
      id,
      collectionName: this.name,
      get: async () => new Snapshot(ref, this.db.records.get(this.name)?.get(id)),
      collection: (name) => new Collection(this.db, `${this.name}/${id}/${name}`),
    };
    return ref;
  }

  where(field, operator, value) {
    return new Query(this.db, this.name).where(field, operator, value);
  }
}

class FakeFirestore {
  constructor(records) {
    this.records = new Map(
      Object.entries(records).map(([name, collection]) => [name, new Map(Object.entries(collection))]),
    );
  }

  collection(name) {
    return new Collection(this, name);
  }

  async runTransaction(operation) {
    return operation({
      get: async (ref) => new Snapshot(ref, this.records.get(ref.collectionName)?.get(ref.id)),
      update: (ref, fields) => {
        const records = this.records.get(ref.collectionName);
        records.set(ref.id, { ...records.get(ref.id), ...fields });
      },
    });
  }
}

function createPendingEmailDb(membershipStatus = "approved", notification = {}) {
  const uid = "member-1";
  const notificationId = "a".repeat(64);
  const outboxId = createHash("sha256")
    .update(`notification-email:${uid}:${notificationId}`)
    .digest("hex");
  const now = Timestamp.now();
  const db = new FakeFirestore({
    notificationEmailOutbox: {
      [outboxId]: {
        userId: uid,
        notificationPath: `notifications/${uid}/items/${notificationId}`,
        status: "pending",
        attempts: 0,
        nextAttemptAt: Timestamp.fromMillis(now.toMillis() - 1),
      },
    },
    users: {
      [uid]: {
        email: "member@example.invalid",
        emailVerified: true,
        emailVerificationSource: "firebase",
        membershipStatus,
        fullName: "Synthetic Member",
      },
    },
    notificationPreferences: {
      [uid]: {
        emailEnabled: true,
        bloodRequestEnabled: true,
        locale: "bn",
      },
    },
  });

  const notificationCollectionName = `notifications/${uid}/items`;
  db.records.set(notificationCollectionName, new Map([[
    notificationId,
    {
      userId: uid,
      type: notification.type ?? "request",
      title: notification.title ?? "Critical blood request",
      message: "Private hospital, requester phone, full address",
      metadata: notification.metadata ?? {},
    },
  ]]));
  return { db, now, uid, notificationId, outboxId };
}

test("notification processor delivers mapped, localized data once without copying private details", async () => {
  const { db, now, uid, outboxId } = createPendingEmailDb();
  const deliveries = [];
  const result = await processPendingJobs({
    db,
    now,
    getTrustedIdentity: async (targetUid) => ({
      id: targetUid,
      email: "MEMBER@example.invalid",
      emailVerified: true,
      disabled: false,
    }),
    deliver: async (recipient) => {
      deliveries.push(recipient);
      return { kind: "accepted", messageId: "mock-id" };
    },
  });

  assert.equal(result.sent, 1);
  assert.equal(deliveries.length, 1);
  assert.deepEqual(deliveries[0], {
    email: "member@example.invalid",
    uid,
    notificationType: "request",
    notificationTitle: "Critical blood request",
    locale: "bn",
    recipientName: "Synthetic Member",
  });
  assert.equal(
    db.records.get("notificationEmailOutbox").get(outboxId).status,
    "sent",
  );

  const nextRun = await processPendingJobs({
    db,
    now: Timestamp.now(),
    getTrustedIdentity: async () => assert.fail("sent outbox job must not be revalidated"),
    deliver: async () => {
      deliveries.push("duplicate");
      return { kind: "accepted", messageId: "duplicate-id" };
    },
  });
  assert.equal(nextRun.sent, 0);
  assert.equal(deliveries.length, 1);
});

for (const membershipStatus of ["pending", "rejected", "suspended"]) {
  test(`notification processor skips delivery when recipient membership is ${membershipStatus}`, async () => {
    const { db, now, outboxId } = createPendingEmailDb(membershipStatus);
    let deliveryCount = 0;
    const result = await processPendingJobs({
      db,
      now,
      getTrustedIdentity: async (targetUid) => ({
        id: targetUid,
        email: "member@example.invalid",
        emailVerified: true,
        disabled: false,
      }),
      deliver: async () => {
        deliveryCount += 1;
        return { kind: "accepted", messageId: "unexpected" };
      },
    });

    assert.equal(result.skipped, 1);
    assert.equal(deliveryCount, 0);
    assert.equal(
      db.records.get("notificationEmailOutbox").get(outboxId).lastError,
      "recipient_not_eligible",
    );
  });
}

for (const [title, status] of [
  ["Membership application received", "pending"],
  ["Membership approved", "approved"],
  ["Membership rejected", "rejected"],
  ["Membership suspended", "suspended"],
  ["Membership restored", "approved"],
  ["Membership status updated", "pending"],
]) {
  test(`notification processor delivers ${title} only while that membership status is current`, async () => {
    const { db, now, outboxId } = createPendingEmailDb(status, {
      type: "membership",
      title,
      metadata: { status },
    });
    let deliveryCount = 0;
    const result = await processPendingJobs({
      db,
      now,
      getTrustedIdentity: async (targetUid) => ({
        id: targetUid,
        email: "member@example.invalid",
        emailVerified: true,
        disabled: false,
      }),
      deliver: async () => {
        deliveryCount += 1;
        return { kind: "accepted", messageId: "membership-event" };
      },
    });

    assert.equal(result.sent, 1);
    assert.equal(deliveryCount, 1);
    assert.equal(
      db.records.get("notificationEmailOutbox").get(outboxId).status,
      "sent",
    );
  });
}

test("notification processor suppresses stale and unsupported membership email events", async () => {
  for (const notification of [
    {
      type: "membership",
      title: "Membership application received",
      metadata: { status: "pending" },
      profileStatus: "approved",
      error: "membership_status_changed",
    },
    {
      type: "membership",
      title: "New membership application",
      metadata: { status: "pending" },
      profileStatus: "approved",
      error: "membership_event_unsupported",
    },
  ]) {
    const { db, now, outboxId } = createPendingEmailDb(notification.profileStatus, notification);
    const result = await processPendingJobs({
      db,
      now,
      getTrustedIdentity: async (targetUid) => ({
        id: targetUid,
        email: "member@example.invalid",
        emailVerified: true,
        disabled: false,
      }),
      deliver: async () => assert.fail("stale or unsupported membership email must not send"),
    });
    assert.equal(result.skipped, 1);
    assert.equal(
      db.records.get("notificationEmailOutbox").get(outboxId).lastError,
      notification.error,
    );
  }
});

test("membership lifecycle retry succeeds once and cannot be delivered twice", async () => {
  const { db, now, outboxId } = createPendingEmailDb("pending", {
    type: "membership",
    title: "Membership application received",
    metadata: { status: "pending" },
  });
  let deliveryCount = 0;
  const identity = async (targetUid) => ({
    id: targetUid,
    email: "member@example.invalid",
    emailVerified: true,
    disabled: false,
  });
  const firstAttempt = await processPendingJobs({
    db,
    now,
    getTrustedIdentity: identity,
    deliver: async () => {
      deliveryCount += 1;
      return { kind: "retryable", code: "provider_rate_limited" };
    },
  });
  assert.equal(firstAttempt.retried, 1);

  const retry = await processPendingJobs({
    db,
    now: Timestamp.fromMillis(now.toMillis() + 60_001),
    getTrustedIdentity: identity,
    deliver: async () => {
      deliveryCount += 1;
      return { kind: "accepted", messageId: "membership-retry" };
    },
  });
  assert.equal(retry.sent, 1);
  assert.equal(deliveryCount, 2);
  assert.equal(db.records.get("notificationEmailOutbox").get(outboxId).status, "sent");

  const duplicate = await processPendingJobs({
    db,
    getTrustedIdentity: async () => assert.fail("a sent event must not be revalidated"),
    deliver: async () => {
      deliveryCount += 1;
      return { kind: "accepted", messageId: "membership-duplicate" };
    },
  });
  assert.equal(duplicate.sent, 0);
  assert.equal(deliveryCount, 2);
});
