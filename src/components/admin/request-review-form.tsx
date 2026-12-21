"use client";

import {
  reviewCommunityContentAction,
  assignBloodRequestModeratorAction,
  updateBloodRequestStatusAction,
} from "@/app/actions/admin-actions";
import { useLocalePreference } from "@/components/i18n/locale-provider";
import { FirebaseAppCheckTokenField } from "@/components/firebase-app-check-token-field";
import {
  requestMessages,
  requestStatusLabel,
  requestUrgencyLabel,
} from "@/lib/i18n/request-messages";
import { AcceptAssignmentForm } from "@/components/requests/accept-assignment-form";

type Profile = { id: string; full_name: string };
type BloodRequest = {
  id: string;
  blood_group: string;
  units: number;
  hospital: string;
  location: string;
  needed_by: string;
  urgency: "critical" | "urgent" | "normal";
  status: "draft" | "pending_review" | "approved" | "finding_donors" | "donors_contacted" | "fulfilled" | "rejected" | "cancelled" | "expired";
};
type PrivateDetails = {
  patient_identifier: string | null;
  patient_condition: string | null;
  requester_contact: string | null;
  instructions: string | null;
  admin_note: string | null;
};

export function BloodRequestReviewForm({
  request,
  requesterName,
  privateDetails,
  moderators,
  assignmentAcceptedAt,
  canAcceptAssignment = false,
}: {
  request: BloodRequest;
  requesterName: string | null;
  privateDetails: PrivateDetails | null;
  moderators: Profile[];
  assignmentAcceptedAt?: string | null;
  canAcceptAssignment?: boolean;
}) {
  const { locale } = useLocalePreference();
  const copy = requestMessages[locale];
  const active = request.status === "finding_donors" || request.status === "donors_contacted";
  const formatStatus = (status: string) => requestStatusLabel(locale, status);
  return (
    <article className="admin-review-card">
      <div>
        <strong>{request.blood_group} · {request.units} {copy.unitSingular} · {request.hospital}</strong>
        <span>{requesterName ?? copy.member} · {request.location} · {copy.needed} {new Intl.DateTimeFormat(locale === "bn" ? "bn-BD" : "en", { dateStyle: "medium", timeStyle: "short" }).format(new Date(request.needed_by))}</span>
        <span>{copy.urgency}: {requestUrgencyLabel(locale, request.urgency)} · {copy.status}: {formatStatus(request.status)}</span>
        <span>{copy.request}: {request.id}</span>
        {privateDetails?.patient_identifier && <span>{copy.patientReference}: {privateDetails.patient_identifier}</span>}
        {privateDetails?.patient_condition && <span>{copy.conditionReason}: {privateDetails.patient_condition}</span>}
        {privateDetails?.requester_contact && <span>{copy.requesterContact}: {privateDetails.requester_contact}</span>}
        {privateDetails?.instructions && <span>{copy.instructions}: {privateDetails.instructions}</span>}
        {privateDetails?.admin_note && <span>{copy.internalReviewNote}: {privateDetails.admin_note}</span>}
      </div>
      {canAcceptAssignment && (
        <AcceptAssignmentForm requestId={request.id} acceptedAt={assignmentAcceptedAt ?? null} />
      )}
      {request.status === "pending_review" && (
        <form action={reviewCommunityContentAction} className="admin-review-form admin-review-form--donation"
          onSubmit={(event) => {
            const formData = new FormData(event.currentTarget);
            const decision = String(formData.get("decision") ?? "");
            const decisionLabel = decision === "approved" ? copy.approveAndFindDonors : copy.reject;
            if (!window.confirm(copy.confirmDecision.replace("{decision}", decisionLabel))) event.preventDefault();
          }}>
          <FirebaseAppCheckTokenField />
          <input type="hidden" name="contentType" value="request" />
          <input type="hidden" name="contentId" value={request.id} />
          <label><span>{copy.reviewDecision}</span><select name="decision" defaultValue="approved">
            <option value="approved">{copy.approveAndFindDonors}</option><option value="rejected">{copy.reject}</option>
          </select></label>
          <label><span>{copy.privateReviewNote}</span><input name="note" maxLength={2000} defaultValue={privateDetails?.admin_note ?? ""} /></label>
          <button type="submit">{copy.reviewRequest}</button>
        </form>
      )}
      {moderators.length > 0 && request.status !== "fulfilled" && request.status !== "rejected" && request.status !== "cancelled" && request.status !== "expired" && (
        <form action={assignBloodRequestModeratorAction} className="admin-review-form">
          <FirebaseAppCheckTokenField />
          <input name="requestId" type="hidden" value={request.id} />
          <label><span>{copy.assignModerator}</span><select name="moderatorId" required defaultValue="">
            <option value="" disabled>{copy.selectModerator}</option>
            {moderators.map((moderator) => <option key={moderator.id} value={moderator.id}>{moderator.full_name}</option>)}
          </select></label>
          <button type="submit">{copy.assign}</button>
        </form>
      )}
      {active && <form action={updateBloodRequestStatusAction} className="admin-review-form"
        onSubmit={(event) => {
          const next = String(new FormData(event.currentTarget).get("status") ?? "");
          if (!window.confirm(copy.confirmStatus.replace("{status}", formatStatus(next)))) event.preventDefault();
        }}>
        <FirebaseAppCheckTokenField />
        <input name="requestId" type="hidden" value={request.id} />
        <label><span>{copy.requestProgress}</span><select name="status" defaultValue={request.status}>
          <option value="donors_contacted">{copy.donorsContacted}</option><option value="fulfilled">{copy.fulfilled}</option><option value="expired">{copy.expired}</option><option value="cancelled">{copy.cancelled}</option>
        </select></label>
        <label><span>{copy.internalReviewNote}</span><input name="note" maxLength={2000} /></label>
        <button type="submit">{copy.updateStatus}</button>
      </form>}
    </article>
  );
}
