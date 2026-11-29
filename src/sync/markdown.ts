import type { TextBox } from "../note/textboxes";

/** Invisible markers delimiting a page's regenerable transcript; the merge
 * on re-sync replaces only the text between them. */
export const TRANSCRIPT_MARKER_OPEN = "<!-- supernote:transcript -->";
export const TRANSCRIPT_MARKER_CLOSE = "<!-- /supernote:transcript -->";

export interface ExportedPage {
  pageNumber: number;
  fingerprint: string;
  imageVaultPath: string | null;
  recognitionText: string | null;
  recognitionSource?: "device" | "ocr";
  deviceRecognitionText?: string | null;
  transcriptionUnavailable?: boolean;
  textBoxes: readonly TextBox[];
}

export interface ExportMarkdownInput {
  title: string;
  sourceNotePath: string;
  remotePath: string;
  exportedAt: string;
  pdfVaultPath?: string;
  formattedTranscription?: string;
  /** Emit one ![[note#page=N]] embed per page instead of image files. */
  sourcePageEmbeds?: boolean;
  usesCustomDocumentInstructions?: boolean;
  pages: readonly ExportedPage[];
}

const quoteMarkdown = (text: string): string =>
  text
    .split(/\r?\n/)
    .map((line) => `> ${line}`)
    .join("\n");

export const buildExportMarkdown = ({
  title,
  sourceNotePath,
  exportedAt,
  pdfVaultPath,
  formattedTranscription,
  sourcePageEmbeds,
  usesCustomDocumentInstructions,
  pages,
}: ExportMarkdownInput): string => {
  const lines = [
    "---",
    `supernote-note: ${JSON.stringify(sourceNotePath)}`,
    `supernote-pages: [${pages.map((page) => page.pageNumber).join(", ")}]`,
    `supernote-fingerprints: [${pages
      .map((page) => JSON.stringify(page.fingerprint))
      .join(", ")}]`,
    "cssclasses: [supernote-generated-preview]",
    ...(usesCustomDocumentInstructions
      ? ["supernote-transcription: custom"]
      : []),
    "---",
    "",
  ];
  if (formattedTranscription !== undefined) {
    lines.push(
      formattedTranscription.trimEnd() || "*Transcription failed.*",
      "",
    );
    const devicePages = pages.filter((page) =>
      page.deviceRecognitionText?.trim(),
    );
    if (devicePages.length > 0) {
      lines.push("> [!quote]- On-device recognition");
      for (const page of devicePages) {
        lines.push(
          `> ### Page ${page.pageNumber}`,
          ...quoteMarkdown(page.deviceRecognitionText!.trimEnd()).split("\n"),
          ">",
        );
      }
      lines.push("");
    }
    if (pdfVaultPath) {
      lines.push(`![[${pdfVaultPath}]]`, "");
    }
    return lines.join("\n");
  }
  lines.push(`# ${title}`, "");
  if (pdfVaultPath) {
    lines.push(`![[${pdfVaultPath}]]`, "");
  }
  for (const page of pages) {
    lines.push(`### Page ${page.pageNumber}`, "");
    if (sourcePageEmbeds) {
      lines.push(`![[${sourceNotePath}#page=${page.pageNumber}]]`, "");
    }
    if (page.imageVaultPath) {
      lines.push(`![[${page.imageVaultPath}]]`, "");
    }
    for (const box of page.textBoxes) {
      lines.push(quoteMarkdown(box.text), "");
    }
    if (page.recognitionText?.trim()) {
      if (sourcePageEmbeds) {
        lines.push(
          TRANSCRIPT_MARKER_OPEN,
          page.recognitionText.trimEnd(),
          TRANSCRIPT_MARKER_CLOSE,
          "",
        );
      } else {
        lines.push(page.recognitionText.trimEnd(), "");
      }
    }
    if (page.transcriptionUnavailable) {
      lines.push("*Transcription unavailable.*", "");
    }
    if (page.deviceRecognitionText?.trim()) {
      lines.push(
        "> [!quote]- On-device recognition",
        quoteMarkdown(page.deviceRecognitionText.trimEnd()),
        "",
      );
    }
  }
  lines.push(
    "---",
    "",
    `Exported from [[${sourceNotePath}|Supernote]] on ${exportedAt}.`,
    "",
  );
  return lines.join("\n");
};
