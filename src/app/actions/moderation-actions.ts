"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { FirestoreServiceError } from "@/lib/firebase/firestore-errors";
import { acceptMyFirestoreBloodRequestAssignment } from "@/services/firestore/requests.service";
import { requireFirebaseAppCheckForFormData } from "@/lib/firebase/app-check";

export async function acceptRequestAssignmentAction(formData: FormData) {
  await requireFirebaseAppCheckForFormData(formData);
  const requestId = formData.get("requestId");
  if (
    typeof requestId !== "string"
    || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)
  ) {
    redirect("/moderation/requests?error=invalid_assignment");
  }

  try {
    await acceptMyFirestoreBloodRequestAssignment(requestId);
  } catch (error) {
    if (error instanceof FirestoreServiceError) redirect("/moderation/requests?error=assignment");
    throw error;
  }
  revalidatePath("/moderation/requests");
  revalidatePath(`/blood-requests/${requestId}`);
  redirect("/moderation/requests?updated=assignment");
}
