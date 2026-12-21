"use client";

import Link from "next/link";
import Image from "next/image";
import { useActionState, useRef } from "react";
import { signOut } from "firebase/auth";
import { getFirebaseClientAuth } from "@/lib/firebase/client";
import {
  createFirestoreDonorProfileAction,
  deleteDonationGalleryPhotoAction,
  logoutAction,
  shareDonationGalleryPhotoAction,
  submitDonationAction,
  updateDonorAvailabilityAction,
  updateProfileAction,
} from "@/app/actions/auth-actions";
import { initialAuthActionState } from "@/types/auth";
import { FirebaseAppCheckTokenField } from "@/components/firebase-app-check-token-field";
import {
  ProtectedFirebaseDownload,
  ProtectedFirebaseImage,
} from "@/components/protected-firebase-resource";
type GalleryPhoto = {
  id: string;
  user_id: string;
  donation_id: string | null;
  storage_path: string;
  caption: string | null;
  created_at: string;
};
type DonationGalleryLink = {
  id: string;
  donation_date: string;
  donation_type: string;
};

export type DonationHistoryEntry = {
  id: string;
  donationDate: string;
  donationType: string;
  donationLocation: string;
  description: string | null;
  verificationStatus: "pending" | "approved" | "rejected";
  verificationDate: string | null;
  adminNote: string | null;
  proofUrl: string | null;
};

export type FirestoreProfileFormData = {
  fullName: string;
  email: string;
  role: string;
  phone: string;
  department: string;
  program: string;
  studentId: string | null;
  batch: string | null;
  semester: string | null;
  bio: string | null;
  membershipStatus: string;
};

export type FirestoreDonorFormData = {
  bloodGroup: string;
  lastDonationDate: string | null;
  availabilityStatus: "available" | "unavailable" | "hidden";
  availabilityNote: string | null;
  preferredLocation: string | null;
  preferredContactMethod: "platform" | "email" | "phone";
  updatedAt: string;
};

function ActionFeedback({ state }: { state: { error?: string; success?: string } }) {
  if (state.error) return <p className="account-feedback account-feedback--error" role="alert">{state.error}</p>;
  if (state.success) return <p className="account-feedback account-feedback--success" role="status">{state.success}</p>;
  return null;
}

function SubmitButton({ children, disabled }: { children: string; disabled?: boolean }) {
  return <button className="auth-submit account-submit" type="submit" disabled={disabled}>{children}</button>;
}

export function FirestoreProfileForm({
  profile,
  avatarUrl,
  canUploadAvatar,
}: {
  profile: FirestoreProfileFormData;
  avatarUrl: string | null;
  canUploadAvatar: boolean;
}) {
  const [state, action, pending] = useActionState(updateProfileAction, initialAuthActionState);
  return (
    <form action={action} className="account-form">
      <FirebaseAppCheckTokenField />
      <label className="auth-field"><span>Full name</span><input name="fullName" defaultValue={profile.fullName} required maxLength={120} /></label>
      {canUploadAvatar && <label className="auth-field account-form__wide"><span>Profile picture (JPEG, PNG, or WebP; max 3 MB)</span><input name="avatar" type="file" accept="image/jpeg,image/png,image/webp" /></label>}
      <label className="auth-field"><span>Email</span><input value={profile.email} readOnly aria-readonly="true" /></label>
      <label className="auth-field"><span>Phone</span><input name="phone" type="tel" defaultValue={profile.phone} required maxLength={32} /></label>
      <label className="auth-field"><span>Department</span><input value={profile.department} readOnly /></label>
      <label className="auth-field"><span>Program</span><input value={profile.program} readOnly /></label>
      <label className="auth-field"><span>Student ID</span><input value={profile.studentId ?? ""} readOnly /></label>
      <label className="auth-field"><span>Batch</span><input value={profile.batch ?? ""} readOnly /></label>
      <label className="auth-field"><span>Semester</span><input value={profile.semester ?? ""} readOnly /></label>
      <label className="auth-field account-form__wide"><span>Bio</span><textarea name="bio" defaultValue={profile.bio ?? ""} rows={3} maxLength={1000} /></label>
      {avatarUrl && <Image alt={`${profile.fullName} profile picture`} className="profile-avatar-preview" height={96} src={avatarUrl} unoptimized width={96} />}
      <ActionFeedback state={state} />
      <div className="account-form__footer">
        <span>Role: {profile.role}. Membership: {profile.membershipStatus}. Role and membership status cannot be changed here.</span>
        <button className="auth-submit account-submit" type="submit" disabled={pending}>
          {pending ? "Saving..." : "Save profile"}
        </button>
      </div>
    </form>
  );
}

