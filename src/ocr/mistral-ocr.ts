import { transcriptionRunLabel } from "../run/run-format";
import { RunRegistry } from "../run/run-registry";
import { toBase64 } from "./api-ocr";
import type { ChatCompletionExecutor, ChatCompletionResponse } from "./api-ocr";
import type {
  OcrPage,
  OcrPort,
  OcrRequest,
  OcrResult,
  PreparedOcr,
} from "./types";

export interface MistralOcrOptions {
  baseUrl: string;
  apiKey: string;
  model: string;
  request: ChatCompletionExecutor;
  concurrency?: number;
  runs?: RunRegistry;
}

interface JsonObject {
  [key: string]: unknown;
}

const asObject = (value: unknown): JsonObject | null =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as JsonObject)
    : null;

const DATA_URL_PREFIX = "data:image/png;base64,";

const ocrError = (response: ChatCompletionResponse): string => {
  const json = asObject(response.json);
  const error = asObject(json?.error);
  const detail = typeof error?.message === "string" ? `: ${error.message}` : "";
  return `Mistral OCR failed with HTTP ${response.status}${detail}`;
};

const parseOcrMarkdown = (payload: unknown): string => {
  const root = asObject(payload);
  const pages = Array.isArray(root?.pages) ? root.pages : [];
  const markdown = pages
    .map((page) => asObject(page)?.markdown)
    .filter((text): text is string => typeof text === "string")
    .join("\n\n")
    .trim();
  if (!markdown) {
    throw new Error("Mistral OCR response did not include text");
  }
  return markdown;
};

interface PreparedBatch {
  pages: readonly OcrPage[];
  failedPages: readonly number[];
  errors: readonly string[];
}

/**
 * Transcribes pages through an OCR endpoint (Mistral OCR, e.g. via Bifrost)
 * rather than a chat-completions model. Each page image is sent as its own
 * OCR request; the endpoint returns per-page markdown. There is no prompt —
 * the OCR model extracts text directly, so custom instructions do not apply.
 */
export class MistralOcrService implements OcrPort {
  private readonly baseUrl: string;
  private readonly apiKey: string;
  private readonly model: string;
  private readonly request: ChatCompletionExecutor;
  private readonly concurrency: number;
  private readonly runs: RunRegistry | undefined;

  constructor(options: MistralOcrOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, "");
    this.apiKey = options.apiKey;
    this.model = options.model.trim();
    this.request = options.request;
    this.runs = options.runs;
    this.concurrency = Math.max(
      1,
      Math.min(3, Math.trunc(options.concurrency ?? 3)),
    );
  }

  async prepare(request: OcrRequest): Promise<PreparedOcr> {
    const batchPageNumbers =
      request.mode === "page"
        ? request.pages.pageNumbers.slice(0, this.concurrency)
        : request.pages.pageNumbers;
    const prepared = await this.preparePages(request, batchPageNumbers);
    return {
      remainingPageNumbers:
        request.mode === "page"
          ? request.pages.pageNumbers.slice(batchPageNumbers.length)
          : [],
      transcribe: () => this.transcribePrepared(request, prepared),
    };
  }

  private async preparePages(
    request: OcrRequest,
    pageNumbers: readonly number[],
  ): Promise<PreparedBatch> {
    const pages: OcrPage[] = [];
    const failedPages: number[] = [];
    const errors: string[] = [];
    for (const pageNumber of pageNumbers) {
      try {
        pages.push({
          pageNumber,
          image: await request.pages.render(pageNumber),
        });
      } catch (error) {
        failedPages.push(pageNumber);
        errors.push(
          `Page ${pageNumber}: ${
            error instanceof Error ? error.message : "render failed"
          }`,
        );
      }
    }
    return { pages, failedPages, errors };
  }

  private async transcribePrepared(
    request: OcrRequest,
    prepared: PreparedBatch,
  ): Promise<OcrResult> {
    const pageCount = request.pages.pageNumbers.length;
    const run = this.runs?.start({
      kind: "transcription",
      label: transcriptionRunLabel(request.note, pageCount),
      engine: "mistral-ocr",
      model: this.model || "default",
      path: request.note,
    });
    run?.append(
      "stdout",
      `sending ${pageCount} page${pageCount === 1 ? "" : "s"} to Mistral OCR\n`,
    );
    try {
      const result = await this.transcribeBatch(request, prepared);
      if (result.errors.length > 0 || result.failedPages.length > 0) {
        run?.append(
          "stderr",
          `${result.errors.join("\n")}\nfailed pages: ${result.failedPages.join(", ")}\n`,
        );
        run?.finish("failed");
      } else {
        run?.append("stdout", "Mistral OCR transcription completed\n");
        run?.finish("succeeded");
      }
      return result;
    } catch (error) {
      run?.append(
        "stderr",
        `${error instanceof Error ? error.message : "Unknown OCR error"}\n`,
      );
      run?.finish("failed");
      throw error;
    }
  }

  private async transcribeBatch(
    request: OcrRequest,
    prepared: PreparedBatch,
  ): Promise<OcrResult> {
    const { pages } = prepared;
    const markdownByPage = new Map<number, string>();
    const failedPages = [...prepared.failedPages];
    const errors = [...prepared.errors];
    let cursor = 0;
    const worker = async (): Promise<void> => {
      while (cursor < pages.length) {
        const page = pages[cursor++]!;
        try {
          markdownByPage.set(page.pageNumber, await this.ocrPage(page.image));
        } catch (error) {
          failedPages.push(page.pageNumber);
          errors.push(
            `Page ${page.pageNumber}: ${
              error instanceof Error ? error.message : "unknown OCR error"
            }`,
          );
        }
      }
    };
    await Promise.all(
      Array.from({ length: Math.min(this.concurrency, pages.length) }, () =>
        worker(),
      ),
    );
    failedPages.sort((left, right) => left - right);

    if (request.mode === "document") {
      const ordered = request.pages.pageNumbers
        .map((pageNumber) => markdownByPage.get(pageNumber))
        .filter((text): text is string => text !== undefined);
      return {
        pageText: new Map(),
        documentText: ordered.length > 0 ? ordered.join("\n\n") : null,
        failedPages,
        errors,
      };
    }
    return {
      pageText: markdownByPage,
      documentText: null,
      failedPages,
      errors,
    };
  }

  private async ocrPage(image: Uint8Array): Promise<string> {
    const response = await this.request({
      url: `${this.baseUrl}/ocr`,
      method: "POST",
      headers: {
        // Bifrost reads x-bf-vk; direct Mistral reads Bearer. Send both so the
        // same configured key works against either gateway.
        "x-bf-vk": this.apiKey,
        Authorization: `Bearer ${this.apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        ...(this.model ? { model: this.model } : {}),
        document: {
          type: "image_url",
          image_url: `${DATA_URL_PREFIX}${toBase64(image)}`,
        },
      }),
    });
    if (response.status < 200 || response.status >= 300) {
      throw new Error(ocrError(response));
    }
    return parseOcrMarkdown(response.json);
  }
}
