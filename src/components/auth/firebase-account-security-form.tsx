"use client";

import { useState, type FormEvent } from "react";
import {
  EmailAuthProvider,
  reauthenticateWithCredential,
  updatePassword,
  verifyBeforeUpdateEmail,
} from "firebase/auth";
import { getFirebaseClientAuth } from "@/lib/firebase/client";

type Locale = "en" | "bn";

const copy = {
  en: {
    title: "Account security",
    passwordTitle: "Change password",
    emailTitle: "Change email address",
    currentPassword: "Current password",
    newPassword: "New password",
    confirmPassword: "Confirm new password",
    newEmail: "New email address",
    updatePassword: "Update password",
    updateEmail: "Send verification link",
    pending: "Please wait...",
    passwordChanged: "Password updated.",
    emailSent: "A verification link was sent to the new address. Your current email stays active until verification.",
    error: "The change could not be completed. Reauthenticate and try again.",
    mismatch: "New passwords must match and contain at least 10 characters.",
    duplicate: "That email is already in use.",
    reauthenticate: "Your session expired. Sign in again before changing account credentials.",
    language: "বাংলা",
  },
  bn: {
    title: "অ্যাকাউন্ট নিরাপত্তা",
    passwordTitle: "পাসওয়ার্ড পরিবর্তন",
    emailTitle: "ইমেইল ঠিকানা পরিবর্তন",
    currentPassword: "বর্তমান পাসওয়ার্ড",
    newPassword: "নতুন পাসওয়ার্ড",
    confirmPassword: "নতুন পাসওয়ার্ড নিশ্চিত করুন",
    newEmail: "নতুন ইমেইল ঠিকানা",
    updatePassword: "পাসওয়ার্ড আপডেট করুন",
    updateEmail: "যাচাইকরণ লিংক পাঠান",
    pending: "অপেক্ষা করুন...",
    passwordChanged: "পাসওয়ার্ড আপডেট হয়েছে।",
    emailSent: "নতুন ঠিকানায় যাচাইকরণ লিংক পাঠানো হয়েছে। যাচাই না হওয়া পর্যন্ত বর্তমান ইমেইল সক্রিয় থাকবে।",
    error: "পরিবর্তনটি সম্পন্ন করা যায়নি। আবার যাচাই করে চেষ্টা করুন।",
    mismatch: "নতুন পাসওয়ার্ড মিলতে হবে এবং কমপক্ষে ১০ অক্ষরের হতে হবে।",
    duplicate: "এই ইমেইলটি ইতিমধ্যে ব্যবহৃত হচ্ছে।",
    reauthenticate: "সেশন শেষ হয়েছে। অ্যাকাউন্টের তথ্য পরিবর্তনের আগে আবার সাইন ইন করুন।",
    language: "English",
  },
} as const;

function authErrorCode(error: unknown) {
  if (
    error &&
    typeof error === "object" &&
    "code" in error &&
    typeof error.code === "string"
  ) {
    return error.code;
  }
  return "";
}

