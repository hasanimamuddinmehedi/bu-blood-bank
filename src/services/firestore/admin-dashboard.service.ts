import "server-only";

import { getFirebaseAdminFirestore } from "@/lib/firebase/admin";
import { getCurrentFirebaseFirestoreActor } from "./actor-context";
import { getFirebaseSuperAdminOperationalMetrics } from "./admin-dashboard-operations";

export async function getMyFirebaseSuperAdminOperationalMetrics() {
  const actor = await getCurrentFirebaseFirestoreActor();
  return getFirebaseSuperAdminOperationalMetrics(
    getFirebaseAdminFirestore(),
    actor,
  );
}
