"use client";

import {
  reviewFirestoreDonationAction,
  reviewCommunityContentAction,
  updateFirestoreDonorEligibilityAction,
  updateMemberAccessAction,
} from "@/app/actions/admin-actions";
import { useActionState } from "react";
import { initialAuthActionState } from "@/types/auth";
import { FirebaseAppCheckTokenField } from "@/components/firebase-app-check-token-field";
import { ProtectedFirebaseDownload } from "@/components/protected-firebase-resource";

type Post = {
  id: string;
  author_id: string;
  kind: string;
  details: string;
  created_at: string;
};

export function CommunityPostReviewForm({ post, authorName }: { post: Post; authorName: string }) {
  return (
    <article className="admin-review-card">
      <div>
        <strong>{post.kind} · {authorName}</strong>
        <p>{post.details}</p>
        <small>Submitted {new Date(post.created_at).toLocaleString()}</small>
      </div>
      <form action={reviewCommunityContentAction} className="admin-review-form admin-review-form--donation">
        <FirebaseAppCheckTokenField />
        <input type="hidden" name="contentType" value="post" />
        <input type="hidden" name="contentId" value={post.id} />
        <label>
          <span>Decision</span>
          <select name="decision" defaultValue="approved">
            <option value="approved">Approve</option>
            <option value="rejected">Reject</option>
          </select>
        </label>
        <label>
          <span>Private admin note</span>
          <input name="note" maxLength={2000} />
        </label>
        <button type="submit">Review post</button>
      </form>
    </article>
  );
}

export function FirestoreDonorEligibilityForm({
  donor,
  uid,
  name,
  department,
  isCurrentUser,
}: {
  donor: {
    bloodGroup: string;
    eligibilityStatus: "unknown" | "eligible" | "deferred";
    availabilityStatus: "available" | "unavailable" | "hidden";
    lastDonationDate: string | null;
  };
  uid: string;
  name: string;
  department: string;
  isCurrentUser: boolean;
}) {
  return (
    <article className="admin-review-card">
      <div>
        <strong>{name} · {donor.bloodGroup}</strong>
        <span>{department} · {donor.availabilityStatus} · Eligibility: {donor.eligibilityStatus}</span>
        <small>Last donation: {donor.lastDonationDate ?? "Not recorded"}</small>
      </div>
      <form action={updateFirestoreDonorEligibilityAction} className="admin-review-form">
        <FirebaseAppCheckTokenField />
        <input type="hidden" name="targetUserId" value={uid} />
        <label>
          <span>Medical eligibility</span>
          <select name="eligibilityStatus" defaultValue={donor.eligibilityStatus}>
            <option value="unknown">Unknown</option>
            <option value="eligible">Eligible</option>
            <option value="deferred">Deferred</option>
          </select>
        </label>
        <button type="submit" disabled={isCurrentUser}>Save Firebase eligibility</button>
        {isCurrentUser && <small>You cannot change your own eligibility.</small>}
      </form>
    </article>
  );
}

