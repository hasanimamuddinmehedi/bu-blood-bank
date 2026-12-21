"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import {
  clearFirebaseSession,
  FIREBASE_SESSION_COOKIE,
  getFirebaseMemberSession,
  revokeFirebaseSessionCookie,
} from "@/lib/firebase/session";
import {
  donorAvailabilitySchema,
  donationSubmissionSchema,
  profileUpdateSchema,
  readFormFields,
} from "@/validations/auth";
import type { AuthActionState } from "@/types/auth";
import { getValidatedImageExtension } from "@/lib/storage/validate-image";
import { getDonationActionErrorMessage } from "@/lib/firebase/donation-action-errors";
import { FirestoreServiceError } from "@/lib/firebase/firestore-errors";
import {
  addMyFirestoreDonationGalleryPhoto,
  deleteMyFirestoreDonationGalleryPhoto,
  submitMyFirestoreDonation,
} from "@/services/firestore/donations.service";
import {
  donationGalleryIdSchema,
  donationGalleryInputSchema,
} from "@/services/firestore/donation-gallery-schemas";
import {
  donationRecordIdSchema,
  donationSubmissionKeySchema,
} from "@/services/firestore/donation-schemas";
import { bloodGroupSchema } from "@/services/firestore/profile-schemas";
import {
  updateMyFirestoreUserProfile,
} from "@/services/firestore/users.service";
import {
  createMyFirestoreDonor,
  updateMyFirestoreDonor,
} from "@/services/firestore/donors.service";
import {
  requireFirebaseAppCheckForFormData,
} from "@/lib/firebase/app-check";

function getFieldErrors(error: { issues: Array<{ path: PropertyKey[]; message: string }> }) {
  return Object.fromEntries(
    error.issues.map((issue) => [String(issue.path[0] ?? "form"), issue.message]),
  );
}

function getProfileActionErrorMessage(error: unknown) {
  if (!(error instanceof FirestoreServiceError)) return null;
  switch (error.code) {
    case "unauthenticated":
      return "Your session expired. Sign in again.";
    case "permission-denied":
      return "You are not allowed to change this Firestore profile.";
    case "not-found":
      return "Your Firestore profile has not been provisioned. No legacy data was copied.";
    case "already-exists":
      return "A Firestore donor profile already exists. Refresh the page.";
    case "invalid-argument":
      return "Check the profile fields and try again.";
    default:
      return "The Firestore profile operation could not be completed.";
  }
}

export async function logoutAction(formData: FormData) {
  await requireFirebaseAppCheckForFormData(formData);
  const cookieStore = await cookies();
  await revokeFirebaseSessionCookie(
    cookieStore.get(FIREBASE_SESSION_COOKIE)?.value,
  );
  await clearFirebaseSession();
  redirect("/login");
}

export async function updateProfileAction(
  _previousState: AuthActionState,
  formData: FormData,
): Promise<AuthActionState> {
  await requireFirebaseAppCheckForFormData(formData);
  const parsed = readFormFields(formData, profileUpdateSchema);
  if (!parsed.success) {
    return { error: "Please review the profile fields.", fieldErrors: getFieldErrors(parsed.error) };
  }

  {
    const avatar = formData.get("avatar");
    let firebaseAvatar: { data: Uint8Array; contentType: string; extension: string } | undefined;
    if (avatar instanceof File && avatar.size > 0) {
      const extension = await getValidatedImageExtension(avatar, 3 * 1024 * 1024);
      if (!extension) {
        return { error: "Profile picture must be JPEG, PNG, or WebP and no larger than 3 MB." };
      }
      firebaseAvatar = {
        data: new Uint8Array(await avatar.arrayBuffer()),
        contentType: avatar.type,
        extension,
      };
    }
    try {
      await updateMyFirestoreUserProfile(parsed.data, firebaseAvatar);
    } catch (profileError) {
      const message = getProfileActionErrorMessage(profileError);
      if (message) return { error: message };
      console.error("Firebase profile update failed.", { code: "unexpected" });
      return { error: "Profile changes could not be saved. Check your information and try again." };
    }
    revalidatePath("/account");
    revalidatePath("/dashboard");
    revalidatePath("/donors");
    return { success: "Profile updated." };
  }
}

export async function updateDonorAvailabilityAction(
  _previousState: AuthActionState,
  formData: FormData,
): Promise<AuthActionState> {
  await requireFirebaseAppCheckForFormData(formData);
  const parsed = readFormFields(formData, donorAvailabilitySchema);
  if (!parsed.success) return { error: "Choose a valid donor availability and contact preference." };

  const firebaseSession = await getFirebaseMemberSession();
  if (!firebaseSession) return { error: "Your Firebase session has expired. Sign in again." };
  {
    try {
      await updateMyFirestoreDonor(parsed.data);
    } catch (donorError) {
      const message = getProfileActionErrorMessage(donorError);
      if (message) return { error: message };
      console.error("Firebase donor preference update failed.", { code: "unexpected" });
      return { error: "Donor availability could not be saved. Try again." };
    }
    revalidatePath("/account");
    revalidatePath("/dashboard");
    revalidatePath(`/donors/${firebaseSession.userId}`);
    return { success: "Donor preferences updated." };
  }
}