export function FirestoreDonorPreferencesForm({
  donor,
}: {
  donor: FirestoreDonorFormData;
}) {
  const [state, action, pending] = useActionState(updateDonorAvailabilityAction, initialAuthActionState);
  return (
    <form action={action} className="account-form account-form--compact">
      <FirebaseAppCheckTokenField />
      <label className="auth-field">
        <span>Availability</span>
        <select name="availabilityStatus" defaultValue={donor.availabilityStatus}>
          <option value="unavailable">Unavailable</option>
          <option value="available">Available</option>
          <option value="hidden">Hidden from donor discovery</option>
        </select>
      </label>
      <label className="auth-field">
        <span>Blood group</span>
        <select name="bloodGroup" defaultValue={donor.bloodGroup}>
          {["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"].map((group) => <option key={group} value={group}>{group}</option>)}
        </select>
      </label>
      <label className="auth-field account-form__wide"><span>Optional availability note</span><textarea name="availabilityNote" defaultValue={donor.availabilityNote ?? ""} maxLength={500} rows={2} /></label>
      <label className="auth-field account-form__wide"><span>Preferred donation location (optional)</span><input name="preferredLocation" defaultValue={donor.preferredLocation ?? ""} maxLength={160} /></label>
      <label className="auth-field">
        <span>Preferred contact method</span>
        <select name="preferredContactMethod" defaultValue={donor.preferredContactMethod}>
          <option value="platform">Platform request</option>
          <option value="email">Email</option>
          <option value="phone">Phone (shared only after consent)</option>
        </select>
      </label>
      <p className="account-note">Last approved donation: {donor.lastDonationDate ?? "—"}. Availability is not medical eligibility; only an approved donation review changes this date.</p>
      <p className="account-note">Last updated: {new Date(donor.updatedAt).toLocaleString()}</p>
      <ActionFeedback state={state} />
      <div className="account-form__footer">
        <span>Donor preferences are private to you and authorized administrators.</span>
        <button className="auth-submit account-submit" type="submit" disabled={pending}>
          {pending ? "Saving..." : "Save donor preferences"}
        </button>
      </div>
    </form>
  );
}

export function CreateFirestoreDonorProfileForm() {
  const [state, action, pending] = useActionState(createFirestoreDonorProfileAction, initialAuthActionState);
  return (
    <form action={action} className="account-form account-form--compact">
      <FirebaseAppCheckTokenField />
      <label className="auth-field">
        <span>Blood group</span>
        <select name="bloodGroup" defaultValue="" required>
          <option value="" disabled>Select your blood group</option>
          {["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"].map((group) => <option key={group} value={group}>{group}</option>)}
        </select>
      </label>
      <p className="account-note">This creates one Firestore donor profile for your authenticated member UID. Legacy profiles and donation history are not imported. Availability starts as unavailable.</p>
      <ActionFeedback state={state} />
      <SubmitButton disabled={pending}>{pending ? "Creating..." : "Create donor profile"}</SubmitButton>
    </form>
  );
}

