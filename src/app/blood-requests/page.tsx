import { Suspense } from "react";
import { connection } from "next/server";
import { BloodRequestListingScreen } from "@/components/requests/request-pages";
import { requireBloodRequestSession } from "@/lib/blood-requests/request-session";
import { listActiveFirestoreBloodRequests } from "@/services/firestore/requests.service";

async function RequestListing({
  searchParams,
}: {
  searchParams: Promise<{ group?: string; urgency?: string; location?: string }>;
}) {
  await connection();
  await requireBloodRequestSession("/blood-requests");
  const filters = await searchParams;
  const requests = await listActiveFirestoreBloodRequests(filters);
  return <BloodRequestListingScreen filters={filters} requests={requests} />;
}

export default function BloodRequestsPage({
  searchParams,
}: {
  searchParams: Promise<{ group?: string; urgency?: string; location?: string }>;
}) {
  return <Suspense fallback={<main className="account-page" aria-busy="true" />}><RequestListing searchParams={searchParams} /></Suspense>;
}
