import type { ReactNode } from "react";
import Link from "next/link";

export function AuthNotice({
  eyebrow,
  title,
  description,
  status,
  children,
}: {
  eyebrow: string;
  title: string;
  description: string;
  status?: string;
  children?: ReactNode;
}) {
  return (
    <main className="auth-page">
      <section className="auth-notice">
        <Link className="auth-brand" href="/">
          <span className="auth-brand__mark">BU</span>
          <span><strong>BU Blood Bank</strong><small>Every Drop. Every Donor. Every Life.</small></span>
        </Link>
        <p className="account-header__eyebrow">{eyebrow}</p>
        <h1>{title}</h1>
        <p>{description}</p>
        {status && <p><strong>Status: {status}</strong></p>}
        {children}
        <nav className="auth-notice__links" aria-label="Account navigation">
          <Link href="/login">Sign in</Link>
          <Link href="/auth/resend-verification">Resend verification</Link>
          <Link href="/settings/security">Account security</Link>
          <Link href="/account">Member account</Link>
          <Link href="/">Home</Link>
        </nav>
      </section>
    </main>
  );
}
