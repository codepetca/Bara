"use client";

import { useEffect, useState } from "react";

const connectionMessageDelay = 5_000;

export function RoomDisplayLoading({ waitingForConnection = false }: { waitingForConnection?: boolean }) {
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

  return (
    <main className="grid min-h-dvh place-items-center px-5 text-center">
      {waitingForConnection && connectionNotice.visible ? (
        <p role="status" className="text-text-muted">Waiting for a connection…</p>
      ) : (
        <div
          role="progressbar"
          aria-label="Opening room display"
          className="h-2 w-32 overflow-hidden rounded-full bg-[var(--color-border-default)]"
        >
          <div className="mx-auto h-full w-1/3 rounded-full bg-[var(--color-action)] motion-safe:animate-room-display-progress" />
        </div>
      )}
    </main>
  );
}
