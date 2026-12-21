"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Info, Send, X } from "lucide-react";
import { useState, useTransition } from "react";
import { useForm } from "react-hook-form";
import { createCommunityPostAction } from "@/app/actions/community-actions";
import { postSchema, type PostFormValues } from "@/validations/post";
import { getFirebaseAppCheckToken } from "@/lib/firebase/client";

type PostDialogProps = {
  copy: {
    heading: string;
    postType: string;
    awareness: string;
    donation: string;
    announcement: string;
    details: string;
    placeholder: string;
    submitNotice: string;
    submit: string;
    close: string;
    invalid: string;
    submitting: string;
    errors: Record<"not_configured" | "not_signed_in" | "email_unverified" | "membership_not_approved" | "save_failed" | "not_found", string>;
    success: string;
  };
  onClose: () => void;
  onCreated: () => void;
};

export function PostDialog({ copy, onClose, onCreated }: PostDialogProps) {
  const [feedback, setFeedback] = useState("");
  const [hasError, setHasError] = useState(false);
  const [isPending, startTransition] = useTransition();
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<PostFormValues>({
    resolver: zodResolver(postSchema),
    defaultValues: { kind: "awareness" },
  });

  function submit(values: PostFormValues) {
    setFeedback("");
    startTransition(async () => {
      const appCheckToken = await getFirebaseAppCheckToken();
      const result = await createCommunityPostAction(values, appCheckToken ?? "");
      if (result.error) {
        setFeedback(copy.errors[result.error]);
        setHasError(true);
        return;
      }
      setFeedback(copy.success);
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
        aria-labelledby="post-modal-title"
        aria-modal="true"
        className="modal"
        role="dialog"
      >
        <div className="modal__heading">
          <div>
            <p className="eyebrow">BU BLOOD BANK</p>
            <h2 id="post-modal-title">{copy.heading}</h2>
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
          className="modal-form modal-form--single"
          onSubmit={handleSubmit(submit)}
          onChange={() => {
            setFeedback("");
            setHasError(false);
          }}
          noValidate
        >
          <label>
            {copy.postType}
            <select {...register("kind")}>
              <option value="awareness">{copy.awareness}</option>
              <option value="donation">{copy.donation}</option>
              <option value="announcement">{copy.announcement}</option>
            </select>
          </label>
          <label>
            {copy.details}
            <textarea
              {...register("details")}
              placeholder={copy.placeholder}
              rows={5}
              aria-invalid={Boolean(errors.details)}
            />
            {errors.details && (
              <small className="field-error">{copy.invalid}</small>
            )}
          </label>
          <p className="modal-note" role={hasError ? "alert" : "status"}>
            <Info size={15} />
            {feedback || copy.submitNotice}
          </p>
          <div className="modal-form__actions">
            <button className="button button--red" disabled={isPending} type="submit">
              {isPending ? copy.submitting : copy.submit} <Send size={15} />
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
