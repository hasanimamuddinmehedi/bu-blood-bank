"use client";

import Link from "next/link";
import { RequestLanguageToggle, useLocalePreference } from "@/components/i18n/locale-provider";
import { requestMessages } from "@/lib/i18n/request-messages";

export default function BloodRequestNotFound() {
  const { locale } = useLocalePreference();
  const copy = requestMessages[locale];
  return (
    <main className="account-page request-page">
      <div className="account-container request-not-found">
        <RequestLanguageToggle />
        <h1>{copy.requestUnavailable}</h1>
        <p className="account-note">{copy.requestUnavailableDescription}</p>
        <Link className="button button--outline" href="/blood-requests">{copy.returnToRequests}</Link>
      </div>
    </main>
  );
}
