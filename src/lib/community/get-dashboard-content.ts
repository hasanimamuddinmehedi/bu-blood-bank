import { getFirebaseMemberSession } from "@/lib/firebase/session";
import { listActiveFirestoreBloodRequests } from "@/services/firestore/requests.service";
import { listCurrentFirebaseCommunityPosts } from "@/services/firestore/community.service";
import { getFirebaseDonorDirectory } from "@/services/firestore/donors.service";
import type { DonorDirectoryEntry } from "@/types/donor";

type Post = Awaited<ReturnType<typeof listCurrentFirebaseCommunityPosts>>[number];
type FirestoreRequest = Awaited<ReturnType<typeof listActiveFirestoreBloodRequests>>[number]["request"];

export type DashboardContent = {
  connected: boolean;
  canSubmit: boolean;
  currentUserId: string | null;
  posts: Pick<Post, "id" | "author_id" | "kind" | "details" | "status" | "created_at">[];
  donors: DonorDirectoryEntry[];
  requests: (Pick<FirestoreRequest, "id" | "requester_id" | "blood_group" | "units" | "hospital" | "location" | "needed_by" | "urgency" | "is_urgent" | "status"> & {
    matched_donor_count: number;
    interested_donor_count: number;
  })[];
};

const emptyContent = (connected: boolean): DashboardContent => ({
  connected,
  canSubmit: false,
  currentUserId: null,
  posts: [],
  donors: [],
  requests: [],
});

export async function getDashboardContent(): Promise<DashboardContent> {
  const firebaseSession = await getFirebaseMemberSession();
  if (!firebaseSession) return emptyContent(true);
  if (!firebaseSession.profile || firebaseSession.profile.membershipStatus !== "approved") {
    return emptyContent(true);
  }

  const [posts, firestoreRequests, donors] = await Promise.all([
    listCurrentFirebaseCommunityPosts(),
    listActiveFirestoreBloodRequests(),
    getFirebaseDonorDirectory(),
  ]);

  return {
    connected: true,
    canSubmit: true,
    currentUserId: firebaseSession.userId,
    posts,
    donors,
    requests: firestoreRequests.slice(0, 40).map(({ request, matchedCount, interestedCount }) => ({
      id: request.id,
      requester_id: request.requester_id,
      blood_group: request.blood_group,
      units: request.units,
      hospital: request.hospital,
      location: request.location,
      needed_by: request.needed_by,
      urgency: request.urgency,
      is_urgent: request.is_urgent,
      status: request.status,
      matched_donor_count: matchedCount,
      interested_donor_count: interestedCount,
    })),
  };
}