export async function createFirestoreDonorProfileAction(
  _previousState: AuthActionState,
  formData: FormData,
): Promise<AuthActionState> {
  await requireFirebaseAppCheckForFormData(formData);
  const bloodGroup = bloodGroupSchema.safeParse(formData.get("bloodGroup"));
  if (!bloodGroup.success) return { error: "Choose a valid blood group." };
  if (!(await getFirebaseMemberSession())) {
    return { error: "An active Firebase session is required." };
  }
  try {
    await createMyFirestoreDonor(bloodGroup.data);
  } catch (createError) {
    const message = getProfileActionErrorMessage(createError);
    if (message) return { error: message };
    throw createError;
  }
  revalidatePath("/account");
  return { success: "Donor profile created. Availability remains unavailable until you update it." };
}

export async function submitDonationAction(
  _previousState: AuthActionState,
  formData: FormData,
): Promise<AuthActionState> {
  await requireFirebaseAppCheckForFormData(formData);
  const parsed = readFormFields(formData, donationSubmissionSchema);
  if (!parsed.success) {
    return { error: "Check the donation date, location, type, and description.", fieldErrors: getFieldErrors(parsed.error) };
  }

  const proof = formData.get("proof");
  if (!(proof instanceof File) || proof.size === 0) {
    return { error: "Choose a proof image (JPEG, PNG, or WebP; maximum 5 MB)." };
  }
  const extension = await getValidatedImageExtension(proof, 5 * 1024 * 1024);
  if (!extension) {
    return { error: "Proof must be a JPEG, PNG, or WebP image no larger than 5 MB." };
  }
  const firebaseSession = await getFirebaseMemberSession();
  if (!firebaseSession) return { error: "Your Firebase session has expired. Sign in again." };
  const submissionKey = donationSubmissionKeySchema.safeParse(
    formData.get("submissionKey"),
  );
  if (!submissionKey.success) {
    return { error: "Refresh the account page and try submitting again." };
  }
  try {
    await submitMyFirestoreDonation(parsed.data, proof, submissionKey.data);
  } catch (error) {
    const message = getDonationActionErrorMessage(error);
    if (message) return { error: message };
    throw error;
  }

  revalidatePath("/account");
  revalidatePath("/admin");
  return { success: "Donation submitted for administrator verification." };
}

export async function shareDonationGalleryPhotoAction(
  _previousState: AuthActionState,
  formData: FormData,
): Promise<AuthActionState> {
  await requireFirebaseAppCheckForFormData(formData);
  const photo = formData.get("photo");
  if (!(photo instanceof File)) return { error: "Choose a photo to share." };
  const extension = await getValidatedImageExtension(photo, 5 * 1024 * 1024);
  if (!extension) return { error: "Gallery photos must be JPEG, PNG, or WebP and no larger than 5 MB." };

  const captionValue = formData.get("caption");
  const caption = typeof captionValue === "string" ? captionValue.trim() : "";
  if (caption.length > 500) return { error: "Captions must be no longer than 500 characters." };
  if (formData.get("shareConsent") !== "on") return { error: "Confirm that you want to share this photo on your profile." };
  const donationValueRaw = formData.get("donationId");
  const donationValue = donationValueRaw === "" ? null : donationValueRaw;
  if (donationValue !== null && typeof donationValue !== "string") {
    return { error: "Choose a valid donation record." };
  }
  const firebaseSession = await getFirebaseMemberSession();
  if (!firebaseSession) {
    return { error: "Your Firebase session has expired. Sign in again." };
  }
  if (typeof donationValue === "string" && !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(donationValue)) {
    return { error: "Choose a valid donation record." };
  }
  {
    const donationId = donationValue === null
      ? null
      : donationRecordIdSchema.safeParse(donationValue);
    if (donationValue !== null && (!donationId || !donationId.success)) {
      return { error: "Choose a valid donation record." };
    }
    const input = donationGalleryInputSchema.safeParse({
      donationId: donationValue === null || !donationId || !donationId.success
        ? null
        : donationId.data,
      caption: caption || null,
      shareConsent: true,
    });
    if (!input.success) return { error: "Check the gallery photo details and consent." };
    try {
      await addMyFirestoreDonationGalleryPhoto(input.data, photo);
    } catch (error) {
      const message = getDonationActionErrorMessage(error);
      if (message) return { error: message };
      throw error;
    }
    revalidatePath("/account");
    revalidatePath(`/donors/${firebaseSession.userId}`);
    return { success: "Photo added to your shareable donor profile. Donation proof remains private." };
  }
}

export async function deleteDonationGalleryPhotoAction(
  _previousState: AuthActionState,
  formData: FormData,
): Promise<AuthActionState> {
  await requireFirebaseAppCheckForFormData(formData);
  const galleryId = formData.get("galleryId");
  if (typeof galleryId !== "string") {
    return { error: "The gallery item could not be identified." };
  }
  const firebaseSession = await getFirebaseMemberSession();
  if (!firebaseSession) {
    return { error: "Your Firebase session has expired. Sign in again." };
  }
  {
    const parsedId = donationGalleryIdSchema.safeParse(galleryId);
    if (!parsedId.success) return { error: "The gallery item could not be identified." };
    try {
      await deleteMyFirestoreDonationGalleryPhoto(parsedId.data);
    } catch (error) {
      const message = getDonationActionErrorMessage(error);
      if (message) return { error: message };
      throw error;
    }
    revalidatePath("/account");
    revalidatePath(`/donors/${firebaseSession.userId}`);
    return { success: "Gallery photo removed." };
  }
}
