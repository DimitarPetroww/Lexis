import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { formatErrorMessage } from "@/config/messages";
import { uploadConfig } from "@/config/upload.config";
import { AppError, type ErrorCode } from "@/lib/errors";
import { InvoiceViewSchema } from "@/lib/schemas/invoice-view.schema";
import type { InvoiceParser } from "@/server/invoice/parse-invoice";
import {
  makeSdkError,
  type SdkErrorKind,
} from "../../../../../test/support/fake-anthropic";
import { makeInvoiceView } from "../../../../../test/support/invoice-fixtures";
import {
  GARBAGE_PDF_BYTES,
  NOT_A_PDF_BYTES,
  makeEncryptedLikePdf,
  makeManyPagesPdf,
  makePdf,
  makeUploadRequest,
  makeValidPdf,
  toFile,
} from "../../../../../test/support/pdf-fixtures";
import { POST, maxDuration, runtime } from "./route";

const mocks = vi.hoisted(() => {
  const parse = vi.fn();
  const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
  const getDeps = vi.fn();
  return { parse, logger, getDeps };
});

// Hoisted above the imports by Vitest: the route sees the fake deps.
vi.mock("./deps", () => ({ getDeps: mocks.getDeps }));

type ErrorEnvelope = {
  ok: false;
  error: { code: string; message: string; details?: Record<string, unknown> };
};

beforeEach(() => {
  mocks.parse.mockReset();
  mocks.getDeps.mockReset();
  for (const fn of [mocks.logger.info, mocks.logger.warn, mocks.logger.error])
    fn.mockReset();
  const parser: InvoiceParser = { parse: mocks.parse };
  mocks.getDeps.mockReturnValue({ parser, logger: mocks.logger });
});

afterEach(() => {
  vi.restoreAllMocks();
});

async function readError(response: Response): Promise<ErrorEnvelope> {
  const body: unknown = await response.json();
  expect(body).toMatchObject({
    ok: false,
    error: { code: expect.any(String), message: expect.any(String) },
  });
  return body as ErrorEnvelope;
}

async function expectError(
  response: Response,
  status: number,
  code: ErrorCode,
) {
  expect(response.status).toBe(status);
  const body = await readError(response);
  expect(body.error.code).toBe(code);
  return body;
}

async function validRequest() {
  return makeUploadRequest(
    toFile(await makeValidPdf(), "invoice.pdf", "application/pdf"),
  );
}

function loggedText(): string[] {
  return [mocks.logger.info, mocks.logger.warn, mocks.logger.error].flatMap(
    (fn) => fn.mock.calls.map((args: unknown[]) => JSON.stringify(args)),
  );
}

describe("route config", () => {
  it("runs on Node with a 120 s max duration", () => {
    expect(runtime).toBe("nodejs");
    expect(maxDuration).toBe(120);
  });
});

