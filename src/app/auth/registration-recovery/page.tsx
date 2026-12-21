import { AuthNotice } from "@/components/auth/auth-notice";
import { FirebaseRegistrationRecoveryForm } from "@/components/auth/firebase-registration-recovery-form";

export default function RegistrationRecoveryPage() {
  return (
    <AuthNotice
      eyebrow="ACCOUNT RECOVERY"
      title="Complete your member profile"
      description="Sign in with the existing Firebase account and provide the missing registration details. Recovery creates only a pending member profile; it cannot assign a role or approve membership."
    >
      <FirebaseRegistrationRecoveryForm />
    </AuthNotice>
  );
}
