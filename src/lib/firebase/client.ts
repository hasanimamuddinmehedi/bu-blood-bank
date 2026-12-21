"use client";

import { getApp, getApps, initializeApp, type FirebaseApp } from "firebase/app";
import { connectAuthEmulator, getAuth, type Auth } from "firebase/auth";
import {
  getToken,
  initializeAppCheck,
  ReCaptchaV3Provider,
  type AppCheck,
} from "firebase/app-check";
import { connectFirestoreEmulator, getFirestore, type Firestore } from "firebase/firestore";
import { connectStorageEmulator, getStorage, type FirebaseStorage } from "firebase/storage";
import {
  getFirebaseAppCheckHeader,
  shouldInitializeFirebaseAppCheck,
} from "@/lib/firebase/app-check-config";

let firebaseApp: FirebaseApp | undefined;
let authEmulatorConnected = false;
let firestoreEmulatorConnected = false;
let storageEmulatorConnected = false;
let appCheck: AppCheck | undefined;

function shouldUseFirebaseEmulators() {
  const enabled = process.env.NEXT_PUBLIC_FIREBASE_USE_EMULATORS === "true";
  if (enabled && process.env.NODE_ENV === "production") {
    throw new Error("Firebase emulators cannot be enabled in a production build.");
  }
  if (!enabled && process.env.NODE_ENV !== "production") {
    throw new Error(
      "Local Firebase operations require the Auth, Firestore, and Storage emulators.",
    );
  }
  return enabled;
}

function requiredPublicEnvironment(name: string, value: string | undefined) {
  if (!value) {
    throw new Error(`Firebase client configuration is missing: ${name}.`);
  }
  return value;
}

function getEmulatorEndpoint(name: string, configuredValue: string | undefined, defaultValue: string) {
  const value = configuredValue?.trim() || defaultValue;
  let endpoint: URL;
  try {
    endpoint = new URL(value.includes("://") ? value : `http://${value}`);
  } catch {
    throw new Error(`${name} must be a loopback host and port.`);
  }
  const port = Number(endpoint.port);
  if (
    endpoint.protocol !== "http:"
    || !["localhost", "127.0.0.1"].includes(endpoint.hostname)
    || !Number.isInteger(port)
    || port < 1
    || port > 65535
    || endpoint.pathname !== "/"
    || endpoint.username
    || endpoint.password
    || endpoint.search
    || endpoint.hash
  ) {
    throw new Error(`${name} must be a loopback host and port.`);
  }
  return {
    host: endpoint.hostname,
    port,
    url: endpoint.origin,
  };
}

function getFirebaseConfig() {
  return {
    apiKey: requiredPublicEnvironment(
      "NEXT_PUBLIC_FIREBASE_API_KEY",
      process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
    ),
    authDomain: requiredPublicEnvironment(
      "NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN",
      process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
    ),
    projectId: requiredPublicEnvironment(
      "NEXT_PUBLIC_FIREBASE_PROJECT_ID",
      process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
    ),
    storageBucket: requiredPublicEnvironment(
      "NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET",
      process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
    ),
    messagingSenderId: requiredPublicEnvironment(
      "NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID",
      process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
    ),
    appId: requiredPublicEnvironment(
      "NEXT_PUBLIC_FIREBASE_APP_ID",
      process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
    ),
  };
}

export function getFirebaseClientApp() {
  if (firebaseApp) return firebaseApp;
  firebaseApp = getApps().length > 0 ? getApp() : initializeApp(getFirebaseConfig());
  return firebaseApp;
}

export function getFirebaseClientAppCheck(): AppCheck | undefined {
  if (appCheck) return appCheck;
  const useEmulators = shouldUseFirebaseEmulators();
  const siteKey = process.env.NEXT_PUBLIC_FIREBASE_APPCHECK_SITE_KEY?.trim();
  if (!siteKey) return undefined;
  if (!shouldInitializeFirebaseAppCheck({ useEmulators, siteKey })) {
    return undefined;
  }
  appCheck = initializeAppCheck(getFirebaseClientApp(), {
    provider: new ReCaptchaV3Provider(siteKey),
    isTokenAutoRefreshEnabled: true,
  });
  return appCheck;
}

export async function getFirebaseAppCheckToken(
  forceRefresh = true,
): Promise<string | null> {
  const appCheckInstance = getFirebaseClientAppCheck();
  if (!appCheckInstance) return null;
  const result = await getToken(appCheckInstance, forceRefresh);
  return result.token;
}

export async function getFirebaseAppCheckHeaders() {
  const token = await getFirebaseAppCheckToken();
  return token ? getFirebaseAppCheckHeader(token) : {};
}

export function getFirebaseClientAuth(): Auth {
  getFirebaseClientAppCheck();
  const auth = getAuth(getFirebaseClientApp());
  if (shouldUseFirebaseEmulators() && !authEmulatorConnected) {
    const endpoint = getEmulatorEndpoint(
      "NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_HOST",
      process.env.NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_HOST,
      "127.0.0.1:9099",
    );
    connectAuthEmulator(auth, endpoint.url, { disableWarnings: true });
    authEmulatorConnected = true;
  }
  return auth;
}

export function getFirebaseClientFirestore(): Firestore {
  getFirebaseClientAppCheck();
  const firestore = getFirestore(getFirebaseClientApp());
  if (shouldUseFirebaseEmulators() && !firestoreEmulatorConnected) {
    const endpoint = getEmulatorEndpoint(
      "NEXT_PUBLIC_FIREBASE_FIRESTORE_EMULATOR_HOST",
      process.env.NEXT_PUBLIC_FIREBASE_FIRESTORE_EMULATOR_HOST,
      "127.0.0.1:8080",
    );
    connectFirestoreEmulator(firestore, endpoint.host, endpoint.port);
    firestoreEmulatorConnected = true;
  }
  return firestore;
}

export function getFirebaseClientStorage(): FirebaseStorage {
  getFirebaseClientAppCheck();
  const storage = getStorage(getFirebaseClientApp());
  if (shouldUseFirebaseEmulators() && !storageEmulatorConnected) {
    const endpoint = getEmulatorEndpoint(
      "NEXT_PUBLIC_FIREBASE_STORAGE_EMULATOR_HOST",
      process.env.NEXT_PUBLIC_FIREBASE_STORAGE_EMULATOR_HOST,
      "127.0.0.1:9199",
    );
    connectStorageEmulator(storage, endpoint.host, endpoint.port);
    storageEmulatorConnected = true;
  }
  return storage;
}
