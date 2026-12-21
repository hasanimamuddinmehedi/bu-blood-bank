import {
  FieldPath,
  Timestamp,
  type Firestore,
} from "firebase-admin/firestore";
import { z } from "zod";
import { FIRESTORE_COLLECTIONS } from "../../lib/firebase/collections.ts";
import { parseFirestoreDocument } from "../../lib/firebase/converters.ts";
import { FirestoreServiceError, withFirestoreErrors } from "../../lib/firebase/firestore-errors.ts";
import {
  donorAvailabilitySchema,
  profileUpdateSchema,
} from "../../validations/auth.ts";
import type { FirebaseFirestoreActor } from "./actor-context";
import {
  bloodGroupSchema,
  firestoreDonorProfileSchema,
  firestoreUidSchema,
  firestoreUserProfileSchema,
  membershipStatusSchema,
  userRoleSchema,
  type FirestoreDonorProfile,
  type FirestoreUserProfile,
} from "./profile-schemas.ts";
import {
  createFirestoreNotificationInTransaction,
  getFirestoreNotificationReference,
} from "./notification-operations.ts";

const adminRoles = new Set(["admin", "super_admin"]);

function requireVerifiedActor(actor: FirebaseFirestoreActor) {
  const uid = firestoreUidSchema.safeParse(actor.uid);
  const email = z.string().email().safeParse(actor.email);
  if (!uid.success || !email.success || actor.emailVerified !== true) {
    throw new FirestoreServiceError(
      "unauthenticated",
      "A verified member session is required.",
    );
  }
}

function requireApprovedMember(actor: FirebaseFirestoreActor) {
  requireVerifiedActor(actor);
  if (actor.membershipStatus !== "approved") {
    throw new FirestoreServiceError(
      "permission-denied",
      "An approved membership is required for this operation.",
    );
  }
}

function requireAdmin(actor: FirebaseFirestoreActor) {
  requireVerifiedActor(actor);
  if (!adminRoles.has(actor.role) || actor.membershipStatus !== "approved") {
    throw new FirestoreServiceError(
      "permission-denied",
      "Administrator access is required for this operation.",
    );
  }
}

function profileWithCurrentAccess(
  profile: FirestoreUserProfile,
  actor: FirebaseFirestoreActor,
): FirestoreUserProfile & { uid: string } {
  return {
    ...profile,
    uid: actor.uid,
    email: actor.email,
    emailVerified: actor.emailVerified,
    role: actor.role,
    membershipStatus: actor.membershipStatus,
  };
}

function getUserReference(db: Firestore, uid: string) {
  return db.collection(FIRESTORE_COLLECTIONS.users).doc(uid);
}

function getDonorReference(db: Firestore, uid: string) {
  return db.collection(FIRESTORE_COLLECTIONS.donorProfiles).doc(uid);
}

function getTrustedVerificationFields(actor: FirebaseFirestoreActor) {
  const email = z.string().email().safeParse(actor.email.trim().toLowerCase());
  const verifiedAt = actor.emailVerifiedAt
    ? new Date(actor.emailVerifiedAt)
    : null;
  if (
    !email.success ||
    (actor.emailVerified &&
      (!verifiedAt || Number.isNaN(verifiedAt.getTime()))) ||
    (!actor.emailVerified && actor.emailVerifiedAt !== null)
  ) {
    throw new FirestoreServiceError(
      "failed-precondition",
      "The trusted email-verification metadata is invalid.",
    );
  }
  return {
    email: email.data,
    emailVerified: actor.emailVerified,
    emailVerifiedAt: verifiedAt ? Timestamp.fromDate(verifiedAt) : null,
    emailVerificationSource: "firebase" as const,
  };
}

export function getMyFirestoreAccess(actor: FirebaseFirestoreActor) {
  requireVerifiedActor(actor);
  return {
    uid: actor.uid,
    email: actor.email,
    emailVerified: actor.emailVerified,
    role: actor.role,
    membershipStatus: actor.membershipStatus,
    source: "firebase" as const,
  };
}

