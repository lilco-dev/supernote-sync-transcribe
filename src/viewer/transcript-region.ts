import {
  TRANSCRIPT_MARKER_CLOSE,
  TRANSCRIPT_MARKER_OPEN,
} from "../sync/markdown";

export const TRANSCRIPT_REGION_LABEL = "Transcript · auto-generated";

/** How a rendered section relates to the marker-delimited transcript
 * regions: "start" holds the opening marker (gets the label),
 * "continuation" is fully inside a region, null means leave it alone. */
export type TranscriptSectionRole = "start" | "continuation" | null;

// Reading-view detection: markers are HTML comments and vanish from the
// rendered DOM, so map the section back to its source lines instead. A
// section is decorated only when every content line sits inside a marker
// pair — anything ambiguous returns null and renders untouched.
export const transcriptSectionRole = (
  markdown: string,
  lineStart: number,
  sectionText: string,
): TranscriptSectionRole => {
  const inside: boolean[] = [];
  let open = false;
  for (const line of markdown.split("\n")) {
    const trimmed = line.trim();
    if (trimmed === TRANSCRIPT_MARKER_OPEN) {
      open = true;
      inside.push(true);
      continue;
    }
    if (trimmed === TRANSCRIPT_MARKER_CLOSE) {
      inside.push(open);
      open = false;
      continue;
    }
    inside.push(open);
  }
  let hasContent = false;
  let isStart = false;
  for (const [offset, line] of sectionText.split("\n").entries()) {
    const trimmed = line.trim();
    if (trimmed === TRANSCRIPT_MARKER_OPEN) {
      isStart = true;
      continue;
    }
    if (trimmed === TRANSCRIPT_MARKER_CLOSE || trimmed === "") {
      continue;
    }
    if (!inside[lineStart + offset]) {
      return null;
    }
    hasContent = true;
  }
  if (!hasContent) {
    return null;
  }
  return isStart ? "start" : "continuation";
};
