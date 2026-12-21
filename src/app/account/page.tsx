import { Suspense } from "react";
import { connection } from "next/server";
import { randomUUID } from "node:crypto";
import Link from "next/link";
import { redirect } from "next/navigation";
import {
  AccountHeader,
  AccountSignOut,
  CreateFirestoreDonorProfileForm,
  DonationGallery,
  DonationHistory,
  DonationSubmissionForm,
  FirestoreDonorPreferencesForm,
  FirestoreProfileForm,
  type DonationHistoryEntry,
} from "@/components/account/account-forms";
import { getFirebaseMemberSession } from "@/lib/firebase/session";
import { FirestoreServiceError } from "@/lib/firebase/firestore-errors";
import {
  getMyFirestoreDonationHistory,
  getMyFirestoreDonationProofUrls,
  getFirestoreDonationGalleryForMember,
} from "@/services/firestore/donations.service";
import { getMyFirestoreDonor } from "@/services/firestore/donors.service";
import {
  getMyFirebaseProfileAvatarUrl,
  getMyFirestoreUserProfile,
} from "@/services/firestore/users.service";
import type { FirestoreDonorProfile } from "@/services/firestore/profile-schemas";
import { hasAdminAccess } from "@/lib/auth/roles";

async function getOptionalFirestoreDonor(): Promise<FirestoreDonorProfile | null> {
  try {
    return await getMyFirestoreDonor();
  } catch (error) {
    if (error instanceof FirestoreServiceError && error.code === "not-found") return null;
    throw error;
  }
}

async function AccountContent({
  searchParams,
}: {
  searchParams: Promise<{ donationAfter?: string }>;
}) {
  await connection();
  const session = await getFirebaseMemberSession();
  if (!session) redirect("/login?next=%2Faccount");
  if (!session.profile) redirect("/auth/registration-recovery");

  const { donationAfter } = await searchParams;
  const profile = await getMyFirestoreUserProfile();
  const canManageDonorPreferences =
    profile.membershipStatus === "approved";
  const [donor, avatarUrl] = await Promise.all([
    canManageDonorPreferences ? getOptionalFirestoreDonor() : Promise.resolve(null),
    canManageDonorPreferences ? getMyFirebaseProfileAvatarUrl() : Promise.resolve(null),
  ]);
  const approvedMember = profile.membershipStatus === "approved";
  const canOpenAdminDashboard =
    hasAdminAccess(profile);
  const donationPage = approvedMember
    ? await getMyFirestoreDonationHistory({ limit: 100, after: donationAfter })
    : { records: [], nextCursor: null };
  const proofUrls = donationPage.records.length
    ? await getMyFirestoreDonationProofUrls(donationPage.records.map(({ id }) => id))
    : {};
  const gallery = approvedMember && donor
    ? await getFirestoreDonationGalleryForMember(session.userId)
    : [];
  const galleryPhotos = gallery.map((photo) => ({
    id: photo.id,
    user_id: photo.userId,
    donation_id: photo.donationId,
    storage_path: photo.storagePath,
    caption: photo.caption,
    created_at: photo.createdAt.toDate().toISOString(),
  }));
  const galleryUrls = Object.fromEntries(gallery.map((photo) => [
    photo.id,
    `/api/donors/${encodeURIComponent(session.userId)}/gallery/${encodeURIComponent(photo.id)}`,
  ]));
  const donationHistoryRecords: DonationHistoryEntry[] = donationPage.records.map((record) => ({
    id: record.id,
    donationDate: record.donationDate,
    donationType: record.donationType,
    donationLocation: record.donationLocation,
    description: record.description,
    verificationStatus: record.verificationStatus,
    verificationDate: record.verificationDate?.toDate().toISOString() ?? null,
    adminNote: record.adminNote,
    proofUrl: proofUrls[record.id] ?? null,
  }));
  const approvedDonations = donationPage.records
    .filter((record) => record.verificationStatus === "approved")
    .map((record) => ({
      id: record.id,
      donation_date: record.donationDate,
      donation_type: record.donationType,
    }));

  return (
    <main className="account-page">
      <div className="account-container">
        <AccountHeader name={profile.fullName} status={profile.membershipStatus} />
        <div className="account-layout">
          <section className="account-panel account-panel--wide">
            <h2>Member profile</h2>
            <FirestoreProfileForm
              profile={{
                fullName: profile.fullName,
                email: profile.email,
                role: profile.role,
                phone: profile.phone,
                department: profile.department,
                program: profile.program,
                studentId: profile.studentId,
                batch: profile.batch,
                semester: profile.semester,
                bio: profile.bio,
                membershipStatus: profile.membershipStatus,
              }}
              avatarUrl={avatarUrl}
              canUploadAvatar={canManageDonorPreferences}
            />
            <Link className="text-button" href="/settings/security">Account security settings</Link>
            {canOpenAdminDashboard && (
              <Link className="text-button" href="/admin">
                Admin Dashboard · অ্যাডমিন ড্যাশবোর্ড
              </Link>
            )}
          </section>
          <section className="account-panel">
            <h2>Donor preferences</h2>
            {donor && canManageDonorPreferences
              ? <FirestoreDonorPreferencesForm
                  donor={{
                    bloodGroup: donor.bloodGroup,
                    lastDonationDate: donor.lastDonationDate,
                    availabilityStatus: donor.availabilityStatus,
                    availabilityNote: donor.availabilityNote,
                    preferredLocation: donor.preferredLocation,
                    preferredContactMethod: donor.preferredContactMethod,
                    updatedAt: donor.updatedAt.toDate().toISOString(),
                  }}
                />
              : donor
                ? <p className="account-note">Your donor profile is available for viewing. Preference changes require approved membership.</p>
                : canManageDonorPreferences
                  ? <CreateFirestoreDonorProfileForm />
                  : <p className="account-note">Donor profile details and preferences are available only after membership approval.</p>}
          </section>
          <section className="account-panel account-panel--wide">
            <h2>Donation activity</h2>
            {approvedMember && donor
              ? <DonationSubmissionForm submissionKey={randomUUID()} />
              : <p className="account-note">
                  Donation submissions and private history are available after membership approval and donor-profile setup.
                </p>}
            <h3>Donation history</h3>
            {approvedMember
              ? <DonationHistory records={donationHistoryRecords} />
              : <p className="account-note">Donation history is restricted to approved members.</p>}
            {approvedMember && donationPage.nextCursor && (
              <a className="text-button" href={`/account?donationAfter=${encodeURIComponent(donationPage.nextCursor)}`}>
                Load older donation records
              </a>
            )}
          </section>
          <section className="account-panel account-panel--wide">
            <h2>Donation photo gallery</h2>
            <p className="account-note">Only photos you explicitly upload and consent to share appear on your profile. Verification proof remains private.</p>
            {approvedMember && donor
              ? <DonationGallery
                  photos={galleryPhotos}
                  imageUrls={galleryUrls}
                  approvedDonations={approvedDonations}
                />
              : <p className="account-note">Gallery sharing is available after membership approval and donor-profile setup.</p>}
          </section>
        </div>
        <AccountSignOut />
      </div>
    </main>
  );
}

export default function AccountPage({
  searchParams,
}: {
  searchParams: Promise<{ donationAfter?: string }>;
}) {
  return (
    <Suspense fallback={<main className="account-page" aria-busy="true" />}>
      <AccountContent searchParams={searchParams} />
    </Suspense>
  );
}
