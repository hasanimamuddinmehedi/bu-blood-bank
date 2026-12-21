import { redirect } from "next/navigation";
import { requireFirebaseApprovedMember } from "@/lib/firebase/session";

export async function requireBloodRequestSession(nextPath: string) {
  const session = await requireFirebaseApprovedMember(nextPath);
  if (session.profile?.membershipStatus !== "approved") {
    redirect(`/auth/membership-status?status=${session.profile?.membershipStatus ?? "pending"}`);
  }
  return session;
}
