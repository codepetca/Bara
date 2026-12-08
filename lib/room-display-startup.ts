import { parseDisplayStartupTiming, type DisplayStartupTiming } from "@/lib/display-diagnostics";

const retryKey = "bara-room-display-retry";
const retryCooldownMs = 5 * 60_000;

type Milestone = "appReadyMs" | "socketReadyMs" | "socketRetryMs" | "pairingReadyMs";
type StartupAttempt = { startedAt: number; timing: DisplayStartupTiming };
type Retry = { at: number; startup?: StartupAttempt };

const milestones: Partial<Record<Milestone, number>> = {};
let qrReady = false;

export function markRoomDisplayStartup(phase: Milestone) {
  if (!qrReady) milestones[phase] ??= Math.round(performance.now());
}

function documentNavigation() {
  return performance.getEntriesByType?.("navigation")[0] as PerformanceNavigationTiming | undefined;
}

function startupTiming(): DisplayStartupTiming | null {
  const navigation = documentNavigation();
  return parseDisplayStartupTiming({
    ...milestones,
    elapsedMs: Math.round(performance.now()),
    requestStartMs: navigation?.requestStart ? Math.round(navigation.requestStart) : undefined,
    responseStartMs: navigation?.responseStart ? Math.round(navigation.responseStart) : undefined,
    responseEndMs: navigation?.responseEnd ? Math.round(navigation.responseEnd) : undefined,
  });
}

function readRetry(): Retry | null {
  const value = JSON.parse(sessionStorage.getItem(retryKey) ?? "null") as Retry | number | null;
  if (typeof value === "number") return { at: value };
  return value && Number.isSafeInteger(value.at) ? value : null;
}

export function reserveRoomDisplayRetry() {
  try {
    const now = Date.now();
    const lastRetry = readRetry();
    if (lastRetry && now - lastRetry.at < retryCooldownMs) return false;
    const timing = qrReady ? null : startupTiming();
    const startup = timing ? { startedAt: Math.round(performance.timeOrigin), timing } : undefined;
    // Save the cooldown and any unfinished startup together before reloading.
    sessionStorage.setItem(retryKey, JSON.stringify({ at: now, startup } satisfies Retry));
    return true;
  } catch {
    return false;
  }
}

export function finishRoomDisplayStartup(startedAt?: number) {
  qrReady = true;
  if (startedAt === undefined) return undefined;
  const timing = startupTiming();
  if (!timing) return { startedAt };
  try {
    const retry = readRetry();
    const previous = retry?.startup;
    // A retry belongs to the next reload, whose navigation starts just after the saved timestamp.
    if (previous && documentNavigation()?.type === "reload" &&
        startedAt >= retry.at && startedAt - retry.at <= 5000 &&
        Number.isSafeInteger(previous.startedAt) && previous.startedAt <= retry.at) {
      const beforeRetry = parseDisplayStartupTiming(previous.timing);
      if (beforeRetry) return { startedAt: previous.startedAt, startupTiming: timing, beforeRetry };
    }
  } catch {
    // Report the current document timing even if storage cannot be read.
  }
  return { startedAt, startupTiming: timing };
}