export function DonationSubmissionForm({
  submissionKey,
}: {
  submissionKey?: string;
}) {
  const [state, action, pending] = useActionState(submitDonationAction, initialAuthActionState);
  return (
    <form action={action} className="account-form account-form--compact">
      <FirebaseAppCheckTokenField />
      {submissionKey && <input name="submissionKey" type="hidden" value={submissionKey} />}
      <label className="auth-field"><span>Donation date</span><input name="donationDate" type="date" required max={new Date().toISOString().slice(0, 10)} /></label>
      <label className="auth-field"><span>Donation location</span><input name="donationLocation" required maxLength={200} /></label>
      <label className="auth-field"><span>Donation type</span><input name="donationType" placeholder="Whole blood, etc." required maxLength={80} /></label>
      <label className="auth-field"><span>Description (optional)</span><textarea name="description" rows={2} maxLength={1000} /></label>
      <label className="auth-field"><span>Proof image (private, max 5 MB)</span><input name="proof" type="file" accept="image/jpeg,image/png,image/webp" required /></label>
      <p className="account-note">The record stays pending until an administrator reviews it. Your donation date is not updated until approval.</p>
      <ActionFeedback state={state} />
      <SubmitButton disabled={pending}>{pending ? "Submitting..." : "Submit for verification"}</SubmitButton>
    </form>
  );
}

export function AccountHeader({ name, status, profileUrl }: { name: string; status: string; profileUrl?: string }) {
  return (
    <header className="account-header">
      <div>
        <Link href="/dashboard" className="account-back">← Dashboard</Link>
        <p>BU BLOOD BANK · MEMBER ACCOUNT</p>
        <h1>{name}</h1>
      </div>
      <div className="account-status">
        <span>Membership</span>
        <strong>{status}</strong>
        {profileUrl && <Link href={profileUrl}>Shareable donor profile</Link>}
      </div>
    </header>
  );
}

export function DonationHistory({
  records,
}: {
  records: DonationHistoryEntry[];
}) {
  if (records.length === 0) {
    return <p className="account-note">No donation submissions yet.</p>;
  }
  const approved = records.filter((record) => record.verificationStatus === "approved");
  const byYear = new Map<string, number>();
  for (const record of approved) {
    const year = record.donationDate.slice(0, 4);
    byYear.set(year, (byYear.get(year) ?? 0) + 1);
  }
  const achievements = [
    { count: 1, title: "First Drop" },
    { count: 3, title: "Life Saver" },
    { count: 5, title: "Community Hero" },
    { count: 10, title: "Dedicated Donor" },
  ].filter((achievement) => approved.length >= achievement.count);
  return (
    <>
      <div className="donation-stat-grid">
        <div><strong>{approved.length}</strong><span>Verified donations</span></div>
        <div><strong>{approved.at(-1)?.donationDate ?? "—"}</strong><span>First verified donation</span></div>
        <div><strong>{approved[0]?.donationDate ?? "—"}</strong><span>Most recent verified donation</span></div>
      </div>
      {achievements.length > 0 && <div className="achievement-list" aria-label="Donation achievements">{achievements.map((achievement) => <span key={achievement.count}>{achievement.title}</span>)}</div>}
      {byYear.size > 0 && <p className="account-note">Verified donations by year: {[...byYear].sort(([a], [b]) => a.localeCompare(b)).map(([year, count]) => `${year}: ${count}`).join(" · ")}</p>}
      <div className="donation-history">
        {records.map((record) => (
          <article className="donation-history__item" key={record.id}>
            <div>
              <strong>{record.donationDate} · {record.donationType}</strong>
              <span>{record.donationLocation}</span>
              {record.description && <span>{record.description}</span>}
              {record.proofUrl && (
                <ProtectedFirebaseDownload
                  className="text-button"
                  fallbackName={`donation-proof-${record.id}.jpg`}
                  label="View private proof"
                  url={record.proofUrl}
                />
              )}
              {record.verificationDate && <span>Reviewed {new Date(record.verificationDate).toLocaleString()}</span>}
              {record.adminNote && <span>Administrator note: {record.adminNote}</span>}
            </div>
            <span className={`donation-status donation-status--${record.verificationStatus}`}>
              {record.verificationStatus}
            </span>
          </article>
        ))}
      </div>
    </>
  );
}

