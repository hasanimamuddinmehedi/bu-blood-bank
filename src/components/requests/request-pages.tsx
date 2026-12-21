"use client";

import Link from "next/link";
import { useLocalePreference, RequestLanguageToggle } from "@/components/i18n/locale-provider";
import {
  requestMessages,
  requestResponseLabel,
  requestStatusLabel,
  requestUrgencyLabel,
} from "@/lib/i18n/request-messages";
import {
  BloodRequestCard,
  BloodRequestForm,
  BloodRequestResponseForm,
  CancelBloodRequestButton,
} from "@/components/requests/request-management";
import { BloodRequestReviewForm } from "@/components/admin/request-review-form";

type Request = {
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
  requester_name: string;
  requester_contact: string;
  instructions: string | null;
  admin_note: string | null;
};
type FormPrivateDetails = Pick<PrivateDetails, "patient_identifier" | "patient_condition" | "instructions">;
type MinePrivateDetails = Pick<PrivateDetails, "admin_note" | "patient_identifier" | "requester_contact">;
type Stats = {
  matched_donor_count: number;
  interested_donor_count: number;
};
type Coordination = {
  user_id: string;
  response: "interested" | "contact_me" | "unable";
  contact_consent: boolean;
  donor_name: string;
  blood_group: string;
  donor_phone: string | null;
  last_donation_date: string | null;
};
type Match = { id: string };
type Response = {
  response: "interested" | "contact_me" | "unable";
  contact_consent: boolean;
};
type Profile = { id: string; full_name: string };

function PageHeader({
  eyebrow,
  title,
  backHref,
  backLabel,
  actions,
}: {
  eyebrow: string;
  title: string;
  backHref?: string;
  backLabel?: string;
  actions?: React.ReactNode;
}) {
  return (
    <header className="account-header request-screen-header">
      <div>
        {backHref && <Link className="account-back" href={backHref}>← {backLabel}</Link>}
        <p>BU BLOOD BANK · {eyebrow}</p>
        <h1>{title}</h1>
      </div>
      <div className="request-screen-header__actions">
        {actions}
        <RequestLanguageToggle />
      </div>
    </header>
  );
}

export function BloodRequestListingScreen({
  requests,
  filters,
}: {
  requests: { request: Request; matchedCount: number; interestedCount: number }[];
  filters: { group?: string; urgency?: string; location?: string };
}) {
  const { locale } = useLocalePreference();
  const copy = requestMessages[locale];
  return (
    <main className="account-page request-page">
      <div className="account-container">
        <PageHeader
          eyebrow={copy.emergencyCoordination}
          title={copy.bloodRequests}
          backHref="/"
          backLabel={copy.communityHome}
          actions={
            <>
              <Link className="button button--outline" href="/blood-requests/mine">{copy.myRequests}</Link>
              <Link className="button button--red" href="/blood-requests/new">{copy.createRequest}</Link>
            </>
          }
        />
        <form className="admin-review-filters request-filters">
          <label>{copy.requiredBloodGroup}<select name="group" defaultValue={filters.group ?? ""}>
            <option value="">{copy.allGroups}</option>
            {["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"].map((item) => <option key={item}>{item}</option>)}
          </select></label>
          <label>{copy.urgency}<select name="urgency" defaultValue={filters.urgency ?? ""}>
            <option value="">{copy.anyUrgency}</option>
            <option value="critical">{copy.critical}</option>
            <option value="urgent">{copy.urgent}</option>
            <option value="normal">{copy.normal}</option>
          </select></label>
          <label>{copy.location}<input name="location" maxLength={160} defaultValue={filters.location ?? ""} placeholder={copy.searchAreaOrHospital} /></label>
          <button type="submit">{copy.applyFilters}</button>
        </form>
        <p className="account-note">{copy.onlyApprovedRequests} {copy.preliminaryMedicalNote}</p>
        <div className="blood-request-grid">
          {requests.length
            ? requests.map(({ request, matchedCount, interestedCount }) => (
                <BloodRequestCard
                  key={request.id}
                  request={request}
                  matchedCount={matchedCount}
                  interestedCount={interestedCount}
                />
              ))
            : <p className="account-note">{copy.noRequestsMatch}</p>}
        </div>
      </div>
    </main>
  );
}

export function NewRequestScreen() {
  const { locale } = useLocalePreference();
  const copy = requestMessages[locale];
  return (
    <main className="account-page request-page">
      <div className="account-container">
        <PageHeader
          eyebrow={copy.requestReview}
          title={copy.createBloodRequest}
          backHref="/blood-requests"
          backLabel={copy.activeRequests}
        />
        <section className="account-panel">
          <p className="account-note">{copy.newRequestNotice}</p>
          <BloodRequestForm />
        </section>
      </div>
    </main>
  );
}

