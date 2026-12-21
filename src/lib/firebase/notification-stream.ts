import {
  getFirebaseAppCheckHeaders,
} from "@/lib/firebase/client";

const reconnectDelayMs = 5_000;

export function openNotificationStream(
  onMessage: () => void,
  onError: () => void,
) {
  let stopped = false;
  let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
  let abortController: AbortController | undefined;

  const connect = async () => {
    if (stopped) return;
    abortController = new AbortController();
    try {
      const response = await fetch("/api/notifications/stream", {
        headers: await getFirebaseAppCheckHeaders(),
        cache: "no-store",
        credentials: "same-origin",
        signal: abortController.signal,
      });
      if (!response.ok || !response.body) {
        throw new Error("notification_stream_unavailable");
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      while (!stopped) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const blocks = buffer.split(/\r?\n\r?\n/);
        buffer = blocks.pop() ?? "";
        for (const block of blocks) {
          if (block.split(/\r?\n/).includes("data: refresh")) {
            onMessage();
          }
        }
      }
      if (!stopped) {
        reconnectTimer = setTimeout(() => void connect(), reconnectDelayMs);
      }
    } catch {
      if (!stopped) {
        onError();
        reconnectTimer = setTimeout(() => void connect(), reconnectDelayMs);
      }
    }
  };

  void connect();
  return () => {
    stopped = true;
    if (reconnectTimer) clearTimeout(reconnectTimer);
    abortController?.abort();
  };
}
