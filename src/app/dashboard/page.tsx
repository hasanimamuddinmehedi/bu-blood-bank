import { Suspense } from "react";
import { connection } from "next/server";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AccountSignOut } from "@/components/account/account-forms";
import { requireFirebaseApprovedMember } from "@/lib/firebase/session";

async function MemberDashboardContent() {
  await connection();
  const session = await requireFirebaseApprovedMember("/dashboard");
  if (!session.profile) redirect("/auth/registration-recovery");

  return (
    <main className="account-page">
      <div className="account-container">
        <header className="account-header">
          <div>
            <p>BU BLOOD BANK · MEMBER DASHBOARD</p>
            <h1>Welcome, {session.profile.fullName}</h1>
          </div>
          <div className="account-status">
            <span>Membership</span>
            <strong>{session.profile.membershipStatus}</strong>
          </div>
        </header>
        <section className="account-layout">
          <article className="account-panel">
            <h2>Your account</h2>
            <p className="account-note">Your membership has been reviewed. Manage your private profile and donor availability below.</p>
            <div className="auth-notice__links">
              <Link href="/account">Profile & donor settings</Link>
              <Link href="/">Community homepage</Link>
            </div>
          </article>
          <article className="account-panel">
            <h2>Community features</h2>
            <p className="account-note">Community posts and blood requests are now connected. New submissions remain private until an administrator reviews them; approved content is visible to approved members.</p>
            <div className="auth-notice__links">
              <Link href="/">Open the community home page</Link>
            </div>
          </article>
        </section>
        <AccountSignOut />
      </div>
    </main>
  );
}

export default function MemberDashboardPage() {
  return (
    <Suspense fallback={<main className="account-page" aria-busy="true" />}>
      <MemberDashboardContent />
    </Suspense>
  );
}
