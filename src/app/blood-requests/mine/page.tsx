import { Suspense } from "react";
import { MyRequestsScreen } from "@/components/requests/request-pages";
import { requireBloodRequestSession } from "@/lib/blood-requests/request-session";
import { listMyFirestoreBloodRequestsForPage } from "@/services/firestore/requests.service";

async function MyRequestsContent() {
  await requireBloodRequestSession("/blood-requests/mine");
  return <MyRequestsScreen items={await listMyFirestoreBloodRequestsForPage()} />;
}

export default function MyBloodRequestsPage() {
  return <Suspense fallback={<main className="account-page" aria-busy="true" />}><MyRequestsContent /></Suspense>;
}
