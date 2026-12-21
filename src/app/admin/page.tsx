import { Suspense } from "react";
import { connection } from "next/server";
import { AdminSignOut } from "@/components/admin/admin-signout";
import { FirebaseSuperAdminOperations } from "@/components/admin/firebase-super-admin-operations";
import {
  CommunityPostReviewForm,
  FirestoreDonorEligibilityForm,
  FirestoreMemberAccessForm,
  FirestoreDonationReviewForm,
  type FirestoreDonationReviewCardData,
} from "@/components/admin/admin-review-forms";
import {
  AdminRequestFeedback,
  AdminRequestQueue,
} from "@/components/requests/request-pages";
import { isSuperAdmin } from "@/lib/auth/roles";
import { requireFirebaseAdmin } from "@/lib/firebase/authorization";
import { getAdminFirestoreDonationQueue } from "@/services/firestore/donations.service";
import {
  getAdminFirestoreUserProfilesByIds,
  listAdminFirestoreDonors,
  listAdminFirestoreUserProfiles,
} from "@/services/firestore/users.service";
import { listAdminFirestoreBloodRequestsForPage } from "@/services/firestore/requests.service";
import { listAdminFirebaseCommunityPostsForCurrentActor } from "@/services/firestore/community.service";

function dateBound(value: string | undefined, endOfDay: boolean) {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T${endOfDay ? "23:59:59.999" : "00:00:00.000"}Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) return null;
  return date.toISOString();
}