describe("POST /api/invoices/parse — file errors (no AI call, no deps)", () => {
  afterEach(() => {
    expect(mocks.parse).not.toHaveBeenCalled();
    expect(mocks.getDeps).not.toHaveBeenCalled();
  });

  it("no file field → 400 FILE_MISSING", async () => {
    await expectError(await POST(makeUploadRequest(null)), 400, "FILE_MISSING");
  });

  it("file field is a string → 400 FILE_MISSING", async () => {
    await expectError(
      await POST(makeUploadRequest("not a file")),
      400,
      "FILE_MISSING",
    );
  });

  it("a non-multipart JSON body → 400 FILE_MISSING", async () => {
    const request = new Request("http://localhost/api/invoices/parse", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ file: "x" }),
    });
    await expectError(await POST(request), 400, "FILE_MISSING");
  });

  it("an empty body → 400 FILE_MISSING", async () => {
    const request = new Request("http://localhost/api/invoices/parse", {
      method: "POST",
    });
    await expectError(await POST(request), 400, "FILE_MISSING");
  });

  it("a PNG file → 415 FILE_NOT_PDF", async () => {
    const request = makeUploadRequest(
      toFile(NOT_A_PDF_BYTES, "photo.png", "image/png"),
    );
    await expectError(await POST(request), 415, "FILE_NOT_PDF");
  });

  it("a .pdf-named file with PNG bytes → 415 FILE_NOT_PDF (magic bytes)", async () => {
    const request = makeUploadRequest(
      toFile(NOT_A_PDF_BYTES, "invoice.pdf", "application/pdf"),
    );
    await expectError(await POST(request), 415, "FILE_NOT_PDF");
  });

  it("a file of maxBytes + 1 bytes starting with %PDF- → 413 FILE_TOO_LARGE", async () => {
    const bytes = new Uint8Array(uploadConfig.maxBytes + 1);
    bytes.set(new TextEncoder().encode("%PDF-1.7\n"));
    const request = makeUploadRequest(
      toFile(bytes, "big.pdf", "application/pdf"),
    );
    await expectError(await POST(request), 413, "FILE_TOO_LARGE");
  });

  it("content-length over maxRequestBytes → 413 before formData() is read", async () => {
    const request = await validRequest();
    const originalGet = request.headers.get.bind(request.headers);
    vi.spyOn(request.headers, "get").mockImplementation((name: string) =>
      name.toLowerCase() === "content-length"
        ? String(uploadConfig.maxRequestBytes + 1)
        : originalGet(name),
    );
    const formData = vi.spyOn(request, "formData");
    await expectError(await POST(request), 413, "FILE_TOO_LARGE");
    expect(formData).not.toHaveBeenCalled();
  });

  it("an encrypted PDF → 422 PDF_UNREADABLE", async () => {
    const request = makeUploadRequest(toFile(await makeEncryptedLikePdf()));
    await expectError(await POST(request), 422, "PDF_UNREADABLE");
  });

  it("garbage behind the PDF magic → 422 PDF_UNREADABLE", async () => {
    const request = makeUploadRequest(toFile(GARBAGE_PDF_BYTES));
    await expectError(await POST(request), 422, "PDF_UNREADABLE");
  });

  it("21 pages → 422 PDF_TOO_MANY_PAGES", async () => {
    const request = makeUploadRequest(toFile(await makeManyPagesPdf(21)));
    await expectError(await POST(request), 422, "PDF_TOO_MANY_PAGES");
  });

  it("file errors carry the copy from messages.ts", async () => {
    const body = await expectError(
      await POST(makeUploadRequest(null)),
      400,
      "FILE_MISSING",
    );
    expect(body.error.message).toBe(
      formatErrorMessage("FILE_MISSING").description,
    );
  });
});

describe("POST /api/invoices/parse — success", () => {
  it("200 { ok: true, data } with a valid view; parse receives the uploaded bytes", async () => {
    const pdf = await makeValidPdf();
    const view = makeInvoiceView();
    mocks.parse.mockResolvedValue(view);

    const response = await POST(makeUploadRequest(toFile(pdf)));

    expect(response.status).toBe(200);
    const body: unknown = await response.json();
    expect(body).toEqual({ ok: true, data: view });
    const data = (body as { data: unknown }).data;
    expect(InvoiceViewSchema.safeParse(data).success).toBe(true);
    expect(mocks.parse).toHaveBeenCalledTimes(1);
    const [bytes] = mocks.parse.mock.calls[0] ?? [];
    expect(bytes).toBeInstanceOf(Uint8Array);
    expect(bytes).toEqual(pdf);
  });

  it("accepts 20 pages", async () => {
    mocks.parse.mockResolvedValue(makeInvoiceView());
    const response = await POST(
      makeUploadRequest(toFile(await makePdf({ pages: 20 }))),
    );
    expect(response.status).toBe(200);
  });

  it("accepts an upper-case .PDF with an octet-stream type", async () => {
    mocks.parse.mockResolvedValue(makeInvoiceView());
    const request = makeUploadRequest(
      toFile(await makeValidPdf(), "SCAN.PDF", "application/octet-stream"),
    );
    expect((await POST(request)).status).toBe(200);
  });
});

