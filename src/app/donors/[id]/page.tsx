import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { connection } from "next/server";
import { ShareProfileButton } from "@/components/profile/share-profile-button";
import { requireFirebaseApprovedMember } from "@/lib/firebase/session";
import { FirestoreServiceError } from "@/lib/firebase/firestore-errors";
import { firestoreUidSchema } from "@/services/firestore/profile-schemas";
import {
  getFirestoreDonationGalleryForMember,
  getMyFirestoreDonationHistory,
} from "@/services/firestore/donations.service";
import { getFirebaseDonorProfile } from "@/services/firestore/donors.service";
import { ProtectedFirebaseImage } from "@/components/protected-firebase-resource";

type DonorProfileViewData = {
  id: string;
  full_name: string;
  department: string;
  program: string;
  semester: string | null;
  member_type: string;
  avatar_url: string | null;
  bio: string | null;
  blood_group: string;
  last_donation_date: string | null;
  availability_status: "available" | "unavailable" | "hidden";
};

type ApprovedDonation = {
  id: string;
  donation_date: string;
  donation_location: string;
  donation_type: string;
  description: string | null;
  verification_status: string;
};

type DonorGalleryItem = {
  id: string;
  storage_path: string;
  caption: string | null;
  donation_date: string | null;
};

function DonorProfileDisplay({
  donorProfile,
  isOwner,
  membershipStatus,
  approvedRecords,
  verifiedCount,
  firstVerifiedDate,
  avatarUrl,
  galleryItems,
  galleryUrlById,
}: {
  donorProfile: DonorProfileViewData;
  isOwner: boolean;
  membershipStatus: string;
  approvedRecords: ApprovedDonation[];
  verifiedCount: number;
  firstVerifiedDate: string | null;
  avatarUrl: string | null;
  galleryItems: DonorGalleryItem[];
  galleryUrlById: Record<string, string>;
}) {
  const availability = donorProfile.availability_status === "available"
    ? "Available"
    : donorProfile.availability_status === "hidden"
      ? "Hidden from donor discovery"
      : "Temporarily unavailable";

  return (
    <main className="account-page donor-profile-page">
      <div className="account-container">
        <Link className="account-back" href={isOwner ? "/account" : "/"}>← {isOwner ? "Account settings" : "Community"}</Link>
        <section className="donor-profile-card">
          <div className="donor-profile-cover" />
          <div className="donor-profile-content">
            <header className="donor-profile-header">
              <div className="donor-profile-identity">
                {avatarUrl
                  ? <Image alt={`${donorProfile.full_name} profile picture`} className="donor-profile-avatar" height={120} src={avatarUrl} unoptimized width={120} />
                  : <div className="donor-profile-avatar donor-profile-avatar--placeholder">BU</div>}
                <div>
                  <p className="eyebrow">BU BLOOD BANK · VERIFIED MEMBERSHIP</p>
                  <h1>{donorProfile.full_name}</h1>
                  <p>{donorProfile.department} · {donorProfile.program}{donorProfile.semester ? ` · ${donorProfile.semester}` : donorProfile.member_type === "alumni" ? " · Alumni" : ""}</p>
                </div>
              </div>
              {!isOwner && <ShareProfileButton />}
              {isOwner && <Link className="button button--outline" href="/account">Edit profile</Link>}
            </header>

            <div className="donor-profile-badges">
              <span className="blood-group">{donorProfile.blood_group}</span>
              <span className="status-pill">{availability}</span>
              <span className="verified-badge">Membership: {membershipStatus}</span>
              <span className="account-note">Blood group is member-submitted; this profile does not determine clinical compatibility or eligibility.</span>
            </div>
            {donorProfile.bio && <p className="donor-profile-bio">{donorProfile.bio}</p>}

            <div className="donation-stat-grid">
              <div><strong>{verifiedCount}</strong><span>Verified donations</span></div>
              <div><strong>{firstVerifiedDate ?? "—"}</strong><span>First verified donation</span></div>
              <div><strong>{donorProfile.last_donation_date ?? "—"}</strong><span>Most recent verified donation</span></div>
            </div>

            {isOwner && donorProfile.availability_status !== "hidden" && (
              <section className="donor-timeline">
                <h2>Verified donation timeline</h2>
                {approvedRecords.length ? approvedRecords.map((record) => (
                  <article className="donation-history__item" key={record.id}>
                    <div><strong>{record.donation_date} · {record.donation_type}</strong><span>{record.donation_location}</span>{record.description && <span>{record.description}</span>}</div>
                    <span className="donation-status donation-status--approved">approved</span>
                  </article>
                )) : <p className="account-note">Verified donation history will appear here after review. Pending or rejected records do not affect your statistics.</p>}
              </section>
            )}

            <section className="donor-gallery-section">
              <h2>Shared donation gallery</h2>
              {galleryItems.length ? (
                <div className="gallery-grid">
                  {galleryItems.map((photo) => (
                    <article className="gallery-photo" key={photo.id}>
                      <ProtectedFirebaseImage
                        alt={photo.caption || "Shared donation photo"}
                        height={320}
                        url={galleryUrlById[photo.id]}
                        width={480}
                      />
                      {photo.donation_date && <small>{photo.donation_date}</small>}
                      <p>{photo.caption || "Donation memory"}</p>
                    </article>
                  ))}
                </div>
              ) : <p className="account-note">No donation photos have been shared to this profile.</p>}
              <p className="account-note">Only separately uploaded, explicitly shared gallery photos are shown. Private donation proof is never displayed here.</p>
            </section>
          </div>
        </section>
      </div>
    </main>
  );
}

