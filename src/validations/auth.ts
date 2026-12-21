import { z } from "zod";

const emailSchema = z
  .string()
  .trim()
  .email()
  .max(254)
  .transform((value) => value.toLowerCase());

const requiredText = (minimum: number, maximum: number) =>
  z.string().trim().min(minimum).max(maximum);

export const registrationProfileSchema = z.object({
    fullName: requiredText(2, 120),
    email: emailSchema,
    phone: requiredText(5, 32),
    memberType: z.enum(["student", "faculty", "staff", "alumni"]),
    department: requiredText(2, 120),
    program: requiredText(2, 120),
    studentId: z.string().trim().max(80),
    batch: z.string().trim().max(80),
    semester: z.string().trim().max(80),
    bloodGroup: z.enum(["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"]),
  });

export const registrationSchema = registrationProfileSchema
  .extend({
    password: z.string().min(10).max(128),
    confirmPassword: z.string().min(10).max(128),
  })
  .refine((value) => value.password === value.confirmPassword, {
    path: ["confirmPassword"],
    message: "Passwords do not match.",
  })
  .refine((value) => value.memberType !== "student" || value.studentId.length > 0, {
    path: ["studentId"],
    message: "Student ID is required for students.",
  });

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1).max(128),
});

export const emailOnlySchema = z.object({ email: emailSchema });

export const passwordResetSchema = z
  .object({
    password: z.string().min(10).max(128),
    confirmPassword: z.string().min(10).max(128),
  })
  .refine((value) => value.password === value.confirmPassword, {
    path: ["confirmPassword"],
    message: "Passwords do not match.",
  });

export const profileUpdateSchema = z.object({
  fullName: requiredText(2, 120),
  phone: requiredText(5, 32),
  bio: z.string().trim().max(1000),
});

export const donorAvailabilitySchema = z.object({
  availabilityStatus: z.enum(["available", "unavailable", "hidden"]),
  availabilityNote: z.string().trim().max(500),
  preferredLocation: z.string().trim().max(160),
  bloodGroup: z.enum(["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"]),
  preferredContactMethod: z.enum(["platform", "email", "phone"]),
});

export const donationSubmissionSchema = z.object({
  donationDate: z.iso.date().refine(
    (value) => value <= new Date().toISOString().slice(0, 10),
    "Donation date cannot be in the future.",
  ),
  donationLocation: requiredText(2, 200),
  donationType: requiredText(2, 80),
  description: z.string().trim().max(1000),
});

export function readFormFields<T extends z.ZodType>(
  formData: FormData,
  schema: T,
) {
  const fields: Record<string, FormDataEntryValue | string> = {};
  for (const [key, value] of formData.entries()) {
    if (typeof value === "string") fields[key] = value;
  }
  return schema.safeParse(fields);
}