describe("POST /api/invoices/parse — AI and parser errors", () => {
  it.each<[SdkErrorKind, number, ErrorCode]>([
    ["auth", 500, "AI_MISCONFIGURED"],
    ["badRequest", 500, "AI_MISCONFIGURED"],
    ["permission", 500, "AI_MISCONFIGURED"],
    ["notFound", 500, "AI_MISCONFIGURED"],
    ["rateLimit", 503, "AI_RATE_LIMITED"],
    ["server", 502, "AI_UNAVAILABLE"],
    ["overloaded", 502, "AI_UNAVAILABLE"],
    ["connection", 502, "AI_UNAVAILABLE"],
    ["timeout", 502, "AI_UNAVAILABLE"],
  ])("SDK %s → %d %s", async (kind, status, code) => {
    mocks.parse.mockRejectedValue(makeSdkError(kind));
    const body = await expectError(
      await POST(await validRequest()),
      status,
      code,
    );
    expect(body.error.message).toBe(formatErrorMessage(code).description);
    expect(JSON.stringify(body)).not.toContain(`fake ${kind}`);
  });

  it.each<[ErrorCode, number]>([
    ["NOT_AN_INVOICE", 422],
    ["TOTAL_NOT_FOUND", 422],
    ["CURRENCY_UNDETECTED", 422],
    ["AI_REFUSED", 422],
    ["AI_INVALID_OUTPUT", 502],
  ])("parser AppError %s → %d", async (code, status) => {
    mocks.parse.mockRejectedValue(new AppError(code));
    const body = await expectError(
      await POST(await validRequest()),
      status,
      code,
    );
    expect(body.error.message).toBe(formatErrorMessage(code).description);
  });

  it("CURRENCY_UNSUPPORTED { detected: JPY } → 422 with details and the filled message", async () => {
    mocks.parse.mockRejectedValue(
      new AppError("CURRENCY_UNSUPPORTED", { detected: "JPY" }),
    );
    const body = await expectError(
      await POST(await validRequest()),
      422,
      "CURRENCY_UNSUPPORTED",
    );
    expect(body.error.details?.detected).toBe("JPY");
    expect(body.error.message).toBe(
      formatErrorMessage("CURRENCY_UNSUPPORTED", { detected: "JPY" })
        .description,
    );
    expect(body.error.message).toContain("JPY");
  });

  it("a missing API key (getDeps throws AI_MISCONFIGURED) → 500 AI_MISCONFIGURED", async () => {
    mocks.getDeps.mockImplementation(() => {
      throw new AppError("AI_MISCONFIGURED");
    });
    await expectError(
      await POST(await validRequest()),
      500,
      "AI_MISCONFIGURED",
    );
    expect(mocks.parse).not.toHaveBeenCalled();
  });

  it("an unexpected Error → 500 INTERNAL without leaking its message, logged by code only", async () => {
    mocks.parse.mockRejectedValue(new Error("secret invoice text"));
    const response = await POST(await validRequest());
    expect(response.status).toBe(500);
    const raw = await response.text();
    expect(raw).not.toContain("secret invoice text");
    const body = JSON.parse(raw) as ErrorEnvelope;
    expect(body.ok).toBe(false);
    expect(body.error.code).toBe("INTERNAL");
    expect(body.error.details).toBeUndefined();
    const logged = loggedText();
    expect(logged.length).toBeGreaterThan(0);
    for (const entry of logged) {
      expect(entry).not.toContain("secret invoice text");
    }
    expect(logged.some((entry) => entry.includes("INTERNAL"))).toBe(true);
  });

  it("an unexpected error logs its class name (never its message) as errorName", async () => {
    mocks.parse.mockRejectedValue(new TypeError("secret invoice text"));
    const response = await POST(await validRequest());
    expect(response.status).toBe(500);
    const errorLog = (
      mocks.logger.warn.mock.calls as Array<[unknown, unknown]>
    ).find(([event]) => event === "invoice.parse.error");
    expect(errorLog?.[1]).toMatchObject({
      code: "INTERNAL",
      errorName: "TypeError",
    });
    for (const entry of loggedText()) {
      expect(entry).not.toContain("secret invoice text");
    }
  });

  it("a thrown non-Error logs its typeof as errorName", async () => {
    mocks.parse.mockRejectedValue("secret invoice text");
    await POST(await validRequest());
    const errorLog = (
      mocks.logger.warn.mock.calls as Array<[unknown, unknown]>
    ).find(([event]) => event === "invoice.parse.error");
    expect(errorLog?.[1]).toMatchObject({
      code: "INTERNAL",
      errorName: "string",
    });
    for (const entry of loggedText()) {
      expect(entry).not.toContain("secret invoice text");
    }
  });

  it("never logs the file name or the API error message", async () => {
    mocks.parse.mockRejectedValue(makeSdkError("server"));
    const request = makeUploadRequest(
      toFile(await makeValidPdf(), "acme-secret-client.pdf"),
    );
    await POST(request);
    for (const entry of loggedText()) {
      expect(entry).not.toContain("acme-secret-client");
      expect(entry).not.toContain("fake server");
    }
  });
});
