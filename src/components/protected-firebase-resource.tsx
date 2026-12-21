"use client";

import Image from "next/image";
import { useEffect, useState } from "react";
import { getFirebaseAppCheckHeaders } from "@/lib/firebase/client";

export function ProtectedFirebaseImage({
  url,
  alt,
  width,
  height,
  className,
}: {
  url: string;
  alt: string;
  width: number;
  height: number;
  className?: string;
}) {
  const [source, setSource] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    let objectUrl: string | null = null;
    void (async () => {
      try {
        const response = await fetch(url, {
          headers: await getFirebaseAppCheckHeaders(),
          cache: "no-store",
          credentials: "same-origin",
        });
        if (!response.ok) throw new Error("protected_resource_unavailable");
        const blob = await response.blob();
        objectUrl = URL.createObjectURL(blob);
        if (active) setSource(objectUrl);
      } catch {
        if (active) setFailed(true);
      }
    })();
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [url]);

  if (source) {
    return (
      <Image
        alt={alt}
        className={className}
        height={height}
        src={source}
        unoptimized
        width={width}
      />
    );
  }
  return <span role="status">{failed ? "Image unavailable." : "Loading image…"}</span>;
}

export function ProtectedFirebaseDownload({
  url,
  label,
  fallbackName,
  className,
}: {
  url: string;
  label: string;
  fallbackName: string;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);

  async function download() {
    setFailed(false);
    try {
      const response = await fetch(url, {
        headers: await getFirebaseAppCheckHeaders(),
        cache: "no-store",
        credentials: "same-origin",
      });
      if (!response.ok) throw new Error("protected_resource_unavailable");
      const blob = await response.blob();
      const disposition = response.headers.get("content-disposition");
      const filenameMatch = disposition?.match(/filename="([^"]+)"/);
      const objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = objectUrl;
      anchor.download = filenameMatch?.[1] ?? fallbackName;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(objectUrl);
    } catch {
      setFailed(true);
    }
  }

  return (
    <>
      <button className={className} onClick={() => void download()} type="button">
        {label}
      </button>
      {failed && <small role="alert">The private file could not be loaded.</small>}
    </>
  );
}