export async function synchronizeFirestoreMemberIdentity(
  db: Firestore,
  identity: FirebaseFirestoreActor,
) {
  const uid = firestoreUidSchema.safeParse(identity.uid);
  if (!uid.success) {
    throw new FirestoreServiceError("invalid-argument", "The member ID is invalid.");
  }
  const trustedIdentity = getTrustedVerificationFields(identity);
  return withFirestoreErrors(async () => {
    const userRef = getUserReference(db, uid.data);
    return db.runTransaction(async (transaction) => {
      const current = await transaction.get(userRef);
      const currentProfile = parseFirestoreDocument(
        current,
        firestoreUserProfileSchema,
        FIRESTORE_COLLECTIONS.users,
      );
      const unchanged = currentProfile.email === trustedIdentity.email
        && currentProfile.emailVerified === trustedIdentity.emailVerified
        && currentProfile.emailVerificationSource === trustedIdentity.emailVerificationSource
        && (
          currentProfile.emailVerifiedAt?.toMillis() ?? null
        ) === (
          trustedIdentity.emailVerifiedAt?.toMillis() ?? null
        );
      if (unchanged) {
        return {
          uid: uid.data,
          ...trustedIdentity,
          updatedAt: currentProfile.updatedAt,
          changed: false,
        };
      }
      const updatedAt = Timestamp.now();
      transaction.update(userRef, { ...trustedIdentity, updatedAt });
      return {
        uid: uid.data,
        ...trustedIdentity,
        updatedAt,
        changed: true,
      };
    });
  });
}

export async function getMyFirestoreProfile(
  db: Firestore,
  actor: FirebaseFirestoreActor,
): Promise<FirestoreUserProfile & { uid: string }> {
  requireVerifiedActor(actor);
  return withFirestoreErrors(async () => {
    const snapshot = await getUserReference(db, actor.uid).get();
    const profile = parseFirestoreDocument(
      snapshot,
      firestoreUserProfileSchema,
      FIRESTORE_COLLECTIONS.users,
    );
    return profileWithCurrentAccess(profile, actor);
  });
}

export async function updateMyFirestoreProfile(
  db: Firestore,
  actor: FirebaseFirestoreActor,
  input: unknown,
  avatarPath?: string,
): Promise<FirestoreUserProfile & { uid: string }> {
  requireVerifiedActor(actor);
  if (avatarPath !== undefined) requireApprovedMember(actor);
  const parsed = profileUpdateSchema.safeParse(input);
  if (
    !parsed.success ||
    (avatarPath !== undefined &&
      !avatarPath.startsWith(`profile-avatars/${actor.uid}/`))
  ) {
    throw new FirestoreServiceError(
      "invalid-argument",
      "The profile fields are invalid.",
    );
  }

  return withFirestoreErrors(async () => {
    const userRef = getUserReference(db, actor.uid);
    const profile = await db.runTransaction(async (transaction) => {
      const current = await transaction.get(userRef);
      const storedProfile = parseFirestoreDocument(
        current,
        firestoreUserProfileSchema,
        FIRESTORE_COLLECTIONS.users,
      );
      const updatedAt = Timestamp.now();
      const trustedIdentity = getTrustedVerificationFields(actor);
      transaction.update(userRef, {
        fullName: parsed.data.fullName,
        phone: parsed.data.phone,
        bio: parsed.data.bio || null,
        ...(avatarPath ? { avatarPath } : {}),
        ...trustedIdentity,
        updatedAt,
      });
      return {
        ...storedProfile,
        fullName: parsed.data.fullName,
        phone: parsed.data.phone,
        bio: parsed.data.bio || null,
        ...(avatarPath ? { avatarPath } : {}),
        ...trustedIdentity,
        updatedAt,
      };
    });
    return profileWithCurrentAccess(profile, actor);
  });
}

export async function getAdminFirestoreProfile(
  db: Firestore,
  actor: FirebaseFirestoreActor,
  targetUid: string,
): Promise<FirestoreUserProfile & { uid: string }> {
  requireAdmin(actor);
  const uid = firestoreUidSchema.safeParse(targetUid);
  if (!uid.success) {
    throw new FirestoreServiceError("invalid-argument", "The member ID is invalid.");
  }

  return withFirestoreErrors(async () => {
    const snapshot = await getUserReference(db, uid.data).get();
    return {
      ...parseFirestoreDocument(
        snapshot,
        firestoreUserProfileSchema,
        FIRESTORE_COLLECTIONS.users,
      ),
      uid: uid.data,
    };
  });
}

