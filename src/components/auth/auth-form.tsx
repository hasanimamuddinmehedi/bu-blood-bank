"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import {
  confirmPasswordReset,
  createUserWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
  verifyPasswordResetCode,
} from "firebase/auth";
import {
  getFirebaseAppCheckHeaders,
  getFirebaseClientAuth,
} from "@/lib/firebase/client";
import {
  emailOnlySchema,
  loginSchema,
  passwordResetSchema,
  readFormFields,
  registrationSchema,
} from "@/validations/auth";
import type { AuthActionState } from "@/types/auth";

type AuthMode = "login" | "register" | "forgot" | "resend" | "reset";
type Locale = "en" | "bn";

const text = {
  en: {
    brand: "BU Blood Bank",
    tagline: "Every Drop. Every Donor. Every Life.",
    loginTitle: "Welcome back",
    registerTitle: "Join the BU community",
    forgotTitle: "Reset your password",
    resendTitle: "Resend verification email",
    resetTitle: "Choose a new password",
    loginSubtitle: "Sign in to continue to your member dashboard.",
    registerSubtitle: "Create your account. Membership is reviewed separately from email verification.",
    forgotSubtitle: "We’ll send a reset link if an account can be found for that email.",
    resendSubtitle: "Request a fresh verification link for your email address.",
    resetSubtitle: "Use a strong password with at least 10 characters.",
    fullName: "Full name",
    email: "Email address",
    password: "Password",
    confirmPassword: "Confirm password",
    phone: "Phone number",
    memberType: "Community category",
    student: "Student",
    faculty: "Faculty",
    staff: "Staff",
    alumni: "Alumni",
    department: "Department",
    program: "Program",
    studentId: "Student ID",
    batch: "Batch (optional)",
    semester: "Semester (optional)",
    bloodGroup: "Blood group",
    submitLogin: "Sign in",
    submitRegister: "Create account",
    submitForgot: "Send reset link",
    submitResend: "Resend verification",
    submitReset: "Update password",
    resendPassword: "Password",
    emailUnverified: "Verify your email address. A new verification link has been sent.",
    emailDomainNotAllowed: "Enter a valid email address.",
    resetSent: "If an account exists for that address, password reset instructions will arrive shortly.",
    verificationSent: "If the account still needs verification, a new link will arrive shortly.",
    accountCreated: "Account created. Check your email to verify it. Membership remains pending until reviewed.",
    genericError: "The request could not be completed. Check your details and try again.",
    duplicateEmail: "An account already exists for this email. Sign in or reset your password.",
    forgot: "Forgot password?",
    noAccount: "New to BU Blood Bank?",
    hasAccount: "Already registered?",
    createAccount: "Create account",
    signIn: "Sign in",
    backToSignIn: "Back to sign in",
    language: "বাংলা",
    loading: "Please wait...",
  },
  bn: {
    brand: "BU Blood Bank",
    tagline: "প্রতি ফোঁটা। প্রতি দাতা। প্রতিটি জীবন।",
    loginTitle: "আবার স্বাগতম",
    registerTitle: "BU কমিউনিটিতে যোগ দিন",
    forgotTitle: "পাসওয়ার্ড রিসেট করুন",
    resendTitle: "যাচাইকরণ ইমেইল আবার পাঠান",
    resetTitle: "নতুন পাসওয়ার্ড দিন",
    loginSubtitle: "আপনার সদস্য ড্যাশবোর্ডে যেতে সাইন ইন করুন।",
    registerSubtitle: "অ্যাকাউন্ট তৈরি করুন। ইমেইল যাচাই ও সদস্যপদ পর্যালোচনা আলাদা।",
    forgotSubtitle: "অ্যাকাউন্ট থাকলে এই ঠিকানায় রিসেট লিংক পাঠানো হবে।",
    resendSubtitle: "ইমেইল ঠিকানার জন্য নতুন যাচাইকরণ লিংক চান।",
    resetSubtitle: "কমপক্ষে ১০ অক্ষরের শক্তিশালী পাসওয়ার্ড ব্যবহার করুন।",
    fullName: "পূর্ণ নাম",
    email: "ইমেইল ঠিকানা",
    password: "পাসওয়ার্ড",
    confirmPassword: "পাসওয়ার্ড নিশ্চিত করুন",
    phone: "ফোন নম্বর",
    memberType: "কমিউনিটি পরিচয়",
    student: "শিক্ষার্থী",
    faculty: "শিক্ষক",
    staff: "কর্মকর্তা/কর্মচারী",
    alumni: "প্রাক্তন শিক্ষার্থী",
    department: "বিভাগ",
    program: "প্রোগ্রাম",
    studentId: "শিক্ষার্থী আইডি",
    batch: "ব্যাচ (ঐচ্ছিক)",
    semester: "সেমিস্টার (ঐচ্ছিক)",
    bloodGroup: "রক্তের গ্রুপ",
    submitLogin: "সাইন ইন",
    submitRegister: "অ্যাকাউন্ট তৈরি করুন",
    submitForgot: "রিসেট লিংক পাঠান",
    submitResend: "যাচাইকরণ ইমেইল আবার পাঠান",
    submitReset: "পাসওয়ার্ড আপডেট করুন",
    resendPassword: "পাসওয়ার্ড",
    emailUnverified: "আপনার ইমেইল যাচাই করুন। নতুন যাচাইকরণ লিংক পাঠানো হয়েছে।",
    emailDomainNotAllowed: "সঠিক ইমেইল ঠিকানা লিখুন।",
    resetSent: "এই ঠিকানায় অ্যাকাউন্ট থাকলে পাসওয়ার্ড রিসেট নির্দেশনা পাঠানো হবে।",
    verificationSent: "অ্যাকাউন্টটি যাচাই না করা থাকলে নতুন লিংক পাঠানো হবে।",
    accountCreated: "অ্যাকাউন্ট তৈরি হয়েছে। ইমেইল যাচাই করুন। প্রশাসকের পর্যালোচনা না হওয়া পর্যন্ত সদস্যপদ মুলতবি থাকবে।",
    genericError: "অনুরোধটি সম্পন্ন করা যায়নি। তথ্য যাচাই করে আবার চেষ্টা করুন।",
    duplicateEmail: "এই ইমেইলে অ্যাকাউন্ট আছে। সাইন ইন করুন অথবা পাসওয়ার্ড রিসেট করুন।",
    forgot: "পাসওয়ার্ড ভুলে গেছেন?",
    noAccount: "BU Blood Bank-এ নতুন?",
    hasAccount: "আগে নিবন্ধন করেছেন?",
    createAccount: "অ্যাকাউন্ট তৈরি করুন",
    signIn: "সাইন ইন",
    backToSignIn: "সাইন ইন-এ ফিরুন",
    language: "English",
    loading: "অপেক্ষা করুন...",
  },
} as const;

