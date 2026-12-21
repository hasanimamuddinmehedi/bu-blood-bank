import type { Firestore } from "firebase-admin/firestore";
import { z } from "zod";
import { FIRESTORE_COLLECTIONS } from "../../lib/firebase/collections.ts";
import { parseFirestoreDocument } from "../../lib/firebase/converters.ts";
import {
  FirestoreServiceError,
  withFirestoreErrors,
} from "../../lib/firebase/firestore-errors.ts";
import type { DonorDirectoryEntry } from "../../types/donor.ts";
import type { FirebaseFirestoreActor } from "./actor-context.ts";
import {
  firestoreDonorProfileSchema,
  firestoreUidSchema,
  firestoreUserProfileSchema,
} from "./profile-schemas.ts";

const maximumDirectoryMembers = 500;

function requireApprovedMember(actor: FirebaseFirestoreActor) {
  const uid = firestoreUidSchema.safeParse(actor.uid);
  const email = z.string().email().safeParse(actor.email);
  if (!uid.success || !email.success || actor.emailVerified !== true) {
    throw new FirestoreServiceError(
      "unauthenticated",
      "A verified member session is required.",
    );
  }
  if (actor.membershipStatus !== "approved") {
    throw new FirestoreServiceError(
      "permission-denied",
      "An approved membership is required for donor discovery.",
    );
  }
}

function toDirectoryEntry(
  uid: string,
  profile: z.infer<typeof firestoreUserProfileSchema>,
  donor: z.infer<typeof firestoreDonorProfileSchema>,
): DonorDirectoryEntry {
  return {
    id: uid,
    full_name: profile.fullName,
    department: profile.department,
    program: profile.program,
    blood_group: donor.bloodGroup,
    last_donation_date: donor.lastDonationDate,
    availability_status: donor.availabilityStatus,
  };
}

export async function listFirestoreDonorDirectory(
  db: Firestore,
  actor: FirebaseFirestoreActor,
  limit = maximumDirectoryMembers,
): Promise<DonorDirectoryEntry[]> {
  requireApprovedMember(actor);
  const parsedLimit = z.number().int().min(1).max(maximumDirectoryMembers).safeParse(limit);
  if (!parsedLimit.success) {
    throw new FirestoreServiceError("invalid-argument", "The donor directory limit is invalid.");
  }

  return withFirestoreErrors(async () => {
    const members = await db
      .collection(FIRESTORE_COLLECTIONS.users)
      .where("membershipStatus", "==", "approved")
      .orderBy("fullName")
      .limit(parsedLimit.data)
      .get();
    if (members.empty) return [];

    const donorSnapshots = await db.getAll(
      ...members.docs.map(({ id }) =>
        db.collection(FIRESTORE_COLLECTIONS.donorProfiles).doc(id),
      ),
    );

    return donorSnapshots.flatMap((donorSnapshot, index) => {
      if (!donorSnapshot.exists) return [];
      const profile = parseFirestoreDocument(
        members.docs[index],
        firestoreUserProfileSchema,
        FIRESTORE_COLLECTIONS.users,
      );
      if (profile.membershipStatus !== "approved") return [];
      const donor = parseFirestoreDocument(
        donorSnapshot,
        firestoreDonorProfileSchema,
        FIRESTORE_COLLECTIONS.donorProfiles,
      );
      if (donor.availabilityStatus === "hidden") return [];
      return [toDirectoryEntry(donorSnapshot.id, profile, donor)];
    });
  });
}
export async function getFirestoreDonorProfile(
  db: Firestore,
  actor: FirebaseFirestoreActor,
  targetUid: string,
): Promise<{
  profile: {
    uid: string;
    full_name: string;
    department: string;
    program: string;
    semester: string | null;
    member_type: "student" | "faculty" | "staff" | "alumni";
    bio: string | null;
    avatar_path: string | null;
    membership_status: "approved";
  };
  donor: DonorDirectoryEntry & {
    availability_status: "available" | "unavailable" | "hidden";
    first_verified_donation_date: string | null;
    verified_donation_count: number;
  };
}> {
  requireApprovedMember(actor);
  const uid = firestoreUidSchema.safeParse(targetUid);
  if (!uid.success) {
    throw new FirestoreServiceError("invalid-argument", "The donor profile ID is invalid.");
  }

  return withFirestoreErrors(async () => {
    const [userSnapshot, donorSnapshot] = await db.getAll(
      db.collection(FIRESTORE_COLLECTIONS.users).doc(uid.data),
      db.collection(FIRESTORE_COLLECTIONS.donorProfiles).doc(uid.data),
    );
    if (!userSnapshot.exists || !donorSnapshot.exists) {
      throw new FirestoreServiceError("not-found", "The donor profile was not found.");
    }

    const profile = parseFirestoreDocument(
      userSnapshot,
      firestoreUserProfileSchema,
      FIRESTORE_COLLECTIONS.users,
    );
    const donor = parseFirestoreDocument(
      donorSnapshot,
      firestoreDonorProfileSchema,
      FIRESTORE_COLLECTIONS.donorProfiles,
    );
    if (
      profile.membershipStatus !== "approved" ||
      (uid.data !== actor.uid && donor.availabilityStatus === "hidden")
    ) {
      throw new FirestoreServiceError("not-found", "The donor profile was not found.");
    }

    const approvedDonations = db
      .collection(FIRESTORE_COLLECTIONS.donationRecords)
      .where("userId", "==", uid.data)
      .where("verificationStatus", "==", "approved");
    const [countSnapshot, firstDonationSnapshot] = await Promise.all([
      approvedDonations.count().get(),
      approvedDonations.orderBy("donationDate", "asc").limit(1).get(),
    ]);
    const firstDonation = firstDonationSnapshot.docs[0]?.get("donationDate");
    const verifiedDonationCount = countSnapshot.data().count;
    if (
      !Number.isSafeInteger(verifiedDonationCount) ||
      (firstDonation !== undefined &&
        (typeof firstDonation !== "string" ||
          !/^\d{4}-\d{2}-\d{2}$/.test(firstDonation)))
    ) {
      throw new FirestoreServiceError(
        "failed-precondition",
        "The donor's verified donation history is invalid.",
      );
    }

    return {
      profile: {
        uid: uid.data,
        full_name: profile.fullName,
        department: profile.department,
        program: profile.program,
        semester: profile.semester,
        member_type: profile.memberType,
        bio: profile.bio,
        avatar_path: profile.avatarPath,
        membership_status: "approved",
      },
      donor: {
        ...toDirectoryEntry(uid.data, profile, donor),
        availability_status: donor.availabilityStatus,
        first_verified_donation_date:
          typeof firstDonation === "string" ? firstDonation : null,
        verified_donation_count: verifiedDonationCount,
      },
    };
  });
}
