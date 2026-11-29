import { describe, expect, it } from "vitest";

import { selectAutoTranscribePaths } from "../src/sync/auto-transcribe";

const entry = (
  update: Partial<{
    fileName: string;
    vaultPath: string;
    md5: string;
    autoTranscribedMd5: string;
  }> = {},
): {
  fileName: string;
  vaultPath: string;
  md5: string;
  autoTranscribedMd5?: string;
} => ({
  fileName: "a.note",
  vaultPath: "Supernote/sync/Notes/a.note",
  md5: "md5-a",
  ...update,
});

describe("Automatic transcription selection", () => {
  it("selects nothing when automatic transcription is off", () => {
    expect(selectAutoTranscribePaths([entry()], "off", [])).toEqual([]);
  });

  it("selects every changed mirrored notebook for all notes", () => {
    const files = [
      entry(),
      entry({
        fileName: "b.note",
        vaultPath: "Supernote/sync/Journal/b.note",
        md5: "md5-b",
      }),
      entry({
        fileName: "cover.pdf",
        vaultPath: "Supernote/sync/Notes/cover.pdf",
        md5: "md5-pdf",
      }),
    ];

    expect(selectAutoTranscribePaths(files, "all", [])).toEqual([
      "Supernote/sync/Journal/b.note",
      "Supernote/sync/Notes/a.note",
    ]);
  });

  it("selects only notebooks under the chosen folders", () => {
    const files = [
      entry(),
      entry({
        fileName: "b.note",
        vaultPath: "Supernote/sync/Journal/b.note",
        md5: "md5-b",
      }),
    ];

    expect(
      selectAutoTranscribePaths(files, "selected", ["Supernote/sync/Notes/"]),
    ).toEqual(["Supernote/sync/Notes/a.note"]);
    expect(selectAutoTranscribePaths(files, "selected", [])).toEqual([]);
  });

  it("skips notebooks whose md5 matches their last automatic transcription", () => {
    const files = [
      entry({ autoTranscribedMd5: "md5-a" }),
      entry({
        fileName: "b.note",
        vaultPath: "Supernote/sync/Notes/b.note",
        md5: "md5-b",
        autoTranscribedMd5: "md5-b-old",
      }),
    ];

    expect(selectAutoTranscribePaths(files, "all", [])).toEqual([
      "Supernote/sync/Notes/b.note",
    ]);
  });
});