export function FirestoreMemberAccessForm({
  profile,
  actorRole,
  isCurrentUser,
}: {
  profile: {
    uid: string;
    fullName: string;
    email: string;
    phone: string;
    department: string;
    program: string;
    studentId: string | null;
    batch: string | null;
    semester: string | null;
    role: "member" | "moderator" | "admin" | "super_admin";
    membershipStatus: "pending" | "approved" | "rejected" | "suspended";
    emailVerified: boolean;
    emailVerifiedAt: string | null;
  };
  actorRole: "admin" | "super_admin";
  isCurrentUser: boolean;
}) {
  const isPlatformOwner = profile.role === "super_admin";
  const protectedAdmin = actorRole !== "super_admin" && profile.role === "admin";
  const accessLocked = isCurrentUser || isPlatformOwner || protectedAdmin;
  return (
    <article className="admin-review-card">
      <div>
        <strong>{profile.fullName}</strong>
        <span>{profile.email} · {profile.phone}</span>
        <span>{profile.department} · {profile.program}</span>
        <small>
          {profile.studentId ? `Student ID: ${profile.studentId} · ` : ""}
          {profile.batch ? `Batch: ${profile.batch} · ` : ""}
          {profile.semester ? `Semester: ${profile.semester} · ` : ""}
          {profile.role} / {profile.membershipStatus}
        </small>
        <small>
          Email {profile.emailVerified ? "verified" : "unverified"}
          {profile.emailVerifiedAt
            ? ` · ${new Date(profile.emailVerifiedAt).toLocaleString()}`
            : ""}
        </small>
      </div>
      <form action={updateMemberAccessAction} className="admin-review-form">
        <FirebaseAppCheckTokenField />
        <input type="hidden" name="targetUserId" value={profile.uid} />
        <label>
          <span>Role</span>
          <select name="role" defaultValue={profile.role} disabled={accessLocked}>
            <option value="member">Member</option>
            <option value="moderator">Moderator</option>
            <option value="admin">Admin</option>
          </select>
        </label>
        <label>
          <span>Membership</span>
          <select
            name="membershipStatus"
            defaultValue={profile.membershipStatus}
            disabled={accessLocked}
          >
            <option value="pending">Pending</option>
            <option value="approved">Approved</option>
            <option value="rejected">Rejected</option>
            <option value="suspended">Suspended</option>
          </select>
        </label>
        <button type="submit" disabled={accessLocked}>Save access</button>
        {isPlatformOwner
          ? <small>The platform-owner account cannot be modified.</small>
          : protectedAdmin
            ? <small>Only a Super Admin may modify an administrator account.</small>
            : isCurrentUser && <small>You cannot change your own role or membership status.</small>}
      </form>
    </article>
  );
}

export type FirestoreDonationReviewCardData = {
  id: string;
  donationDate: string;
  donationType: string;
  donationLocation: string;
  description: string | null;
  verificationStatus: "pending" | "approved" | "rejected";
  createdAt: string;
  verifiedByName: string | null;
  verificationDate: string | null;
  adminNote: string | null;
  proofUrl: string | null;
};

export function FirestoreDonationReviewForm({
  donation,
  donorName,
  bloodGroup,
  department,
}: {
  donation: FirestoreDonationReviewCardData;
  donorName: string;
  bloodGroup: string;
  department: string;
}) {
  const [state, action, pending] = useActionState(
    reviewFirestoreDonationAction,
    initialAuthActionState,
  );
  return (
    <article className="admin-review-card">
      <div>
        <strong>{donation.donationDate} · {donation.donationType}</strong>
        <span>{donorName} · {bloodGroup} · {department} · {donation.donationLocation}</span>
        <span>Submitted {new Date(donation.createdAt).toLocaleString()}</span>
        {donation.description && <p>{donation.description}</p>}
        {donation.proofUrl
          ? (
              <ProtectedFirebaseDownload
                className="text-button"
                fallbackName={`donation-proof-${donation.id}.jpg`}
                label="Download private proof"
                url={donation.proofUrl}
              />
            )
          : <small>No proof image attached</small>}
      </div>
      {donation.verificationStatus === "pending" ? (
        <form
          action={action}
          className="admin-review-form admin-review-form--donation"
          onSubmit={(event) => {
            const decision = new FormData(event.currentTarget).get("status");
            if (!window.confirm(`Confirm ${decision} for this Firebase donation record?`)) {
              event.preventDefault();
            }
          }}
        >
          <FirebaseAppCheckTokenField />
          <input type="hidden" name="targetDonationId" value={donation.id} />
          <label>
            <span>Decision</span>
            <select name="status" defaultValue="approved">
              <option value="approved">Approve</option>
              <option value="rejected">Reject</option>
            </select>
          </label>
          <label>
            <span>Admin note</span>
            <input name="note" maxLength={2000} />
          </label>
          <button type="submit" disabled={pending}>
            {pending ? "Saving review…" : "Review Firebase donation"}
          </button>
          {state.error && <p className="account-feedback account-feedback--error" role="alert">{state.error}</p>}
          {state.success && <p className="account-feedback account-feedback--success" role="status">{state.success}</p>}
        </form>
      ) : (
        <div className="admin-review-form">
          <span className={`donation-status donation-status--${donation.verificationStatus}`}>
            {donation.verificationStatus}
          </span>
          {donation.verificationDate && (
            <span>Reviewed {new Date(donation.verificationDate).toLocaleString()}</span>
          )}
          {donation.verifiedByName && <span>Reviewer: {donation.verifiedByName}</span>}
          {donation.adminNote && <span>Review note: {donation.adminNote}</span>}
        </div>
      )}
    </article>
  );
}
