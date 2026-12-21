import { Suspense } from "react";
import { NewRequestScreen } from "@/components/requests/request-pages";
import { requireBloodRequestSession } from "@/lib/blood-requests/request-session";

async function NewRequestContent() {
  await requireBloodRequestSession("/blood-requests/new");
  return <NewRequestScreen />;
}

export default function NewBloodRequestPage() {
  return <Suspense fallback={<main className="account-page" aria-busy="true" />}><NewRequestContent /></Suspense>;
}
