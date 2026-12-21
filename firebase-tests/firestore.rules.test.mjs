import { readFile } from "node:fs/promises";
import { after, before, test } from "node:test";
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
} from "@firebase/rules-unit-testing";
import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  Timestamp,
  updateDoc,
} from "firebase/firestore";
import { allowAppCheckInEmulatorRules } from "./rules-test-support.mjs";

const projectId = process.env.GCLOUD_PROJECT || "demo-bu-blood-bank";
const rules = allowAppCheckInEmulatorRules(
  await readFile(new URL("../firestore.rules", import.meta.url), "utf8"),
);
let environment;

before(async () => {
  environment = await initializeTestEnvironment({ projectId, firestore: { rules } });
});

after(async () => {
  await environment?.cleanup();
});

async function seed(path, data) {
  await environment.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), path), data);
  });
}

function bloodRequest(requesterId, status) {
  const now = Timestamp.now();
  return {
    requesterId,
    bloodGroup: "O+",
    units: 1,
    hospital: "Test Hospital",
    location: "Bandarban",
    locationKey: "bandarban",
    neededBy: Timestamp.fromDate(new Date(Date.now() + 60_000)),
    urgency: "normal",
    isUrgent: false,
    status,
    reviewedBy: null,
    reviewedAt: null,
    createdAt: now,
    updatedAt: now,
  };
}

