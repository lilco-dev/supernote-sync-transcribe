import { describe, expect, it } from "vitest";

import {
  mergeTranscript,
  storedPageFingerprints,
} from "../src/export/transcript-merge";

const notePath = "Supernote/sync/Notes/a.note";

const exportFile = (options?: {
  fingerprints?: [string, string];
  pageOneExtra?: string;
  pageTwoExtra?: string;
  betweenPages?: string;
}): string =>
  [
    "---",
    `supernote-note: "${notePath}"`,
    "supernote-pages: [1, 2]",
    `supernote-fingerprints: [${(options?.fingerprints ?? ["fp1", "fp2"])
      .map((fingerprint) => JSON.stringify(fingerprint))
      .join(", ")}]`,
    "cssclasses: [supernote-generated-preview]",
    "---",
    "",
    "# a",
    "",
    "### Page 1",
    "",
    `![[${notePath}#page=1]]`,
    "",
    "<!-- supernote:transcript -->",
    "Page one text",
    "<!-- /supernote:transcript -->",
    ...(options?.pageOneExtra ? ["", options.pageOneExtra] : []),
    "",
    ...(options?.betweenPages ? [options.betweenPages, ""] : []),
    "### Page 2",
    "",
    `![[${notePath}#page=2]]`,
    "",
    "<!-- supernote:transcript -->",
    "Page two text",
    "<!-- /supernote:transcript -->",
    ...(options?.pageTwoExtra ? ["", options.pageTwoExtra] : []),
    "",
    "---",
    "",
    `Exported from [[${notePath}|Supernote]] on 2026-07-24 12:00 UTC.`,
    "",
  ].join("\n");

const page = (pageNumber: number, fingerprint: string, transcript: string) => ({
  pageNumber,
  fingerprint,
  transcript,
});

describe("storedPageFingerprints", () => {
  it("maps pages to their stored fingerprints", () => {
    expect(storedPageFingerprints(exportFile())).toEqual(
      new Map([
        [1, "fp1"],
        [2, "fp2"],
      ]),
    );
  });

  it("returns an empty map without frontmatter", () => {
    expect(storedPageFingerprints("# just a note\n")).toEqual(new Map());
  });
});