function GalleryPhotoCard({ photo, imageUrl }: { photo: GalleryPhoto; imageUrl: string | null }) {
  const [state, action, pending] = useActionState(deleteDonationGalleryPhotoAction, initialAuthActionState);
  return (
    <article className="gallery-photo">
      {imageUrl && (
        <ProtectedFirebaseImage
          alt={photo.caption || "Shared donation gallery photo"}
          height={320}
          url={imageUrl}
          width={480}
        />
      )}
      <p>{photo.caption || "Donation memory"}</p>
      <form action={action} onSubmit={(event) => {
        if (!window.confirm("Remove this photo from your shareable profile? The verified donation record will remain.")) event.preventDefault();
      }}>
        <FirebaseAppCheckTokenField />
        <input type="hidden" name="galleryId" value={photo.id} />
        <button className="text-button" disabled={pending} type="submit">{pending ? "Removing…" : "Remove photo"}</button>
      </form>
      <ActionFeedback state={state} />
    </article>
  );
}

export function DonationGallery({
  photos,
  imageUrls,
  approvedDonations,
}: {
  photos: GalleryPhoto[];
  imageUrls: Record<string, string>;
  approvedDonations: DonationGalleryLink[];
}) {
  const [state, action, pending] = useActionState(shareDonationGalleryPhotoAction, initialAuthActionState);
  return (
    <div className="donation-gallery">
      <form action={action} className="account-form account-form--compact">
        <FirebaseAppCheckTokenField />
        <label className="auth-field"><span>Donation photograph (JPEG, PNG, or WebP; max 5 MB)</span><input name="photo" type="file" accept="image/jpeg,image/png,image/webp" required /></label>
        <label className="auth-field"><span>Caption (optional)</span><input name="caption" maxLength={500} /></label>
        <label className="auth-field"><span>Link to verified donation (optional)</span>
          <select name="donationId" defaultValue="">
            <option value="">No linked donation</option>
            {approvedDonations.map((record) => <option key={record.id} value={record.id}>{record.donation_date} · {record.donation_type}</option>)}
          </select>
        </label>
        <label className="account-consent"><input name="shareConsent" type="checkbox" required /> I explicitly choose to share this separate photo on my donor profile with approved members. Donation proof documents are never shared.</label>
        <ActionFeedback state={state} />
        <SubmitButton disabled={pending}>{pending ? "Uploading…" : "Share photo on profile"}</SubmitButton>
      </form>
      <div className="gallery-grid">
        {photos.map((photo) => <GalleryPhotoCard imageUrl={imageUrls[photo.id] ?? null} key={photo.id} photo={photo} />)}
      </div>
      {!photos.length && <p className="account-note">No photos have been explicitly shared to your profile.</p>}
    </div>
  );
}

export function AccountSignOut() {
  const skipClientSignOut = useRef(false);
  return (
    <form
      action={logoutAction}
      onSubmit={(event) => {
        if (skipClientSignOut.current) {
          skipClientSignOut.current = false;
          return;
        }
        event.preventDefault();
        const form = event.currentTarget;
        void Promise.resolve()
          .then(() => signOut(getFirebaseClientAuth()))
          .catch((error: unknown) => {
            console.error("Firebase client sign-out failed.", {
              code: error && typeof error === "object" && "code" in error
                ? error.code
                : "unknown",
            });
          })
          .finally(() => {
            skipClientSignOut.current = true;
            form.requestSubmit();
          });
      }}
    >
      <FirebaseAppCheckTokenField />
      <button className="account-signout" type="submit">Sign out</button>
    </form>
  );
}
