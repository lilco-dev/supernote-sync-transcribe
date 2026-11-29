import {
  TRANSCRIPT_MARKER_CLOSE,
  TRANSCRIPT_MARKER_OPEN,
} from "../sync/markdown";

export interface MergePage {
  pageNumber: number;
  fingerprint: string;
  transcript: string;
}

interface ParsedFrontmatter {
  /** Frontmatter lines between the --- fences, updated in place. */
  lines: string[];
  /** Index of the first body line (after the closing fence). */
  bodyStart: number;
  pages: number[];
  fingerprints: string[];
  notePath: string | null;
}

const PAGE_HEADER = /^### Page (\d+)\s*$/;
const PAGE_EMBED = /^!\[\[.*#page=\d+\]\]\s*$/;

const parseArrayLine = <T>(
  line: string,
  key: string,
  guard: (value: unknown) => value is T,
): T[] | null => {
  const match = line.match(new RegExp(`^${key}:\\s*(\\[.*\\])\\s*$`));
  if (!match) {
    return null;
  }
  try {
    const value: unknown = JSON.parse(match[1]!);
    return Array.isArray(value) && value.every(guard) ? value : null;
  } catch {
    return null;
  }
};

const parseFrontmatter = (
  lines: readonly string[],
): ParsedFrontmatter | null => {
  if (lines[0] !== "---") {
    return null;
  }
  const close = lines.indexOf("---", 1);
  if (close < 0) {
    return null;
  }
  const frontmatter = lines.slice(1, close);
  const pagesLine = frontmatter.find((line) =>
    line.startsWith("supernote-pages:"),
  );
  const fingerprintsLine = frontmatter.find((line) =>
    line.startsWith("supernote-fingerprints:"),
  );
  const noteLine = frontmatter.find((line) =>
    line.startsWith("supernote-note:"),
  );
  const pages = pagesLine
    ? parseArrayLine(pagesLine, "supernote-pages", (v): v is number =>
        Number.isInteger(v),
      )
    : null;
  if (pagesLine && !pages) {
    return null;
  }
  const fingerprints = fingerprintsLine
    ? parseArrayLine(
        fingerprintsLine,
        "supernote-fingerprints",
        (v): v is string => typeof v === "string",
      )
    : [];
  if (fingerprintsLine && !fingerprints) {
    return null;
  }
  let notePath: string | null = null;
  if (noteLine) {
    try {
      const value: unknown = JSON.parse(
        noteLine.slice("supernote-note:".length).trim(),
      );
      notePath = typeof value === "string" ? value : null;
    } catch {
      notePath = null;
    }
  }
  return {
    lines: [...frontmatter],
    bodyStart: close + 1,
    pages: pages ?? [],
    fingerprints: fingerprints ?? [],
    notePath,
  };
};

/** The page → fingerprint map stored in an export's frontmatter; empty when
 * the note predates fingerprints (every page then counts as changed). */
export const storedPageFingerprints = (
  markdown: string,
): Map<number, string> => {
  const parsed = parseFrontmatter(markdown.split(/\r?\n/));
  const stored = new Map<number, string>();
  if (!parsed) {
    return stored;
  }
  parsed.pages.forEach((pageNumber, index) => {
    const fingerprint = parsed.fingerprints[index];
    if (fingerprint !== undefined) {
      stored.set(pageNumber, fingerprint);
    }
  });
  return stored;
};

const transcriptBlock = (transcript: string): string[] => {
  const trimmed = transcript.trimEnd();
  return [
    TRANSCRIPT_MARKER_OPEN,
    ...(trimmed ? trimmed.split(/\r?\n/) : []),
    TRANSCRIPT_MARKER_CLOSE,
  ];
};

/** Replace the marker-delimited transcript inside one page section, keeping
 * the embed and any prose around it; without markers (old format), insert
 * the block right after the page embed. */
const regenerateSection = (
  section: readonly string[],
  page: MergePage,
): string[] => {
  const block = transcriptBlock(page.transcript);
  const open = section.indexOf(TRANSCRIPT_MARKER_OPEN);
  const close =
    open >= 0 ? section.indexOf(TRANSCRIPT_MARKER_CLOSE, open + 1) : -1;
  if (open >= 0 && close > open) {
    return [
      ...section.slice(0, open + 1),
      ...block.slice(1, -1),
      ...section.slice(close),
    ];
  }
  const embed = section.findIndex((line) => PAGE_EMBED.test(line.trim()));
  const insertAt = embed >= 0 ? embed + 1 : 1;
  return [
    ...section.slice(0, insertAt),
    "",
    ...block,
    ...section.slice(insertAt),
  ];
};

const newSection = (page: MergePage, notePath: string): string[] => [
  `### Page ${page.pageNumber}`,
  "",
  `![[${notePath}#page=${page.pageNumber}]]`,
  "",
  ...transcriptBlock(page.transcript),
  "",
];

// The trailing "---\n\nExported from [[…]] …" provenance footer, so new
// sections land above it instead of after it.
const footerStart = (body: readonly string[]): number => {
  for (let index = body.length - 1; index >= 0; index -= 1) {
    if (body[index] !== "---") {
      continue;
    }
    const next = body.slice(index + 1).find((line) => line.trim() !== "");
    if (next?.startsWith("Exported from [[")) {
      return index;
    }
  }
  return body.length;
};

const merge = (
  existingMarkdown: string,
  currentPages: readonly MergePage[],
  regenerateAll: boolean,
): string => {
  const lines = existingMarkdown.split("\n");
  const frontmatter = parseFrontmatter(lines);
  if (!frontmatter) {
    return existingMarkdown;
  }
  const stored = new Map<number, string>();
  frontmatter.pages.forEach((pageNumber, index) => {
    const fingerprint = frontmatter.fingerprints[index];
    if (fingerprint !== undefined) {
      stored.set(pageNumber, fingerprint);
    }
  });

  const body = lines.slice(frontmatter.bodyStart);
  const headerIndices = body
    .map((line, index) => ({ line, index }))
    .filter(({ line }) => PAGE_HEADER.test(line))
    .map(({ index }) => index);
  const preamble = body.slice(0, headerIndices[0] ?? body.length);
  const sections = new Map<number, string[]>();
  headerIndices.forEach((start, position) => {
    const pageNumber = Number(PAGE_HEADER.exec(body[start]!)![1]);
    if (!sections.has(pageNumber)) {
      const end = headerIndices[position + 1] ?? body.length;
      sections.set(pageNumber, body.slice(start, end));
    }
  });

  const appended: string[] = [];
  for (const page of [...currentPages].sort(
    (left, right) => left.pageNumber - right.pageNumber,
  )) {
    const section = sections.get(page.pageNumber);
    if (!section) {
      if (!frontmatter.notePath) {
        // No note path to build the embed from; leave the file untouched.
        return existingMarkdown;
      }
      appended.push(...newSection(page, frontmatter.notePath));
      continue;
    }
    if (!regenerateAll && stored.get(page.pageNumber) === page.fingerprint) {
      continue;
    }
    sections.set(page.pageNumber, regenerateSection(section, page));
  }

  const cut = footerStart(body);
  // Footer lines live inside the last section; detach them so appended
  // sections slot in above the footer.
  let tail: string[] = [];
  if (headerIndices.length > 0 && cut < body.length) {
    const lastHeader = headerIndices[headerIndices.length - 1]!;
    const lastSection = sections.get(
      Number(PAGE_HEADER.exec(body[lastHeader]!)![1]),
    )!;
    const overlap = body.length - cut;
    tail = lastSection.splice(lastSection.length - overlap, overlap);
  }
  const merged = [
    ...preamble,
    ...headerIndices.flatMap((start) => {
      const pageNumber = Number(PAGE_HEADER.exec(body[start]!)![1]);
      return sections.get(pageNumber)!;
    }),
    ...appended,
    ...tail,
  ];

  const updatedFrontmatter = [...frontmatter.lines];
  const pagesValue = `[${currentPages
    .map((page) => page.pageNumber)
    .join(", ")}]`;
  const fingerprintsValue = `[${[...currentPages]
    .sort((left, right) => left.pageNumber - right.pageNumber)
    .map((page) => JSON.stringify(page.fingerprint))
    .join(", ")}]`;
  const pagesIndex = updatedFrontmatter.findIndex((line) =>
    line.startsWith("supernote-pages:"),
  );
  if (pagesIndex >= 0) {
    updatedFrontmatter[pagesIndex] = `supernote-pages: ${pagesValue}`;
  } else {
    updatedFrontmatter.push(`supernote-pages: ${pagesValue}`);
  }
  const fingerprintsIndex = updatedFrontmatter.findIndex((line) =>
    line.startsWith("supernote-fingerprints:"),
  );
  if (fingerprintsIndex >= 0) {
    updatedFrontmatter[fingerprintsIndex] =
      `supernote-fingerprints: ${fingerprintsValue}`;
  } else {
    updatedFrontmatter.splice(
      pagesIndex >= 0 ? pagesIndex + 1 : updatedFrontmatter.length,
      0,
      `supernote-fingerprints: ${fingerprintsValue}`,
    );
  }
  return ["---", ...updatedFrontmatter, "---", ...merged].join("\n");
};

/** Merge a re-synced notebook into an existing export: pages whose
 * fingerprint is unchanged keep their section verbatim (including the
 * user's edits); changed or new pages get only their marker-delimited
 * transcript regenerated. With `regenerateAll` (manual re-export), every
 * page's transcript block is regenerated while prose outside the markers
 * is still preserved. Never throws — malformed input comes back
 * unchanged. */
export const mergeTranscript = (
  existingMarkdown: string,
  currentPages: readonly MergePage[],
  options?: { regenerateAll?: boolean },
): string => {
  try {
    return merge(
      existingMarkdown.replace(/\r\n/g, "\n"),
      currentPages,
      options?.regenerateAll === true,
    );
  } catch {
    return existingMarkdown;
  }
};
