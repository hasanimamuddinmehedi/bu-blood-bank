import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { NotificationPreferencesForm } from "@/components/notifications/notification-preferences-form";
import { requireFirebaseApprovedMember } from "@/lib/firebase/session";
import { getCurrentFirestoreNotificationPreferences } from "@/services/firestore/notifications.service";

const copy = {
  en: {
    heading: "Notification preferences",
    intro: "Choose how BU Blood Bank contacts you. Essential account and membership notices always remain enabled.",
    locale: "Language",
    inApp: "In-app notifications",
    email: "Email notifications",
    requests: "Blood request updates",
    donations: "Donation review updates",
    community: "Community activity",
    save: "Save preferences",
    back: "Back to notifications",
    saved: "Preferences saved.",
    error: "Preferences could not be saved.",
    english: "English",
    bangla: "বাংলা",
  },
  bn: {
    heading: "বিজ্ঞপ্তির পছন্দ",
    intro: "BU Blood Bank কীভাবে আপনার সাথে যোগাযোগ করবে তা নির্বাচন করুন। জরুরি অ্যাকাউন্ট ও সদস্যতার বিজ্ঞপ্তি সবসময় চালু থাকবে।",
    locale: "ভাষা",
    inApp: "অ্যাপের ভেতরের বিজ্ঞপ্তি",
    email: "ইমেইল বিজ্ঞপ্তি",
    requests: "রক্তের অনুরোধের আপডেট",
    donations: "রক্তদানের যাচাইয়ের আপডেট",
    community: "কমিউনিটি কার্যক্রম",
    save: "পছন্দ সংরক্ষণ করুন",
    back: "বিজ্ঞপ্তিতে ফিরে যান",
    saved: "পছন্দ সংরক্ষণ হয়েছে।",
    error: "পছন্দ সংরক্ষণ করা যায়নি।",
    english: "English",
    bangla: "বাংলা",
  },
} as const;

async function PreferencesContent({
  searchParams,
}: {
  searchParams: Promise<{ updated?: string; error?: string }>;
}) {
  await connection();
  await requireFirebaseApprovedMember("/notifications/preferences");
  const [preferences, params] = await Promise.all([
    getCurrentFirestoreNotificationPreferences(),
    searchParams,
  ]);

  const locale = preferences?.locale ?? "en";
  const labels = copy[locale];
  return (
    <main className="account-page notification-page">
      <div className="account-container account-container--narrow">
        <Link className="account-back" href="/notifications">← {labels.back}</Link>
        <section className="account-panel notification-preferences">
          <p className="eyebrow">BU BLOOD BANK</p>
          <h1>{labels.heading}</h1>
          <p className="account-note">{labels.intro}</p>
          {params.updated && <p className="account-feedback account-feedback--success" role="status">{labels.saved}</p>}
          {params.error && <p className="account-feedback account-feedback--error" role="alert">{labels.error}</p>}
          <NotificationPreferencesForm
            locale={locale}
            labels={labels}
            preferences={{
              in_app_enabled: preferences?.in_app_enabled ?? true,
              email_enabled: preferences?.email_enabled ?? false,
              blood_request_enabled: preferences?.blood_request_enabled ?? true,
              donation_enabled: preferences?.donation_enabled ?? true,
              community_enabled: preferences?.community_enabled ?? true,
            }}
          />
        </section>
      </div>
    </main>
  );
}

export default function NotificationPreferencesPage({
  searchParams,
}: {
  searchParams: Promise<{ updated?: string; error?: string }>;
}) {
  return (
    <Suspense fallback={<main className="account-page" aria-busy="true" />}>
      <PreferencesContent searchParams={searchParams} />
    </Suspense>
  );
}