describe("mergeTranscript", () => {
  it("keeps every section verbatim when no fingerprint changed", () => {
    const existing = exportFile({
      pageOneExtra: "Her own summary of page one.",
      betweenPages: "A note between the pages.",
    });

    expect(
      mergeTranscript(existing, [
        page(1, "fp1", "Ignored"),
        page(2, "fp2", "Ignored"),
      ]),
    ).toBe(existing);
  });

  it("regenerates only the changed page's transcript, keeping her prose and embed", () => {
    const existing = exportFile({
      pageOneExtra: "Her summary stays.",
      pageTwoExtra: "Her page two remark stays too.",
    });

    const merged = mergeTranscript(existing, [
      page(1, "fp1", "Ignored"),
      page(2, "fp2-new", "New page two text\nSecond line"),
    ]);

    expect(merged).toContain(
      [
        `![[${notePath}#page=2]]`,
        "",
        "<!-- supernote:transcript -->",
        "New page two text",
        "Second line",
        "<!-- /supernote:transcript -->",
        "",
        "Her page two remark stays too.",
      ].join("\n"),
    );
    expect(merged).not.toContain("Page two text");
    expect(merged).toContain(
      "<!-- supernote:transcript -->\nPage one text\n<!-- /supernote:transcript -->\n\nHer summary stays.",
    );
    expect(merged).toContain('supernote-fingerprints: ["fp1", "fp2-new"]');
  });

  it("overwrites her edits inside the transcript markers", () => {
    const existing = exportFile().replace(
      "Page two text",
      "Page two text plus her inline correction",
    );

    const merged = mergeTranscript(existing, [
      page(1, "fp1", "Ignored"),
      page(2, "fp2-new", "Fresh transcript"),
    ]);

    expect(merged).toContain(
      "<!-- supernote:transcript -->\nFresh transcript\n<!-- /supernote:transcript -->",
    );
    expect(merged).not.toContain("her inline correction");
  });

  it("appends a new page above the footer and updates the frontmatter", () => {
    const merged = mergeTranscript(exportFile(), [
      page(1, "fp1", "Ignored"),
      page(2, "fp2", "Ignored"),
      page(3, "fp3", "Brand new page"),
    ]);

    expect(merged).toContain(
      [
        "### Page 3",
        "",
        `![[${notePath}#page=3]]`,
        "",
        "<!-- supernote:transcript -->",
        "Brand new page",
        "<!-- /supernote:transcript -->",
        "",
        "---",
        "",
        `Exported from [[${notePath}|Supernote]]`,
      ].join("\n"),
    );
    expect(merged).toContain("supernote-pages: [1, 2, 3]");
    expect(merged).toContain('supernote-fingerprints: ["fp1", "fp2", "fp3"]');
  });

  it("keeps a page that was deleted on the device", () => {
    const merged = mergeTranscript(exportFile(), [page(1, "fp1", "Ignored")]);

    expect(merged).toContain("### Page 2");
    expect(merged).toContain("Page two text");
    expect(merged).toContain("supernote-pages: [1]");
    expect(merged).toContain('supernote-fingerprints: ["fp1"]');
  });

  it("preserves her prose between page sections", () => {
    const existing = exportFile({
      betweenPages: "## Meeting notes\n\nWritten between the pages.",
    });

    const merged = mergeTranscript(existing, [
      page(1, "fp1-new", "Regenerated one"),
      page(2, "fp2-new", "Regenerated two"),
    ]);

    expect(merged).toContain("## Meeting notes\n\nWritten between the pages.");
    expect(merged).toContain("Regenerated one");
    expect(merged).toContain("Regenerated two");
  });

  it("inserts a transcript block after the embed in an old-format section", () => {
    const existing = [
      "---",
      `supernote-note: "${notePath}"`,
      "supernote-pages: [1]",
      "cssclasses: [supernote-generated-preview]",
      "---",
      "",
      "### Page 1",
      "",
      `![[${notePath}#page=1]]`,
      "",
      "Old unmarked transcript",
      "",
    ].join("\n");

    const merged = mergeTranscript(existing, [
      page(1, "fp1", "New transcript"),
    ]);

    expect(merged).toContain(
      [
        `![[${notePath}#page=1]]`,
        "",
        "<!-- supernote:transcript -->",
        "New transcript",
        "<!-- /supernote:transcript -->",
        "",
        "Old unmarked transcript",
      ].join("\n"),
    );
    expect(merged).toContain('supernote-fingerprints: ["fp1"]');
  });

  it("regenerates every transcript block with regenerateAll, preserving prose", () => {
    const existing = exportFile({
      pageOneExtra: "Her summary stays.",
      betweenPages: "A note between the pages.",
    });

    const merged = mergeTranscript(
      existing,
      [page(1, "fp1", "Fresh one"), page(2, "fp2", "Fresh two")],
      { regenerateAll: true },
    );

    expect(merged).toContain(
      "<!-- supernote:transcript -->\nFresh one\n<!-- /supernote:transcript -->",
    );
    expect(merged).toContain(
      "<!-- supernote:transcript -->\nFresh two\n<!-- /supernote:transcript -->",
    );
    expect(merged).not.toContain("Page one text");
    expect(merged).not.toContain("Page two text");
    expect(merged).toContain("Her summary stays.");
    expect(merged).toContain("A note between the pages.");
  });

  it("returns malformed input unchanged", () => {
    const malformed = "# No frontmatter at all\n\n### Page 1\n";
    expect(mergeTranscript(malformed, [page(1, "fp1", "Text")])).toBe(
      malformed,
    );
  });
});
