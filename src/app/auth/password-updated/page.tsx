import { AuthNotice } from "@/components/auth/auth-notice";

export default function PasswordUpdatedPage() {
  return (
    <AuthNotice
      eyebrow="ACCOUNT SECURITY"
      title="Your password has been updated"
      description="Sign in with your new password. You may need to verify your email or wait for membership approval before accessing member features."
    />
  );
}
