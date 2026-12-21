import { Timestamp } from "firebase-admin/firestore";
import { z } from "zod";
import type { BloodGroup, UserRole } from "@/types/app";

const nullableText = (maximum: number) =>
  z.string().max(maximum).nullable();

export const firestoreUidSchema = z
  .string()
  .min(1)
  .max(128)
  .regex(/^[A-Za-z0-9_-]+$/);

export const membershipStatusSchema = z.enum([
  "pending",
  "approved",
  "rejected",
  "suspended",
]);

export const userRoleSchema = z.enum([
  "member",
  "moderator",
  "admin",
  "super_admin",
]);

export const bloodGroupSchema = z.enum([
  "A+",
  "A-",
  "B+",
  "B-",
  "AB+",
  "AB-",
  "O+",
  "O-",
]);

export const firestoreUserProfileSchema = z.object({
  email: z.string().email().max(254)
    .refine((value) => value === value.toLowerCase()),
  fullName: z.string().min(2).max(120),
  phone: z.string().min(5).max(32),
  studentId: nullableText(80),
  department: z.string().min(2).max(120),
  program: z.string().min(2).max(120),
  batch: nullableText(80),
  semester: nullableText(80),
  memberType: z.enum(["student", "faculty", "staff", "alumni"]),
  avatarPath: nullableText(512),
  bio: nullableText(1000),
  role: userRoleSchema,
  membershipStatus: membershipStatusSchema,
  emailVerified: z.boolean().optional(),
  emailVerifiedAt: z.instanceof(Timestamp).nullable().optional(),
  emailVerificationSource: z.literal("firebase").nullable().optional(),
  createdAt: z.instanceof(Timestamp),
  updatedAt: z.instanceof(Timestamp),
}).strict().refine(
  (profile) =>
    profile.memberType !== "student" ||
    Boolean(profile.studentId?.trim()),
);

export const firestoreDonorProfileSchema = z.object({
  bloodGroup: bloodGroupSchema,
  lastDonationDate: z.iso.date().nullable(),
  availabilityStatus: z.enum(["available", "unavailable", "hidden"]),
  availabilityNote: nullableText(500),
  preferredLocation: nullableText(160),
  eligibilityStatus: z.enum(["unknown", "eligible", "deferred"]),
  preferredContactMethod: z.enum(["platform", "email", "phone"]),
  createdAt: z.instanceof(Timestamp),
  updatedAt: z.instanceof(Timestamp),
}).strict();

export type FirestoreUserProfile = z.infer<typeof firestoreUserProfileSchema>;
export type FirestoreDonorProfile = z.infer<typeof firestoreDonorProfileSchema>;
export type FirestoreUserRole = UserRole;
export type FirestoreBloodGroup = BloodGroup;