async function DonorProfileContent({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await connection();
  const { id } = await params;
  const session = await requireFirebaseApprovedMember(`/donors/${id}`);
  if (!firestoreUidSchema.safeParse(id).success) notFound();

  let result;
  try {
    result = await getFirebaseDonorProfile(id);
  } catch (error) {
    if (error instanceof FirestoreServiceError && error.code === "not-found") notFound();
    throw error;
  }
  const isOwner = session.userId === id;
  const [history, gallery] = await Promise.all([
    isOwner ? getMyFirestoreDonationHistory({ limit: 100 }) : Promise.resolve(null),
    getFirestoreDonationGalleryForMember(id),
  ]);
  const galleryItems = gallery.map((photo) => ({
    id: photo.id,
    storage_path: photo.storagePath,
    caption: photo.caption,
    donation_date: photo.donationDate,
  }));
  const galleryUrlById = Object.fromEntries(gallery.map((photo) => [
    photo.id,
    `/api/donors/${encodeURIComponent(id)}/gallery/${encodeURIComponent(photo.id)}`,
  ]));
  const approvedRecords = (history?.records ?? [])
    .filter((record) => record.verificationStatus === "approved")
    .map((record) => ({
      id: record.id,
      donation_date: record.donationDate,
      donation_location: record.donationLocation,
      donation_type: record.donationType,
      description: record.description,
      verification_status: record.verificationStatus,
    }));

  return (
    <DonorProfileDisplay
      donorProfile={{
        id: result.profile.uid,
        full_name: result.profile.full_name,
        department: result.profile.department,
        program: result.profile.program,
        semester: result.profile.semester,
        member_type: result.profile.member_type,
        avatar_url: result.profile.avatar_url,
        bio: result.profile.bio,
        blood_group: result.donor.blood_group,
        last_donation_date: result.donor.last_donation_date,
        availability_status: result.donor.availability_status,
      }}
      isOwner={isOwner}
      membershipStatus={result.profile.membership_status}
      approvedRecords={approvedRecords}
      verifiedCount={result.donor.verified_donation_count}
      firstVerifiedDate={result.donor.first_verified_donation_date}
      avatarUrl={result.profile.avatar_url}
      galleryItems={galleryItems}
      galleryUrlById={galleryUrlById}
    />
  );
}

export default async function DonorProfilePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense fallback={<main className="account-page" aria-busy="true" />}>
      <DonorProfileContent params={params} />
    </Suspense>
  );
}
