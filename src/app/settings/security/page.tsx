import { Suspense } from "react";
import { connection } from "next/server";
import Link from "next/link";
import { redirect } from "next/navigation";
import { FirebaseAccountSecurityForm } from "@/components/auth/firebase-account-security-form";
import { getFirebaseMemberSession } from "@/lib/firebase/session";

async function AccountSecurityContent() {
  await connection();
  const session = await getFirebaseMemberSession();
  if (!session) redirect("/login?next=%2Fsettings%2Fsecurity");
  if (!session.profile) redirect("/auth/registration-recovery");

  return (
    <main className="account-page">
      <div className="account-container">
        <Link href="/dashboard">Back to dashboard</Link>
        <FirebaseAccountSecurityForm email={session.email} userId={session.userId} />
      </div>
    </main>
  );
}

export default function AccountSecurityPage() {
  return (
    <Suspense fallback={<main className="account-page" aria-busy="true" />}>
      <AccountSecurityContent />
    </Suspense>
  );
}
