import { describe, expect, it } from "vitest";

import { groupRunsByNote } from "../src/run/run-format";
import type { RunRecord } from "../src/run/run-registry";

let nextId = 0;
const run = (
  overrides: Partial<RunRecord> & Pick<RunRecord, "startedAt" | "status">,
): RunRecord => ({
  id: `run-${++nextId}`,
  kind: "transcription",
  label: "Run",
  engine: "api",
  model: "default",
  logBytes: 0,
  logCursor: 0,
  cancellable: false,
  ...overrides,
});

describe("groupRunsByNote", () => {
  it("collapses a note's runs into one row and sums their durations", () => {
    const groups = groupRunsByNote(
      [
        run({
          path: "Supernote/Meeting.note",
          startedAt: 1_000,
          finishedAt: 3_000,
          status: "succeeded",
        }),
        run({
          path: "Supernote/Meeting.note",
          startedAt: 10_000,
          finishedAt: 11_500,
          status: "succeeded",
        }),
      ],
      20_000,
    );

    expect(groups).toEqual([
      {
        key: "Supernote/Meeting.note",
        label: "Meeting.note",
        path: "Supernote/Meeting.note",
        status: "succeeded",
        totalMs: 3_500,
      },
    ]);
  });

  it("prefers running over failed over cancelled over succeeded", () => {
    const statusOf = (statuses: RunRecord["status"][]): string =>
      groupRunsByNote(
        statuses.map((status, index) =>
          run({
            path: "a.note",
            startedAt: index,
            ...(status === "running" ? {} : { finishedAt: index + 1 }),
            status,
          }),
        ),
      )[0]!.status;

    expect(statusOf(["succeeded", "failed", "cancelled"])).toBe("failed");
    expect(statusOf(["cancelled", "succeeded"])).toBe("cancelled");
    expect(statusOf(["succeeded", "failed", "running"])).toBe("running");
    expect(statusOf(["succeeded", "timed-out"])).toBe("timed-out");
    expect(statusOf(["succeeded"])).toBe("succeeded");
  });

  it("ticks a running run's duration against now", () => {
    const groups = groupRunsByNote(
      [
        run({
          path: "a.note",
          startedAt: 1_000,
          finishedAt: 2_000,
          status: "succeeded",
        }),
        run({ path: "a.note", startedAt: 8_000, status: "running" }),
      ],
      10_000,
    );

    expect(groups[0]).toMatchObject({ status: "running", totalMs: 3_000 });
  });

  it("merges path-less batch runs into a single Sync row", () => {
    const groups = groupRunsByNote(
      [
        run({
          kind: "sync",
          startedAt: 1_000,
          finishedAt: 2_000,
          status: "succeeded",
        }),
        run({
          kind: "sync",
          startedAt: 3_000,
          finishedAt: 5_000,
          status: "succeeded",
        }),
        run({
          path: "a.note",
          startedAt: 4_000,
          finishedAt: 6_000,
          status: "succeeded",
        }),
      ],
      20_000,
    );

    const sync = groups.find((group) => group.path === undefined);
    expect(sync).toMatchObject({
      label: "Sync",
      status: "succeeded",
      totalMs: 3_000,
    });
    expect(groups.filter((group) => group.path === undefined)).toHaveLength(1);
  });

  it("sorts running notes first, then most recent activity", () => {
    const groups = groupRunsByNote(
      [
        run({
          path: "old.note",
          startedAt: 1_000,
          finishedAt: 2_000,
          status: "succeeded",
        }),
        run({
          path: "recent.note",
          startedAt: 5_000,
          finishedAt: 6_000,
          status: "succeeded",
        }),
        run({ path: "active.note", startedAt: 3_000, status: "running" }),
      ],
      10_000,
    );

    expect(groups.map((group) => group.label)).toEqual([
      "active.note",
      "recent.note",
      "old.note",
    ]);
  });
});
