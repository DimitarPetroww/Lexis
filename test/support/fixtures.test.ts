import Anthropic from "@anthropic-ai/sdk";
import Decimal from "decimal.js";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import {
  createFakeAnthropicClient,
  makeSdkError,
  makeStructuredOutputParseError,
  nullOutput,
  ok,
  rawText,
  refusal,
  truncated,
  type SdkErrorKind,
} from "./fake-anthropic";
import {
  createFakeFetch,
  frankfurterBody,
  hangingFetchUntilAbort,
  jsonResponse,
} from "./fake-fetch";
import {
  FIXTURE_RATES,
  makeExtraction,
  makeExtractionResponse,
  makeFxUnavailableView,
  makeInvoiceView,
  makeRateQuote,
} from "./invoice-fixtures";
import {
  GARBAGE_PDF_BYTES,
  NOT_A_PDF_BYTES,
  makeEncryptedLikePdf,
  makeManyPagesPdf,
  makePdf,
  makeUploadRequest,
  makeValidPdf,
  toFile,
} from "./pdf-fixtures";

const startsWithPdfMagic = (bytes: Uint8Array) =>
  new TextDecoder().decode(bytes.slice(0, 5)) === "%PDF-";

describe("pdf fixtures", () => {
  it("makeValidPdf loads with exactly one page", async () => {
    const bytes = await makeValidPdf();
    expect(startsWithPdfMagic(bytes)).toBe(true);
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBe(1);
  });

  it("makePdf honours the page count", async () => {
    const doc = await PDFDocument.load(await makePdf({ pages: 20 }));
    expect(doc.getPageCount()).toBe(20);
  });

  it("makeManyPagesPdf defaults to 21 pages", async () => {
    const doc = await PDFDocument.load(await makeManyPagesPdf());
    expect(doc.getPageCount()).toBe(21);
  });

  it("makeEncryptedLikePdf starts with %PDF- but PDFDocument.load rejects it as encrypted", async () => {
    const bytes = await makeEncryptedLikePdf();
    expect(startsWithPdfMagic(bytes)).toBe(true);
    await expect(PDFDocument.load(bytes)).rejects.toThrow(/encrypt/i);
    // It is otherwise a well-formed one-page document.
    const ignored = await PDFDocument.load(bytes, { ignoreEncryption: true });
    expect(ignored.isEncrypted).toBe(true);
    expect(ignored.getPageCount()).toBe(1);
  });

  it("GARBAGE_PDF_BYTES has the magic bytes but fails to load or yields 0 pages", async () => {
    expect(startsWithPdfMagic(GARBAGE_PDF_BYTES)).toBe(true);
    let pages: number | "threw";
    try {
      const doc = await PDFDocument.load(GARBAGE_PDF_BYTES, {
        updateMetadata: false,
      });
      pages = doc.getPageCount();
    } catch {
      pages = "threw";
    }
    expect([0, "threw"]).toContain(pages);
  });

  it("NOT_A_PDF_BYTES starts with the PNG signature", () => {
    expect(startsWithPdfMagic(NOT_A_PDF_BYTES)).toBe(false);
    expect(Array.from(NOT_A_PDF_BYTES.slice(0, 4))).toEqual([
      0x89, 0x50, 0x4e, 0x47,
    ]);
  });

  it("toFile keeps name, type, size and content", async () => {
    const bytes = await makeValidPdf();
    const file = toFile(bytes, "a.pdf", "application/pdf");
    expect(file.name).toBe("a.pdf");
    expect(file.type).toBe("application/pdf");
    expect(file.size).toBe(bytes.byteLength);
    expect(new Uint8Array(await file.arrayBuffer())).toEqual(bytes);
  });

  it("toFile defaults to invoice.pdf / application/pdf", () => {
    const file = toFile(new Uint8Array([1, 2, 3]));
    expect(file.name).toBe("invoice.pdf");
    expect(file.type).toBe("application/pdf");
  });
});

