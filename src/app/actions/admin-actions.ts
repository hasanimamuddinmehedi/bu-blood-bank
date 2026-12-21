"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { AuthActionState } from "@/types/auth";
import { getDonationActionErrorMessage } from "@/lib/firebase/donation-action-errors";
import {
  donationRecordIdSchema,
  donationReviewInputSchema,
} from "@/services/firestore/donation-schemas";
import { reviewFirestoreDonationRecord } from "@/services/firestore/donations.service";
import { FirestoreServiceError } from "@/lib/firebase/firestore-errors";
import { firestoreUidSchema } from "@/services/firestore/profile-schemas";
import {
  assignAdminFirestoreBloodRequestModerator,
  reviewAdminFirestoreBloodRequest,
  updateAdminFirestoreBloodRequestStatus,
} from "@/services/firestore/requests.service";
import {
  updateAdminFirestoreDonorEligibilityStatus,
  updateAdminFirestoreMemberAccess,
} from "@/services/firestore/users.service";
import { reviewAdminFirebaseCommunityPost } from "@/services/firestore/community.service";
import { requireFirebaseAppCheckForFormData } from "@/lib/firebase/app-check";

export async function updateMemberAccessAction(formData: FormData) {
  await requireFirebaseAppCheckForFormData(formData);
  const targetUserId = formData.get("targetUserId");
  const role = formData.get("role");
  const membershipStatus = formData.get("membershipStatus");
  const firebaseTarget = firestoreUidSchema.safeParse(targetUserId);
  if (
    !firebaseTarget.success ||
    !["member", "moderator", "admin"].includes(String(role)) ||
    !["pending", "approved", "rejected", "suspended"].includes(String(membershipStatus))
  ) {
    redirect("/admin?error=invalid_member");
  }
  {
    try {
      await updateAdminFirestoreMemberAccess(firebaseTarget.data, {
        role,
        membershipStatus,
      });
    } catch (error) {
      if (error instanceof FirestoreServiceError) {
        if (error.code === "unauthenticated") redirect("/login?next=%2Fadmin");
        if (error.code === "permission-denied") redirect("/admin?error=forbidden");
        if (error.code === "invalid-argument") redirect("/admin?error=invalid_member");
        if (error.code === "not-found") redirect("/admin?error=member_not_found");
        redirect("/admin?error=member_update");
      }
      throw error;
    }
    revalidatePath("/admin");
    revalidatePath("/account");
    redirect("/admin?updated=member");
  }
}

export async function reviewDonationAction(formData: FormData) {
  await requireFirebaseAppCheckForFormData(formData);
  {
    const donationId = donationRecordIdSchema.safeParse(formData.get("targetDonationId"));
    const status = formData.get("status");
    const note = formData.get("note");
    const review = typeof status === "string" && typeof note === "string"
      ? donationReviewInputSchema.safeParse({ status, note })
      : null;
    if (!donationId.success || !review?.success) {
      redirect("/admin?error=invalid_donation");
    }
    try {
      await reviewFirestoreDonationRecord(donationId.data, review.data);
    } catch (error) {
      const message = getDonationActionErrorMessage(error);
      if (message) redirect("/admin?error=donation_review");
      throw error;
    }
    revalidatePath("/admin");
    revalidatePath("/account");
    redirect("/admin?updated=donation");
  }
}

export async function reviewFirestoreDonationAction(
  _previousState: AuthActionState,
  formData: FormData,
): Promise<AuthActionState> {
  await requireFirebaseAppCheckForFormData(formData);
  const donationId = donationRecordIdSchema.safeParse(
    formData.get("targetDonationId"),
  );
  const status = formData.get("status");
  const note = formData.get("note");
  const review = typeof status === "string" && typeof note === "string"
    ? donationReviewInputSchema.safeParse({ status, note })
    : null;
  if (!donationId.success || !review?.success) {
    return { error: "The donation review details are invalid." };
  }
  {
    try {
      await reviewFirestoreDonationRecord(donationId.data, review.data);
    } catch (error) {
      const message = getDonationActionErrorMessage(error);
      if (message) return { error: message };
      throw error;
    }

    revalidatePath("/admin");
    revalidatePath("/account");
    return { success: "Donation review saved." };
  }
}

export async function updateDonorEligibilityAction(formData: FormData) {
  return updateFirestoreDonorEligibilityAction(formData);
}

