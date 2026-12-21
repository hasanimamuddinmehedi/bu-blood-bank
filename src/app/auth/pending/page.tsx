import { Suspense } from "react";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { AuthNotice } from "@/components/auth/auth-notice";
import { getFirebaseMemberSession } from "@/lib/firebase/session";

async function PendingMembershipContent() {
  await connection();
  const firebaseSession = await getFirebaseMemberSession();
  if (!firebaseSession) redirect("/login?next=%2Fauth%2Fpending");
  if (!firebaseSession.profile) redirect("/auth/registration-recovery");
  if (firebaseSession.profile.membershipStatus === "approved") redirect("/account");
  if (firebaseSession.profile.membershipStatus !== "pending") {
    redirect(`/auth/membership-status?status=${firebaseSession.profile.membershipStatus}`);
  }

  return (
    <AuthNotice
      eyebrow="MEMBERSHIP REVIEW"
      title="Your application is pending"
      description="Your Firebase email verification does not by itself determine membership. An administrator must review your membership before donor and community features become available."
    />
  );
}

export default function PendingMembershipPage() {
  return (
    <Suspense fallback={<main className="auth-page" aria-busy="true" />}>
      <PendingMembershipContent />
    </Suspense>
  );
}
