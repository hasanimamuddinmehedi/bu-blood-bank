import { FirestoreServiceError } from "@/lib/firebase/firestore-errors";
import { downloadFirestoreDonationProof } from "@/services/firestore/donations.service";
import { requireFirebaseAppCheck } from "@/lib/firebase/app-check";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const appCheckError = await requireFirebaseAppCheck(request);
  if (appCheckError) return appCheckError;
  const { id } = await params;
  try {
    const proof = await downloadFirestoreDonationProof(id);
    return new Response(new Uint8Array(proof.buffer), {
      status: 200,
      headers: {
        "Content-Type": proof.contentType,
        "Content-Disposition": `attachment; filename="${proof.filename}"`,
        "Cache-Control": "private, no-store, max-age=0",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; sandbox",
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
