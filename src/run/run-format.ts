import type { DesktopCommandResult } from "../shared/desktop-command";
import type { RunRecord, RunStatus } from "./run-registry";

export const elapsedLabel = (
  run: Pick<RunRecord, "startedAt" | "finishedAt">,
  now = Date.now(),
): string => {
  const elapsed = Math.max(0, (run.finishedAt ?? now) - run.startedAt);
  if (elapsed < 1_000) {
    return `${elapsed}ms`;
  }
  return `${(elapsed / 1_000).toFixed(1)}s`;
};

export const failedProcessRunStatus = (
  result: Pick<DesktopCommandResult, "cancelled" | "timedOut">,
): Exclude<RunStatus, "running" | "succeeded"> =>
  result.cancelled ? "cancelled" : result.timedOut ? "timed-out" : "failed";

export const transcriptionRunLabel = (
  notePath: string,
  pageCount: number,
): string => {
  const note = notePath.split("/").pop() || notePath;
  return `${note} · ${pageCount} page${pageCount === 1 ? "" : "s"}`;
};
