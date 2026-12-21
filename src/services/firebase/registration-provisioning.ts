import { createHash } from "node:crypto";
import {
  Timestamp,
  type Firestore,
} from "firebase-admin/firestore";
import { FIRESTORE_COLLECTIONS } from "../../lib/firebase/collections.ts";
import { FirestoreServiceError } from "../../lib/firebase/firestore-errors.ts";
import {
  createFirestoreNotificationInTransaction,
  getFirestoreNotificationReference,
} from "../firestore/notification-operations.ts";
import { registrationProfileSchema } from "../../validations/auth.ts";

type FirebaseRegistrationIdentity = {
  uid: string;
  email: string;
  emailVerified: boolean;
};

function getEmailIndexId(email: string) {
  return createHash("sha256").update(email).digest("hex");
}

export async function provisionFirebaseRegistration(
  db: Firestore,
  identity: FirebaseRegistrationIdentity,
  input: unknown,
) {
  const parsed = registrationProfileSchema.safeParse(input);
  const uid = /^[A-Za-z0-9_-]{1,128}$/.test(identity.uid);
  const email = identity.email.trim().toLowerCase();
  if (
    !parsed.success ||
    !uid ||
    !zodEmailIsValid(email) ||
    parsed.data.email !== email
  ) {
    throw new FirestoreServiceError(
      "invalid-argument",
      "The Firebase registration details are invalid.",
    );
  }

  const userRef = db.collection(FIRESTORE_COLLECTIONS.users).doc(identity.uid);
  const donorRef = db.collection(FIRESTORE_COLLECTIONS.donorProfiles).doc(identity.uid);
  const emailIndexRef = db.collection("emailIndex").doc(getEmailIndexId(email));
  const memberNotificationKey = `membership-application:${identity.uid}`;
  const memberNotificationRef = getFirestoreNotificationReference(
    db,
    identity.uid,
    memberNotificationKey,
  );
  const memberPreferencesRef = db.collection(FIRESTORE_COLLECTIONS.notificationPreferences)
    .doc(identity.uid);
  const now = Timestamp.now();

  return db.runTransaction(async (transaction) => {
    const [userSnapshot, donorSnapshot, emailIndexSnapshot, memberNotificationSnapshot,
      memberPreferencesSnapshot] = await Promise.all([
      transaction.get(userRef),
      transaction.get(donorRef),
      transaction.get(emailIndexRef),
      transaction.get(memberNotificationRef),
      transaction.get(memberPreferencesRef),
    ]);

    if (userSnapshot.exists || donorSnapshot.exists || emailIndexSnapshot.exists) {
      if (
        userSnapshot.exists &&
        donorSnapshot.exists &&
        emailIndexSnapshot.data()?.uid === identity.uid &&
        userSnapshot.data()?.email === email
      ) {
        return { uid: identity.uid, created: false };
      }
      throw new FirestoreServiceError(
        "already-exists",
        "A Firebase member profile already exists or this email is already in use.",
      );
    }

    const { data } = parsed;
    transaction.create(userRef, {
      email,
      fullName: data.fullName,
      phone: data.phone,
      studentId: data.studentId || null,
      department: data.department,
      program: data.program,
      batch: data.batch || null,
      semester: data.semester || null,
      memberType: data.memberType,
      avatarPath: null,
      bio: null,
      role: "member",
      membershipStatus: "pending",
      emailVerified: identity.emailVerified,
      emailVerifiedAt: identity.emailVerified ? now : null,
      emailVerificationSource: "firebase",
      createdAt: now,
      updatedAt: now,
    });
    transaction.create(donorRef, {
      bloodGroup: data.bloodGroup,
      lastDonationDate: null,
      availabilityStatus: "unavailable",
      availabilityNote: null,
      preferredLocation: null,
      eligibilityStatus: "unknown",
      preferredContactMethod: "platform",
      createdAt: now,
      updatedAt: now,
    });
    createFirestoreNotificationInTransaction(transaction, db, {
      recipientUid: identity.uid,
      recipient: {
        email,
        emailVerified: identity.emailVerified,
        emailVerificationSource: "firebase",
      },
      preferenceData: memberPreferencesSnapshot.data(),
      title: "Membership application received",
      message: "Your membership application was received and is awaiting review.",
      messageBn: "আপনার সদস্যতার আবেদন গ্রহণ করা হয়েছে এবং পর্যালোচনার অপেক্ষায় রয়েছে।",
      type: "membership",
      relatedEntityType: "membership",
      relatedEntityId: identity.uid,
      dedupeKey: memberNotificationKey,
      metadata: { status: "pending" },
      now,
      alreadyExists: memberNotificationSnapshot.exists,
    });
    transaction.create(emailIndexRef, { uid: identity.uid, email });
    return { uid: identity.uid, created: true };
  });
}

function zodEmailIsValid(value: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}
