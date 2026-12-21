import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { deleteApp, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import {
  deleteApp as deleteClientApp,
  initializeApp as initializeClientApp,
} from "firebase/app";
import {
  applyActionCode,
  connectAuthEmulator,
  confirmPasswordReset,
  createUserWithEmailAndPassword,
  EmailAuthProvider,
  inMemoryPersistence,
  initializeAuth,
  reauthenticateWithCredential,
  signInWithEmailAndPassword,
  signOut,
  verifyPasswordResetCode,
} from "firebase/auth";
import {
  provisionFirebaseRegistration,
} from "../src/services/firebase/registration-provisioning.ts";
import {
  synchronizeFirebaseMemberIdentity,
} from "../src/services/firebase/identity-synchronization.ts";
import { FirestoreServiceError } from "../src/lib/firebase/firestore-errors.ts";
import {
  createFirebaseSessionWithAuth,
  FirebaseSessionVerificationError,
  isFirebaseSessionExpired,
  revokeFirebaseSessionCookieWithAuth,
} from "../src/lib/firebase/session-core.ts";

if (!process.env.FIREBASE_AUTH_EMULATOR_HOST || !process.env.FIRESTORE_EMULATOR_HOST) {
  throw new Error("Firebase Auth tests require the Auth and Firestore Emulators.");
}

const projectId = process.env.GCLOUD_PROJECT || "demo-bu-blood-bank";
if (projectId !== "demo-bu-blood-bank") {
  throw new Error(`Firebase Auth tests refuse non-demo Firebase project ${projectId}.`);
}

const app = initializeApp({ projectId }, `firebase-auth-tests-${randomUUID()}`);
const auth = getAuth(app);
const db = getFirestore(app);
const clientApp = initializeClientApp({
  apiKey: "fake-api-key",
  authDomain: `${projectId}.firebaseapp.com`,
  projectId,
  appId: `1:${projectId}:web:test`,
}, `firebase-auth-client-${randomUUID()}`);
const clientAuth = initializeAuth(clientApp, { persistence: [inMemoryPersistence] });
connectAuthEmulator(clientAuth, `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}`, {
  disableWarnings: true,
});
const email = `auth-${randomUUID()}@example.invalid`;
const password = "Synthetic-test-password-2026!";
let uid;
let profileCreated = false;

after(async () => {
  if (profileCreated && uid) {
    const userRef = db.collection("users").doc(uid);
    const current = await userRef.get();
    const currentEmail = current.data()?.email;
    const [memberNotifications, memberOutbox] = await Promise.all([
      db.collection("notifications").doc(uid).collection("items").get(),
      db.collection("notificationEmailOutbox").where("userId", "==", uid).get(),
    ]);
    await Promise.all([
      userRef.delete(),
      db.collection("donorProfiles").doc(uid).delete(),
      db.collection("notificationPreferences").doc(uid).delete(),
      ...memberNotifications.docs.map((document) => document.ref.delete()),
      ...memberOutbox.docs.map((document) => document.ref.delete()),
      ...(currentEmail
        ? [db.collection("emailIndex")
            .doc(createHash("sha256").update(currentEmail).digest("hex"))
            .delete()]
        : []),
    ]);
  }
  if (uid) {
    await auth.deleteUser(uid);
  }
  await Promise.all([deleteApp(app), deleteClientApp(clientApp)]);
});

test("Firebase Auth registration provisions least-privilege profiles and syncs verified identity", async () => {
  const user = await auth.createUser({
    email,
    password,
    emailVerified: false,
    displayName: "Synthetic Auth Member",
  });
  uid = user.uid;
  await signInWithEmailAndPassword(clientAuth, email, password);
  await assert.rejects(
    createUserWithEmailAndPassword(clientAuth, email.toUpperCase(), "Another-test-password-2026!"),
    (error) => error?.code === "auth/email-already-in-use",
  );

  const registration = {
    fullName: "Synthetic Auth Member",
    email: email.toUpperCase(),
    password,
    confirmPassword: password,
    phone: "01234567890",
    memberType: "student",
    department: "Computer Science",
    program: "BSc CSE",
    studentId: `SYN-${randomUUID()}`,
    batch: "",
    semester: "",
    bloodGroup: "O+",
    role: "admin",
    membershipStatus: "approved",
  };
  const created = await provisionFirebaseRegistration(
    db,
    { uid, email, emailVerified: false },
    registration,
  );
  profileCreated = true;
  assert.equal(created.created, true);

  const [profileSnapshot, donorSnapshot] = await Promise.all([
    db.collection("users").doc(uid).get(),
    db.collection("donorProfiles").doc(uid).get(),
  ]);
  assert.equal(profileSnapshot.data().role, "member");
  assert.equal(profileSnapshot.data().membershipStatus, "pending");
  assert.equal(profileSnapshot.data().email, email);
  assert.equal(profileSnapshot.data().emailVerified, false);
  assert.equal(profileSnapshot.data().emailVerificationSource, "firebase");
  assert.equal(donorSnapshot.data().bloodGroup, "O+");
  assert.equal(donorSnapshot.data().eligibilityStatus, "unknown");
  assert.equal(donorSnapshot.data().availabilityStatus, "unavailable");

  const [memberNotifications, memberOutbox] = await Promise.all([
    db.collection("notifications").doc(uid).collection("items").get(),
    db.collection("notificationEmailOutbox").where("userId", "==", uid).get(),
  ]);
  assert.equal(memberNotifications.size, 1);
  assert.equal(memberNotifications.docs[0].get("title"), "Membership application received");
  assert.deepEqual(memberNotifications.docs[0].get("metadata"), { status: "pending" });
  assert.equal(memberOutbox.size, 0, "unverified applications must not be emailed");

  const idempotent = await provisionFirebaseRegistration(
    db,
    { uid, email, emailVerified: false },
    registration,
  );
  assert.equal(idempotent.created, false);
  assert.equal((await db.collection("notifications").doc(uid).collection("items").get()).size, 1);

  await assert.rejects(
    provisionFirebaseRegistration(
      db,
      { uid: `${uid}-other`, email, emailVerified: false },
      registration,
    ),
    (error) => error instanceof FirestoreServiceError && error.code === "already-exists",
  );

  const verificationLink = await auth.generateEmailVerificationLink(email);
  const verificationCode = new URL(verificationLink).searchParams.get("oobCode");
  assert.ok(verificationCode);
  await applyActionCode(clientAuth, verificationCode);
  const trustedUser = await auth.getUser(uid);
  const verified = await synchronizeFirebaseMemberIdentity(db, {
    uid,
    email: trustedUser.email,
    emailVerified: trustedUser.emailVerified,
  });
  assert.equal(verified.emailVerified, true);
  assert.ok(verified.emailVerifiedAt);

  const [signedInResponse, preservedProfile] = await Promise.all([
    fetch(
      `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake-api-key`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email, password, returnSecureToken: true }),
      },
    ),
    db.collection("users").doc(uid).get(),
  ]);
  assert.equal(signedInResponse.ok, true);
  const tokenData = await signedInResponse.json();
  const decoded = await auth.verifyIdToken(tokenData.idToken, true);
  assert.equal(decoded.uid, uid);
  assert.equal(preservedProfile.data().role, "member");
  assert.equal(preservedProfile.data().membershipStatus, "pending");

  const sessionCookie = await createFirebaseSessionWithAuth(auth, tokenData.idToken);
  const session = await auth.verifySessionCookie(sessionCookie, true);
  assert.equal(session.uid, uid);
  const sessionPayload = JSON.parse(Buffer.from(sessionCookie.split(".")[1], "base64url").toString());
  assert.ok(sessionPayload.exp - sessionPayload.iat <= 60 * 60 * 24 * 5 + 2);
  await assert.rejects(auth.verifyIdToken("invalid-id-token", true));
  await assert.rejects(auth.verifySessionCookie("invalid-session-cookie", true));
  await assert.rejects(
    createFirebaseSessionWithAuth(auth, ""),
    (error) => error instanceof FirebaseSessionVerificationError,
  );

  const resetLink = await auth.generatePasswordResetLink(email);
  const resetCode = new URL(resetLink).searchParams.get("oobCode");
  assert.ok(resetCode);
  await verifyPasswordResetCode(clientAuth, resetCode);
  const resetPassword = "Updated-synthetic-password-2026!";
  await confirmPasswordReset(clientAuth, resetCode, resetPassword);
  await signInWithEmailAndPassword(clientAuth, email, resetPassword);

  const changedEmail = `changed-${randomUUID()}@example.invalid`;
  const currentUser = clientAuth.currentUser;
  assert.ok(currentUser);
  await assert.rejects(
    reauthenticateWithCredential(
      currentUser,
      EmailAuthProvider.credential(email, "incorrect-password"),
    ),
  );
  await reauthenticateWithCredential(
    currentUser,
    EmailAuthProvider.credential(email, resetPassword),
  );
  const changedEmailLink = await auth.generateVerifyAndChangeEmailLink(email, changedEmail);
  const changedEmailCode = new URL(changedEmailLink).searchParams.get("oobCode");
  assert.ok(changedEmailCode);
  await applyActionCode(clientAuth, changedEmailCode);
  await signOut(clientAuth);
  const changedUser = await auth.getUser(uid);
  assert.equal(changedUser.email, changedEmail);
  assert.equal(changedUser.emailVerified, true);
  const verifiedChangedCredential = await signInWithEmailAndPassword(
    clientAuth,
    changedEmail,
    resetPassword,
  );
  const latestSessionCookie = await createFirebaseSessionWithAuth(
    auth,
    await verifiedChangedCredential.user.getIdToken(true),
  );

  await auth.updateUser(uid, { emailVerified: false });
  const unverifiedUser = await auth.getUser(uid);
  const invalidated = await synchronizeFirebaseMemberIdentity(db, {
    uid,
    email: unverifiedUser.email,
    emailVerified: unverifiedUser.emailVerified,
  });
  assert.equal(invalidated.email, changedEmail);
  assert.equal(invalidated.emailVerified, false);
  assert.equal(invalidated.emailVerifiedAt, null);
  const changedProfile = await db.collection("users").doc(uid).get();
  assert.equal(changedProfile.data().role, "member");
  assert.equal(changedProfile.data().membershipStatus, "pending");
  assert.equal(changedProfile.data().emailVerifiedAt, null);

  const renewedCredential = await signInWithEmailAndPassword(clientAuth, changedEmail, resetPassword);
  await assert.rejects(
    createFirebaseSessionWithAuth(auth, await renewedCredential.user.getIdToken(true)),
    (error) => error instanceof FirebaseSessionVerificationError,
  );
  await signOut(clientAuth);
  assert.equal(clientAuth.currentUser, null);

  const latestPayload = JSON.parse(
    Buffer.from(latestSessionCookie.split(".")[1], "base64url").toString(),
  );
  assert.equal(isFirebaseSessionExpired(latestPayload.exp, (latestPayload.exp + 1) * 1000), true);
  assert.equal(isFirebaseSessionExpired(latestPayload.exp, (latestPayload.exp - 1) * 1000), false);
  const beforeRevocation = await auth.getUser(uid);
  await new Promise((resolve) => setTimeout(resolve, 1100));
  await revokeFirebaseSessionCookieWithAuth(auth, latestSessionCookie);
  const afterRevocation = await auth.getUser(uid);
  assert.notEqual(afterRevocation.tokensValidAfterTime, beforeRevocation.tokensValidAfterTime);
});
