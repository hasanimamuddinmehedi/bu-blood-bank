import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { getApps, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore, Timestamp } from "firebase-admin/firestore";
import {
  firestoreDonorProfileSchema,
  firestoreUserProfileSchema,
} from "../src/services/firestore/profile-schemas.ts";

const requiredEmulators = [
  ["FIREBASE_AUTH_EMULATOR_HOST", "9099"],
  ["FIRESTORE_EMULATOR_HOST", "8080"],
  ["FIREBASE_STORAGE_EMULATOR_HOST", "9199"],
];

export class EmulatorSuperAdminProvisioningError extends Error {
  constructor(code) {
    super(code);
    this.name = "EmulatorSuperAdminProvisioningError";
    this.code = code;
  }
}

function isExpectedLoopbackEndpoint(value, expectedPort) {
  try {
    const url = new URL(value.includes("://") ? value : `http://${value}`);
    return ["localhost", "127.0.0.1", "::1"].includes(url.hostname)
      && url.port === expectedPort
      && url.pathname === "/"
      && !url.username
      && !url.password
      && !url.search
      && !url.hash;
  } catch {
    return false;
  }
}

export function assertEmulatorOnlyEnvironment(environment) {
  if (
    environment.NODE_ENV === "production"
    || environment.FIREBASE_EMULATORS_REQUIRED !== "true"
    || environment.NEXT_PUBLIC_FIREBASE_USE_EMULATORS !== "true"
    || !environment.FIREBASE_PROJECT_ID
    || environment.NEXT_PUBLIC_FIREBASE_PROJECT_ID !== environment.FIREBASE_PROJECT_ID
  ) {
    throw new EmulatorSuperAdminProvisioningError("emulators_required");
  }
  for (const [name, port] of requiredEmulators) {
    if (!isExpectedLoopbackEndpoint(environment[name] ?? "", port)) {
      throw new EmulatorSuperAdminProvisioningError("emulator_endpoint_invalid");
    }
  }
  if (!isExpectedLoopbackEndpoint(environment.STORAGE_EMULATOR_HOST ?? "", "9199")) {
    throw new EmulatorSuperAdminProvisioningError("storage_emulator_required");
  }
}

function emailIndexId(email) {
  return createHash("sha256").update(email).digest("hex");
}

function createTestDonorProfile(now) {
  return {
    bloodGroup: "O+",
    lastDonationDate: null,
    availabilityStatus: "unavailable",
    availabilityNote: null,
    preferredLocation: null,
    eligibilityStatus: "unknown",
    preferredContactMethod: "platform",
    createdAt: now,
    updatedAt: now,
  };
}

function createTestUserProfile(user, now) {
  return {
    email: user.email.trim().toLowerCase(),
    fullName: user.displayName?.trim() || "Emulator Super Admin Test",
    phone: "0000000000",
    studentId: null,
    department: "Local testing",
    program: "Local testing",
    batch: null,
    semester: null,
    memberType: "staff",
    avatarPath: null,
    bio: null,
    role: "super_admin",
    membershipStatus: "approved",
    emailVerified: true,
    emailVerifiedAt: now,
    emailVerificationSource: "firebase",
    createdAt: now,
    updatedAt: now,
  };
}

