"use client";

import { saveNotificationPreferencesAction } from "@/app/actions/notification-actions";
import type { Locale } from "@/types/app";
import { FirebaseAppCheckTokenField } from "@/components/firebase-app-check-token-field";

type Props = {
  locale: Locale;
  labels: {
    locale: string;
    inApp: string;
    email: string;
    requests: string;
    donations: string;
    community: string;
    save: string;
    english: string;
    bangla: string;
  };
  preferences: {
    in_app_enabled: boolean;
    email_enabled: boolean;
    blood_request_enabled: boolean;
    donation_enabled: boolean;
    community_enabled: boolean;
  };
};

export function NotificationPreferencesForm({ locale, labels, preferences }: Props) {
  const options = [
    ["in_app_enabled", labels.inApp, preferences.in_app_enabled],
    ["email_enabled", labels.email, preferences.email_enabled],
    ["blood_request_enabled", labels.requests, preferences.blood_request_enabled],
    ["donation_enabled", labels.donations, preferences.donation_enabled],
    ["community_enabled", labels.community, preferences.community_enabled],
  ] as const;

  return (
    <form action={saveNotificationPreferencesAction}>
      <FirebaseAppCheckTokenField />
      <label>
        <span>{labels.locale}</span>
        <select
          name="locale"
          defaultValue={locale}
          onChange={(event) => {
            try {
              window.localStorage.setItem("bu-blood-bank-locale", event.currentTarget.value);
            } catch {
              return;
            }
          }}
        >
          <option value="en">{labels.english}</option>
          <option value="bn">{labels.bangla}</option>
        </select>
      </label>
      {options.map(([name, text, checked]) => (
        <label className="notification-preference-toggle" key={name}>
          <span>{text}</span>
          <input type="checkbox" name={name} defaultChecked={checked} />
        </label>
      ))}
      <button className="button button--red" type="submit">{labels.save}</button>
    </form>
  );
}
