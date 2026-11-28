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
