import { Timestamp } from "firebase-admin/firestore";
import { z } from "zod";

export const communityPostIdSchema = z.string().uuid();

export const communityPostInputSchema = z.object({
  kind: z.enum(["awareness", "donation", "announcement"]),
  details: z.string().trim().min(1).max(2000),
}).strict();

export const communityPostReviewInputSchema = z.object({
  status: z.enum(["approved", "rejected"]),
  note: z.string().trim().max(2000),
}).strict();

export const firestoreCommunityPostSchema = z.object({
  authorId: z.string().min(1).max(128).regex(/^[A-Za-z0-9_-]+$/),
  kind: z.enum(["awareness", "donation", "announcement"]),
  details: z.string().min(1).max(2000),
  status: z.enum(["pending", "approved", "rejected"]),
  reviewedBy: z.string().min(1).max(128).regex(/^[A-Za-z0-9_-]+$/).nullable(),
  reviewedAt: z.instanceof(Timestamp).nullable(),
  createdAt: z.instanceof(Timestamp),
  updatedAt: z.instanceof(Timestamp),
}).strict();

export const firestoreCommunityPostPrivateReviewSchema = z.object({
  authorId: z.string().min(1).max(128).regex(/^[A-Za-z0-9_-]+$/),
  reviewedBy: z.string().min(1).max(128).regex(/^[A-Za-z0-9_-]+$/),
  reviewedAt: z.instanceof(Timestamp),
  adminNote: z.string().max(2000).nullable(),
}).strict();

export type CommunityPostInput = z.infer<typeof communityPostInputSchema>;
export type CommunityPostReviewInput = z.infer<typeof communityPostReviewInputSchema>;
export type FirestoreCommunityPost = z.infer<typeof firestoreCommunityPostSchema>;
