import type { DesktopCommandResult } from "../shared/desktop-command";
import type { RunRecord, RunStatus } from "./run-registry";

export const durationLabel = (elapsedMs: number): string => {
  const elapsed = Math.max(0, elapsedMs);
  if (elapsed < 1_000) {
    return `${elapsed}ms`;
  }
  return `${(elapsed / 1_000).toFixed(1)}s`;
};

export const elapsedLabel = (
  run: Pick<RunRecord, "startedAt" | "finishedAt">,
  now = Date.now(),
): string => durationLabel((run.finishedAt ?? now) - run.startedAt);

export interface NoteActivityGroup {
  key: string;
  label: string;
  path?: string;
  status: RunStatus;
  totalMs: number;
}

// Worst-first aggregation: a note is running while any run runs, otherwise
// it surfaces its worst outcome.
const STATUS_PRIORITY: Record<RunStatus, number> = {
  running: 0,
  failed: 1,
  "timed-out": 1,
  cancelled: 2,
  succeeded: 3,
};

// Collapses per-run records into one row per note for the sync sidebar's
// activity list; path-less batch runs (sync) merge into a single "Sync"
// row. totalMs sums every run's duration, so re-processed notes accumulate
// and running notes tick. Running groups sort first, then most recent
// activity.
export const groupRunsByNote = (
  records: readonly RunRecord[],
  now = Date.now(),
): NoteActivityGroup[] => {
  const groups = new Map<string, NoteActivityGroup & { latestAt: number }>();
  for (const run of records) {
    const key = run.path ?? "";
    const totalMs = Math.max(0, (run.finishedAt ?? now) - run.startedAt);
    const latestAt = run.finishedAt ?? run.startedAt;
    const group = groups.get(key);
    if (!group) {
      groups.set(key, {
        key,
        label: run.path ? run.path.split("/").pop() || run.path : "Sync",
        ...(run.path ? { path: run.path } : {}),
        status: run.status,
        totalMs,
        latestAt,
      });
      continue;
    }
    group.totalMs += totalMs;
    group.latestAt = Math.max(group.latestAt, latestAt);
    if (STATUS_PRIORITY[run.status] < STATUS_PRIORITY[group.status]) {
      group.status = run.status;
    }
  }
  return [...groups.values()]
    .sort((left, right) => {
      const leftRunning = left.status === "running" ? 0 : 1;
      const rightRunning = right.status === "running" ? 0 : 1;
      return leftRunning - rightRunning || right.latestAt - left.latestAt;
    })
    .map(({ latestAt: _latestAt, ...group }) => group);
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