export async function updateFirestoreDonorEligibilityAction(formData: FormData) {
  await requireFirebaseAppCheckForFormData(formData);
  const targetUid = firestoreUidSchema.safeParse(formData.get("targetUserId"));
  const eligibilityStatus = ["unknown", "eligible", "deferred"].find(
    (status) => status === formData.get("eligibilityStatus"),
  );
  if (!targetUid.success || !eligibilityStatus) {
    redirect("/admin?error=invalid_eligibility");
  }
  {
    try {
      await updateAdminFirestoreDonorEligibilityStatus(
        targetUid.data,
        eligibilityStatus,
      );
    } catch (error) {
      if (error instanceof FirestoreServiceError) {
        if (error.code === "permission-denied") redirect("/admin?error=forbidden");
        if (error.code === "not-found") redirect("/admin?error=donor_not_found");
        if (error.code === "invalid-argument") redirect("/admin?error=invalid_eligibility");
      }
      throw error;
    }
    revalidatePath("/admin");
    revalidatePath("/account");
    redirect("/admin?updated=firestore_eligibility");
  }
}

export async function reviewCommunityContentAction(formData: FormData) {
  await requireFirebaseAppCheckForFormData(formData);
  const contentType = formData.get("contentType");
  const contentId = formData.get("contentId");
  const decision = formData.get("decision");
  const note = formData.get("note");
  if (
    !["post", "request"].includes(String(contentType)) ||
    typeof contentId !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(contentId) ||
    !["approved", "rejected"].includes(String(decision)) ||
    typeof note !== "string" ||
    note.length > 2000
  ) {
    redirect("/admin?error=invalid_community_review");
  }
  {
    try {
      if (contentType === "post") {
        await reviewAdminFirebaseCommunityPost(contentId, {
          status: decision,
          note,
        });
      } else {
        await reviewAdminFirestoreBloodRequest(contentId, {
          status: decision === "approved" ? "finding_donors" : "rejected",
          note,
        });
      }
    } catch (error) {
      if (error instanceof FirestoreServiceError) {
        if (error.code === "unauthenticated") redirect("/login?next=%2Fadmin");
        if (error.code === "permission-denied") redirect("/admin?error=forbidden");
        if (error.code === "not-found" && contentType === "post") redirect("/admin?error=community_post_not_found");
        if (error.code === "invalid-argument") redirect("/admin?error=invalid_community_review");
        redirect("/admin?error=community_review");
      }
      throw error;
    }
    revalidatePath("/admin");
    revalidatePath("/");
    revalidatePath("/blood-requests");
    revalidatePath(`/blood-requests/${contentId}`);
    redirect(contentType === "post"
      ? "/admin?updated=community_post"
      : "/admin?updated=community");
  }
}

export async function updateBloodRequestStatusAction(formData: FormData) {
  await requireFirebaseAppCheckForFormData(formData);
  const requestId = formData.get("requestId");
  const status = formData.get("status");
  const note = formData.get("note");
  if (
    typeof requestId !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId) ||
    !["donors_contacted", "fulfilled", "expired", "cancelled"].includes(String(status)) ||
    typeof note !== "string" ||
    note.length > 2000
  ) {
    redirect("/admin?error=invalid_request_status");
  }
  {
    try {
      await updateAdminFirestoreBloodRequestStatus(requestId, { status, note });
    } catch (error) {
      if (error instanceof FirestoreServiceError) redirect("/admin?error=request_status");
      throw error;
    }
    revalidatePath("/admin");
    revalidatePath("/");
    revalidatePath("/blood-requests");
    revalidatePath("/blood-requests/mine");
    revalidatePath(`/blood-requests/${requestId}`);
    redirect("/admin?updated=request");
  }
}

export async function assignBloodRequestModeratorAction(formData: FormData) {
  await requireFirebaseAppCheckForFormData(formData);
  const requestId = formData.get("requestId");
  const moderatorId = formData.get("moderatorId");
  if (
    typeof requestId !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId) ||
    typeof moderatorId !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(moderatorId)
  ) {
    redirect("/admin?error=invalid_moderator");
  }
  {
    try {
      await assignAdminFirestoreBloodRequestModerator({ requestId, moderatorId });
    } catch (error) {
      if (error instanceof FirestoreServiceError) redirect("/admin?error=moderator_assignment");
      throw error;
    }
    revalidatePath("/admin");
    revalidatePath("/moderation/requests");
    redirect("/admin?updated=moderator");
  }
}