function privateRequestDetails(overrides = {}) {
  const now = Timestamp.now();
  return {
    patientIdentifier: null,
    patientCondition: null,
    requesterName: "Test Requester",
    requesterContact: "0123456789",
    instructions: null,
    adminNote: null,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function member(uid) {
  return environment.authenticatedContext(uid, {
    email: `${uid}@example.invalid`,
    email_verified: true,
  }).firestore();
}

async function seedUser(uid, role = "member", membershipStatus = "approved") {
  await seed(`users/${uid}`, {
    role,
    membershipStatus,
    fullName: uid,
    phone: "private",
    updatedAt: Timestamp.now(),
    email: `${uid}@example.invalid`,
  });
}

test("members can read only their private user document and cannot alter roles", async () => {
  await seedUser("member-a");
  await seedUser("member-b");
  const db = member("member-a");

  await assertSucceeds(getDoc(doc(db, "users/member-a")));
  await assertFails(getDoc(doc(db, "users/member-b")));
  await assertSucceeds(updateDoc(doc(db, "users/member-a"), { bio: "Member bio" }));
  await assertFails(updateDoc(doc(db, "users/member-a"), { role: "super_admin" }));
  await assertFails(updateDoc(doc(db, "users/member-a"), { membershipStatus: "suspended" }));
  await assertFails(updateDoc(doc(db, "users/member-a"), { emailVerified: true }));
  await assertFails(updateDoc(doc(db, "users/member-a"), {
    emailVerificationSource: "firebase",
  }));
  await assertFails(updateDoc(doc(db, "users/member-a"), { email: "changed@example.invalid" }));
});

test("user documents require verified reads and donor records are approval-gated and server-written", async () => {
  await seedUser("donor-owner");
  await seedUser("donor-pending", "member", "pending");
  await seedUser("donor-admin", "admin");
  await seedUser("donor-pending-admin", "admin", "pending");
  await seedUser("donor-moderator", "moderator");
  await seedUser("donor-super-admin", "super_admin", "suspended");
  await seed("donorProfiles/donor-owner", {
    bloodGroup: "O+",
    availabilityStatus: "available",
    eligibilityStatus: "unknown",
    preferredContactMethod: "platform",
  });
  const ownerDb = member("donor-owner");
  const pendingDb = member("donor-pending");
  const adminDb = member("donor-admin");
  const pendingAdminDb = member("donor-pending-admin");
  const moderatorDb = member("donor-moderator");
  const superAdminDb = member("donor-super-admin");
  const unverifiedDb = environment.authenticatedContext("donor-owner", {
    email: "donor-owner@example.invalid",
    email_verified: false,
  }).firestore();

  await assertSucceeds(getDoc(doc(ownerDb, "donorProfiles/donor-owner")));
  await assertFails(getDoc(doc(ownerDb, "donorProfiles/donor-pending")));
  await assertFails(getDoc(doc(pendingDb, "donorProfiles/donor-pending")));
  await assertSucceeds(getDoc(doc(adminDb, "donorProfiles/donor-owner")));
  await assertFails(getDoc(doc(pendingAdminDb, "donorProfiles/donor-owner")));
  await assertFails(getDoc(doc(superAdminDb, "donorProfiles/donor-owner")));
  await assertFails(getDoc(doc(moderatorDb, "donorProfiles/donor-owner")));
  await assertFails(updateDoc(doc(adminDb, "users/donor-owner"), {
    role: "super_admin",
  }));
  await assertFails(updateDoc(doc(superAdminDb, "users/donor-super-admin"), {
    role: "member",
  }));
  await assertFails(getDoc(doc(unverifiedDb, "users/donor-owner")));
  await assertFails(updateDoc(doc(unverifiedDb, "users/donor-owner"), {
    bio: "unverified update",
  }));
  await assertFails(setDoc(doc(ownerDb, "donorProfiles/forged"), {
    bloodGroup: "O+",
    availabilityStatus: "available",
    eligibilityStatus: "eligible",
  }));
  await assertFails(updateDoc(doc(ownerDb, "donorProfiles/donor-owner"), {
    eligibilityStatus: "eligible",
  }));
});

test("unauthenticated users cannot access protected member or community data", async () => {
  await seedUser("private-member");
  await seed("campaigns/protected-campaign", { status: "approved" });
  const db = environment.unauthenticatedContext().firestore();

  await assertFails(getDoc(doc(db, "users/private-member")));
  await assertFails(getDocs(collection(db, "users")));
  await assertFails(getDoc(doc(db, "campaigns/protected-campaign")));
});

test("publicProfiles remain denied until an active sanitized projection is implemented", async () => {
  await seedUser("directory-approved");
  await seedUser("directory-pending", "member", "pending");
  await seed("publicProfiles/directory-approved", {
    fullName: "Directory Member",
    department: "Computer Science",
    bloodGroup: "O+",
    availabilityStatus: "available",
  });
  const approved = member("directory-approved");
  const pending = member("directory-pending");

  await assertFails(getDoc(doc(approved, "publicProfiles/directory-approved")));
  await assertFails(getDocs(collection(approved, "publicProfiles")));
  await assertFails(getDoc(doc(pending, "publicProfiles/directory-approved")));
  await assertFails(getDocs(collection(pending, "publicProfiles")));
  await assertFails(setDoc(doc(approved, "publicProfiles/forged"), {
    fullName: "Forged donor",
    bloodGroup: "O+",
  }));
});

test("donor availability history is restricted to approved owners and approved admins", async () => {
  await seedUser("history-owner");
  await seedUser("history-other");
  await seedUser("history-pending", "member", "pending");
  await seedUser("history-rejected", "member", "rejected");
  await seedUser("history-suspended", "member", "suspended");
  await seedUser("history-admin", "admin");
  await seedUser("history-pending-admin", "admin", "pending");
  await seed("donorAvailabilityHistory/history-entry", {
    userId: "history-owner",
    previousStatus: "unavailable",
    newStatus: "available",
    changedAt: Timestamp.now(),
  });

  await assertSucceeds(getDoc(doc(member("history-owner"), "donorAvailabilityHistory/history-entry")));
  await assertSucceeds(getDoc(doc(member("history-admin"), "donorAvailabilityHistory/history-entry")));
  await assertFails(getDoc(doc(member("history-other"), "donorAvailabilityHistory/history-entry")));
  await assertFails(getDoc(doc(member("history-pending"), "donorAvailabilityHistory/history-entry")));
  await assertFails(getDoc(doc(member("history-rejected"), "donorAvailabilityHistory/history-entry")));
  await assertFails(getDoc(doc(member("history-suspended"), "donorAvailabilityHistory/history-entry")));
  await assertFails(getDoc(doc(member("history-pending-admin"), "donorAvailabilityHistory/history-entry")));
  const unverifiedOwner = environment.authenticatedContext("history-owner", {
    email: "history-owner@example.invalid",
    email_verified: false,
  }).firestore();
  await assertFails(getDoc(doc(unverifiedOwner, "donorAvailabilityHistory/history-entry")));
});

test("donation gallery reads require approved viewers and an approved visible donor profile", async () => {
  await seedUser("gallery-rules-owner");
  await seedUser("gallery-rules-viewer");
  await seedUser("gallery-rules-hidden", "member", "approved");
  await seedUser("gallery-rules-pending", "member", "pending");
  await seedUser("gallery-rules-suspended-admin", "super_admin", "suspended");
  await seed("donorProfiles/gallery-rules-owner", { availabilityStatus: "available" });
  await seed("donorProfiles/gallery-rules-hidden", { availabilityStatus: "hidden" });
  const photo = {
    userId: "gallery-rules-owner",
    storagePath: "gallery-rules-owner/photo.png",
    caption: "Shared with consent",
    isPublic: true,
    shareConsent: true,
    createdAt: Timestamp.now(),
    shareConsentAt: Timestamp.now(),
  };
  await seed("donationGallery/gallery-rules-public", photo);
  await seed("donationGallery/gallery-rules-hidden", {
    ...photo,
    userId: "gallery-rules-hidden",
    storagePath: "gallery-rules-hidden/photo.png",
  });

  await assertSucceeds(getDoc(doc(member("gallery-rules-owner"), "donationGallery/gallery-rules-public")));
  await assertSucceeds(getDoc(doc(member("gallery-rules-viewer"), "donationGallery/gallery-rules-public")));
  await assertFails(getDoc(doc(member("gallery-rules-viewer"), "donationGallery/gallery-rules-hidden")));
  await assertSucceeds(getDoc(doc(member("gallery-rules-hidden"), "donationGallery/gallery-rules-hidden")));
  await assertFails(getDoc(doc(member("gallery-rules-pending"), "donationGallery/gallery-rules-public")));
  await assertFails(getDoc(doc(member("gallery-rules-suspended-admin"), "donationGallery/gallery-rules-public")));
});

test("community posts and private moderation notes enforce approval, ownership, and admin access", async () => {
  await seedUser("community-owner");
  await seedUser("community-reader");
  await seedUser("community-pending", "member", "pending");
  await seedUser("community-admin", "admin");
  await seedUser("community-pending-admin", "admin", "pending");
  await seedUser("community-suspended-super", "super_admin", "suspended");
  const postFields = {
    authorId: "community-owner",
    kind: "awareness",
    details: "Synthetic community post",
    reviewedBy: "community-admin",
    reviewedAt: Timestamp.now(),
    createdAt: Timestamp.now(),
    updatedAt: Timestamp.now(),
  };
  await seed("communityPosts/community-approved", { ...postFields, status: "approved" });
  await seed("communityPosts/community-pending", { ...postFields, status: "pending" });
  await seed("communityPosts/community-rejected", { ...postFields, status: "rejected" });
  await seed("communityPostReviews/community-approved", {
    authorId: "community-owner",
    reviewedBy: "community-admin",
    reviewedAt: Timestamp.now(),
    adminNote: "Private moderator note",
  });

  const owner = member("community-owner");
  const reader = member("community-reader");
  const pending = member("community-pending");
  const admin = member("community-admin");
  const pendingAdmin = member("community-pending-admin");
  const suspendedSuper = member("community-suspended-super");

  await assertSucceeds(getDoc(doc(owner, "communityPosts/community-approved")));
  await assertSucceeds(getDoc(doc(owner, "communityPosts/community-pending")));
  await assertSucceeds(getDoc(doc(owner, "communityPosts/community-rejected")));
  await assertSucceeds(getDoc(doc(reader, "communityPosts/community-approved")));
  await assertFails(getDoc(doc(reader, "communityPosts/community-pending")));
  await assertFails(getDoc(doc(reader, "communityPosts/community-rejected")));
  await assertSucceeds(getDoc(doc(admin, "communityPosts/community-pending")));
  await assertFails(getDoc(doc(pending, "communityPosts/community-approved")));
  await assertFails(getDoc(doc(pendingAdmin, "communityPosts/community-pending")));
  await assertFails(getDoc(doc(suspendedSuper, "communityPosts/community-pending")));
  await assertFails(setDoc(doc(owner, "communityPosts/forged"), {
    ...postFields,
    authorId: "community-admin",
    status: "approved",
  }));
  await assertFails(updateDoc(doc(owner, "communityPosts/community-pending"), {
    status: "approved",
  }));

  await assertSucceeds(getDoc(doc(owner, "communityPostReviews/community-approved")));
  await assertSucceeds(getDoc(doc(admin, "communityPostReviews/community-approved")));
  await assertFails(getDoc(doc(reader, "communityPostReviews/community-approved")));
  await assertFails(getDoc(doc(pendingAdmin, "communityPostReviews/community-approved")));
  await assertFails(getDoc(doc(suspendedSuper, "communityPostReviews/community-approved")));
  await assertFails(getDocs(collection(owner, "communityPostReviews")));
});

test("assigned moderators can read private coordination data before and after acceptance", async () => {
  const requestId = "request-assignment-boundary";
  await seedUser("request-owner");
  await seedUser("request-moderator", "moderator");
  await seedUser("request-outsider", "moderator");
  await seed(`bloodRequests/${requestId}`, bloodRequest("request-owner", "pending_review"));
  await seed(`bloodRequestPrivateDetails/${requestId}`, privateRequestDetails({
    requesterContact: "private-phone",
  }));
  await seed(`bloodRequestMatches/${requestId}_request-donor`, {
    requestId,
    donorId: "request-donor",
  });
  await seed(`donorResponses/${requestId}_request-donor`, {
    requestId,
    donorId: "request-donor",
  });
  await seed(`moderatorAssignments/${requestId}_request-moderator`, {
    requestId,
    moderatorId: "request-moderator",
    acceptedAt: null,
  });

  const assigned = member("request-moderator");
  const unassigned = member("request-outsider");
  await assertSucceeds(getDoc(doc(assigned, `bloodRequests/${requestId}`)));
  await assertSucceeds(getDoc(doc(assigned, `bloodRequestPrivateDetails/${requestId}`)));
  await assertSucceeds(getDoc(doc(assigned, `bloodRequestMatches/${requestId}_request-donor`)));
  await assertSucceeds(getDoc(doc(assigned, `donorResponses/${requestId}_request-donor`)));
  await assertFails(getDoc(doc(unassigned, `bloodRequests/${requestId}`)));
  await assertFails(getDoc(doc(unassigned, `bloodRequestPrivateDetails/${requestId}`)));

  await seed(`moderatorAssignments/${requestId}_request-moderator`, {
    requestId,
    moderatorId: "request-moderator",
    acceptedAt: Timestamp.now(),
  });
  await assertSucceeds(getDoc(doc(assigned, `bloodRequestPrivateDetails/${requestId}`)));
  await assertSucceeds(getDoc(doc(assigned, `bloodRequestMatches/${requestId}_request-donor`)));
  await assertSucceeds(getDoc(doc(assigned, `donorResponses/${requestId}_request-donor`)));
});

test("notification recipients cannot read another member's request notification", async () => {
  await seedUser("notification-recipient");
  await seedUser("notification-other");
  await seed("notifications/notification-recipient/items/request-event", {
    userId: "notification-recipient",
    type: "request",
    isRead: false,
    isDismissed: false,
  });
  await assertSucceeds(getDoc(doc(member("notification-recipient"), "notifications/notification-recipient/items/request-event")));
  await assertFails(getDoc(doc(member("notification-other"), "notifications/notification-recipient/items/request-event")));
});

test("notifications and preferences require approved ownership", async () => {
  for (const status of ["pending", "rejected", "suspended"]) {
    await seedUser(`notification-${status}`, "super_admin", status);
  }
  await seedUser("notification-approved-super", "super_admin", "approved");
  await seedUser("notification-approved-other", "member", "approved");

  await seed("notifications/notification-approved-super/items/ordinary", {
    userId: "notification-approved-super",
    type: "request",
    isRead: false,
    isDismissed: false,
  });
  await seed("notificationPreferences/notification-approved-super", {
    locale: "en",
    inAppEnabled: true,
    emailEnabled: true,
    bloodRequestEnabled: true,
    donationEnabled: true,
    communityEnabled: true,
  });

  await assertSucceeds(getDoc(doc(member("notification-approved-super"), "notifications/notification-approved-super/items/ordinary")));
  await assertSucceeds(getDoc(doc(member("notification-approved-super"), "notificationPreferences/notification-approved-super")));
  await assertFails(getDoc(doc(member("notification-approved-other"), "notifications/notification-approved-super/items/ordinary")));
  await assertFails(getDoc(doc(member("notification-approved-other"), "notificationPreferences/notification-approved-super")));

  for (const status of ["pending", "rejected", "suspended"]) {
    await seed(`notifications/notification-${status}/items/ordinary`, {
      userId: `notification-${status}`,
      type: "request",
      isRead: false,
      isDismissed: false,
    });
    await seed(`notificationPreferences/notification-${status}`, {
      locale: "en",
      inAppEnabled: true,
      emailEnabled: true,
      bloodRequestEnabled: true,
      donationEnabled: true,
      communityEnabled: true,
    });
    await assertFails(getDoc(doc(member(`notification-${status}`), `notifications/notification-${status}/items/ordinary`)));
    await assertFails(getDoc(doc(member(`notification-${status}`), `notificationPreferences/notification-${status}`)));
  }
});

test("unapproved or unverified users cannot read approved-member content", async () => {
  await seedUser("pending-member", "member", "pending");
  await seedUser("platform-owner", "super_admin", "suspended");
  await seed("campaigns/campaign-a", { status: "approved" });
  const pendingDb = member("pending-member");
  const platformOwnerDb = member("platform-owner");
  const unverifiedDb = environment.authenticatedContext("unverified-member", {
    email: "unverified@example.invalid",
    email_verified: false,
  }).firestore();

  await assertFails(getDoc(doc(pendingDb, "campaigns/campaign-a")));
  await assertFails(getDoc(doc(platformOwnerDb, "campaigns/campaign-a")));
  await assertFails(getDoc(doc(unverifiedDb, "campaigns/campaign-a")));
});

test("blood-request private details are limited to owners, admins, and assigned moderators", async () => {
  await seedUser("request-owner");
  await seedUser("request-outsider");
  await seedUser("assigned-moderator", "moderator");
  await seedUser("assigned-member");
  await seedUser("request-admin", "admin");
  await seed("bloodRequests/request-a", bloodRequest("request-owner", "finding_donors"));
  await seed("bloodRequestPrivateDetails/request-a", privateRequestDetails({
    patientIdentifier: "private patient",
    requesterContact: "private contact",
  }));
  await seed("moderatorAssignments/request-a_assigned-moderator", {
    requestId: "request-a",
    moderatorId: "assigned-moderator",
    acceptedAt: Timestamp.now(),
  });
  await seed("moderatorAssignments/request-a_assigned-member", {
    requestId: "request-a",
    moderatorId: "assigned-member",
    acceptedAt: Timestamp.now(),
  });

  await assertSucceeds(getDoc(doc(member("request-owner"), "bloodRequestPrivateDetails/request-a")));
  await assertSucceeds(getDoc(doc(member("request-admin"), "bloodRequestPrivateDetails/request-a")));
  await assertSucceeds(getDoc(doc(member("assigned-moderator"), "bloodRequestPrivateDetails/request-a")));
  await assertFails(getDoc(doc(member("assigned-member"), "bloodRequestPrivateDetails/request-a")));
  await assertFails(getDoc(doc(member("request-outsider"), "bloodRequestPrivateDetails/request-a")));
  await assertFails(getDocs(collection(member("request-owner"), "bloodRequestPrivateDetails")));
});

test("approved requests are visible to approved members but pending requests are private", async () => {
  await seedUser("request-reader");
  await seed("bloodRequests/active-request", bloodRequest("another-owner", "finding_donors"));
  await seed("bloodRequests/pending-request", bloodRequest("another-owner", "pending_review"));
  const db = member("request-reader");

  await assertSucceeds(getDoc(doc(db, "bloodRequests/active-request")));
  await assertFails(getDoc(doc(db, "bloodRequests/pending-request")));
  await assertFails(setDoc(doc(db, "bloodRequests/forged-request"), {
    requesterId: "request-reader",
    status: "finding_donors",
  }));
});

test("notifications are recipient-only and membership notices cannot be dismissed", async () => {
  await seedUser("notification-owner");
  await seed("notifications/notification-owner/items/ordinary", {
    type: "request",
    isRead: false,
    isDismissed: false,
  });
  await seed("notifications/notification-owner/items/membership", {
    type: "membership",
    isRead: false,
    isDismissed: false,
  });
  const ownerDb = member("notification-owner");
  const otherDb = member("other-member");

  await assertSucceeds(getDoc(doc(ownerDb, "notifications/notification-owner/items/ordinary")));
  await assertFails(getDoc(doc(otherDb, "notifications/notification-owner/items/ordinary")));
  await assertSucceeds(updateDoc(doc(ownerDb, "notifications/notification-owner/items/ordinary"), {
    isRead: true,
    readAt: Timestamp.now(),
  }));
  await assertSucceeds(updateDoc(doc(ownerDb, "notifications/notification-owner/items/membership"), {
    isRead: true,
    readAt: Timestamp.now(),
  }));
  await assertFails(updateDoc(doc(ownerDb, "notifications/notification-owner/items/ordinary"), {
    isRead: false,
    readAt: Timestamp.now(),
  }));
  await assertFails(updateDoc(doc(ownerDb, "notifications/notification-owner/items/membership"), { isDismissed: true }));
  await assertFails(setDoc(doc(ownerDb, "notifications/notification-owner/items/forged"), {
    type: "system",
    isRead: false,
    isDismissed: false,
  }));
});

test("email outbox and audit logs are unavailable to ordinary members", async () => {
  await seedUser("audit-member");
  await seed("notificationEmailOutbox/email-a", { recipientEmail: "private@example.invalid", status: "pending" });
  await seed("auditLogs/audit-a", { action: "membership.approved" });
  const db = member("audit-member");

  await assertFails(getDoc(doc(db, "notificationEmailOutbox/email-a")));
  await assertFails(getDoc(doc(db, "auditLogs/audit-a")));
  await assertFails(setDoc(doc(db, "auditLogs/forged"), { action: "admin.granted" }));
});

test("only verified admins can read operational records", async () => {
  await seedUser("admin-account", "admin");
  await seedUser("super-admin-account", "super_admin");
  await seedUser("regular-member");
  await seedUser("moderator-account", "moderator");
  await seedUser("pending-admin-account", "admin", "pending");
  await seed("auditLogs/audit-b", { action: "review.completed" });
  const adminDb = member("admin-account");
  const superAdminDb = member("super-admin-account");
  const moderatorDb = member("moderator-account");
  const pendingAdminDb = member("pending-admin-account");
  const unverifiedAdminDb = environment.authenticatedContext("admin-account", {
    email: "admin-account@example.invalid",
    email_verified: false,
  }).firestore();

  await assertSucceeds(getDoc(doc(adminDb, "auditLogs/audit-b")));
  await assertSucceeds(getDoc(doc(superAdminDb, "auditLogs/audit-b")));
  await assertFails(getDoc(doc(moderatorDb, "auditLogs/audit-b")));
  await assertFails(getDoc(doc(pendingAdminDb, "auditLogs/audit-b")));
  await assertFails(updateDoc(doc(adminDb, "users/admin-account"), { role: "super_admin" }));
  await assertFails(updateDoc(doc(adminDb, "users/regular-member"), { role: "admin" }));
  await assertFails(getDoc(doc(unverifiedAdminDb, "auditLogs/audit-b")));
  await assertSucceeds(getDoc(doc(superAdminDb, "systemSettings/platform")));
  await assertFails(getDoc(doc(adminDb, "systemSettings/platform")));
});
