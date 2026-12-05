import { parseDisplayStartupTiming } from "@/lib/display-diagnostics";

type Milestone = "appReadyMs" | "socketReadyMs" | "socketRetryMs" | "pairingReadyMs";
const milestones: Partial<Record<Milestone, number>> = {};

export function markRoomDisplayStartup(phase: Milestone) {
  milestones[phase] ??= Math.round(performance.now());
}

export function readRoomDisplayStartupTiming() {
  const navigation = performance.getEntriesByType?.("navigation")[0] as PerformanceNavigationTiming | undefined;
  return parseDisplayStartupTiming({
    ...milestones,
    elapsedMs: Math.round(performance.now()),
    requestStartMs: navigation?.requestStart ? Math.round(navigation.requestStart) : undefined,
    responseStartMs: navigation?.responseStart ? Math.round(navigation.responseStart) : undefined,
    responseEndMs: navigation?.responseEnd ? Math.round(navigation.responseEnd) : undefined,
  });
}
