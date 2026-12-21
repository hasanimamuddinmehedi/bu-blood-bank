export type Locale = "en" | "bn";

export type Section =
  | "home"
  | "donors"
  | "requests"
  | "events"
  | "stories"
  | "profile";

export type UserRole = "member" | "admin" | "moderator" | "super_admin";

export type BloodGroup =
  | "A+"
  | "A−"
  | "B+"
  | "B−"
  | "AB+"
  | "AB−"
  | "O+"
  | "O−";

export type MemberProfile = {
  id: string;
  role: UserRole;
  fullName: string;
  department: string;
  semester: string | null;
  bloodGroup: BloodGroup | null;
  donorAvailability: "available" | "unavailable" | "undisclosed";
  medicalEligibility: "pending" | "verified" | "restricted" | "unknown";
};
