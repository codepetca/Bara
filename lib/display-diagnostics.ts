export const roomDisplayDiagnosticPath = "/api/display/diagnostics";
export const displayWaitReasons = ["initial_load", "browser_offline", "live_disconnect", "room_state_wait"] as const;
export type DisplayWaitReason = typeof displayWaitReasons[number];

const maxDurationMs = 86_400_000;
const startupTimingFields = [
  "requestStartMs", "responseStartMs", "responseEndMs", "appReadyMs",
  "socketReadyMs", "socketRetryMs", "pairingReadyMs",
] as const;

export type DisplayStartupTiming = { elapsedMs: number } & Partial<Record<typeof startupTimingFields[number], number>>;

function isTimingMs(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && value <= maxDurationMs;
}

export function parseDisplayStartupTiming(value: unknown): DisplayStartupTiming | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const fields = value as Record<string, unknown>;
  if (!isTimingMs(fields.elapsedMs)) return null;
  const timing: DisplayStartupTiming = { elapsedMs: fields.elapsedMs };
  for (const key of startupTimingFields) {
    const ms = fields[key];
    if (ms === undefined) continue;
    if (!isTimingMs(ms) || ms > timing.elapsedMs) return null;
    timing[key] = ms;
  }
  return timing;
}

type Observation = { observedAt: number; surface: "ipad_app" | "browser" };
export type RoomDisplayDiagnostic = Observation & (
  | { event: "display_open" }
  | { event: "display_wait_resolved"; reason: DisplayWaitReason; durationMs: number; checkInOpen: boolean;
      startupTiming?: DisplayStartupTiming; beforeRetry?: DisplayStartupTiming }
);

export function parseRoomDisplayDiagnostic(value: unknown, now: number): RoomDisplayDiagnostic | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const { event, surface, observedAt, reason, durationMs, checkInOpen, startupTiming, beforeRetry } = value as Record<string, unknown>;
  if ((surface !== "ipad_app" && surface !== "browser") || typeof observedAt !== "number" ||
      !Number.isSafeInteger(observedAt) || now - observedAt > 1_800_000 || observedAt - now > 60_000) return null;
  if (event === "display_open") return { event, surface, observedAt };
  if (event !== "display_wait_resolved" || !displayWaitReasons.some((entry) => entry === reason) ||
      typeof durationMs !== "number" || !Number.isSafeInteger(durationMs) || durationMs < 3000 ||
      durationMs > maxDurationMs || typeof checkInOpen !== "boolean") return null;
  const timing = startupTiming === undefined ? undefined : parseDisplayStartupTiming(startupTiming);
  const previous = beforeRetry === undefined ? undefined : parseDisplayStartupTiming(beforeRetry);
  if (timing === null || previous === null || (previous && !timing)) return null;
  if (timing && (surface !== "ipad_app" || reason !== "initial_load")) return null;
  return {
    event, surface, observedAt, reason: reason as DisplayWaitReason, durationMs, checkInOpen,
    ...(timing ? { startupTiming: timing } : {}), ...(previous ? { beforeRetry: previous } : {}),
  };
}
