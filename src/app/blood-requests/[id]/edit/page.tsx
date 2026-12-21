import { Suspense } from "react";
import { notFound } from "next/navigation";
import { EditRequestScreen } from "@/components/requests/request-pages";
import { requireBloodRequestSession } from "@/lib/blood-requests/request-session";
import { getMyFirestorePendingBloodRequestForEdit } from "@/services/firestore/requests.service";

async function EditRequestContent({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await requireBloodRequestSession(`/blood-requests/${id}/edit`);
  let data;
  try {
    data = await getMyFirestorePendingBloodRequestForEdit(id);
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "not-found") notFound();
    throw error;
  }
  return <EditRequestScreen request={data.request} privateDetails={data.privateDetails} />;
}

export default async function EditBloodRequestPage({ params }: { params: Promise<{ id: string }> }) {
  return <Suspense fallback={<main className="account-page" aria-busy="true" />}><EditRequestContent params={params} /></Suspense>;
}
