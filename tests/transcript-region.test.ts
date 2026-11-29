import { describe, expect, it } from "vitest";

import {
  TRANSCRIPT_REGION_LABEL,
  transcriptSectionRole,
} from "../src/viewer/transcript-region";

const markdown = [
  "---",
  'supernote-note: "Supernote/sync/Notes/a.note"',
  "supernote-pages: [1]",
  "---",
  "",
  "### Page 1",
  "",
  "![[Supernote/sync/Notes/a.note#page=1]]",
  "",
  "<!-- supernote:transcript -->",
  "First transcript paragraph.",
  "",
  "Second transcript paragraph.",
  "<!-- /supernote:transcript -->",
  "",
  "Her own prose after the transcript.",
  "",
].join("\n");

describe("transcriptSectionRole", () => {
  it("labels the section holding the opening marker", () => {
    expect(
      transcriptSectionRole(
        markdown,
        10,
        "<!-- supernote:transcript -->\nFirst transcript paragraph.",
      ),
    ).toBe("start");
  });

  it("marks a later section fully inside the markers as a continuation", () => {
    expect(
      transcriptSectionRole(
        markdown,
        13,
        "Second transcript paragraph.\n<!-- /supernote:transcript -->",
      ),
    ).toBe("continuation");
  });

  it("leaves her prose outside the markers untouched", () => {
    expect(
      transcriptSectionRole(
        markdown,
        16,
        "Her own prose after the transcript.",
      ),
    ).toBeNull();
  });

  it("leaves a section mixing prose and transcript untouched", () => {
    expect(
      transcriptSectionRole(
        markdown,
        13,
        "Second transcript paragraph.\n<!-- /supernote:transcript -->\nHer own prose after the transcript.",
      ),
    ).toBeNull();
  });

  it("leaves notes without markers untouched", () => {
    expect(
      transcriptSectionRole("# Plain note\n\nSome text\n", 2, "Some text"),
    ).toBeNull();
  });

  it("exposes the reading-view label", () => {
    expect(TRANSCRIPT_REGION_LABEL).toBe("Transcript · auto-generated");
  });
});
