import { describe, expect, it, vi } from "vitest";

import type { ChatCompletionRequest } from "../src/ocr/api-ocr";
import { MistralOcrService } from "../src/ocr/mistral-ocr";
import type { OcrRequest } from "../src/ocr/types";
import { fixedOcrPageSource } from "./ocr-page-source";

const image = (value: number): Uint8Array => new Uint8Array([value]);
const ocrJson = (markdown: string) => ({ pages: [{ index: 0, markdown }] });

const makeService = (
  request: (input: ChatCompletionRequest) => Promise<{
    status: number;
    json: unknown;
  }>,
  overrides: { model?: string; concurrency?: number } = {},
): MistralOcrService =>
  new MistralOcrService({
    baseUrl: "https://bifrost.test/v1",
    apiKey: "vk-secret",
    model: "mistral/mistral-ocr-2512",
    request,
    ...overrides,
  });

const pageRequest = (
  mode: OcrRequest["mode"],
  pageNumbers: readonly number[],
): OcrRequest => ({
  mode,
  note: "Scratch.note",
  pages: fixedOcrPageSource(
    pageNumbers.map((pageNumber) => ({ pageNumber, image: image(pageNumber) })),
  ),
});

describe("MistralOcrService", () => {
  it("posts each page image to the OCR route with Bifrost and Bearer auth", async () => {
    const request = vi.fn(async (_input: ChatCompletionRequest) => ({
      status: 200,
      json: ocrJson("hello"),
    }));
    const prepared = await makeService(request).prepare(
      pageRequest("page", [1]),
    );
    const result = await prepared.transcribe();

    const call = request.mock.calls[0]![0];
    expect(call.url).toBe("https://bifrost.test/v1/ocr");
    expect(call.method).toBe("POST");
    expect(call.headers["x-bf-vk"]).toBe("vk-secret");
    expect(call.headers.Authorization).toBe("Bearer vk-secret");
    const body = JSON.parse(call.body) as {
      model?: string;
      document: { type: string; image_url: string };
    };
    expect(body.model).toBe("mistral/mistral-ocr-2512");
    expect(body.document.type).toBe("image_url");
    expect(body.document.image_url).toMatch(/^data:image\/png;base64,/);
    expect(result.pageText.get(1)).toBe("hello");
  });

  it("omits model when none is configured", async () => {
    const request = vi.fn(async (_input: ChatCompletionRequest) => ({
      status: 200,
      json: ocrJson("x"),
    }));
    const prepared = await makeService(request, { model: "" }).prepare(
      pageRequest("page", [1]),
    );
    await prepared.transcribe();
    expect(JSON.parse(request.mock.calls[0]![0].body)).not.toHaveProperty(
      "model",
    );
  });

  it("joins per-page markdown in page order for document mode", async () => {
    const request = vi.fn(async (input: ChatCompletionRequest) => {
      const body = JSON.parse(input.body) as {
        document: { image_url: string };
      };
      const base64 = body.document.image_url.replace(
        "data:image/png;base64,",
        "",
      );
      const byte = atob(base64).charCodeAt(0);
      return { status: 200, json: ocrJson(`page-${byte}`) };
    });
    const prepared = await makeService(request).prepare(
      pageRequest("document", [1, 2]),
    );
    const result = await prepared.transcribe();

    expect(prepared.remainingPageNumbers).toEqual([]);
    expect(result.pageText.size).toBe(0);
    expect(result.documentText).toBe("page-1\n\npage-2");
  });

  it("returns the pages beyond the batch as remaining", async () => {
    const request = vi.fn(async () => ({ status: 200, json: ocrJson("x") }));
    const prepared = await makeService(request, { concurrency: 1 }).prepare(
      pageRequest("page", [1, 2, 3]),
    );
    expect(prepared.remainingPageNumbers).toEqual([2, 3]);
  });

  it("marks a page failed when the OCR request errors", async () => {
    const request = vi.fn(async () => ({
      status: 500,
      json: { error: { message: "boom" } },
    }));
    const prepared = await makeService(request).prepare(
      pageRequest("page", [1]),
    );
    const result = await prepared.transcribe();

    expect(result.pageText.size).toBe(0);
    expect(result.failedPages).toEqual([1]);
    expect(result.errors[0]).toContain("500");
    expect(result.errors[0]).toContain("boom");
  });
});
