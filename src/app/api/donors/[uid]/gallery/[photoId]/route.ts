import { FirestoreServiceError } from "@/lib/firebase/firestore-errors";
import { downloadFirestoreDonationGalleryPhoto } from "@/services/firestore/donations.service";
import { requireFirebaseAppCheck } from "@/lib/firebase/app-check";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ uid: string; photoId: string }> },
) {
  const appCheckError = await requireFirebaseAppCheck(request);
  if (appCheckError) return appCheckError;
  const { uid, photoId } = await params;
  try {
    const photo = await downloadFirestoreDonationGalleryPhoto(uid, photoId);
    return new Response(new Uint8Array(photo.buffer), {
      status: 200,
      headers: {
        "Content-Type": photo.contentType,
        "Content-Disposition": `inline; filename="${photo.filename}"`,
        "Cache-Control": "private, no-store, max-age=0",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    if (error instanceof FirestoreServiceError) {
      const status = error.code === "unauthenticated"
        ? 401
        : error.code === "permission-denied"
          ? 403
          : error.code === "not-found"
            ? 404
            : error.code === "invalid-argument"
              ? 400
              : 500;
      if (status !== 500) return new Response(null, { status });
    }
    throw error;
  }
}
