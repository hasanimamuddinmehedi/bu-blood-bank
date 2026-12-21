import "server-only";

import { getFirebaseAdminFirestore } from "@/lib/firebase/admin";
import { getCurrentFirebaseFirestoreActor } from "./actor-context";
import {
  acceptFirestoreBloodRequestAssignment,
  assignFirestoreBloodRequestModerator,
  cancelFirestoreBloodRequest,
  closeFirestoreBloodRequest,
  createFirestoreBloodRequest,
  getFirestoreBloodRequest,
  getFirestorePendingRequestForEdit,
  listAdminFirestoreBloodRequests,
  listAssignedFirestoreBloodRequests,
  listFirestoreBloodRequestAuditHistory,
  listFirestoreBloodRequests,
  listMyFirestoreBloodRequests,
  reviewFirestoreBloodRequest,
  submitFirestoreBloodRequestResponse,
  updateFirestoreBloodRequestStatus,
  updateFirestorePendingBloodRequest,
} from "./request-operations";

export async function createMyFirestoreBloodRequest(input: unknown) {
  return createFirestoreBloodRequest(
    getFirebaseAdminFirestore(),
    await getCurrentFirebaseFirestoreActor(),
    input,
  );
}

export async function updateMyFirestorePendingBloodRequest(requestId: string, input: unknown) {
  return updateFirestorePendingBloodRequest(
    getFirebaseAdminFirestore(),
    await getCurrentFirebaseFirestoreActor(),
    requestId,
    input,
  );
}

export async function cancelMyFirestoreBloodRequest(requestId: string) {
  return cancelFirestoreBloodRequest(
    getFirebaseAdminFirestore(),
    await getCurrentFirebaseFirestoreActor(),
    requestId,
  );
}

export async function closeMyFirestoreBloodRequest(requestId: string) {
  return closeFirestoreBloodRequest(
    getFirebaseAdminFirestore(),
    await getCurrentFirebaseFirestoreActor(),
    requestId,
  );
}

export async function submitMyFirestoreBloodRequestResponse(requestId: string, input: unknown) {
  return submitFirestoreBloodRequestResponse(
    getFirebaseAdminFirestore(),
    await getCurrentFirebaseFirestoreActor(),
    requestId,
    input,
  );
}

export async function getMyFirestoreBloodRequest(requestId: string) {
  return getFirestoreBloodRequest(
    getFirebaseAdminFirestore(),
    await getCurrentFirebaseFirestoreActor(),
    requestId,
  );
}

export async function getMyFirestorePendingBloodRequestForEdit(requestId: string) {
  return getFirestorePendingRequestForEdit(
    getFirebaseAdminFirestore(),
    await getCurrentFirebaseFirestoreActor(),
    requestId,
  );
}

export async function listActiveFirestoreBloodRequests(filters?: {
  group?: string;
  urgency?: string;
  location?: string;
}) {
  return listFirestoreBloodRequests(
    getFirebaseAdminFirestore(),
    await getCurrentFirebaseFirestoreActor(),
    filters,
  );
}

export async function listMyFirestoreBloodRequestsForPage() {
  return listMyFirestoreBloodRequests(
    getFirebaseAdminFirestore(),
    await getCurrentFirebaseFirestoreActor(),
  );
}

export async function listAssignedFirestoreBloodRequestsForPage() {
  return listAssignedFirestoreBloodRequests(
    getFirebaseAdminFirestore(),
    await getCurrentFirebaseFirestoreActor(),
  );
}

export async function listAdminFirestoreBloodRequestsForPage(filters?: {
  status?: string;
  urgency?: string;
}) {
  return listAdminFirestoreBloodRequests(
    getFirebaseAdminFirestore(),
    await getCurrentFirebaseFirestoreActor(),
    filters,
  );
}

export async function getAdminFirestoreBloodRequestAuditHistory(requestId: string) {
  return listFirestoreBloodRequestAuditHistory(
    getFirebaseAdminFirestore(),
    await getCurrentFirebaseFirestoreActor(),
    requestId,
  );
}

export async function reviewAdminFirestoreBloodRequest(requestId: string, input: unknown) {
  return reviewFirestoreBloodRequest(
    getFirebaseAdminFirestore(),
    await getCurrentFirebaseFirestoreActor(),
    requestId,
    input,
  );
}

export async function updateAdminFirestoreBloodRequestStatus(requestId: string, input: unknown) {
  return updateFirestoreBloodRequestStatus(
    getFirebaseAdminFirestore(),
    await getCurrentFirebaseFirestoreActor(),
    requestId,
    input,
  );
}

export async function assignAdminFirestoreBloodRequestModerator(input: unknown) {
  return assignFirestoreBloodRequestModerator(
    getFirebaseAdminFirestore(),
    await getCurrentFirebaseFirestoreActor(),
    input,
  );
}

export async function acceptMyFirestoreBloodRequestAssignment(requestId: string) {
  return acceptFirestoreBloodRequestAssignment(
    getFirebaseAdminFirestore(),
    await getCurrentFirebaseFirestoreActor(),
    requestId,
  );
}