export async function getAdminFirestoreProfilesByIds(
  db: Firestore,
  actor: FirebaseFirestoreActor,
  targetUids: unknown,
): Promise<Array<FirestoreUserProfile & { uid: string }>> {
  requireAdmin(actor);
  const parsedUids = z.array(firestoreUidSchema).max(100).safeParse(targetUids);
  if (!parsedUids.success) {
    throw new FirestoreServiceError(
      "invalid-argument",
      "The member profile list is invalid.",
    );
  }
  const uniqueUids = [...new Set(parsedUids.data)];
  if (!uniqueUids.length) return [];
  return withFirestoreErrors(async () => {
    const snapshots = await db.getAll(
      ...uniqueUids.map((uid) => getUserReference(db, uid)),
    );
    return snapshots.flatMap((snapshot) =>
      snapshot.exists
        ? [{
            ...parseFirestoreDocument(
              snapshot,
              firestoreUserProfileSchema,
              FIRESTORE_COLLECTIONS.users,
            ),
            uid: snapshot.id,
          }]
        : [],
    );
  });
}

export async function listAdminFirestoreProfiles(
  db: Firestore,
  actor: FirebaseFirestoreActor,
  options: {
    role?: string;
    membershipStatus?: string;
    department?: string;
    limit?: number;
    after?: string;
  } = {},
): Promise<{
  profiles: Array<FirestoreUserProfile & { uid: string }>;
  nextCursor: string | null;
}> {
  requireAdmin(actor);
  const membershipStatus = options.membershipStatus === undefined
    ? undefined
    : z.enum(["pending", "approved", "rejected", "suspended"]).safeParse(
        options.membershipStatus,
      );
  const role = options.role === undefined
    ? undefined
    : userRoleSchema.safeParse(options.role);
  const department = options.department === undefined
    ? undefined
    : z.string().trim().min(2).max(120).safeParse(options.department);
  const limit = z.number().int().min(1).max(100).default(25).safeParse(options.limit);
  const cursor = options.after === undefined
    ? undefined
    : firestoreUidSchema.safeParse(options.after);
  if (
    (role && !role.success) ||
    (membershipStatus && !membershipStatus.success) ||
    (department && !department.success) ||
    !limit.success ||
    (cursor && !cursor.success)
  ) {
    throw new FirestoreServiceError("invalid-argument", "The member query is invalid.");
  }

  return withFirestoreErrors(async () => {
    const users = db.collection(FIRESTORE_COLLECTIONS.users);
    let query = users.orderBy("fullName").orderBy(FieldPath.documentId());
    if (membershipStatus?.success) {
      query = query.where("membershipStatus", "==", membershipStatus.data);
    }
    if (role?.success) {
      query = query.where("role", "==", role.data);
    }
    if (department?.success) {
      query = query.where("department", "==", department.data);
    }
    if (cursor?.success) {
      const cursorSnapshot = await getUserReference(db, cursor.data).get();
      if (!cursorSnapshot.exists) {
        throw new FirestoreServiceError(
          "invalid-argument",
          "The member page cursor is no longer available.",
        );
      }
      query = query.startAfter(cursorSnapshot);
    }

    const result = await query.limit(limit.data + 1).get();
    const page = result.docs.slice(0, limit.data);
    const profiles = page.map((snapshot) => ({
      ...parseFirestoreDocument(
        snapshot,
        firestoreUserProfileSchema,
        FIRESTORE_COLLECTIONS.users,
      ),
      uid: snapshot.id,
    }));
    return {
      profiles,
      nextCursor: result.docs.length > limit.data
        ? page.at(-1)?.id ?? null
        : null,
    };
  });
}

export async function getMyFirestoreDonorProfile(
  db: Firestore,
  actor: FirebaseFirestoreActor,
): Promise<FirestoreDonorProfile> {
  requireApprovedMember(actor);
  return withFirestoreErrors(async () => {
    const snapshot = await getDonorReference(db, actor.uid).get();
    return parseFirestoreDocument(
      snapshot,
      firestoreDonorProfileSchema,
      FIRESTORE_COLLECTIONS.donorProfiles,
    );
  });
}

export async function getAdminFirestoreDonorProfile(
  db: Firestore,
  actor: FirebaseFirestoreActor,
  targetUid: string,
): Promise<FirestoreDonorProfile> {
  requireAdmin(actor);
  const uid = firestoreUidSchema.safeParse(targetUid);
  if (!uid.success) {
    throw new FirestoreServiceError("invalid-argument", "The member ID is invalid.");
  }
  return withFirestoreErrors(async () => {
    const snapshot = await getDonorReference(db, uid.data).get();
    return parseFirestoreDocument(
      snapshot,
      firestoreDonorProfileSchema,
      FIRESTORE_COLLECTIONS.donorProfiles,
    );
  });
}