describe("makeUploadRequest", () => {
  it("builds a multipart POST to the parse endpoint with the file field", async () => {
    const request = makeUploadRequest(
      toFile(new Uint8Array([37, 80, 68, 70, 45])),
    );
    expect(request.method).toBe("POST");
    expect(request.url).toBe("http://localhost/api/invoices/parse");
    const form = await request.formData();
    const file = form.get("file");
    expect(file).toBeInstanceOf(File);
    expect(file instanceof File ? file.name : null).toBe("invoice.pdf");
  });

  it("omits the file field when given null", async () => {
    const form = await makeUploadRequest(null).formData();
    expect(form.has("file")).toBe(false);
  });

  it("sends a plain string field when given a string", async () => {
    const form = await makeUploadRequest("not a file").formData();
    expect(form.get("file")).toBe("not a file");
  });

  it("passes extra headers through", () => {
    const request = makeUploadRequest(null, { headers: { "x-test": "1" } });
    expect(request.headers.get("x-test")).toBe("1");
  });
});

describe("fake anthropic client", () => {
  it("consumes steps in order, records requests and rejects with Error steps", async () => {
    const failure = makeSdkError("server");
    const fake = createFakeAnthropicClient([ok({ a: 1 }), failure]);
    const first = await fake.parse({ model: "m1" }, { timeout: 1 });
    expect(first.stop_reason).toBe("end_turn");
    expect(first.parsed_output).toEqual({ a: 1 });
    expect(first.model).toBe("m1");
    await expect(fake.parse({ model: "m2" })).rejects.toBe(failure);
    await expect(fake.parse({ model: "m3" })).rejects.toThrow(/more times/);
    expect(fake.requests().map((r) => r.model)).toEqual(["m1", "m2", "m3"]);
    expect(fake.client.messages).toBeDefined();
  });

  it("response helpers have the documented shapes", () => {
    expect(refusal()).toEqual({ stop_reason: "refusal", parsed_output: null });
    expect(truncated()).toEqual({
      stop_reason: "max_tokens",
      parsed_output: null,
    });
    expect(nullOutput()).toEqual({
      stop_reason: "end_turn",
      parsed_output: null,
    });
    expect(ok("x", "m")).toEqual({
      stop_reason: "end_turn",
      parsed_output: "x",
      model: "m",
    });
    expect(makeExtractionResponse()).toEqual(ok(makeExtraction()));
  });

  it.each<[SdkErrorKind, new (...args: never[]) => Error, number | undefined]>([
    ["badRequest", Anthropic.BadRequestError, 400],
    ["auth", Anthropic.AuthenticationError, 401],
    ["permission", Anthropic.PermissionDeniedError, 403],
    ["notFound", Anthropic.NotFoundError, 404],
    ["rateLimit", Anthropic.RateLimitError, 429],
    ["server", Anthropic.InternalServerError, 500],
    ["overloaded", Anthropic.InternalServerError, 529],
    ["connection", Anthropic.APIConnectionError, undefined],
    ["timeout", Anthropic.APIConnectionTimeoutError, undefined],
  ])("makeSdkError(%s) is a real SDK error", (kind, ctor, status) => {
    const error = makeSdkError(kind);
    expect(error).toBeInstanceOf(Anthropic.APIError);
    expect(error).toBeInstanceOf(ctor);
    expect(error instanceof Anthropic.APIError ? error.status : "n/a").toBe(
      status,
    );
  });

  it("a rawText step is parsed through output_config.format like the SDK does", async () => {
    const format = {
      type: "json_schema",
      schema: {},
      parse: (text: string): unknown => {
        if (text === "boom") throw new Error("bad");
        return { parsed: text };
      },
    };
    const fake = createFakeAnthropicClient([
      rawText("end_turn", "hello"),
      rawText("refusal", "boom"),
      rawText("end_turn", "no format"),
    ]);
    const first = await fake.parse({ output_config: { format } });
    expect(first.parsed_output).toEqual({ parsed: "hello" });
    expect(first.content).toEqual([{ type: "text", text: "hello" }]);
    const rejection = fake.parse({ output_config: { format } });
    await expect(rejection).rejects.toBeInstanceOf(Anthropic.AnthropicError);
    await expect(rejection).rejects.not.toBeInstanceOf(Anthropic.APIError);
    const third = await fake.parse({});
    expect(third.parsed_output).toBeNull();
  });

  it("makeStructuredOutputParseError is an AnthropicError but not an APIError", () => {
    const error = makeStructuredOutputParseError();
    expect(error).toBeInstanceOf(Anthropic.AnthropicError);
    expect(error).not.toBeInstanceOf(Anthropic.APIError);
  });
});

