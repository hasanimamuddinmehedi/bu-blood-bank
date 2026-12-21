import { Suspense } from "react";
import { redirect } from "next/navigation";
import { AssignedRequestsScreen } from "@/components/requests/request-pages";
import { requireBloodRequestSession } from "@/lib/blood-requests/request-session";
import { listAssignedFirestoreBloodRequestsForPage } from "@/services/firestore/requests.service";

async function AssignedRequests({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; updated?: string }>;
}) {
  const feedback = await searchParams;
  const session = await requireBloodRequestSession("/moderation/requests");
  const profile = session.profile;
  if (!profile) redirect("/auth/registration-recovery");
  if (profile.membershipStatus !== "approved") {
    redirect(`/auth/membership-status?status=${profile.membershipStatus}`);
  }
  if (!["moderator", "admin", "super_admin"].includes(profile.role)) {
    redirect("/dashboard");
  }
  const requests = await listAssignedFirestoreBloodRequestsForPage();
  return (
    <AssignedRequestsScreen
      isPlatformOwner={profile.role === "super_admin" && profile.membershipStatus === "approved"}
      error={feedback.error}
      updated={feedback.updated}
      requests={requests}
    />
  );
}

export default function ModerationRequestsPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; updated?: string }>;
}) {
  return <Suspense fallback={<main className="account-page" aria-busy="true" />}><AssignedRequests searchParams={searchParams} /></Suspense>;
}
