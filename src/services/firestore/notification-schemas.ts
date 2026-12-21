import { Timestamp } from "firebase-admin/firestore";
import { z } from "zod";
import { firestoreUidSchema } from "./profile-schemas.ts";

export const notificationTypeSchema = z.enum([
  "membership",
  "donation",
  "request",
  "campaign",
  "system",
]);

export const notificationEntityTypeSchema = z.enum([
  "membership",
  "blood_request",
  "donation",
  "community_post",
  "moderator_assignment",
  "campaign",
  "system",
]);

export const firestoreNotificationSchema = z.object({
  userId: firestoreUidSchema,
  title: z.string().trim().min(1).max(160),
  titleBn: z.string().trim().min(1).max(160).nullable().optional(),
  message: z.string().trim().min(1).max(2000),
  messageBn: z.string().trim().min(1).max(2000).nullable().optional(),
  type: notificationTypeSchema,
  relatedEntityType: notificationEntityTypeSchema.nullable().optional(),
  relatedEntityId: z.string().max(128).nullable().optional(),
  dedupeKey: z.string().trim().min(1).max(240),
  metadata: z.record(z.string(), z.json()).default({}),
  isRead: z.boolean(),
  readAt: z.instanceof(Timestamp).nullable().optional(),
  isDismissed: z.boolean(),
  createdAt: z.instanceof(Timestamp),
  expiresAt: z.instanceof(Timestamp).optional(),
}).strict();

export const firestoreNotificationPreferencesSchema = z.object({
  locale: z.enum(["en", "bn"]),
  inAppEnabled: z.boolean(),
  emailEnabled: z.boolean(),
  bloodRequestEnabled: z.boolean(),
  donationEnabled: z.boolean(),
  communityEnabled: z.boolean(),
  updatedAt: z.instanceof(Timestamp),
}).strict();

export const firestoreNotificationCreateSchema = z.object({
  recipientUid: firestoreUidSchema,
  title: z.string().trim().min(1).max(160),
  titleBn: z.string().trim().min(1).max(160).nullable().optional(),
  message: z.string().trim().min(1).max(2000),
  messageBn: z.string().trim().min(1).max(2000).nullable().optional(),
  type: notificationTypeSchema,
  relatedEntityType: notificationEntityTypeSchema.nullable().optional(),
  relatedEntityId: z.string().max(128).nullable().optional(),
  dedupeKey: z.string().trim().min(1).max(240),
  metadata: z.record(z.string(), z.json()).default({}),
}).strict();

export const firestoreNotificationUpdateSchema = z.object({
  isRead: z.boolean().optional(),
  isDismissed: z.boolean().optional(),
}).strict().refine((value) => Object.keys(value).length > 0);

export const firestoreNotificationPreferencesInputSchema = z.object({
  locale: z.enum(["en", "bn"]),
  inAppEnabled: z.boolean(),
  emailEnabled: z.boolean(),
  bloodRequestEnabled: z.boolean(),
  donationEnabled: z.boolean(),
  communityEnabled: z.boolean(),
}).strict();

export type FirestoreNotification = z.infer<typeof firestoreNotificationSchema>;
export type FirestoreNotificationPreferences = z.infer<
  typeof firestoreNotificationPreferencesSchema
>;