describe("fake fetch", () => {
  it("records calls and returns the handler's response", async () => {
    const fake = createFakeFetch(() =>
      jsonResponse(frankfurterBody("GBP", { USD: 1.3 })),
    );
    const response = await fake.fetch("https://x/latest", {
      next: { revalidate: 5 },
    });
    expect(await response.json()).toEqual({
      amount: 1,
      base: "GBP",
      date: "2026-12-01",
      rates: { USD: 1.3 },
    });
    expect(fake.calls).toEqual([
      { url: "https://x/latest", init: { next: { revalidate: 5 } } },
    ]);
  });

  it("jsonResponse honours the status", () => {
    expect(jsonResponse({}, { status: 503 }).status).toBe(503);
  });

  it("hangingFetchUntilAbort rejects with the signal's reason", async () => {
    const controller = new AbortController();
    const pending = hangingFetchUntilAbort()("https://x", {
      signal: controller.signal,
    });
    const reason = new Error("stop");
    controller.abort(reason);
    await expect(pending).rejects.toBe(reason);
  });
});

describe("invoice fixtures (canonical numbers)", () => {
  const half = (value: string, rate: string) =>
    new Decimal(value)
      .times(rate)
      .toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
      .toFixed(2);

  it("the extraction adds up: Σ lines = subtotal, subtotal + VAT = total", () => {
    const e = makeExtraction();
    const lines = e.lineItems.reduce(
      (acc, l) => acc.plus(l.amount),
      new Decimal(0),
    );
    expect(lines.eq(e.subtotal ?? "NaN")).toBe(true);
    const charges = e.charges.reduce(
      (acc, c) => acc.plus(c.amount),
      new Decimal(0),
    );
    expect(lines.plus(charges).eq(e.total ?? "NaN")).toBe(true);
  });

  it("overrides replace top-level keys", () => {
    expect(makeExtraction({ total: null }).total).toBeNull();
    expect(makeRateQuote({ base: "USD" }).base).toBe("USD");
    expect(makeRateQuote().rates).toEqual(FIXTURE_RATES);
    expect(
      makeInvoiceView({ warnings: [{ code: "FX_UNAVAILABLE" }] }).warnings,
    ).toHaveLength(1);
  });

  it("every converted amount in makeInvoiceView is source × rate, half-up to 2 dp", () => {
    const view = makeInvoiceView();
    const moneys = [
      ...view.lineItems.flatMap((l) => [l.amount, l.unitPrice]),
      view.subtotal,
      ...view.charges.map((c) => c.amount),
      view.total,
    ];
    for (const money of moneys) {
      const gbp = money?.GBP;
      expect(gbp).toBeDefined();
      expect(money?.USD).toBe(half(gbp ?? "0", FIXTURE_RATES.USD));
      expect(money?.EUR).toBe(half(gbp ?? "0", FIXTURE_RATES.EUR));
    }
    expect(view.total).toEqual({
      GBP: "1498.80",
      USD: "1956.74",
      EUR: "1793.54",
    });
    expect(view.lineItems[0]?.unitPrice).toEqual({
      GBP: "120.00",
      USD: "156.66",
      EUR: "143.60",
    });
  });

  it("makeFxUnavailableView keeps only GBP amounts and has no rates", () => {
    const view = makeFxUnavailableView();
    expect(view.rates).toBeNull();
    expect(view.displayCurrencies).toEqual(["GBP"]);
    expect(view.warnings).toEqual([{ code: "FX_UNAVAILABLE" }]);
    expect(view.total).toEqual({ GBP: "1498.80" });
    for (const item of view.lineItems) {
      expect(Object.keys(item.amount)).toEqual(["GBP"]);
    }
  });
});