export function EditRequestScreen({
  request,
  privateDetails,
}: {
  request: Request;
  privateDetails: FormPrivateDetails | null;
}) {
  const { locale } = useLocalePreference();
  const copy = requestMessages[locale];
  return (
    <main className="account-page request-page">
      <div className="account-container">
        <PageHeader
          eyebrow={copy.requestReview}
          title={copy.editPendingRequest}
          backHref="/blood-requests/mine"
          backLabel={copy.myRequests}
        />
        <section className="account-panel">
          <p className="account-note">{copy.editRequestNotice}</p>
          <BloodRequestForm request={request} privateDetails={privateDetails} />
        </section>
      </div>
    </main>
  );
}

export function MyRequestsScreen({
  items,
}: {
  items: { request: Request; detail: MinePrivateDetails | null; stats: Stats | null }[];
}) {
  const { locale } = useLocalePreference();
  const copy = requestMessages[locale];
  const number = new Intl.NumberFormat(locale === "bn" ? "bn-BD" : "en");
  const date = new Intl.DateTimeFormat(locale === "bn" ? "bn-BD" : "en", { dateStyle: "medium", timeStyle: "short" });
  return (
    <main className="account-page request-page">
      <div className="account-container">
        <PageHeader
          eyebrow={copy.requestTracking}
          title={copy.myBloodRequests}
          backHref="/blood-requests"
          backLabel={copy.activeRequests}
          actions={<Link className="button button--red" href="/blood-requests/new">{copy.createRequest}</Link>}
        />
        <div className="blood-request-list">
          {items.length ? items.map(({ request, detail, stats }) => (
            <article className="blood-request-row" key={request.id}>
              <div className="blood-request-row__main">
                <span className="blood-group">{request.blood_group}</span>
                <div>
                  <h2>{request.hospital} · {request.location}</h2>
                  <p>{number.format(request.units)} {copy.unitSingular} · {requestUrgencyLabel(locale, request.urgency)} · {copy.needed} {date.format(new Date(request.needed_by))}</p>
                  <p className="request-state">{copy.status}: <strong>{requestStatusLabel(locale, request.status)}</strong></p>
                  <p>{number.format(stats?.matched_donor_count ?? 0)} {copy.preliminaryMatchesLabel} · {number.format(stats?.interested_donor_count ?? 0)} {copy.interested}</p>
                  {detail?.admin_note && <p>{copy.reviewNote}: {detail.admin_note}</p>}
                  {detail?.patient_identifier && <p>{copy.patientReference}: {detail.patient_identifier}</p>}
                  <p className="account-note">{copy.requesterContactPrivate}</p>
                </div>
              </div>
              <div className="blood-request-row__actions">
                <Link className="button button--outline" href={`/blood-requests/${request.id}`}>{copy.viewRequestDetails}</Link>
                {request.status === "pending_review" && <Link className="button button--outline" href={`/blood-requests/${request.id}/edit`}>{copy.editPendingRequestAction}</Link>}
                {["draft", "pending_review", "finding_donors", "donors_contacted"].includes(request.status) && <CancelBloodRequestButton requestId={request.id} />}
                {detail?.requester_contact && <small>{copy.requesterContact}: {detail.requester_contact}</small>}
              </div>
            </article>
          )) : <section className="account-panel"><h2>{copy.noRequestsYet}</h2><p className="account-note">{copy.startPrivateReview}</p></section>}
        </div>
      </div>
    </main>
  );
}