async function FirebaseMemberManagement({
  searchParams,
}: {
  searchParams: Promise<{
    error?: string;
    updated?: string;
    memberSearch?: string;
    memberRole?: string;
    membershipStatus?: string;
    firebaseMemberAfter?: string;
    donationStatus?: string;
    member?: string;
    bloodGroup?: string;
    department?: string;
    from?: string;
    to?: string;
    firebaseDonationAfter?: string;
    requestStatus?: string;
    requestUrgency?: string;
    requestSearch?: string;
    requestFrom?: string;
    requestTo?: string;
  }>;
}) {
  const { profile } = await requireFirebaseAdmin("/admin");
  const filters = await searchParams;
  const memberRoleFilter = ["member", "moderator", "admin", "super_admin"]
    .find((role) => role === filters.memberRole);
  const memberStatusFilter = ["pending", "approved", "rejected", "suspended"]
    .find((status) => status === filters.membershipStatus);
  const donationStatus = (["pending", "approved", "rejected"] as const)
    .find((status) => status === filters.donationStatus) ?? "pending";
  const requestStatuses = [
    "draft",
    "pending_review",
    "finding_donors",
    "donors_contacted",
    "fulfilled",
    "rejected",
    "cancelled",
    "expired",
  ] as const;
  const requestStatus = requestStatuses.find((status) => status === filters.requestStatus);
  const requestUrgency = (["critical", "urgent", "normal"] as const)
    .find((urgency) => urgency === filters.requestUrgency);
  const fromDate = dateBound(filters.from, false);
  const toDate = dateBound(filters.to, true);
  const requestFrom = dateBound(filters.requestFrom, false);
  const requestTo = dateBound(filters.requestTo, true);
  const [membersPage, adminDonors, donationQueue, requestQueue, communityPosts] = await Promise.all([
    listAdminFirestoreUserProfiles({
      role: memberRoleFilter,
      membershipStatus: memberStatusFilter,
      limit: 50,
      after: filters.firebaseMemberAfter,
    }),
    listAdminFirestoreDonors(100),
    getAdminFirestoreDonationQueue({
      status: donationStatus,
      limit: 100,
      after: filters.firebaseDonationAfter,
      createdAfter: fromDate ? new Date(fromDate) : undefined,
      createdBefore: toDate ? new Date(toDate) : undefined,
    }),
    listAdminFirestoreBloodRequestsForPage({
      status: requestStatus,
      urgency: requestUrgency,
    }),
    listAdminFirebaseCommunityPostsForCurrentActor(),
  ]);
  const donationUserIds = [
    ...new Set(donationQueue.records.flatMap((record) =>
      [record.userId, ...(record.verifiedBy ? [record.verifiedBy] : [])],
    )),
  ];
  const donationProfiles = await getAdminFirestoreUserProfilesByIds(donationUserIds);
  const communityAuthors = await getAdminFirestoreUserProfilesByIds([
    ...new Set(communityPosts.map((post) => post.author_id)),
  ]);
  const communityAuthorByUid = new Map(
    communityAuthors.map((member) => [member.uid, member]),
  );
  const donationProfileByUid = new Map(
    donationProfiles.map((member) => [member.uid, member]),
  );
  const donorByUid = new Map(adminDonors.map(({ uid, donor }) => [uid, donor]));
  const cleanDonationSearch = (filters.member ?? "").trim().toLocaleLowerCase();
  const visibleDonations = donationQueue.records.filter((record) => {
    const member = donationProfileByUid.get(record.userId);
    const donor = donorByUid.get(record.userId);
    return (!filters.bloodGroup || filters.bloodGroup === donor?.bloodGroup)
      && (!filters.department || filters.department === member?.department)
      && (!cleanDonationSearch ||
        member?.fullName.toLocaleLowerCase().includes(cleanDonationSearch));
  });
  const donationCards: FirestoreDonationReviewCardData[] = visibleDonations.map((donation) => ({
    id: donation.id,
    donationDate: donation.donationDate,
    donationType: donation.donationType,
    donationLocation: donation.donationLocation,
    description: donation.description,
    verificationStatus: donation.verificationStatus,
    createdAt: donation.createdAt.toDate().toISOString(),
    verifiedByName: donation.verifiedBy
      ? donationProfileByUid.get(donation.verifiedBy)?.fullName ?? "Administrator"
      : null,
    verificationDate: donation.verificationDate?.toDate().toISOString() ?? null,
    adminNote: donation.adminNote,
    proofUrl: donationQueue.proofUrls[donation.id] ?? null,
  }));
  const requestSearch = (filters.requestSearch ?? "").trim().toLocaleLowerCase();
  const visibleRequests = requestQueue.items.filter(({ request, requesterName, privateDetails }) => {
    const createdAt = new Date(request.created_at).getTime();
    const from = requestFrom ? new Date(requestFrom).getTime() : Number.NEGATIVE_INFINITY;
    const to = requestTo ? new Date(requestTo).getTime() : Number.POSITIVE_INFINITY;
    return createdAt >= from
      && createdAt <= to
      && (!requestSearch || [
        request.id,
        request.hospital,
        request.location,
        request.blood_group,
        requesterName ?? "",
        privateDetails?.patient_identifier ?? "",
      ].some((value) => value.toLocaleLowerCase().includes(requestSearch)));
  });
  const cleanSearch = (filters.memberSearch ?? "").trim().toLocaleLowerCase();
  const visibleMembers = membersPage.profiles.filter((member) =>
    !cleanSearch ||
    `${member.fullName} ${member.email}`.toLocaleLowerCase().includes(cleanSearch),
  );
  const nextParams = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (
      key !== "firebaseMemberAfter" &&
      typeof value === "string" &&
      value.length > 0
    ) {
      nextParams.set(key, value);
    }
  }
  if (membersPage.nextCursor) {
    nextParams.set("firebaseMemberAfter", membersPage.nextCursor);
  }
  const isPlatformOwner = isSuperAdmin(profile);
  const nextDonationParams = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (key !== "firebaseDonationAfter" && typeof value === "string" && value.length > 0) {
      nextDonationParams.set(key, value);
    }
  }
  if (donationQueue.nextCursor) {
    nextDonationParams.set("firebaseDonationAfter", donationQueue.nextCursor);
  }

  return (
    <main className="account-page">
      <div className="account-container">
        <header className="account-header">
          <div>
            <p>BU BLOOD BANK · ADMINISTRATION</p>
            <h1>Review dashboard</h1>
            {isPlatformOwner && (
              <span className="super-admin-badge" role="status">
                SUPER ADMIN · PLATFORM OWNER
              </span>
            )}
          </div>
          <AdminSignOut />
        </header>
        {isPlatformOwner && <FirebaseSuperAdminOperations />}
        <AdminRequestFeedback error={filters.error} updated={filters.updated} />
        <div className="admin-queues">
          <section className="account-panel">
            <h2>Member access management ({visibleMembers.length})</h2>
            <form action="/admin" className="admin-review-filters">
              <label>
                <span>Search loaded members</span>
                <input
                  name="memberSearch"
                  defaultValue={filters.memberSearch ?? ""}
                  maxLength={160}
                />
              </label>
              <label>
                <span>Role</span>
                <select name="memberRole" defaultValue={memberRoleFilter ?? ""}>
                  <option value="">All roles</option>
                  <option value="member">Member</option>
                  <option value="moderator">Moderator</option>
                  <option value="admin">Admin</option>
                  <option value="super_admin">Super Admin</option>
                </select>
              </label>
              <label>
                <span>Membership status</span>
                <select
                  name="membershipStatus"
                  defaultValue={memberStatusFilter ?? ""}
                >
                  <option value="">All statuses</option>
                  <option value="pending">Pending</option>
                  <option value="approved">Approved</option>
                  <option value="rejected">Rejected</option>
                  <option value="suspended">Suspended</option>
                </select>
              </label>
              <button type="submit">Filter members</button>
            </form>
            {visibleMembers.length ? visibleMembers.map((member) => (
              <FirestoreMemberAccessForm
                key={member.uid}
                actorRole={isPlatformOwner ? "super_admin" : "admin"}
                isCurrentUser={member.uid === profile.id}
                profile={{
                  uid: member.uid,
                  fullName: member.fullName,
                  email: member.email,
                  phone: member.phone,
                  department: member.department,
                  program: member.program,
                  studentId: member.studentId,
                  batch: member.batch,
                  semester: member.semester,
                  role: member.role,
                  membershipStatus: member.membershipStatus,
                  emailVerified: member.emailVerified ?? false,
                  emailVerifiedAt: member.emailVerifiedAt?.toDate().toISOString() ?? null,
                }}
              />
            )) : (
              <p className="account-note">No Firebase member accounts match these filters.</p>
            )}
            {membersPage.nextCursor && (
              <a className="text-button" href={`/admin?${nextParams.toString()}`}>
                Next member page
              </a>
            )}
          </section>
          <section className="account-panel">
            <h2>Donor eligibility ({adminDonors.length})</h2>
            {adminDonors.length ? adminDonors.map(({ uid, profile: member, donor }) => (
              <FirestoreDonorEligibilityForm
                key={uid}
                uid={uid}
                donor={{
                  bloodGroup: donor.bloodGroup,
                  eligibilityStatus: donor.eligibilityStatus,
                  availabilityStatus: donor.availabilityStatus,
                  lastDonationDate: donor.lastDonationDate,
                }}
                name={member.fullName}
                department={member.department}
                isCurrentUser={uid === profile.id}
              />
            )) : <p className="account-note">No Firebase donor profiles are available.</p>}
          </section>
          <section className="account-panel">
            <h2>Donation verification · {donationStatus} ({donationCards.length})</h2>
            <form action="/admin" className="admin-review-filters">
              <label>
                <span>Submission status</span>
                <select name="donationStatus" defaultValue={donationStatus}>
                  <option value="pending">Pending</option>
                  <option value="approved">Approved</option>
                  <option value="rejected">Rejected</option>
                </select>
              </label>
              <label><span>Member name</span><input name="member" defaultValue={filters.member ?? ""} maxLength={120} /></label>
              <label>
                <span>Blood group</span>
                <select name="bloodGroup" defaultValue={filters.bloodGroup ?? ""}>
                  <option value="">All groups</option>
                  {["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"].map((group) => (
                    <option key={group}>{group}</option>
                  ))}
                </select>
              </label>
              <label><span>Department</span><input name="department" defaultValue={filters.department ?? ""} maxLength={120} /></label>
              <label><span>Submitted from</span><input name="from" type="date" defaultValue={filters.from ?? ""} /></label>
              <label><span>Submitted to</span><input name="to" type="date" defaultValue={filters.to ?? ""} /></label>
              <button type="submit">Filter records</button>
            </form>
            {donationCards.length ? donationCards.map((donation) => {
              const ownerUid = donationQueue.records.find((record) => record.id === donation.id)?.userId ?? "";
              const donor = donorByUid.get(ownerUid);
              const member = donationProfileByUid.get(ownerUid);
              return (
                <FirestoreDonationReviewForm
                  key={donation.id}
                  donation={donation}
                  donorName={member?.fullName ?? "Member"}
                  bloodGroup={donor?.bloodGroup ?? "—"}
                  department={member?.department ?? "—"}
                />
              );
            }) : <p className="account-note">No Firebase donation records match these filters.</p>}
            {donationQueue.nextCursor && (
              <a className="text-button" href={`/admin?${nextDonationParams.toString()}`}>
                Next donation page
              </a>
            )}
          </section>
          <AdminRequestQueue
            items={visibleRequests}
            moderators={requestQueue.moderators}
            filters={{
              requestSearch: filters.requestSearch,
              requestFrom: filters.requestFrom,
              requestTo: filters.requestTo,
            }}
            requestStatus={requestStatus}
            requestUrgency={requestUrgency}
          />
          <section className="account-panel">
            <h2>Firebase community posts ({communityPosts.length})</h2>
            {communityPosts.length ? communityPosts.map((post) => (
              <CommunityPostReviewForm
                key={post.id}
                post={{
                  id: post.id,
                  author_id: post.author_id,
                  kind: post.kind,
                  details: post.details,
                  created_at: post.created_at,
                }}
                authorName={communityAuthorByUid.get(post.author_id)?.fullName ?? "Member"}
              />
            )) : <p className="account-note">No Firebase posts are awaiting review.</p>}
          </section>
          <section className="account-panel">
            <h2>Community feature scope</h2>
            <p className="account-note">
              Text posts and administrator review are connected to Firebase. The
              existing application has no comments, reactions, attachments, or report
              workflow; those features are not available in either migration path.
            </p>
          </section>
        </div>
      </div>
    </main>
  );
}

async function AdminContent({
  searchParams,
}: {
  searchParams: Parameters<typeof FirebaseMemberManagement>[0]["searchParams"];
}) {
  await connection();
  return <FirebaseMemberManagement searchParams={searchParams} />;
}

export default function AdminPage({
  searchParams,
}: {
  searchParams: Promise<{
    error?: string;
    updated?: string;
    memberSearch?: string;
    memberRole?: string;
    membershipStatus?: string;
    firebaseMemberAfter?: string;
    donationStatus?: string;
    member?: string;
    bloodGroup?: string;
    department?: string;
    from?: string;
    to?: string;
    firebaseDonationAfter?: string;
    requestStatus?: string;
    requestUrgency?: string;
    requestSearch?: string;
    requestFrom?: string;
    requestTo?: string;
  }>;
}) {
  return (
    <Suspense fallback={<main className="account-page" aria-busy="true" />}>
      <AdminContent searchParams={searchParams} />
    </Suspense>
  );
}
