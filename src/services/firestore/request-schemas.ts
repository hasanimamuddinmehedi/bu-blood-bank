import { Timestamp } from "firebase-admin/firestore";
import { z } from "zod";
import { requestSchema } from "../../validations/request.ts";
import { firestoreUidSchema } from "./profile-schemas.ts";

export const requestIdSchema = z.string().uuid();

export const requestStatusSchema = z.enum([
  "draft",
  "pending_review",
  "approved",
  "finding_donors",
  "donors_contacted",
  "fulfilled",
  "rejected",
  "cancelled",
  "expired",
]);

export const requestResponseSchema = z.enum([
  "interested",
  "contact_me",
  "unable",
]);

export const createRequestInputSchema = requestSchema;
export const requestReviewInputSchema = z.object({
  status: z.enum(["finding_donors", "rejected"]),
  note: z.string().max(2000).default(""),
}).strict();
export const requestStatusInputSchema = z.object({
  status: z.enum(["donors_contacted", "fulfilled", "expired", "cancelled"]),
  note: z.string().max(2000).default(""),
}).strict();
export const requestResponseInputSchema = z.object({
  response: requestResponseSchema,
  contactConsent: z.boolean(),
}).strict().refine(
  (input) => input.response !== "contact_me" || input.contactConsent,
  "Consent is required before requesting contact.",
);
export const requestAssignmentInputSchema = z.object({
  requestId: requestIdSchema,
  moderatorId: firestoreUidSchema,
}).strict();
export const requestListingFiltersSchema = z.object({
  group: z.enum(["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"]).optional(),
  urgency: z.enum(["critical", "urgent", "normal"]).optional(),
  location: z.string().max(160).optional(),
}).strict();
export const adminRequestListingFiltersSchema = z.object({
  status: requestStatusSchema.optional(),
  urgency: z.enum(["critical", "urgent", "normal"]).optional(),
}).strict();

export const firestoreBloodRequestSchema = z.object({
  requesterId: firestoreUidSchema,
  bloodGroup: z.enum(["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"]),
  units: z.number().int().min(1).max(10),
  hospital: z.string().min(2).max(100),
  location: z.string().min(2).max(160),
  locationKey: z.string().min(2).max(160),
  neededBy: z.instanceof(Timestamp),
  urgency: z.enum(["critical", "urgent", "normal"]),
  isUrgent: z.boolean(),
  status: requestStatusSchema,
  reviewedBy: firestoreUidSchema.nullable(),
  reviewedAt: z.instanceof(Timestamp).nullable(),
  expiredAt: z.instanceof(Timestamp).nullable().optional(),
  expirationNotificationsPending: z.boolean().optional(),
  createdAt: z.instanceof(Timestamp),
  updatedAt: z.instanceof(Timestamp),
}).strict();

export const firestoreRequestPrivateDetailsSchema = z.object({
  patientIdentifier: z.string().max(160).nullable(),
  patientCondition: z.string().max(1000).nullable(),
  requesterName: z.string().min(2).max(120),
  requesterContact: z.string().min(5).max(32),
  instructions: z.string().max(1500).nullable(),
  adminNote: z.string().max(2000).nullable(),
  createdAt: z.instanceof(Timestamp),
  updatedAt: z.instanceof(Timestamp),
}).strict();

export const firestoreRequestMatchSchema = z.object({
  requestId: requestIdSchema,
  donorId: firestoreUidSchema,
  compatibilityReason: z.string().min(1).max(500),
  isActive: z.boolean(),
  matchedAt: z.instanceof(Timestamp),
}).strict();

export const firestoreDonorResponseSchema = z.object({
  requestId: requestIdSchema,
  donorId: firestoreUidSchema,
  matchId: z.string().min(1).max(300),
  response: requestResponseSchema,
  contactConsent: z.boolean(),
  createdAt: z.instanceof(Timestamp),
  updatedAt: z.instanceof(Timestamp),
}).strict().refine(
  (response) => response.response !== "contact_me" || response.contactConsent,
);

export const firestoreModeratorAssignmentSchema = z.object({
  requestId: requestIdSchema,
  moderatorId: firestoreUidSchema,
  assignedBy: firestoreUidSchema,
  assignedAt: z.instanceof(Timestamp),
  acceptedAt: z.instanceof(Timestamp).nullable(),
}).strict();

export type FirestoreBloodRequest = z.infer<typeof firestoreBloodRequestSchema>;
export type FirestoreRequestPrivateDetails = z.infer<typeof firestoreRequestPrivateDetailsSchema>;
export type FirestoreRequestMatch = z.infer<typeof firestoreRequestMatchSchema>;
export type FirestoreDonorResponse = z.infer<typeof firestoreDonorResponseSchema>;
export type FirestoreModeratorAssignment = z.infer<typeof firestoreModeratorAssignmentSchema>;