export async function listAdminFirestoreDonors(
  db: Firestore,
  actor: FirebaseFirestoreActor,
  limit = 100,
): Promise<Array<{
  uid: string;
  profile: FirestoreUserProfile;
  donor: FirestoreDonorProfile;
}>> {
  requireAdmin(actor);
  const parsedLimit = z.number().int().min(1).max(100).safeParse(limit);
  if (!parsedLimit.success) {
    throw new FirestoreServiceError("invalid-argument", "The donor query limit is invalid.");
  }

  return withFirestoreErrors(async () => {
    const donorSnapshots = await db
      .collection(FIRESTORE_COLLECTIONS.donorProfiles)
      .orderBy("updatedAt", "desc")
      .limit(parsedLimit.data)
      .get();
    const userSnapshots = donorSnapshots.empty
      ? []
      : await db.getAll(
          ...donorSnapshots.docs.map((snapshot) =>
            getUserReference(db, snapshot.id),
          ),
        );

    return donorSnapshots.docs.map((donorSnapshot, index) => {
      const userSnapshot = userSnapshots[index];
      if (!userSnapshot?.exists) {
        throw new FirestoreServiceError(
          "failed-precondition",
          "A donor profile has no corresponding member profile.",
        );
      }
      return {
        uid: donorSnapshot.id,
        profile: parseFirestoreDocument(
          userSnapshot,
          firestoreUserProfileSchema,
          FIRESTORE_COLLECTIONS.users,
        ),
        donor: parseFirestoreDocument(
          donorSnapshot,
          firestoreDonorProfileSchema,
          FIRESTORE_COLLECTIONS.donorProfiles,
        ),
      };
    });
  });
}

export async function updateAdminFirestoreDonorEligibility(
  db: Firestore,
  actor: FirebaseFirestoreActor,
  targetUid: string,
  input: unknown,
): Promise<FirestoreDonorProfile> {
  requireAdmin(actor);
  const uid = firestoreUidSchema.safeParse(targetUid);
  const eligibilityStatus = z.enum(["unknown", "eligible", "deferred"]).safeParse(input);
  if (!uid.success || !eligibilityStatus.success) {
    throw new FirestoreServiceError(
      "invalid-argument",
      "The donor eligibility update is invalid.",
    );
  }
  if (uid.data === actor.uid) {
    throw new FirestoreServiceError(
      "permission-denied",
      "Administrators cannot change their own eligibility.",
    );
  }

  return withFirestoreErrors(async () => {
    const donorRef = getDonorReference(db, uid.data);
    const auditRef = db.collection(FIRESTORE_COLLECTIONS.auditLogs).doc();
    return db.runTransaction(async (transaction) => {
      const current = await transaction.get(donorRef);
      const donor = parseFirestoreDocument(
        current,
        firestoreDonorProfileSchema,
        FIRESTORE_COLLECTIONS.donorProfiles,
      );
      const updatedAt = Timestamp.now();
      const updatedDonor = {
        ...donor,
        eligibilityStatus: eligibilityStatus.data,
        updatedAt,
      };
      transaction.update(donorRef, {
        eligibilityStatus: updatedDonor.eligibilityStatus,
        updatedAt,
      });
      transaction.create(auditRef, {
        actorId: actor.uid,
        action: "donor_eligibility_updated",
        entityType: "donor_profile",
        entityId: uid.data,
        metadata: { eligibilityStatus: eligibilityStatus.data },
        createdAt: updatedAt,
      });
      return updatedDonor;
    });
  });
}

