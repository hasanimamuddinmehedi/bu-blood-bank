import { Suspense } from "react";
import { connection } from "next/server";
import Link from "next/link";
import { NotificationCenter } from "@/components/notifications/notification-center";
import { requireFirebaseApprovedMember } from "@/lib/firebase/session";
import { listCurrentFirestoreNotifications } from "@/services/firestore/notifications.service";

async function NotificationsContent() {
  await connection();
  await requireFirebaseApprovedMember("/notifications");
  const result = await listCurrentFirestoreNotifications({ limit: 50 });
  return (
    <main className="account-page notification-page">
      <div className="account-container">
        <Link className="account-back" href="/dashboard">← Dashboard</Link>
        <NotificationCenter
          initialNotifications={result.notifications}
          initialLocale={result.locale}
          initialUnreadCount={result.unreadCount}
        />
      </div>
    </main>
  );
}

export default function NotificationsPage() {
  return (
    <Suspense fallback={<main className="account-page" aria-busy="true" />}>
      <NotificationsContent />
    </Suspense>
  );
}
