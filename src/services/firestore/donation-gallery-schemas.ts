import { Timestamp } from "firebase-admin/firestore";
import { z } from "zod";
import { donationRecordIdSchema } from "./donation-schemas.ts";
import { firestoreUidSchema } from "./profile-schemas.ts";

export const donationGalleryIdSchema = z.string().uuid();

export const donationGalleryInputSchema = z.object({
  donationId: donationRecordIdSchema.nullable(),
  caption: z.string().trim().max(500).nullable(),
  shareConsent: z.literal(true),
}).strict();

export const firestoreDonationGalleryPhotoSchema = z.object({
  userId: firestoreUidSchema,
  donationId: donationRecordIdSchema.nullable(),
  storagePath: z.string().min(1).max(256),
  caption: z.string().max(500).nullable(),
  createdAt: z.instanceof(Timestamp),
  isPublic: z.literal(true),
  shareConsent: z.literal(true),
  shareConsentAt: z.instanceof(Timestamp),
}).strict();

export type FirestoreDonationGalleryPhoto = z.infer<
  typeof firestoreDonationGalleryPhotoSchema
> & { id: string; donationDate: string | null };