export async function updateAdminFirestoreMemberAccess(
  db: Firestore,
  actor: FirebaseFirestoreActor,
  targetUid: string,
  input: unknown,
): Promise<FirestoreUserProfile & { uid: string }> {
  requireAdmin(actor);
  const uid = firestoreUidSchema.safeParse(targetUid);
  const access = z.object({
    role: z.enum(["member", "moderator", "admin"]),
    membershipStatus: membershipStatusSchema,
  }).strict().safeParse(input);
  if (!uid.success || !access.success) {
    throw new FirestoreServiceError(
      "invalid-argument",
      "The member access update is invalid.",
    );
  }
  if (uid.data === actor.uid) {
    throw new FirestoreServiceError(
      "permission-denied",
      "Administrators cannot change their own access.",
    );
  }

  return withFirestoreErrors(async () => {
    const userRef = getUserReference(db, uid.data);
    const auditRef = db.collection(FIRESTORE_COLLECTIONS.auditLogs).doc();
    return db.runTransaction(async (transaction) => {
      const current = await transaction.get(userRef);
      const profile = parseFirestoreDocument(
        current,
        firestoreUserProfileSchema,
        FIRESTORE_COLLECTIONS.users,
      );
      if (profile.role === "super_admin") {
        throw new FirestoreServiceError(
          "permission-denied",
          "The platform-owner account cannot be modified.",
        );
      }
      if (actor.role !== "super_admin" && profile.role === "admin") {
        throw new FirestoreServiceError(
          "permission-denied",
          "Only a Super Admin may modify an administrator account.",
        );
      }

      const membershipChanged = profile.membershipStatus !== access.data.membershipStatus;
      const lifecycleEvent = membershipChanged
        ? access.data.membershipStatus === "approved"
          ? {
            title: profile.membershipStatus === "suspended"
              ? "Membership restored"
              : "Membership approved",
            message: profile.membershipStatus === "suspended"
              ? "Your membership has been restored."
              : "Your membership application has been approved.",
            messageBn: profile.membershipStatus === "suspended"
              ? "আপনার সদস্যপদ পুনর্বহাল করা হয়েছে।"
              : "আপনার সদস্যতার আবেদন অনুমোদিত হয়েছে।",
          }
          : access.data.membershipStatus === "rejected"
            ? {
              title: "Membership rejected",
              message: "Your membership application was not approved. Sign in to review your membership status.",
              messageBn: "আপনার সদস্যতার আবেদন অনুমোদিত হয়নি। সদস্যতার অবস্থা দেখতে সাইন ইন করুন।",
            }
            : access.data.membershipStatus === "suspended"
              ? {
                title: "Membership suspended",
                message: "Your membership has been suspended. Sign in to review your membership status.",
                messageBn: "আপনার সদস্যপদ স্থগিত করা হয়েছে। সদস্যতার অবস্থা দেখতে সাইন ইন করুন।",
              }
              : {
                title: "Membership status updated",
                message: "Your membership status has changed. Sign in to review the current status.",
                messageBn: "আপনার সদস্যতার অবস্থা পরিবর্তিত হয়েছে। বর্তমান অবস্থা দেখতে সাইন ইন করুন।",
              }
        : null;
      const notificationKey = lifecycleEvent
        ? `membership-status:${uid.data}:${auditRef.id}`
        : null;
      const notificationRef = notificationKey
        ? getFirestoreNotificationReference(db, uid.data, notificationKey)
        : null;
      const preferenceRef = lifecycleEvent
        ? db.collection(FIRESTORE_COLLECTIONS.notificationPreferences).doc(uid.data)
        : null;
      let notificationSnapshot: FirebaseFirestore.DocumentSnapshot | undefined;
      let preferenceSnapshot: FirebaseFirestore.DocumentSnapshot | undefined;
      if (notificationRef && preferenceRef) {
        [notificationSnapshot, preferenceSnapshot] = await Promise.all([
          transaction.get(notificationRef),
          transaction.get(preferenceRef),
        ]);
      }

      const updatedAt = Timestamp.now();
      transaction.update(userRef, {
        role: access.data.role,
        membershipStatus: access.data.membershipStatus,
        updatedAt,
      });
      transaction.create(auditRef, {
        actorId: actor.uid,
        action: "member_access_updated",
        entityType: "profile",
        entityId: uid.data,
        metadata: {
          before: {
            role: profile.role,
            membershipStatus: profile.membershipStatus,
          },
          after: {
            role: access.data.role,
            membershipStatus: access.data.membershipStatus,
          },
        },
        createdAt: updatedAt,
      });
      if (lifecycleEvent && notificationKey && notificationSnapshot && preferenceSnapshot) {
        createFirestoreNotificationInTransaction(transaction, db, {
          recipientUid: uid.data,
          recipient: profile,
          preferenceData: preferenceSnapshot.data(),
          title: lifecycleEvent.title,
          message: lifecycleEvent.message,
          messageBn: lifecycleEvent.messageBn,
          type: "membership",
          relatedEntityType: "membership",
          relatedEntityId: uid.data,
          dedupeKey: notificationKey,
          metadata: { status: access.data.membershipStatus },
          now: updatedAt,
          alreadyExists: notificationSnapshot.exists,
        });
      }
      return {
        ...profile,
        uid: uid.data,
        role: access.data.role,
        membershipStatus: access.data.membershipStatus,
        updatedAt,
      };
    });
  });
}

