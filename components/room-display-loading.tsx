"use client";

import { useEffect, useState } from "react";
import { nativeDisplayBridge } from "@/lib/native-room-display";
import { reserveRoomDisplayRetry } from "@/lib/room-display-startup";

const connectionMessageDelay = 5_000;
const retryDelay = 4_000;

export function RoomDisplayLoading({ waitingForConnection = false, retryOnStall = false }: {
  waitingForConnection?: boolean;
  retryOnStall?: boolean;
}) {
  const [connectionNotice, setConnectionNotice] = useState({ waitingForConnection, visible: false });
  if (connectionNotice.waitingForConnection !== waitingForConnection) {
    setConnectionNotice({ waitingForConnection, visible: false });
  }

  useEffect(() => {
    if (!waitingForConnection) return;

    const timer = setTimeout(() => {
      setConnectionNotice({ waitingForConnection, visible: true });
    }, connectionMessageDelay);
    return () => clearTimeout(timer);
  }, [waitingForConnection]);

  useEffect(() => {
    if (!retryOnStall || !nativeDisplayBridge()) return;

    let timer: ReturnType<typeof setTimeout>;
    const cancelRetry = () => clearTimeout(timer);
    const scheduleRetry = () => {
      cancelRetry();
      if (!navigator.onLine) return;
      timer = setTimeout(() => {
        if (navigator.onLine && reserveRoomDisplayRetry()) window.location.reload();
      }, retryDelay);
    };
    scheduleRetry();
    window.addEventListener("online", scheduleRetry);
    window.addEventListener("offline", cancelRetry);
    return () => {
      cancelRetry();
      window.removeEventListener("online", scheduleRetry);
      window.removeEventListener("offline", cancelRetry);
    };
  }, [retryOnStall]);

  const showConnectionNotice = waitingForConnection && connectionNotice.visible;
  return (
    <main className="grid min-h-dvh place-items-center px-5 text-center">
      {!showConnectionNotice && (
        <div
          role="progressbar"
          aria-label="Opening room display"
          className="col-start-1 row-start-1 h-2 w-32 overflow-hidden rounded-full bg-[var(--color-border-default)]"
        >
          <div className="mx-auto h-full w-1/3 rounded-full bg-[var(--color-action)] motion-safe:animate-room-display-progress" />
        </div>
      )}
      <p role="status" aria-atomic="true" className="col-start-1 row-start-1 text-text-muted">
        {showConnectionNotice ? "Waiting for a connection…" : null}
      </p>
    </main>
  );
}