export function RequestDetailsScreen({
  request,
  privateDetails,
  canCoordinate,
  isOwner,
  active,
  stats,
  ownMatch,
  currentResponse,
  coordination,
}: {
  request: Request;
  privateDetails: PrivateDetails | null;
  canCoordinate: boolean;
  isOwner: boolean;
  active: boolean;
  stats: Stats;
  ownMatch?: Match;
  currentResponse: Response | null;
  coordination: Coordination[];
}) {
  const { locale } = useLocalePreference();
  const copy = requestMessages[locale];
  const number = new Intl.NumberFormat(locale === "bn" ? "bn-BD" : "en");
  const date = new Intl.DateTimeFormat(locale === "bn" ? "bn-BD" : "en", { dateStyle: "medium", timeStyle: "short" });
  const urgency = requestUrgencyLabel(locale, request.urgency);
  return (
    <main className="account-page request-page">
      <div className="account-container">
        <div className="request-detail-toolbar">
          <Link className="account-back" href={isOwner ? "/blood-requests/mine" : "/blood-requests"}>← {isOwner ? copy.myRequests : copy.activeRequests}</Link>
          <RequestLanguageToggle />
        </div>
        <section className={`blood-request-detail${request.urgency !== "normal" ? " blood-request-detail--urgent" : ""}`}>
          <div className="blood-request-detail__heading">
            <span className="blood-group">{request.blood_group}</span>
            <div>
              <p className="eyebrow">BU BLOOD BANK · {urgency} {copy.request}</p>
              <h1>{request.hospital}</h1>
              <p>{request.location}</p>
            </div>
            <strong className="request-state">{requestStatusLabel(locale, request.status)}</strong>
          </div>
          <div className="blood-request-detail__facts">
            <div><span>{copy.quantity}</span><strong>{number.format(request.units)} {copy.unitSingular}</strong></div>
            <div><span>{copy.requiredDateTime}</span><strong>{date.format(new Date(request.needed_by))}</strong></div>
            <div><span>{copy.preliminaryMatches}</span><strong>{number.format(stats.matched_donor_count)}</strong></div>
            <div><span>{copy.interestedDonors}</span><strong>{number.format(stats.interested_donor_count)}</strong></div>
          </div>
          <p className="medical-safety-note">{copy.medicalSafety}</p>

          {canCoordinate && privateDetails && (
            <section className="request-private-panel">
              <h2>{copy.privateCoordinationDetails}</h2>
              <p><strong>{copy.requester}:</strong> {privateDetails.requester_name}</p>
              <p><strong>{copy.requesterContact}:</strong> {privateDetails.requester_contact}</p>
              {privateDetails.patient_identifier && <p><strong>{copy.patientReference}:</strong> {privateDetails.patient_identifier}</p>}
              {privateDetails.patient_condition && <p><strong>{copy.conditionReason}:</strong> {privateDetails.patient_condition}</p>}
              {privateDetails.instructions && <p><strong>{copy.instructions}:</strong> {privateDetails.instructions}</p>}
              {privateDetails.admin_note && <p><strong>{copy.internalReviewNote}:</strong> {privateDetails.admin_note}</p>}
            </section>
          )}

          {isOwner && (
            <div className="blood-request-detail__actions">
              {request.status === "pending_review" && <Link className="button button--outline" href={`/blood-requests/${request.id}/edit`}>{copy.editPending}</Link>}
              {["draft", "pending_review", "finding_donors", "donors_contacted"].includes(request.status) && <CancelBloodRequestButton requestId={request.id} />}
            </div>
          )}

          {!isOwner && ownMatch && active && (
            <section className="request-response-panel">
              <h2>{copy.youArePreliminaryMatch}</h2>
              <p>{copy.medicalSafety}</p>
              <BloodRequestResponseForm requestId={request.id} currentResponse={currentResponse} />
            </section>
          )}

          {canCoordinate && active && (
            <section className="request-coordination-panel">
              <h2>{copy.donorCoordination} ({number.format(coordination.length)})</h2>
              {coordination.length ? coordination.map((item) => (
                <article className="blood-request-row" key={`${item.user_id}-${item.response}`}>
                  <div>
                    <strong>{item.donor_name} · {item.blood_group}</strong>
                    <p>{copy.response}: {requestResponseLabel(locale, item.response)}</p>
                    {item.response === "contact_me" && item.contact_consent && item.donor_phone && <p>{copy.donorProvidedContact}: {item.donor_phone}</p>}
                    <p className="account-note">
                      {copy.lastVerifiedDonation}: {item.last_donation_date ?? copy.notRecorded}.
                      {" "}{copy.notEligibilityAssessment}
                    </p>
                  </div>
                </article>
              )) : <p className="account-note">{copy.noMatchedResponses}</p>}
            </section>
          )}
        </section>
      </div>
    </main>
  );
}

