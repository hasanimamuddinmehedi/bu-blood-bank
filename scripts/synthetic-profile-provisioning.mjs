import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { getApps, initializeApp } from "firebase-admin/app";
import { getFirestore, Timestamp } from "firebase-admin/firestore";
import { firestoreUserProfileSchema } from "../src/services/firestore/profile-schemas.ts";

const demoProjectId = "demo-bu-blood-bank";
const maximumProfiles = 100;

export class SyntheticProvisioningError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "SyntheticProvisioningError";
    this.code = code;
  }
}

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function validateSyntheticProfileManifest(input) {
  if (!Array.isArray(input) || input.length < 1 || input.length > maximumProfiles) {
    throw new SyntheticProvisioningError(
      "invalid_manifest",
      `The manifest must contain between 1 and ${maximumProfiles} profiles.`,
    );
  }

  const uids = new Set();
  const emails = new Set();
  const profiles = input.map((entry) => {
    if (!isRecord(entry) || !isRecord(entry.profile)) {
      throw new SyntheticProvisioningError("invalid_mapping", "Each entry requires an explicit UID mapping and profile.");
    }

    const { firebaseUid, firestoreUid, profile } = entry;
    if (
      typeof firebaseUid !== "string"
      || typeof firestoreUid !== "string"
      || !/^[A-Za-z0-9_-]{1,128}$/.test(firebaseUid)
      || firebaseUid !== firestoreUid
    ) {
      throw new SyntheticProvisioningError(
        "uid_mismatch",
        "Firebase Auth and Firestore UIDs must be explicitly present and identical.",
      );
    }
    if (uids.has(firebaseUid)) {
      throw new SyntheticProvisioningError("duplicate_uid", "The manifest contains a duplicate UID mapping.");
    }
    uids.add(firebaseUid);

    if (
      typeof profile.email !== "string"
      || profile.email !== profile.email.trim().toLowerCase()
      || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(profile.email)
    ) {
      throw new SyntheticProvisioningError(
        "invalid_email",
        "Each email must be valid, trimmed, and lowercase.",
      );
    }
    if (emails.has(profile.email)) {
      throw new SyntheticProvisioningError("duplicate_email", "The manifest contains a duplicate normalized email.");
    }
    emails.add(profile.email);

    if (profile.role !== "member" || profile.membershipStatus !== "pending") {
      throw new SyntheticProvisioningError(
        "privileged_profile",
        "Provisioning only creates pending member profiles; elevated access must be granted through a separately authorized workflow.",
      );
    }
    if (profile.emailVerified !== false) {
      throw new SyntheticProvisioningError(
        "untrusted_verification",
        "Synthetic profiles must start unverified; verification metadata is synchronized from Firebase Auth.",
      );
    }

    const now = Timestamp.now();
    const parsed = firestoreUserProfileSchema.safeParse({
      ...profile,
      emailVerified: false,
      emailVerifiedAt: null,
      emailVerificationSource: null,
      createdAt: now,
      updatedAt: now,
    });
    if (!parsed.success) {
      throw new SyntheticProvisioningError("invalid_profile", "A profile does not match the Firestore member schema.");
    }
    return { uid: firebaseUid, profile: parsed.data };
  });

  return profiles;
}

export async function provisionSyntheticProfiles(db, manifest, { apply = false } = {}) {
  const profiles = validateSyntheticProfileManifest(manifest);
  if (!apply) {
    return {
      dryRun: true,
      count: profiles.length,
      uids: profiles.map(({ uid }) => uid),
    };
  }

  await db.runTransaction(async (transaction) => {
    const references = profiles.map(({ uid }) => db.collection("users").doc(uid));
    const existing = await transaction.getAll(...references);
    if (existing.some((snapshot) => snapshot.exists)) {
      throw new SyntheticProvisioningError(
        "existing_profile",
        "At least one Firestore profile already exists; no profile was overwritten.",
      );
    }
    profiles.forEach(({ profile }, index) => {
      transaction.create(references[index], profile);
    });
  });

  return {
    dryRun: false,
    count: profiles.length,
    uids: profiles.map(({ uid }) => uid),
  };
}

async function main(args) {
  const apply = args.includes("--apply");
  const fileArgument = args.find((argument) => argument.startsWith("--file="));
  if (!fileArgument || args.some((argument) => !argument.startsWith("--file=") && argument !== "--apply")) {
    throw new Error("Usage: node scripts/synthetic-profile-provisioning.mjs --file=<manifest.json> [--apply]");
  }

  if (
    process.env.FIREBASE_PROJECT_ID !== demoProjectId
    || !process.env.FIRESTORE_EMULATOR_HOST
  ) {
    throw new Error("Synthetic profile provisioning is restricted to the demo Firestore Emulator.");
  }

  const manifestPath = resolve(process.cwd(), fileArgument.slice("--file=".length));
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  const app = getApps()[0] ?? initializeApp({ projectId: demoProjectId });
  const result = await provisionSyntheticProfiles(getFirestore(app), manifest, { apply });
  console.log(JSON.stringify(result));
  await app.delete();
}

const invokedPath = process.argv[1]
  ? resolve(fileURLToPath(import.meta.url)) === resolve(process.argv[1])
  : false;
if (invokedPath) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(error instanceof SyntheticProvisioningError ? error.code : "provisioning_failed");
    process.exitCode = 1;
  });
}