export async function provisionEmulatorSuperAdmin(auth, db, requestedEmail) {
  const email = typeof requestedEmail === "string"
    ? requestedEmail.trim().toLowerCase()
    : "";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new EmulatorSuperAdminProvisioningError("email_invalid");
  }

  let user;
  try {
    user = await auth.getUserByEmail(email);
  } catch (error) {
    if (
      error
      && typeof error === "object"
      && "code" in error
      && error.code === "auth/user-not-found"
    ) {
      throw new EmulatorSuperAdminProvisioningError("auth_emulator_user_required");
    }
    throw error;
  }
  if (
    user.email?.trim().toLowerCase() !== email
    || user.disabled
    || user.emailVerified !== true
  ) {
    throw new EmulatorSuperAdminProvisioningError("auth_emulator_identity_ineligible");
  }

  const uid = user.uid;
  const userRef = db.collection("users").doc(uid);
  const donorRef = db.collection("donorProfiles").doc(uid);
  const emailIndexRef = db.collection("emailIndex").doc(emailIndexId(email));
  const now = Timestamp.now();
  const result = await db.runTransaction(async (transaction) => {
    const [profileSnapshot, donorSnapshot, emailIndexSnapshot] = await Promise.all([
      transaction.get(userRef),
      transaction.get(donorRef),
      transaction.get(emailIndexRef),
    ]);

    if (
      emailIndexSnapshot.exists
      && emailIndexSnapshot.data()?.uid !== uid
    ) {
      throw new EmulatorSuperAdminProvisioningError("email_index_uid_mismatch");
    }

    let profile = profileSnapshot.data();
    if (profileSnapshot.exists) {
      const parsed = firestoreUserProfileSchema.safeParse(profile);
      if (!parsed.success || parsed.data.email !== email) {
        throw new EmulatorSuperAdminProvisioningError("existing_profile_mismatch");
      }
      profile = parsed.data;
    } else {
      profile = createTestUserProfile(user, now);
      const parsed = firestoreUserProfileSchema.safeParse(profile);
      if (!parsed.success) {
        throw new EmulatorSuperAdminProvisioningError("test_profile_invalid");
      }
      transaction.create(userRef, profile);
    }

    let donorProfile = donorSnapshot.data();
    if (donorSnapshot.exists) {
      const parsed = firestoreDonorProfileSchema.safeParse(donorProfile);
      if (!parsed.success) {
        throw new EmulatorSuperAdminProvisioningError("existing_donor_profile_invalid");
      }
      donorProfile = parsed.data;
    } else {
      donorProfile = createTestDonorProfile(now);
      transaction.create(donorRef, donorProfile);
    }

    const changedFields = [];
    if (profileSnapshot.exists) {
      const updates = {};
      if (profile.role !== "super_admin") {
        updates.role = "super_admin";
        changedFields.push("role");
      }
      if (profile.membershipStatus !== "approved") {
        updates.membershipStatus = "approved";
        changedFields.push("membershipStatus");
      }
      if (profile.emailVerified !== true) {
        updates.emailVerified = true;
        updates.emailVerifiedAt = now;
        updates.emailVerificationSource = "firebase";
        changedFields.push("emailVerificationMetadata");
      }
      if (Object.keys(updates).length) {
        updates.updatedAt = now;
        transaction.update(userRef, updates);
      }
    } else {
      changedFields.push("userProfile");
    }
    if (!donorSnapshot.exists) changedFields.push("donorProfile");

    if (!emailIndexSnapshot.exists) {
      transaction.create(emailIndexRef, { uid, email });
      changedFields.push("emailIndex");
    } else if (emailIndexSnapshot.data()?.email !== email) {
      throw new EmulatorSuperAdminProvisioningError("email_index_mismatch");
    }

    if (changedFields.length) {
      transaction.create(db.collection("auditLogs").doc(), {
        actorId: "emulator-test-provisioning",
        action: "emulator_super_admin_provisioned",
        entityType: "user",
        entityId: uid,
        metadata: {
          source: "local_firebase_emulator_only",
          changedFields,
          previousRole: profileSnapshot.exists ? profile.role : null,
          previousMembershipStatus: profileSnapshot.exists ? profile.membershipStatus : null,
          role: "super_admin",
          membershipStatus: "approved",
        },
        createdAt: now,
      });
    }

    return { changed: changedFields.length > 0, changedFields };
  });

  const [verifiedProfile, verifiedDonor] = await Promise.all([
    userRef.get(),
    donorRef.get(),
  ]);
  if (
    !verifiedProfile.exists
    || !verifiedDonor.exists
    || verifiedProfile.id !== uid
    || verifiedDonor.id !== uid
    || verifiedProfile.get("role") !== "super_admin"
    || verifiedProfile.get("membershipStatus") !== "approved"
    || verifiedProfile.get("email") !== email
  ) {
    throw new EmulatorSuperAdminProvisioningError("post_provision_verification_failed");
  }

  return {
    authAndProfileUidMatch: verifiedProfile.id === user.uid,
    donorProfileUidMatch: verifiedDonor.id === user.uid,
    role: verifiedProfile.get("role"),
    membershipStatus: verifiedProfile.get("membershipStatus"),
    changed: result.changed,
    changedFields: result.changedFields,
  };
}

async function main() {
  assertEmulatorOnlyEnvironment(process.env);
  const email = process.env.SUPER_ADMIN_TEST_EMAIL;
  if (!email) throw new EmulatorSuperAdminProvisioningError("test_email_required");

  const projectId = process.env.FIREBASE_PROJECT_ID;
  const app = getApps()[0] ?? initializeApp({ projectId });
  try {
    const result = await provisionEmulatorSuperAdmin(
      getAuth(app),
      getFirestore(app),
      email,
    );
    console.log(JSON.stringify({ environment: "firebase-emulator", ...result }));
  } finally {
    await app.delete();
  }
}

const invokedPath = process.argv[1]
  ? resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))
  : false;
if (invokedPath) {
  main().catch((error) => {
    console.error(error instanceof EmulatorSuperAdminProvisioningError ? error.code : "provisioning_failed");
    process.exitCode = 1;
  });
}
