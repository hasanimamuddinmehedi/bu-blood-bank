"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowRight, Info, X } from "lucide-react";
import { useState, useTransition } from "react";
import { useForm } from "react-hook-form";
import { createBloodRequestAction } from "@/app/actions/community-actions";
import { useLocalePreference } from "@/components/i18n/locale-provider";
import { requestMessages } from "@/lib/i18n/request-messages";
import {
  requestSchema,
  type RequestFormInput,
  type RequestFormValues,
} from "@/validations/request";
import { getFirebaseAppCheckToken } from "@/lib/firebase/client";

type RequestDialogProps = {
  onClose: () => void;
  onCreated: () => void;
};

export function RequestDialog({ onClose, onCreated }: RequestDialogProps) {
  const { locale } = useLocalePreference();
  const copy = requestMessages[locale];
  const [feedback, setFeedback] = useState("");
  const [hasError, setHasError] = useState(false);
  const [isPending, startTransition] = useTransition();
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<RequestFormInput, unknown, RequestFormValues>({
    resolver: zodResolver(requestSchema),
    defaultValues: { units: 1, urgent: false },
  });

  function submit(values: RequestFormValues) {
    setFeedback("");
    startTransition(async () => {
      const appCheckToken = await getFirebaseAppCheckToken();
      const result = await createBloodRequestAction({
        ...values,
        neededBy: new Date(values.neededBy).toISOString(),
      }, appCheckToken ?? "");
      if (result.error) {
        const errorCopy = {
          not_configured: copy.requestNotConfigured,
          not_signed_in: copy.notSignedIn,
          email_unverified: copy.emailUnverified,
          membership_not_approved: copy.approvedMembersOnly,
          save_failed: copy.saveFailed,
          not_found: copy.requestNotFound,
        } as const;
        setFeedback(errorCopy[result.error]);
        setHasError(true);
        return;
      }
      setFeedback(copy.requestSubmittedReview);
      setHasError(false);
      onCreated();
    });
  }

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) =>
        event.target === event.currentTarget && onClose()
      }
    >
      <section
        aria-labelledby="request-modal-title"
        aria-modal="true"
        className="modal"
        role="dialog"
      >
        <div className="modal__heading">
          <div>
            <p className="eyebrow">BU BLOOD BANK</p>
            <h2 id="request-modal-title">{copy.requestHeading}</h2>
          </div>
          <button
            className="icon-button"
            onClick={onClose}
            aria-label={copy.close}
            type="button"
          >
            <X size={20} />
          </button>
        </div>
        <form
          className="modal-form"
          onSubmit={handleSubmit(submit)}
          onChange={() => {
            setFeedback("");
            setHasError(false);
          }}
          noValidate
        >
          <label>
            {copy.requiredBloodGroup}
            <select {...register("group")} aria-invalid={Boolean(errors.group)}>
              <option value="">{copy.selectGroup}</option>
              {requestSchema.shape.group.options.map((group) => (
                <option key={group} value={group}>
                  {group}
                </option>
              ))}
            </select>
            {errors.group && <small className="field-error">{copy.invalidField}</small>}
          </label>
          <label>
            {copy.quantity}
            <input
              {...register("units")}
              max="10"
              min="1"
              type="number"
              aria-invalid={Boolean(errors.units)}
            />
            {errors.units && <small className="field-error">{copy.invalidField}</small>}
          </label>
          <label className="modal-form__wide">
            {copy.hospital}
            <input
              {...register("hospital")}
              maxLength={100}
              placeholder={copy.hospitalPlaceholder}
              aria-invalid={Boolean(errors.hospital)}
            />
            {errors.hospital && (
              <small className="field-error">{copy.invalidField}</small>
            )}
          </label>
          <label className="modal-form__wide">
            {copy.neededBy}
            <input
              {...register("neededBy")}
              type="datetime-local"
              aria-invalid={Boolean(errors.neededBy)}
            />
            {errors.neededBy && (
              <small className="field-error">{copy.invalidField}</small>
            )}
          </label>
          <label className="checkbox-field modal-form__wide">
            <input {...register("urgent")} type="checkbox" /> {copy.urgentRequest}
          </label>
          <p className="modal-note modal-form__wide" role={hasError ? "alert" : "status"}>
            <Info size={15} />
            {feedback || copy.submitNotice}
          </p>
          <div className="modal-form__actions modal-form__wide">
            <button className="button button--red" disabled={isPending} type="submit">
              {isPending ? copy.submitting : copy.submit} <ArrowRight size={16} />
            </button>
            <button
              className="button button--outline"
              onClick={onClose}
              type="button"
            >
              {copy.close}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
