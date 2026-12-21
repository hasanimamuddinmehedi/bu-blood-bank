"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { applyActionCode } from "firebase/auth";
import {
  getFirebaseAppCheckHeaders,
  getFirebaseClientAuth,
} from "@/lib/firebase/client";

type VerificationState = "checking" | "verified" | "error";

export function FirebaseEmailVerification() {
  const router = useRouter();
  const [state, setState] = useState<VerificationState>("checking");
  const actionCodeApplications = useRef(new Map<string, Promise<void>>());

  useEffect(() => {
    let active = true;
    async function verifyEmail() {
      try {
        const auth = getFirebaseClientAuth();
        const params = new URLSearchParams(window.location.search);
        const code = params.get("oobCode");
        if (code) {
          let application = actionCodeApplications.current.get(code);
          if (!application) {
            application = applyActionCode(auth, code);
            actionCodeApplications.current.set(code, application);
          }
          await application;
        }

        const user = auth.currentUser;
        if (user) {
          await user.reload();
          if (!user.emailVerified) throw new Error("email_unverified");
          const response = await fetch("/api/auth/session", {
            method: "POST",
            headers: {
              "content-type": "application/json",
              ...(await getFirebaseAppCheckHeaders()),
            },
            body: JSON.stringify({ idToken: await user.getIdToken(true) }),
            cache: "no-store",
          });
          if (response.ok) {
            const sessionResponse = await fetch("/api/auth/session", {
              headers: await getFirebaseAppCheckHeaders(),
              cache: "no-store",
            });
            if (sessionResponse.ok) {
              const session = await sessionResponse.json() as {
                profile: { role: string; membershipStatus: string } | null;
              };
              if (!session.profile) {
                router.replace("/auth/registration-recovery");
              } else if (session.profile.membershipStatus === "pending") {
                router.replace("/auth/pending");
              } else if (session.profile.membershipStatus !== "approved") {
                router.replace(
                  `/auth/membership-status?status=${encodeURIComponent(session.profile.membershipStatus)}`,
                );
              } else {
                router.replace("/account");
              }
              router.refresh();
              return;
            }
          }
        }
        if (active) setState("verified");
      } catch {
        if (active) setState("error");
      }
    }

    void verifyEmail();
    return () => {
      active = false;
    };
  }, [router]);

  if (state === "checking") {
    return (
      <main className="auth-page" aria-busy="true">
        <section className="auth-notice"><h1>Verifying your email…</h1></section>
      </main>
    );
  }

  return (
    <main className="auth-page">
      <section className="auth-notice">
        <Link className="auth-brand" href="/">
          <span className="auth-brand__mark">BU</span>
          <span><strong>BU Blood Bank</strong><small>Every Drop. Every Donor. Every Life.</small></span>
        </Link>
        <p className="account-header__eyebrow">
          {state === "verified" ? "EMAIL CONFIRMED" : "EMAIL VERIFICATION"}
        </p>
        <h1>{state === "verified" ? "Your email is verified" : "This verification link is invalid or expired"}</h1>
        <p>
          {state === "verified"
            ? "Email confirmation does not by itself prove current university affiliation. Membership remains pending until an administrator reviews it."
            : "Request a fresh verification link while signed in, then try again."}
        </p>
        <nav className="auth-notice__links" aria-label="Account navigation">
          <Link href="/login">Sign in</Link>
          <Link href="/auth/resend-verification">Resend verification</Link>
          <Link href="/">Home</Link>
        </nav>
      </section>
    </main>
  );
}
