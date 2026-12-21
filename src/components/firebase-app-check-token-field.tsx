"use client";

import { useEffect, useRef } from "react";
import { getFirebaseAppCheckToken } from "@/lib/firebase/client";

export function FirebaseAppCheckTokenField() {
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let active = true;
    const input = inputRef.current;
    const form = input?.form;
    let refreshing = false;
    const refreshToken = async () => {
      const token = await getFirebaseAppCheckToken(true);
      if (active && input) input.value = token ?? "";
    };
    const handleSubmit = (event: SubmitEvent) => {
      if (refreshing) return;
      event.preventDefault();
      refreshing = true;
      void refreshToken()
        .catch(() => {
          if (active && input) input.value = "";
        })
        .finally(() => {
          if (active && form) form.requestSubmit();
          refreshing = false;
        });
    };
    void getFirebaseAppCheckToken()
      .then((value) => {
        if (active && input && value) input.value = value;
      })
      .catch(() => {
        if (active && input) input.value = "";
      });
    form?.addEventListener("submit", handleSubmit);
    return () => {
      active = false;
      form?.removeEventListener("submit", handleSubmit);
    };
  }, []);

  return <input ref={inputRef} type="hidden" name="firebaseAppCheckToken" />;
}
