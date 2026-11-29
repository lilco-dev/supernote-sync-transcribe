import {
  Decoration,
  ViewPlugin,
  type DecorationSet,
  type EditorView,
  type ViewUpdate,
} from "@codemirror/view";
import { editorLivePreviewField } from "obsidian";

import {
  TRANSCRIPT_MARKER_CLOSE,
  TRANSCRIPT_MARKER_OPEN,
} from "../sync/markdown";

export const TRANSCRIPT_MARKER_SEPARATOR_CLASS =
  "supernote-transcript-marker-separator";

const MARKER_PROBE = "supernote:transcript";

export const isTranscriptMarkerLine = (text: string): boolean => {
  const trimmed = text.trim();
  return (
    trimmed === TRANSCRIPT_MARKER_OPEN || trimmed === TRANSCRIPT_MARKER_CLOSE
  );
};

// Live Preview only: render each marker comment line as a thin separator
// marking the transcript region's boundary, so the transcript reads as
// plain prose while editing. The source keeps the markers (the merge
// depends on them); Source mode and unrelated notes are untouched. A
// marker line under the cursor/selection shows its raw text so it stays
// editable and the cursor never sits on a collapsed line.
const computeDecorations = (
  view: EditorView,
  hasMarkers: boolean,
): DecorationSet => {
  if (!hasMarkers || !view.state.field(editorLivePreviewField, false)) {
    return Decoration.none;
  }
  const separator = Decoration.line({
    class: TRANSCRIPT_MARKER_SEPARATOR_CLASS,
  });
  const decorations = [];
  for (const { from, to } of view.visibleRanges) {
    let pos = from;
    while (pos <= to) {
      const line = view.state.doc.lineAt(pos);
      if (
        isTranscriptMarkerLine(line.text) &&
        !view.state.selection.ranges.some(
          (range) => range.from <= line.to && range.to >= line.from,
        )
      ) {
        decorations.push(separator.range(line.from));
      }
      pos = line.to + 1;
    }
  }
  return Decoration.set(decorations, true);
};

export const transcriptMarkerHiding = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    private hasMarkers: boolean;

    constructor(view: EditorView) {
      this.hasMarkers = view.state.doc.toString().includes(MARKER_PROBE);
      this.decorations = computeDecorations(view, this.hasMarkers);
    }

    update(update: ViewUpdate): void {
      if (update.docChanged) {
        this.hasMarkers = update.state.doc.toString().includes(MARKER_PROBE);
      }
      if (update.docChanged || update.viewportChanged || update.selectionSet) {
        this.decorations = computeDecorations(update.view, this.hasMarkers);
      }
    }
  },
  { decorations: (value) => value.decorations },
);
