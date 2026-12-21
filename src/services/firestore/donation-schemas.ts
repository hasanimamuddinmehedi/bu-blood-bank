import { Timestamp } from "firebase-admin/firestore";
import { z } from "zod";
import { donationSubmissionSchema } from "../../validations/auth.ts";

export const donationRecordIdSchema = z
  .string()
  .min(1)
  .max(128)
  .regex(/^[A-Za-z0-9_-]+$/);

export const donationSubmissionKeySchema = z.string().uuid();

export const donationVerificationStatusSchema = z.enum([
  "pending",
  "approved",
  "rejected",
]);

export const donationProofSchema = z.object({
  storagePath: z.string().min(1).max(512),
  contentType: z.enum(["image/jpeg", "image/png", "image/webp"]),
  sizeBytes: z.number().int().positive().max(5 * 1024 * 1024),
}).strict();

export const firestoreDonationRecordSchema = z.object({
  userId: z.string().min(1).max(128),
  donationDate: z.iso.date(),
  donationLocation: z.string().min(2).max(200),
  donationType: z.string().min(2).max(80),
  description: z.string().max(1000).nullable(),
  proof: donationProofSchema,
  verificationStatus: donationVerificationStatusSchema,
  verifiedBy: z.string().max(128).nullable(),
  verificationDate: z.instanceof(Timestamp).nullable(),
  adminNote: z.string().max(2000).nullable(),
  createdAt: z.instanceof(Timestamp),
  updatedAt: z.instanceof(Timestamp),
}).strict().refine(
  (record) =>
    (record.verificationStatus === "pending" &&
      record.verifiedBy === null &&
      record.verificationDate === null) ||
    (record.verificationStatus !== "pending" &&
      record.verifiedBy !== null &&
      record.verificationDate !== null),
);

export const donationSubmissionInputSchema = donationSubmissionSchema;

export const donationReviewInputSchema = z.object({
  status: z.enum(["approved", "rejected"]),
  note: z.string().trim().max(2000).optional().default(""),
}).strict();

export type FirestoreDonationRecord = z.infer<
  typeof firestoreDonationRecordSchema
> & { id: string };
export type DonationVerificationStatus = z.infer<
  typeof donationVerificationStatusSchema
>;
