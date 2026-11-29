import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { isTranscriptMarkerLine } from "../src/viewer/transcript-editor";

describe("isTranscriptMarkerLine", () => {
  it("matches both transcript marker lines, ignoring surrounding whitespace", () => {
    expect(isTranscriptMarkerLine("<!-- supernote:transcript -->")).toBe(true);
    expect(isTranscriptMarkerLine("  <!-- /supernote:transcript -->\t")).toBe(
      true,
    );
  });

  it("rejects transcript text, other comments, and partial markers", () => {
    expect(isTranscriptMarkerLine("Page one transcript text")).toBe(false);
    expect(isTranscriptMarkerLine("<!-- a normal comment -->")).toBe(false);
    expect(isTranscriptMarkerLine("<!-- supernote:transcript --")).toBe(false);
    expect(isTranscriptMarkerLine("before <!-- supernote:transcript -->")).toBe(
      false,
    );
    expect(isTranscriptMarkerLine("")).toBe(false);
  });
});

describe("transcript marker hiding registration", () => {
  const main = readFileSync(new URL("../src/main.ts", import.meta.url), "utf8");
  const editor = readFileSync(
    new URL("../src/viewer/transcript-editor.ts", import.meta.url),
    "utf8",
  );
  const styles = readFileSync(
    new URL("../styles.css", import.meta.url),
    "utf8",
  );

  it("registers the editor extension on the plugin", () => {
    expect(main).toContain("registerEditorExtension(transcriptMarkerHiding)");
  });

  it("gates the decorations on Live Preview and on notes with markers", () => {
    expect(editor).toContain("editorLivePreviewField");
    expect(editor).toContain("supernote:transcript");
  });

  it("styles the marker line as a thin separator", () => {
    expect(styles).toContain(".cm-line.supernote-transcript-marker-separator");
    expect(styles).toContain("var(--background-modifier-border)");
  });
});
