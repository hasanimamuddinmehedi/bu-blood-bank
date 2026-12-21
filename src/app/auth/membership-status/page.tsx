import { Suspense } from "react";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { AuthNotice } from "@/components/auth/auth-notice";
import { getFirebaseMemberSession } from "@/lib/firebase/session";

async function MembershipStatusContent({
  searchParams,
}: {
  searchParams: Promise<{ status?: string }>;
}) {
  await connection();
  const firebaseSession = await getFirebaseMemberSession();
  if (!firebaseSession) redirect("/login?next=%2Fauth%2Fmembership-status");
  if (!firebaseSession.profile) redirect("/auth/registration-recovery");
  if (firebaseSession.profile.membershipStatus === "approved") redirect("/account");
  if (firebaseSession.profile.membershipStatus === "pending") redirect("/auth/pending");
  const { status } = await searchParams;
  const resolvedStatus = firebaseSession.profile.membershipStatus ?? status;
  const safeStatus = ["rejected", "suspended"].includes(resolvedStatus ?? "")
    ? resolvedStatus
    : "unavailable";
  return (
    <AuthNotice
      eyebrow="MEMBERSHIP STATUS"
      title="Member access is unavailable"
      description="Your membership is not currently approved. Contact the BU Blood Bank administrators if you believe this status is incorrect."
      status={safeStatus}
    />
  );
}

export default function MembershipStatusPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string }>;
}) {
  return (
    <Suspense fallback={<main className="auth-page" aria-busy="true" />}>
      <MembershipStatusContent searchParams={searchParams} />
    </Suspense>
  );
}