export async function createMyFirestoreDonorProfile(
  db: Firestore,
  actor: FirebaseFirestoreActor,
  input: unknown,
): Promise<FirestoreDonorProfile> {
  requireVerifiedActor(actor);
  if (
    actor.membershipStatus !== "pending" &&
    actor.membershipStatus !== "approved"
  ) {
    throw new FirestoreServiceError(
      "permission-denied",
      "Rejected or suspended members cannot create donor profiles.",
    );
  }
  const bloodGroup = bloodGroupSchema.safeParse(input);
  if (!bloodGroup.success) {
    throw new FirestoreServiceError("invalid-argument", "The blood group is invalid.");
  }

  return withFirestoreErrors(async () => {
    const userRef = getUserReference(db, actor.uid);
    const donorRef = getDonorReference(db, actor.uid);
    const created = await db.runTransaction(async (transaction) => {
      const [userSnapshot, donorSnapshot] = await Promise.all([
        transaction.get(userRef),
        transaction.get(donorRef),
      ]);
      parseFirestoreDocument(
        userSnapshot,
        firestoreUserProfileSchema,
        FIRESTORE_COLLECTIONS.users,
      );
      if (donorSnapshot.exists) {
        throw new FirestoreServiceError(
          "already-exists",
          "A donor profile already exists for this member.",
        );
      }
      const now = Timestamp.now();
      const trustedIdentity = getTrustedVerificationFields(actor);
      transaction.update(userRef, {
        ...trustedIdentity,
        updatedAt: now,
      });
      const donor: FirestoreDonorProfile = {
        bloodGroup: bloodGroup.data,
        lastDonationDate: null,
        availabilityStatus: "unavailable",
        availabilityNote: null,
        preferredLocation: null,
        eligibilityStatus: "unknown",
        preferredContactMethod: "platform",
        createdAt: now,
        updatedAt: now,
      };
      transaction.create(donorRef, donor);
      return donor;
    });
    return created;
  });
}

export async function updateMyFirestoreDonorPreferences(
  db: Firestore,
  actor: FirebaseFirestoreActor,
  input: unknown,
): Promise<FirestoreDonorProfile> {
  requireApprovedMember(actor);
  const parsed = donorAvailabilitySchema.safeParse(input);
  if (!parsed.success) {
    throw new FirestoreServiceError(
      "invalid-argument",
      "The donor preference fields are invalid.",
    );
  }

  return withFirestoreErrors(async () => {
    const donorRef = getDonorReference(db, actor.uid);
    const historyRef = db.collection(FIRESTORE_COLLECTIONS.donorAvailabilityHistory).doc();
    return db.runTransaction(async (transaction) => {
      const [current, userSnapshot] = await Promise.all([
        transaction.get(donorRef),
        transaction.get(getUserReference(db, actor.uid)),
      ]);
      parseFirestoreDocument(
        userSnapshot,
        firestoreUserProfileSchema,
        FIRESTORE_COLLECTIONS.users,
      );
      const donor = parseFirestoreDocument(
        current,
        firestoreDonorProfileSchema,
        FIRESTORE_COLLECTIONS.donorProfiles,
      );
      const updatedAt = Timestamp.now();
      const updatedDonor: FirestoreDonorProfile = {
        ...donor,
        bloodGroup: parsed.data.bloodGroup,
        availabilityStatus: parsed.data.availabilityStatus,
        availabilityNote: parsed.data.availabilityNote || null,
        preferredLocation: parsed.data.preferredLocation || null,
        preferredContactMethod: parsed.data.preferredContactMethod,
        updatedAt,
      };

      transaction.update(donorRef, {
        bloodGroup: updatedDonor.bloodGroup,
        availabilityStatus: updatedDonor.availabilityStatus,
        availabilityNote: updatedDonor.availabilityNote,
        preferredLocation: updatedDonor.preferredLocation,
        preferredContactMethod: updatedDonor.preferredContactMethod,
        updatedAt,
      });
      transaction.update(getUserReference(db, actor.uid), {
        ...getTrustedVerificationFields(actor),
        updatedAt,
      });
      if (
        donor.availabilityStatus !== updatedDonor.availabilityStatus ||
        donor.availabilityNote !== updatedDonor.availabilityNote
      ) {
        transaction.create(historyRef, {
          userId: actor.uid,
          previousStatus: donor.availabilityStatus,
          newStatus: updatedDonor.availabilityStatus,
          note: updatedDonor.availabilityNote,
          changedAt: updatedAt,
        });
      }
      return updatedDonor;
    });
  });
}
