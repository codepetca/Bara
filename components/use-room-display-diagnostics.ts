import { useEffect, useRef } from "react";
import { roomDisplayDiagnosticPath, type DisplayWaitReason, type RoomDisplayDiagnostic } from "@/lib/display-diagnostics";
import { displayCredentialPattern } from "@/lib/display-pairing";
import { readRoomDisplayStartupTiming } from "@/lib/room-display-startup";

function report(credential: string, diagnostic: RoomDisplayDiagnostic) {
  void fetch(roomDisplayDiagnosticPath, {
    method: "POST",
    headers: { "Authorization": `Bearer ${credential}`, "Content-Type": "application/json" },
    body: JSON.stringify(diagnostic),
    credentials: "omit",
    referrerPolicy: "no-referrer",
    redirect: "error",
    keepalive: true,
  }).catch(() => undefined);
}

export function useRoomDisplayDiagnostics({ credential, connected, online, ready, checkInOpen, startupStartedAt, nativeApp, includeStartupTiming }: {
  credential: string | null;
  connected: boolean;
  online: boolean;
  ready: boolean;
  checkInOpen: boolean;
  startupStartedAt: number;
  nativeApp: boolean;
  includeStartupTiming: boolean;
}) {
  const state = useRef({
    credential, hasLoaded: false, wasOpen: false, lastWaitReport: -Infinity, lastOpenReport: -Infinity,
    wait: null as { startedAt: number; reason: DisplayWaitReason } | null,
  });

  useEffect(() => {
    if (!credential || !displayCredentialPattern.test(credential)) return;
    const current = state.current;
    if (current.credential !== credential) {
      current.credential = credential;
      current.hasLoaded = false;
      current.wasOpen = false;
      current.wait = null;
    }
    const observedAt = Date.now();
    const surface = nativeApp ? "ipad_app" : "browser";
    if (!ready) {
      const reason = !current.hasLoaded ? "initial_load" : !online ? "browser_offline" : !connected ? "live_disconnect" : "room_state_wait";
      current.wait ??= { startedAt: current.hasLoaded ? observedAt : startupStartedAt, reason };
      if (reason === "browser_offline" || (reason === "live_disconnect" && current.wait.reason === "room_state_wait")) {
        current.wait.reason = reason;
      }
      return;
    }

    const opened = checkInOpen && !current.wasOpen;
    const startedAt = current.wait?.startedAt ?? (current.hasLoaded ? observedAt : startupStartedAt);
    const durationMs = Math.min(86_400_000, observedAt - startedAt);
    const reason = current.wait?.reason ?? "initial_load";
    current.hasLoaded = true;
    current.wasOpen = checkInOpen;
    current.wait = null;
    if (durationMs >= 3000 && observedAt - current.lastWaitReport >= 30_000) {
      current.lastWaitReport = observedAt;
      if (checkInOpen) current.lastOpenReport = observedAt;
      const startupTiming = nativeApp && includeStartupTiming && reason === "initial_load"
        ? readRoomDisplayStartupTiming() : null;
      report(credential, {
        event: "display_wait_resolved", observedAt, surface, reason, durationMs, checkInOpen,
        ...(startupTiming ? { startupTiming } : {}),
      });
    } else if (opened && observedAt - current.lastOpenReport >= 30_000) {
      current.lastOpenReport = observedAt;
      report(credential, { event: "display_open", observedAt, surface });
    }
  }, [credential, connected, online, ready, checkInOpen, startupStartedAt, nativeApp, includeStartupTiming]);
}