export function FirebaseAccountSecurityForm({
  email,
  userId,
}: {
  email: string;
  userId: string;
}) {
  const [locale, setLocale] = useState<Locale>("en");
  const [passwordMessage, setPasswordMessage] = useState("");
  const [emailMessage, setEmailMessage] = useState("");
  const [passwordPending, setPasswordPending] = useState(false);
  const [emailPending, setEmailPending] = useState(false);
  const labels = copy[locale];

  async function submitPassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPasswordMessage("");
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const currentPassword = String(form.get("currentPassword") ?? "");
    const newPassword = String(form.get("newPassword") ?? "");
    const confirmPassword = String(form.get("confirmPassword") ?? "");
    if (newPassword.length < 10 || newPassword.length > 128 || newPassword !== confirmPassword) {
      setPasswordMessage(labels.mismatch);
      return;
    }

    setPasswordPending(true);
    try {
      const user = getFirebaseClientAuth().currentUser;
      if (!user?.email || user.uid !== userId) throw new Error("reauthentication_required");
      const credential = EmailAuthProvider.credential(user.email, currentPassword);
      await reauthenticateWithCredential(user, credential);
      await updatePassword(user, newPassword);
      formElement.reset();
      setPasswordMessage(labels.passwordChanged);
    } catch (error) {
      const code = authErrorCode(error);
      setPasswordMessage(
        code === "auth/requires-recent-login" || code === "reauthentication_required"
          ? labels.reauthenticate
          : labels.error,
      );
    } finally {
      setPasswordPending(false);
    }
  }

  async function submitEmail(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setEmailMessage("");
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const currentPassword = String(form.get("currentPassword") ?? "");
    const newEmail = String(form.get("newEmail") ?? "").trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(newEmail) || newEmail.length > 254) {
      setEmailMessage(labels.error);
      return;
    }
    if (newEmail === email.trim().toLowerCase()) {
      setEmailMessage(labels.error);
      return;
    }

    setEmailPending(true);
    try {
      const user = getFirebaseClientAuth().currentUser;
      if (!user?.email || user.uid !== userId) throw new Error("reauthentication_required");
      const credential = EmailAuthProvider.credential(user.email, currentPassword);
      await reauthenticateWithCredential(user, credential);
      await verifyBeforeUpdateEmail(user, newEmail, {
        url: `${window.location.origin}/auth/verified`,
        handleCodeInApp: true,
      });
      formElement.reset();
      setEmailMessage(labels.emailSent);
    } catch (error) {
      const code = authErrorCode(error);
      setEmailMessage(
        code === "auth/email-already-in-use" || code === "auth/email-already-exists"
          ? labels.duplicate
          : code === "auth/requires-recent-login" || code === "reauthentication_required"
            ? labels.reauthenticate
            : labels.error,
      );
    } finally {
      setEmailPending(false);
    }
  }

  return (
    <section className="account-layout" aria-labelledby="security-title">
      <header className="account-panel account-panel--wide">
        <button
          className="auth-language"
          type="button"
          onClick={() => setLocale(locale === "en" ? "bn" : "en")}
        >
          {labels.language}
        </button>
        <h1 id="security-title">{labels.title}</h1>
        <p className="account-note">{email}</p>
      </header>
      <section className="account-panel">
        <h2>{labels.passwordTitle}</h2>
        <form className="account-form" onSubmit={submitPassword}>
          <label className="auth-field"><span>{labels.currentPassword}</span><input name="currentPassword" type="password" autoComplete="current-password" required /></label>
          <label className="auth-field"><span>{labels.newPassword}</span><input name="newPassword" type="password" autoComplete="new-password" minLength={10} maxLength={128} required /></label>
          <label className="auth-field"><span>{labels.confirmPassword}</span><input name="confirmPassword" type="password" autoComplete="new-password" minLength={10} maxLength={128} required /></label>
          {passwordMessage && <p className="auth-message" role="status">{passwordMessage}</p>}
          <button className="auth-submit" type="submit" disabled={passwordPending}>{passwordPending ? labels.pending : labels.updatePassword}</button>
        </form>
      </section>
      <section className="account-panel">
        <h2>{labels.emailTitle}</h2>
        <form className="account-form" onSubmit={submitEmail}>
          <label className="auth-field"><span>{labels.currentPassword}</span><input name="currentPassword" type="password" autoComplete="current-password" required /></label>
          <label className="auth-field"><span>{labels.newEmail}</span><input name="newEmail" type="email" autoComplete="email" maxLength={254} required /></label>
          {emailMessage && <p className="auth-message" role="status">{emailMessage}</p>}
          <button className="auth-submit" type="submit" disabled={emailPending}>{emailPending ? labels.pending : labels.updateEmail}</button>
        </form>
      </section>
    </section>
  );
}
