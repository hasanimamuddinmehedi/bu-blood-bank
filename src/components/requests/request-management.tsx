"use client";

import Link from "next/link";
import { AlertTriangle, ArrowRight, MapPin } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition, type FormEvent } from "react";
import {
  cancelBloodRequestAction,
  createBloodRequestAction,
  submitBloodRequestResponseAction,
  updateBloodRequestAction,
} from "@/app/actions/community-actions";
import { useLocalePreference } from "@/components/i18n/locale-provider";
import {
  requestMessages,
  requestUrgencyLabel,
} from "@/lib/i18n/request-messages";
import { requestSchema } from "@/validations/request";
import { getFirebaseAppCheckToken } from "@/lib/firebase/client";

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
type RequestInput = {
  group: Request["blood_group"];
  units: number;
  hospital: string;
  location: string;
  neededBy: string;
  urgency: Request["urgency"];
  urgent: boolean;
  patientIdentifier: string;
  patientCondition: string;
  instructions: string;
};
type RequestPrivateDetails = {
  patient_identifier: string | null;
  patient_condition: string | null;
  instructions: string | null;
};

function localDateTime(value?: string) {
  if (!value) return "";
  const date = new Date(value);
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
}

export function BloodRequestForm({
  request,
  privateDetails,
}: {
  request?: Request;
  privateDetails?: RequestPrivateDetails | null;
}) {
  const { locale } = useLocalePreference();
  const copy = requestMessages[locale];
  const router = useRouter();
  const [message, setMessage] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [pending, startTransition] = useTransition();

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const parsed = requestSchema.safeParse({
      group: formData.get("group"),
      units: formData.get("units"),
      hospital: formData.get("hospital"),
      location: formData.get("location"),
      neededBy: formData.get("neededBy"),
      urgency: formData.get("urgency"),
      urgent: formData.get("urgency") !== "normal",
      patientIdentifier: formData.get("patientIdentifier") ?? "",
      patientCondition: formData.get("patientCondition") ?? "",
      instructions: formData.get("instructions") ?? "",
    });
    if (!parsed.success) {
      setErrorMessage(copy.checkRequiredFields);
      return;
    }

    const input: RequestInput = {
      ...parsed.data,
      location: parsed.data.location || parsed.data.hospital,
      urgency: parsed.data.urgency ?? (parsed.data.urgent ? "urgent" : "normal"),
      urgent: parsed.data.urgent,
      neededBy: new Date(parsed.data.neededBy).toISOString(),
      patientIdentifier: parsed.data.patientIdentifier ?? "",
      patientCondition: parsed.data.patientCondition ?? "",
      instructions: parsed.data.instructions ?? "",
    };
    setErrorMessage("");
    startTransition(async () => {
      const appCheckToken = await getFirebaseAppCheckToken();
      const result = request
        ? await updateBloodRequestAction(request.id, input, appCheckToken ?? "")
        : await createBloodRequestAction(input, appCheckToken ?? "");
      if (result.error) {
        const errorCopy = {
          not_configured: copy.requestNotConfigured,
          not_signed_in: copy.notSignedIn,
          email_unverified: copy.emailUnverified,
          membership_not_approved: copy.approvedMembersOnly,
          save_failed: copy.requestSaveFailed,
          not_found: copy.requestNotFound,
        } as const;
        setErrorMessage(errorCopy[result.error]);
        return;
      }
      setMessage(request ? copy.requestSaved : copy.requestSubmitted);
      if (!request) router.push("/blood-requests/mine");
      router.refresh();
    });
  }

  return (
    <form className="blood-request-form" onSubmit={submit}>
      <label>{copy.requiredBloodGroup}
        <select name="group" defaultValue={request?.blood_group ?? ""} required>
          <option value="" disabled>{copy.selectBloodGroup}</option>
          {["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"].map((group) => <option key={group}>{group}</option>)}
        </select>
      </label>
      <label>{copy.quantity}
        <input name="units" type="number" min={1} max={10} required defaultValue={request?.units ?? 1} />
      </label>
      <label>{copy.hospital}
        <input name="hospital" minLength={2} maxLength={100} required defaultValue={request?.hospital ?? ""} />
      </label>
      <label>{copy.location}
        <input name="location" minLength={2} maxLength={160} required defaultValue={request?.location ?? ""} placeholder={copy.locationPlaceholder} />
      </label>
      <label>{copy.requiredDateTime}
        <input name="neededBy" type="datetime-local" required defaultValue={localDateTime(request?.needed_by)} />
      </label>
      <label>{copy.urgency}
        <select name="urgency" defaultValue={request?.urgency ?? "normal"}>
          <option value="critical">{copy.critical}</option>
          <option value="urgent">{copy.urgent}</option>
          <option value="normal">{copy.normal}</option>
        </select>
      </label>
      <label className="blood-request-form__wide">{copy.patientIdentifier}
        <input name="patientIdentifier" maxLength={160} defaultValue={privateDetails?.patient_identifier ?? ""} placeholder={copy.patientIdentifierPlaceholder} />
      </label>
      <label className="blood-request-form__wide">{copy.patientCondition}
        <textarea name="patientCondition" rows={3} maxLength={1000} defaultValue={privateDetails?.patient_condition ?? ""} />
      </label>
      <label className="blood-request-form__wide">{copy.additionalInstructions}
        <textarea name="instructions" rows={3} maxLength={1500} defaultValue={privateDetails?.instructions ?? ""} />
      </label>
      <p className="blood-request-form__notice blood-request-form__wide">
        {copy.privateSubmissionNotice}
      </p>
      {errorMessage && <p className="account-feedback account-feedback--error blood-request-form__wide" role="alert">{errorMessage}</p>}
      {message && <p className="account-feedback account-feedback--success blood-request-form__wide" role="status">{message}</p>}
      <button className="button button--red blood-request-form__wide" type="submit" disabled={pending}>
        {pending ? copy.saving : request ? copy.saveChanges : copy.submitForReview}
      </button>
    </form>
  );
}

