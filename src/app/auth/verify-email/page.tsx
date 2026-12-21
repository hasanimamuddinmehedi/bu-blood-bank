import { AuthNotice } from "@/components/auth/auth-notice";

export default function VerifyEmailPage() {
  return (
    <AuthNotice
      eyebrow="EMAIL VERIFICATION REQUIRED"
      title="Verify your email to continue"
      description="Open the verification link sent by Firebase Authentication. If it has expired, sign in to request another. Membership approval is a separate review."
    />
  );
}
