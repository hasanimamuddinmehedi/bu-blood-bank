"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { FirestoreServiceError } from "@/lib/firebase/firestore-errors";
import {
  cancelMyFirestoreBloodRequest,
  closeMyFirestoreBloodRequest,
  createMyFirestoreBloodRequest,
  submitMyFirestoreBloodRequestResponse,
  updateMyFirestorePendingBloodRequest,
} from "@/services/firestore/requests.service";
import { postSchema } from "@/validations/post";
import { requestSchema } from "@/validations/request";
import { createMyFirebaseCommunityPost } from "@/services/firestore/community.service";
import { requireFirebaseAppCheckToken } from "@/lib/firebase/app-check";

export type CommunityActionError =
  | "not_configured"
  | "not_signed_in"
  | "email_unverified"
  | "membership_not_approved"
  | "save_failed"
  | "not_found";
type ActionResult = { error?: CommunityActionError; success?: true };

function getFirestoreRequestActionError(error: unknown): CommunityActionError | null {
  if (!(error instanceof FirestoreServiceError)) return null;
  switch (error.code) {
    case "unauthenticated":
      return "not_signed_in";
    case "permission-denied":
      return "membership_not_approved";
    case "not-found":
      return "not_found";
    case "invalid-argument":
    case "failed-precondition":
    case "already-exists":
    case "unavailable":
      return "save_failed";
  }
}

export async function createCommunityPostAction(
  input: unknown,
  appCheckToken: string,
): Promise<ActionResult> {
  await requireFirebaseAppCheckToken(appCheckToken);
  const parsed = postSchema.safeParse(input);
  if (!parsed.success) return { error: "save_failed" };
  try {
    await createMyFirebaseCommunityPost(parsed.data);
  } catch (error) {
    const actionError = getFirestoreRequestActionError(error);
    if (actionError) return { error: actionError };
    throw error;
  }
  revalidatePath("/");
  revalidatePath("/admin");
  return { success: true };
}

export async function createBloodRequestAction(
  input: unknown,
  appCheckToken: string,
): Promise<ActionResult> {
  await requireFirebaseAppCheckToken(appCheckToken);
  const parsed = requestSchema.safeParse(input);
  if (!parsed.success) return { error: "save_failed" };
  try {
    await createMyFirestoreBloodRequest(parsed.data);
  } catch (error) {
    const actionError = getFirestoreRequestActionError(error);
    if (actionError) return { error: actionError };
    throw error;
  }
  revalidatePath("/");
  revalidatePath("/admin");
  revalidatePath("/blood-requests");
  revalidatePath("/blood-requests/mine");
  return { success: true };
}

export async function updateBloodRequestAction(
  requestId: string,
  input: unknown,
  appCheckToken: string,
): Promise<ActionResult> {
  await requireFirebaseAppCheckToken(appCheckToken);
  const parsed = requestSchema.safeParse(input);
  if (!parsed.success || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)) {
    return { error: "save_failed" };
  }
  try {
    await updateMyFirestorePendingBloodRequest(requestId, parsed.data);
  } catch (error) {
    const actionError = getFirestoreRequestActionError(error);
    if (actionError) return { error: actionError };
    throw error;
  }
  revalidatePath("/blood-requests");
  revalidatePath(`/blood-requests/${requestId}`);
  revalidatePath("/blood-requests/mine");
  revalidatePath("/admin");
  return { success: true };
}

export async function cancelBloodRequestAction(
  requestId: string,
  appCheckToken: string,
): Promise<ActionResult> {
  await requireFirebaseAppCheckToken(appCheckToken);
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)) {
    return { error: "not_found" };
  }
  try {
    await cancelMyFirestoreBloodRequest(requestId);
  } catch (error) {
    const actionError = getFirestoreRequestActionError(error);
    if (actionError) return { error: actionError };
    throw error;
  }
  revalidatePath("/");
  revalidatePath("/blood-requests");
  revalidatePath("/blood-requests/mine");
  revalidatePath(`/blood-requests/${requestId}`);
  return { success: true };
}

export async function submitBloodRequestResponseAction(
  input: unknown,
  appCheckToken: string,
): Promise<ActionResult> {
  await requireFirebaseAppCheckToken(appCheckToken);
  const schema = z.object({
    requestId: z.string().uuid(),
    response: z.enum(["interested", "contact_me", "unable"]),
    contactConsent: z.boolean(),
  }).refine((value) => value.response !== "contact_me" || value.contactConsent);
  const parsed = schema.safeParse(input);
  if (!parsed.success) return { error: "save_failed" };
  try {
    await submitMyFirestoreBloodRequestResponse(parsed.data.requestId, {
      response: parsed.data.response,
      contactConsent: parsed.data.contactConsent,
    });
  } catch (error) {
    const actionError = getFirestoreRequestActionError(error);
    if (actionError) {
      if (error instanceof FirestoreServiceError && actionError === "save_failed") {
        console.error("Firebase blood-request response failed.", { code: error.code });
      }
      return { error: actionError };
    }
    throw error;
  }
  revalidatePath(`/blood-requests/${parsed.data.requestId}`);
  revalidatePath("/blood-requests");
  revalidatePath("/blood-requests/mine");
  revalidatePath("/admin");
  return { success: true };
}

export async function closeBloodRequestAction(
  requestId: string,
  appCheckToken: string,
): Promise<ActionResult> {
  await requireFirebaseAppCheckToken(appCheckToken);
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)) {
    return { error: "not_found" };
  }
  try {
    await closeMyFirestoreBloodRequest(requestId);
  } catch (error) {
    const actionError = getFirestoreRequestActionError(error);
    if (actionError) return { error: actionError };
    throw error;
  }

  revalidatePath("/");
  return { success: true };
}
