import "server-only";

import { cert, getApps, initializeApp, type App } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getAppCheck } from "firebase-admin/app-check";
import { getFirestore } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";

function requiredServerEnvironment(name: string) {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Firebase Admin configuration is missing: ${name}.`);
  }
  return value;
}

function isUsingEmulators() {
  const emulatorHosts = [
    process.env.FIREBASE_AUTH_EMULATOR_HOST,
    process.env.FIRESTORE_EMULATOR_HOST,
    process.env.STORAGE_EMULATOR_HOST,
  ];
  const configuredHosts = emulatorHosts.filter(Boolean);

  if (
    configuredHosts.length > 0 &&
    configuredHosts.length !== emulatorHosts.length
  ) {
    throw new Error(
      "Firebase Auth, Firestore, and Storage emulator hosts must all be configured together.",
    );
  }

  if (configuredHosts.length === 0) {
    if (
      process.env.FIREBASE_EMULATORS_REQUIRED === "true" ||
      (process.env.NODE_ENV !== "production" &&
        process.env.FIREBASE_ALLOW_NON_EMULATOR !== "true")
    ) {
      throw new Error(
        "Local Firebase Admin operations require all three Firebase emulators.",
      );
    }
    return false;
  }

  const localHostnames = new Set(["127.0.0.1", "localhost", "::1"]);
  const isLocalHost = (value: string, allowProtocol: boolean) => {
    try {
      const url = new URL(
        allowProtocol || value.includes("://") ? value : `http://${value}`,
      );
      return localHostnames.has(url.hostname);
    } catch {
      return false;
    }
  };
  if (
    !isLocalHost(emulatorHosts[0]!, false) ||
    !isLocalHost(emulatorHosts[1]!, false) ||
    !isLocalHost(emulatorHosts[2]!, true)
  ) {
    throw new Error("Local Firebase emulator hosts must resolve to this machine.");
  }

  return true;
}

function getAdminApp(): App {
  const projectId = requiredServerEnvironment("FIREBASE_PROJECT_ID");
  const existingApp = getApps().find((app) => app.options.projectId === projectId);
  if (existingApp) return existingApp;

  if (isUsingEmulators()) {
    return initializeApp({ projectId });
  }

  return initializeApp({
    credential: cert({
      projectId,
      clientEmail: requiredServerEnvironment("FIREBASE_CLIENT_EMAIL"),
      privateKey: requiredServerEnvironment("FIREBASE_PRIVATE_KEY").replace(/\\n/g, "\n"),
    }),
    projectId,
  });
}

export function getFirebaseAdminAuth() {
  return getAuth(getAdminApp());
}

export function getFirebaseAdminAppCheck() {
  return getAppCheck(getAdminApp());
}

export function getFirebaseAdminFirestore() {
  return getFirestore(getAdminApp());
}

export function getFirebaseAdminStorageBucket() {
  return getStorage(getAdminApp()).bucket(
    requiredServerEnvironment("FIREBASE_STORAGE_BUCKET"),
  );
}
