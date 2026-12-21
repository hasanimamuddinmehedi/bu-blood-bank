import { Suspense } from "react";
import { notFound } from "next/navigation";
import { RequestDetailsScreen } from "@/components/requests/request-pages";
import { requireBloodRequestSession } from "@/lib/blood-requests/request-session";
import { getMyFirestoreBloodRequest } from "@/services/firestore/requests.service";

async function RequestDetails({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await requireBloodRequestSession(`/blood-requests/${id}`);
  let data;
  try {
    data = await getMyFirestoreBloodRequest(id);
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "not-found") notFound();
    throw error;
  }
  return (
    <RequestDetailsScreen
      request={data.request}
      privateDetails={data.privateDetails}
      canCoordinate={data.canCoordinate}
      isOwner={data.isOwner}
      active={data.active}
      stats={data.stats}
      ownMatch={data.ownMatch}
      currentResponse={data.currentResponse}
      coordination={data.coordination}
    />
  );
}

export default async function BloodRequestDetailPage({ params }: { params: Promise<{ id: string }> }) {
  return <Suspense fallback={<main className="account-page" aria-busy="true" />}><RequestDetails params={params} /></Suspense>;
}