export function AssignedRequestsScreen({
  requests,
  isPlatformOwner,
  error,
  updated,
}: {
  requests: {
    request: Request;
    privateDetails: PrivateDetails | null;
    requesterName: string | null;
    acceptedAt: string | null;
  }[];
  isPlatformOwner: boolean;
  error?: string;
  updated?: string;
}) {
  const { locale } = useLocalePreference();
  const copy = requestMessages[locale];
  return (
    <main className="account-page request-page">
      <div className="account-container">
        <PageHeader
          eyebrow={copy.moderation}
          title={isPlatformOwner ? copy.allBloodRequests : copy.assignedBloodRequests}
        />
        {error && <p className="auth-message auth-message--error" role="alert">
          {error === "invalid_assignment" ? copy.assignmentInvalid : copy.assignmentFailed}
        </p>}
        {updated === "assignment" && <p className="auth-message auth-message--success" role="status">{copy.assignmentUpdated}</p>}
        <p className="account-note">{copy.assignedModeratorNotice}</p>
        {requests.length ? requests.map(({ request, privateDetails, requesterName, acceptedAt }) => (
          <BloodRequestReviewForm
            key={request.id}
            request={request}
            requesterName={requesterName}
            privateDetails={privateDetails}
            moderators={[]}
            assignmentAcceptedAt={acceptedAt}
            canAcceptAssignment={!isPlatformOwner}
          />
        )) : <section className="account-panel"><p className="account-note">{copy.noAssignedRequests}</p></section>}
      </div>
    </main>
  );
}

export function AdminRequestQueue({
  items,
  moderators,
  filters,
  requestStatus,
  requestUrgency,
}: {
  items: { request: Request; requesterName: string | null; privateDetails: PrivateDetails | null }[];
  moderators: Profile[];
  filters: { requestSearch?: string; requestFrom?: string; requestTo?: string };
  requestStatus?: string;
  requestUrgency?: string;
}) {
  const { locale } = useLocalePreference();
  const copy = requestMessages[locale];
  const statuses: Request["status"][] = ["draft", "pending_review", "finding_donors", "donors_contacted", "fulfilled", "rejected", "cancelled", "expired"];
  return (
    <section className="account-panel admin-request-queue">
      <div className="request-screen-header__title">
        <h2>{copy.adminRequestManagement} ({items.length})</h2>
        <RequestLanguageToggle />
      </div>
      <form action="/admin" className="admin-review-filters">
        <label><span>{copy.status}</span><select name="requestStatus" defaultValue={requestStatus ?? "pending_review"}>
          <option value="">{copy.allStatuses}</option>
          {statuses.map((status) => <option key={status} value={status}>{requestStatusLabel(locale, status)}</option>)}
        </select></label>
        <label><span>{copy.urgency}</span><select name="requestUrgency" defaultValue={requestUrgency ?? ""}>
          <option value="">{copy.allUrgencies}</option>
          <option value="critical">{copy.critical}</option><option value="urgent">{copy.urgent}</option><option value="normal">{copy.normal}</option>
        </select></label>
        <label><span>{copy.patientRequesterLocationId}</span><input name="requestSearch" maxLength={160} defaultValue={filters.requestSearch ?? ""} /></label>
        <label><span>{copy.submittedFrom}</span><input name="requestFrom" type="date" defaultValue={filters.requestFrom ?? ""} /></label>
        <label><span>{copy.submittedTo}</span><input name="requestTo" type="date" defaultValue={filters.requestTo ?? ""} /></label>
        <button type="submit">{copy.filterRequests}</button>
      </form>
      <p className="account-note">{copy.adminRequestPrivacy} <Link href="/moderation/requests">{copy.assignedModeratorQueue}</Link></p>
      {items.length ? items.map(({ request, requesterName, privateDetails }) => (
        <BloodRequestReviewForm
          key={request.id}
          request={request}
          requesterName={requesterName}
          privateDetails={privateDetails}
          moderators={moderators}
        />
      )) : <p className="account-note">{copy.noRequestsMatchAdmin}</p>}
    </section>
  );
}

export function AdminRequestFeedback({ error, updated }: { error?: string; updated?: string }) {
  const { locale } = useLocalePreference();
  const copy = requestMessages[locale];
  if (!error && !updated) return null;
  const requestErrors = ["invalid_request_status", "request_status", "invalid_moderator", "moderator_assignment"];
  const requestUpdates = ["request", "moderator"];
  const message = error
    ? requestErrors.includes(error) ? (error === "invalid_request_status" || error === "invalid_moderator" ? copy.invalidRequest : copy.requestError) : copy.adminChangeFailed
    : updated && requestUpdates.includes(updated)
      ? updated === "moderator" ? copy.requestModeratorAssigned : updated === "request" ? copy.requestStatusUpdated : copy.reviewUpdated
      : copy.reviewUpdated;
  return (
    <p className={error ? "auth-message auth-message--error" : "auth-message auth-message--success"} role={error ? "alert" : "status"}>
      {message}
    </p>
  );
}
