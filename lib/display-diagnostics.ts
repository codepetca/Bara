export const roomDisplayDiagnosticPath = "/api/display/diagnostics";
export const displayWaitReasons = ["initial_load", "browser_offline", "live_disconnect", "room_state_wait"] as const;
export type DisplayWaitReason = typeof displayWaitReasons[number];

type Observation = { observedAt: number; surface: "ipad_app" | "browser" };
export type RoomDisplayDiagnostic = Observation & (
  | { event: "display_open" }
  | { event: "display_wait_resolved"; reason: DisplayWaitReason; durationMs: number; checkInOpen: boolean }
);

export function parseRoomDisplayDiagnostic(value: unknown, now: number): RoomDisplayDiagnostic | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const { event, surface, observedAt, reason, durationMs, checkInOpen } = value as Record<string, unknown>;
  if ((surface !== "ipad_app" && surface !== "browser") || typeof observedAt !== "number" ||
      !Number.isSafeInteger(observedAt) || now - observedAt > 1_800_000 || observedAt - now > 60_000) return null;
  if (event === "display_open") return { event, surface, observedAt };
  if (event !== "display_wait_resolved" || !displayWaitReasons.some((entry) => entry === reason) ||
      typeof durationMs !== "number" || !Number.isSafeInteger(durationMs) || durationMs < 3000 ||
      durationMs > 86_400_000 || typeof checkInOpen !== "boolean") return null;
  return { event, surface, observedAt, reason: reason as DisplayWaitReason, durationMs, checkInOpen };
}
