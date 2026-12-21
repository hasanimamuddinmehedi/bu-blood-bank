"use client";

import { acceptRequestAssignmentAction } from "@/app/actions/moderation-actions";
import { useLocalePreference } from "@/components/i18n/locale-provider";
import { requestMessages } from "@/lib/i18n/request-messages";
import { FirebaseAppCheckTokenField } from "@/components/firebase-app-check-token-field";

export function AcceptAssignmentForm({
  requestId,
  acceptedAt,
}: {
  requestId: string;
  acceptedAt: string | null;
}) {
  const { locale } = useLocalePreference();
  const copy = requestMessages[locale];
  return acceptedAt ? (
    <p className="assignment-accepted" role="status">
      {copy.assignmentAccepted} · {new Intl.DateTimeFormat(locale === "bn" ? "bn-BD" : "en", { dateStyle: "medium", timeStyle: "short" }).format(new Date(acceptedAt))}
    </p>
  ) : (
    <form action={acceptRequestAssignmentAction} className="admin-review-form admin-review-form--assignment">
      <FirebaseAppCheckTokenField />
      <input type="hidden" name="requestId" value={requestId} />
      <button className="button button--outline" type="submit">{copy.acceptAssignment}</button>
    </form>
  );
}
