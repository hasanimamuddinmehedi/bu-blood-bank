import { Timestamp } from "firebase-admin/firestore";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { FIRESTORE_COLLECTIONS } from "@/lib/firebase/collections";
import { getFirebaseAdminFirestore } from "@/lib/firebase/admin";
import { FirestoreServiceError } from "@/lib/firebase/firestore-errors";
import { getCurrentFirebaseFirestoreActor } from "@/services/firestore/actor-context";
import { requireFirebaseAppCheck } from "@/lib/firebase/app-check";

const retentionMs = 30 * 24 * 60 * 60 * 1000;
const revalidationMs = 15_000;

export function isNotificationStreamProfileAuthorized(profile: unknown) {
  if (!profile || typeof profile !== "object") return false;
  const data = profile as {
    role?: unknown;
    membershipStatus?: unknown;
    emailVerified?: unknown;
    emailVerificationSource?: unknown;
  };
  return data.membershipStatus === "approved"
    && ["member", "moderator", "admin", "super_admin"].includes(String(data.role))
    && data.emailVerified === true
    && data.emailVerificationSource === "firebase";
}

export async function GET(request: Request) {
  const appCheckError = await requireFirebaseAppCheck(request);
  if (appCheckError) return appCheckError;
  await cookies();
  let actor;
  try {
    actor = await getCurrentFirebaseFirestoreActor();
  } catch (error) {
    if (error instanceof FirestoreServiceError) {
      return new NextResponse(null, {
        status: error.code === "permission-denied" ? 403 : 401,
      });
    }
    throw error;
  }
  if (actor.membershipStatus !== "approved") {
    return new NextResponse(null, { status: 403 });
  }

  const db = getFirebaseAdminFirestore();
  const cutoff = Timestamp.fromMillis(Date.now() - retentionMs);
  const notificationCollection = db
    .collection(FIRESTORE_COLLECTIONS.notifications)
    .doc(actor.uid)
    .collection("items");
  const notifications = notificationCollection
    .where("createdAt", ">=", cutoff)
    .orderBy("createdAt", "desc")
    .limit(50);
  const unreadNotifications = notificationCollection
    .where("isRead", "==", false)
    .where("isDismissed", "==", false)
    .where("createdAt", ">=", cutoff);
  const preferences = db
    .collection(FIRESTORE_COLLECTIONS.notificationPreferences)
    .doc(actor.uid);

  let stopListeners = () => {};
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const encoder = new TextEncoder();
      let closed = false;
      let heartbeat: ReturnType<typeof setInterval> | null = null;
      let unsubscribeNotifications = () => {};
      let unsubscribeUnreadNotifications = () => {};
      let unsubscribePreferences = () => {};
      let unsubscribeProfile = () => {};
      let revalidationTimer: ReturnType<typeof setInterval> | null = null;
      const send = () => {
        if (!closed) controller.enqueue(encoder.encode("data: refresh\n\n"));
      };
      const cleanup = () => {
        if (closed) return;
        closed = true;
        if (heartbeat) clearInterval(heartbeat);
        unsubscribeNotifications();
        unsubscribeUnreadNotifications();
        unsubscribePreferences();
        unsubscribeProfile();
        if (revalidationTimer) clearInterval(revalidationTimer);
        request.signal.removeEventListener("abort", close);
      };
      const close = () => {
        if (closed) return;
        cleanup();
        controller.close();
      };
      stopListeners = cleanup;
      const stopNotifications = notifications.onSnapshot(send, close);
      if (closed) {
        stopNotifications();
        return;
      }
      unsubscribeNotifications = stopNotifications;
      const stopUnreadNotifications = unreadNotifications.onSnapshot(send, close);
      if (closed) {
        stopUnreadNotifications();
        return;
      }
      unsubscribeUnreadNotifications = stopUnreadNotifications;
      const stopPreferences = preferences.onSnapshot(send, close);
      if (closed) {
        stopPreferences();
        return;
      }
      unsubscribePreferences = stopPreferences;
      const profileRef = db.collection(FIRESTORE_COLLECTIONS.users).doc(actor.uid);
      const stopProfile = profileRef.onSnapshot(
        (snapshot) => {
          if (!snapshot.exists || !isNotificationStreamProfileAuthorized(snapshot.data())) {
            close();
          }
        },
        () => close(),
      );
      if (closed) {
        stopProfile();
        return;
      }
      unsubscribeProfile = stopProfile;
      revalidationTimer = setInterval(() => {
        void profileRef.get().then((snapshot) => {
          if (!snapshot.exists || !isNotificationStreamProfileAuthorized(snapshot.data())) {
            close();
          }
        }).catch(() => close());
      }, revalidationMs);
      heartbeat = setInterval(
        () => {
          if (!closed) controller.enqueue(encoder.encode(": keep-alive\n\n"));
        },
        25_000,
      );
      request.signal.addEventListener("abort", close, { once: true });
    },
    cancel() {
      stopListeners();
    },
  });

  return new Response(stream, {
    headers: {
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "Content-Type": "text/event-stream; charset=utf-8",
      "X-Accel-Buffering": "no",
    },
  });
}
