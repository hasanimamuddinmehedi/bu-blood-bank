"use client";

import { useEffect } from "react";
import { useLocalePreference } from "@/components/i18n/locale-provider";
import { requestMessages } from "@/lib/i18n/request-messages";

export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const { locale } = useLocalePreference();
  const copy = requestMessages[locale];
  useEffect(() => {
    console.error("BU Blood Bank route error:", error);
  }, [error]);

  return (
    <main className="error-screen" role="alert">
      <p className="eyebrow">BU BLOOD BANK</p>
      <h1>{copy.pageLoadFailed}</h1>
      <p>{copy.pageLoadRetry}</p>
      {error.digest && <small>{copy.errorReference}: {error.digest}</small>}
      <button className="button button--red" onClick={reset} type="button">
        {copy.tryAgain}
      </button>
    </main>
  );
}
