import type { UserRole } from "@/types/app";

type RoleBearingProfile = {
  role: UserRole;
  membershipStatus: "pending" | "approved" | "rejected" | "suspended";
} | null | undefined;

export function isSuperAdmin(profile: RoleBearingProfile): boolean {
  return profile?.role === "super_admin" &&
    profile.membershipStatus === "approved";
}

export function hasAdminAccess(profile: RoleBearingProfile): boolean {
  return profile?.membershipStatus === "approved" &&
    (profile.role === "admin" || profile.role === "super_admin");
}
