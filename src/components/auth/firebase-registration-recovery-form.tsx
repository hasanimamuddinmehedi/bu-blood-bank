"use client";

import { useState, type FormEvent } from "react";
import { sendEmailVerification, signOut } from "firebase/auth";
import { useRouter } from "next/navigation";
import {
  getFirebaseAppCheckHeaders,
  getFirebaseClientAuth,
} from "@/lib/firebase/client";
import { registrationProfileSchema } from "@/validations/auth";

export function FirebaseRegistrationRecoveryForm() {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage("");
    setPending(true);
    try {
      const auth = getFirebaseClientAuth();
      const user = auth.currentUser;
      if (!user?.email) {
        setMessage("Sign in to the Firebase account created for this email, then complete recovery.");
        return;
      }

      const formData = new FormData(event.currentTarget);
      const fields = Object.fromEntries(formData.entries());
      const parsed = registrationProfileSchema.safeParse({
        ...fields,
        email: user.email,
      });
      if (!parsed.success) {
        setMessage(parsed.error.issues[0]?.message ?? "Review the registration details.");
        return;
      }
      const response = await fetch("/api/auth/profile", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(await getFirebaseAppCheckHeaders()),
        },
        body: JSON.stringify({ idToken: await user.getIdToken(true), profile: parsed.data }),
        cache: "no-store",
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) {
        setMessage(result.error === "already-exists"
          ? "This email already has a profile. Contact an administrator for help."
          : "The profile could not be recovered. Check the details and try again.");
        return;
      }

      if (!user.emailVerified) {
        await sendEmailVerification(user, {
          url: `${window.location.origin}/auth/verified`,
        });
        await signOut(auth);
        setMessage("Profile recovered. Check your email to verify the account, then sign in.");
        return;
      }

      const sessionResponse = await fetch("/api/auth/session", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(await getFirebaseAppCheckHeaders()),
        },
        body: JSON.stringify({ idToken: await user.getIdToken(true) }),
        cache: "no-store",
      });
      if (!sessionResponse.ok) {
        setMessage("Profile recovered, but the session could not be started. Sign in again.");
        return;
      }
      router.replace("/auth/pending");
      router.refresh();
    } catch {
      setMessage("The recovery request failed. Start the Firebase Emulator Suite and try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <form className="account-form" onSubmit={submit}>
      <label className="auth-field"><span>Full name</span><input name="fullName" autoComplete="name" minLength={2} maxLength={120} required /></label>
      <label className="auth-field"><span>Phone number</span><input name="phone" type="tel" autoComplete="tel" minLength={5} maxLength={32} required /></label>
      <label className="auth-field"><span>Community category</span><select name="memberType" defaultValue="student"><option value="student">Student</option><option value="faculty">Faculty</option><option value="staff">Staff</option><option value="alumni">Alumni</option></select></label>
      <label className="auth-field"><span>Department</span><input name="department" minLength={2} maxLength={120} required /></label>
      <label className="auth-field"><span>Program</span><input name="program" minLength={2} maxLength={120} required /></label>
      <label className="auth-field"><span>Student ID (required for students)</span><input name="studentId" maxLength={80} /></label>
      <label className="auth-field"><span>Batch (optional)</span><input name="batch" maxLength={80} /></label>
      <label className="auth-field"><span>Semester (optional)</span><input name="semester" maxLength={80} /></label>
      <label className="auth-field"><span>Blood group</span><select name="bloodGroup" defaultValue="" required><option value="" disabled>Select blood group</option>{["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"].map((group) => <option key={group} value={group}>{group}</option>)}</select></label>
      {message && <p className="auth-message" role="status">{message}</p>}
      <button className="auth-submit" type="submit" disabled={pending}>{pending ? "Please wait..." : "Recover member profile"}</button>
    </form>
  );
}
