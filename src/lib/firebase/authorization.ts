import "server-only";

import { redirect } from "next/navigation";
import { hasAdminAccess, isSuperAdmin } from "@/lib/auth/roles";
import { getFirebaseAdminFirestore } from "@/lib/firebase/admin";
import { requireFirebaseApprovedMember } from "@/lib/firebase/session";
import type { UserRole } from "@/types/app";

const roles: readonly UserRole[] = ["member", "moderator", "admin", "super_admin"];

export async function requireFirebaseAdmin(nextPath: string) {
  const session = await requireFirebaseApprovedMember(nextPath);
  const profile = session.profile;
  if (
    !profile ||
    !hasAdminAccess(profile) ||
    profile.membershipStatus !== "approved"
  ) redirect("/dashboard");
  return { ...session, profile };
}

export async function requireFirebaseSuperAdmin(nextPath: string) {
  const session = await requireFirebaseApprovedMember(nextPath);
  const profile = session.profile;
  if (
    !profile ||
    profile.membershipStatus !== "approved" ||
    !isSuperAdmin(profile)
  ) redirect("/dashboard");
  return { ...session, profile };
}

export async function requireFirebaseRequestCoordinator(
  requestId: string,
  nextPath: string,
) {
  const session = await requireFirebaseApprovedMember(nextPath);
  const profile = session.profile;
  if (!profile) redirect("/auth/registration-recovery");
  if (hasAdminAccess(profile)) return session;

  if (profile.role !== "moderator") redirect("/dashboard");
  const assignmentId = `${requestId}_${session.userId}`;
  const assignment = await getFirebaseAdminFirestore()
    .collection("moderatorAssignments")
    .doc(assignmentId)
    .get();
  if (
    !assignment.exists ||
    assignment.data()?.moderatorId !== session.userId
  ) {
    redirect("/dashboard");
  }
  return session;
}

export function canManageFirebaseRoleChange({
  actorId,
  actorRole,
  targetId,
  targetRole,
  nextRole,
}: {
  actorId: string;
  actorRole: UserRole;
  targetId: string;
  targetRole: UserRole;
  nextRole: UserRole;
}): boolean {
  if (!roles.includes(actorRole) || !roles.includes(targetRole) || !roles.includes(nextRole)) {
    return false;
  }
  if (actorRole !== "admin" && actorRole !== "super_admin") return false;
  if (actorRole !== "super_admin" && (targetRole === "super_admin" || nextRole === "super_admin")) {
    return false;
  }
  return actorRole === "super_admin" || actorId !== targetId || targetRole === nextRole;
}