const bloodGroups = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"] as const;

function Field({
  name,
  label,
  type = "text",
  required = true,
  autoComplete,
  error,
}: {
  name: string;
  label: string;
  type?: string;
  required?: boolean;
  autoComplete?: string;
  error?: string;
}) {
  return (
    <label className="auth-field">
      <span>{label}</span>
      <input
        name={name}
        type={type}
        required={required}
        autoComplete={autoComplete}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? `${name}-error` : undefined}
      />
      {error && <small className="auth-field__error" id={`${name}-error`}>{error}</small>}
    </label>
  );
}

export function AuthForm({ mode, nextPath = "/dashboard" }: { mode: AuthMode; nextPath?: string }) {
  const router = useRouter();
  const [locale, setLocale] = useState<Locale>("en");
  const [state, setState] = useState<AuthActionState>({});
  const [pending, setPending] = useState(false);
  const copy = text[locale];
  const errorMessage = (error: unknown) => {
    if (error && typeof error === "object" && "code" in error) {
      const code = error.code;
      if (code === "auth/email-already-in-use" || code === "auth/email-already-exists") return copy.duplicateEmail;
      if (code === "auth/invalid-credential" || code === "auth/user-not-found" || code === "auth/wrong-password") return "Email or password is incorrect.";
      if (code === "auth/weak-password") return "Choose a stronger password with at least 10 characters.";
      if (code === "auth/invalid-action-code" || code === "auth/expired-action-code") return "This password reset link is invalid or expired. Request a new one.";
      if (code === "auth/network-request-failed") return "Could not connect to Firebase Auth Emulator. Start the local Emulator Suite and try again.";
    }
    return copy.genericError;
  };
  const request = async (path: string, data: unknown) => {
    const appCheckHeaders = await getFirebaseAppCheckHeaders();
    const response = await fetch(path, {
      method: "POST",
      headers: { "content-type": "application/json", ...appCheckHeaders },
      body: JSON.stringify(data),
      cache: "no-store",
      credentials: "same-origin",
    });
    const result = await response.json() as { error?: string; status?: string; created?: boolean };
    if (!response.ok) {
      if (result.error === "already-exists") throw new Error("email_already_exists");
      throw new Error("request_failed");
    }
    return result;
  };
  const finishLogin = async (idToken: string) => {
    await request("/api/auth/session", { idToken });
    const response = await fetch("/api/auth/session", {
      headers: await getFirebaseAppCheckHeaders(),
      cache: "no-store",
      credentials: "same-origin",
    });
    if (!response.ok) throw new Error("session_unavailable");
    const session = await response.json() as {
      profile: { role: string; membershipStatus: string } | null;
    };
    if (!session.profile) {
      router.replace("/auth/registration-recovery");
      return;
    }
    if (session.profile.membershipStatus === "pending") {
      router.replace("/auth/pending");
      return;
    }
    if (session.profile.membershipStatus !== "approved") {
      router.replace(`/auth/membership-status?status=${encodeURIComponent(session.profile.membershipStatus)}`);
      return;
    }
    router.replace("/account");
    router.refresh();
  };
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setState({});
    setPending(true);
    try {
      const formData = new FormData(event.currentTarget);
      const auth = getFirebaseClientAuth();
      if (mode === "register") {
        const parsed = readFormFields(formData, registrationSchema);
        if (!parsed.success) {
          setState({
            error: "Please review the highlighted fields.",
            fieldErrors: getFieldErrors(parsed.error),
          });
          return;
        }
        await request("/api/auth/registration-validation", {
          email: parsed.data.email,
          memberType: parsed.data.memberType,
        });
        const credential = await createUserWithEmailAndPassword(
          auth,
          parsed.data.email,
          parsed.data.password,
        );
        await updateProfile(credential.user, { displayName: parsed.data.fullName });
        await request("/api/auth/profile", {
          idToken: await credential.user.getIdToken(),
          profile: parsed.data,
        });
        await sendEmailVerification(credential.user, {
          url: `${window.location.origin}/auth/verified`,
        });
        await signOut(auth);
        setState({ success: copy.accountCreated });
        return;
      }
      if (mode === "login") {
        const parsed = readFormFields(formData, loginSchema);
        if (!parsed.success) {
          setState({ error: "Enter a valid email address and password." });
          return;
        }
        const credential = await signInWithEmailAndPassword(
          auth,
          parsed.data.email,
          parsed.data.password,
        );
        if (!credential.user.emailVerified) {
          await sendEmailVerification(credential.user, {
            url: `${window.location.origin}/auth/verified`,
          });
          await signOut(auth);
          setState({ error: copy.emailUnverified });
          return;
        }
        await finishLogin(await credential.user.getIdToken(true));
        return;
      }
      if (mode === "forgot") {
        const parsed = readFormFields(formData, emailOnlySchema);
        if (!parsed.success) {
          setState({ error: "Enter a valid email address." });
          return;
        }
        try {
          await sendPasswordResetEmail(auth, parsed.data.email, {
            url: `${window.location.origin}/auth/reset-password`,
          });
        } catch (error) {
          if (!error || typeof error !== "object" || !("code" in error) || error.code !== "auth/user-not-found") {
            throw error;
          }
        }
        setState({ success: copy.resetSent });
        return;
      }
      if (mode === "resend") {
        const parsed = readFormFields(formData, loginSchema);
        if (!parsed.success) {
          setState({ error: "Enter your email and password to resend verification." });
          return;
        }
        const credential = await signInWithEmailAndPassword(
          auth,
          parsed.data.email,
          parsed.data.password,
        );
        if (credential.user.emailVerified) {
          await signOut(auth);
          setState({ success: copy.verificationSent });
          return;
        }
        await sendEmailVerification(credential.user, {
          url: `${window.location.origin}/auth/verified`,
        });
        await signOut(auth);
        setState({ success: copy.verificationSent });
        return;
      }
      const parsed = readFormFields(formData, passwordResetSchema);
      if (!parsed.success) {
        setState({
          error: "Choose matching passwords with at least 10 characters.",
          fieldErrors: getFieldErrors(parsed.error),
        });
        return;
      }
      const code = new URLSearchParams(window.location.search).get("oobCode");
      if (!code) throw new Error("reset_code_missing");
      await verifyPasswordResetCode(auth, code);
      await confirmPasswordReset(auth, code, parsed.data.password);
      router.replace("/auth/password-updated");
    } catch (error) {
      setState({
        error: error instanceof Error && error.message === "email_already_exists"
          ? copy.duplicateEmail
          : errorMessage(error),
      });
    } finally {
      setPending(false);
    }
  };
  const title =
    mode === "login" ? copy.loginTitle :
      mode === "register" ? copy.registerTitle :
        mode === "forgot" ? copy.forgotTitle : mode === "resend" ? copy.resendTitle : copy.resetTitle;
  const subtitle =
    mode === "login" ? copy.loginSubtitle :
      mode === "register" ? copy.registerSubtitle :
        mode === "forgot" ? copy.forgotSubtitle : mode === "resend" ? copy.resendSubtitle : copy.resetSubtitle;
  const submitLabel =
    mode === "login" ? copy.submitLogin :
      mode === "register" ? copy.submitRegister :
        mode === "forgot" ? copy.submitForgot : mode === "resend" ? copy.submitResend : copy.submitReset;

  return (
    <main className="auth-page">
      <section className="auth-card" aria-labelledby="auth-title">
        <div className="auth-card__topline">
          <Link className="auth-brand" href="/" aria-label={copy.brand}>
            <span className="auth-brand__mark">BU</span>
            <span><strong>{copy.brand}</strong><small>{copy.tagline}</small></span>
          </Link>
          <button className="auth-language" type="button" onClick={() => setLocale(locale === "en" ? "bn" : "en")}>
            {copy.language}
          </button>
        </div>
        <div className="auth-card__heading">
          <p>BU CSE CLUB · BANDARBAN UNIVERSITY</p>
          <h1 id="auth-title">{title}</h1>
          <span>{subtitle}</span>
        </div>

        <form onSubmit={submit} className="auth-form">
          {mode === "login" && <input type="hidden" name="next" value={nextPath} />}
          {mode === "register" && (
            <>
              <Field name="fullName" label={copy.fullName} autoComplete="name" error={state.fieldErrors?.fullName} />
              <Field name="email" label={copy.email} type="email" autoComplete="email" error={state.fieldErrors?.email} />
              <Field name="password" label={copy.password} type="password" autoComplete="new-password" error={state.fieldErrors?.password} />
              <Field name="confirmPassword" label={copy.confirmPassword} type="password" autoComplete="new-password" error={state.fieldErrors?.confirmPassword} />
              <Field name="phone" label={copy.phone} type="tel" autoComplete="tel" error={state.fieldErrors?.phone} />
              <label className="auth-field">
                <span>{copy.memberType}</span>
                <select name="memberType" defaultValue="student">
                  <option value="student">{copy.student}</option>
                  <option value="faculty">{copy.faculty}</option>
                  <option value="staff">{copy.staff}</option>
                  <option value="alumni">{copy.alumni}</option>
                </select>
              </label>
              <Field name="department" label={copy.department} error={state.fieldErrors?.department} />
              <Field name="program" label={copy.program} error={state.fieldErrors?.program} />
              <Field name="studentId" label={copy.studentId} error={state.fieldErrors?.studentId} />
              <Field name="batch" label={copy.batch} required={false} />
              <Field name="semester" label={copy.semester} required={false} />
              <label className="auth-field">
                <span>{copy.bloodGroup}</span>
                <select name="bloodGroup" defaultValue="" required>
                  <option value="" disabled>{locale === "en" ? "Select blood group" : "রক্তের গ্রুপ নির্বাচন করুন"}</option>
                  {bloodGroups.map((group) => <option key={group} value={group}>{group}</option>)}
                </select>
              </label>
            </>
          )}
          {mode === "login" && (
            <>
              <Field name="email" label={copy.email} type="email" autoComplete="email" error={state.fieldErrors?.email} />
              <Field name="password" label={copy.password} type="password" autoComplete="current-password" error={state.fieldErrors?.password} />
              <div className="auth-form__forgot"><Link href="/forgot-password">{copy.forgot}</Link></div>
            </>
          )}
          {mode === "forgot" && <Field name="email" label={copy.email} type="email" autoComplete="email" />}
          {mode === "resend" && (
            <>
              <Field name="email" label={copy.email} type="email" autoComplete="email" />
              <Field name="password" label={copy.resendPassword} type="password" autoComplete="current-password" />
            </>
          )}
          {mode === "reset" && (
            <>
              <Field name="password" label={copy.password} type="password" autoComplete="new-password" error={state.fieldErrors?.password} />
              <Field name="confirmPassword" label={copy.confirmPassword} type="password" autoComplete="new-password" error={state.fieldErrors?.confirmPassword} />
            </>
          )}
          {state.error && <p className="auth-message auth-message--error" role="alert">{state.error}</p>}
          {state.success && <p className="auth-message auth-message--success" role="status">{state.success}</p>}
          <button className="auth-submit" type="submit" disabled={pending}>
            {pending ? copy.loading : submitLabel}
          </button>
        </form>

        <div className="auth-card__footer">
          {mode === "login" && <p>{copy.noAccount} <Link href="/register">{copy.createAccount}</Link></p>}
          {mode === "register" && <p>{copy.hasAccount} <Link href="/login">{copy.signIn}</Link></p>}
          {(mode === "forgot" || mode === "resend" || mode === "reset") && <p><Link href="/login">{copy.backToSignIn}</Link></p>}
        </div>
      </section>
    </main>
  );
}

function getFieldErrors(error: { issues: Array<{ path: PropertyKey[]; message: string }> }) {
  return Object.fromEntries(
    error.issues.map((issue) => [String(issue.path[0] ?? "form"), issue.message]),
  );
}
