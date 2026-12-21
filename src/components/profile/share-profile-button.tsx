"use client";

import { useState } from "react";

export function ShareProfileButton() {
  const [message, setMessage] = useState("");

  async function shareProfile() {
    const url = window.location.href;
    try {
      if (navigator.share) {
        await navigator.share({ title: "BU Blood Bank donor profile", url });
      } else {
        await navigator.clipboard.writeText(url);
      }
      setMessage("Profile link ready to share.");
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") return;
      setMessage("Could not share the profile link. Copy the page URL manually.");
    }
  }

  return (
    <div>
      <button className="button button--red" onClick={shareProfile} type="button">Share profile</button>
      {message && <span className="account-note" role="status">{message}</span>}
    </div>
  );
}