export function BloodRequestResponseForm({
  requestId,
  currentResponse,
}: {
  requestId: string;
  currentResponse: {
    response: "interested" | "contact_me" | "unable";
    contact_consent: boolean;
  } | null;
}) {
  const { locale } = useLocalePreference();
  const copy = requestMessages[locale];
  const router = useRouter();
  const [response, setResponse] = useState(currentResponse?.response ?? "interested");
  const [contactConsent, setContactConsent] = useState(currentResponse?.contact_consent ?? false);
  const [message, setMessage] = useState("");
  const [pending, startTransition] = useTransition();

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    startTransition(async () => {
      const appCheckToken = await getFirebaseAppCheckToken();
      const result = await submitBloodRequestResponseAction({
        requestId,
        response,
        contactConsent,
      }, appCheckToken ?? "");
      if (result.error) {
        setMessage(copy.responseSaveFailed);
        return;
      }
      setMessage(copy.responseSent);
      router.refresh();
    });
  }

  return (
    <form className="blood-request-response" onSubmit={submit}>
      <label>{copy.howToRespond}
        <select value={response} onChange={(event) => setResponse(event.target.value as typeof response)}>
          <option value="interested">{copy.interestedInDonating}</option>
          <option value="contact_me">{copy.pleaseContactMe}</option>
          <option value="unable">{copy.unableToDonate}</option>
        </select>
      </label>
      {response === "contact_me" && (
        <label className="account-consent">
          <input checked={contactConsent} onChange={(event) => setContactConsent(event.target.checked)} type="checkbox" />
          {copy.consentToSharePhone}
        </label>
      )}
      {message && <p className="account-note" role="status">{message}</p>}
      <button className="button button--red" type="submit" disabled={pending || (response === "contact_me" && !contactConsent)}>
        {pending ? copy.sending : currentResponse ? copy.updateResponse : copy.sendResponse}
      </button>
    </form>
  );
}

export function CancelBloodRequestButton({ requestId }: { requestId: string }) {
  const { locale } = useLocalePreference();
  const copy = requestMessages[locale];
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState("");

  function cancel() {
    if (!window.confirm(copy.confirmCancel)) return;
    startTransition(async () => {
      const appCheckToken = await getFirebaseAppCheckToken();
      const result = await cancelBloodRequestAction(requestId, appCheckToken ?? "");
      if (result.error) {
        setMessage(copy.cancelFailed);
        return;
      }
      setMessage(copy.requestCancelled);
      router.refresh();
    });
  }

  return (
    <div>
      <button className="button button--outline" type="button" disabled={pending} onClick={cancel}>
        {pending ? copy.cancelling : copy.cancelRequest}
      </button>
      {message && <p className="account-note" role="status">{message}</p>}
    </div>
  );
}

export function BloodRequestCard({
  request,
  matchedCount = 0,
  interestedCount = 0,
}: {
  request: Request;
  matchedCount?: number;
  interestedCount?: number;
}) {
  const { locale } = useLocalePreference();
  const copy = requestMessages[locale];
  const urgent = request.urgency === "critical" || request.urgency === "urgent";
  return (
    <article className={`blood-request-card${urgent ? " blood-request-card--urgent" : ""}`}>
      <div className="blood-request-card__top">
        <span className="blood-group">{request.blood_group}</span>
        <span className={`status-pill${urgent ? " status-pill--urgent" : ""}`}>
          {requestUrgencyLabel(locale, request.urgency)}
        </span>
      </div>
      <h2>{request.hospital}</h2>
      <p className="blood-request-card__location"><MapPin size={14} /> {request.location}</p>
      <p>{new Intl.NumberFormat(locale === "bn" ? "bn-BD" : "en").format(request.units)} {copy.unitSingular} · {copy.needed} {new Intl.DateTimeFormat(locale === "bn" ? "bn-BD" : "en", { dateStyle: "medium", timeStyle: "short" }).format(new Date(request.needed_by))}</p>
      <p className="blood-request-card__counts">{new Intl.NumberFormat(locale === "bn" ? "bn-BD" : "en").format(matchedCount)} {copy.preliminaryMatchesLabel} · {new Intl.NumberFormat(locale === "bn" ? "bn-BD" : "en").format(interestedCount)} {copy.interested}</p>
      <Link className="button button--outline" href={`/blood-requests/${request.id}`}>
        {copy.viewDetails} <ArrowRight size={15} />
      </Link>
      {urgent && <AlertTriangle className="blood-request-card__alert" aria-label={`${requestUrgencyLabel(locale, request.urgency)} ${copy.request}`} size={16} />}
    </article>
  );
}
