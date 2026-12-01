import { beforeAll, describe, expect, it } from "vitest";
import { uploadConfig } from "@/config/upload.config";
import { AppError } from "@/lib/errors";
import {
  inspectPdf,
  validateUpload,
  type UploadCandidate,
} from "@/server/pdf/inspect-pdf";
import {
  GARBAGE_PDF_BYTES,
  NOT_A_PDF_BYTES,
  makeEncryptedLikePdf,
  makeManyPagesPdf,
  makePdf,
  makeValidPdf,
} from "../../../test/support/pdf-fixtures";

let pdfBytes: Uint8Array;

beforeAll(async () => {
  pdfBytes = await makeValidPdf();
});

const candidate = (
  overrides: Partial<UploadCandidate> = {},
): UploadCandidate => ({
  name: "invoice.pdf",
  type: "application/pdf",
  size: pdfBytes.byteLength,
  bytes: pdfBytes,
  ...overrides,
});

function codeOf(fn: () => unknown): string | undefined {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(AppError);
    return error instanceof AppError ? error.code : "not-an-AppError";
  }
  return undefined;
}

async function asyncError(
  promise: Promise<unknown>,
): Promise<AppError | undefined> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(AppError);
    return error instanceof AppError ? error : undefined;
  }
  return undefined;
}

describe("validateUpload", () => {
  it("accepts a real PDF named .pdf with type application/pdf", () => {
    expect(codeOf(() => validateUpload(candidate()))).toBeUndefined();
  });

  it("accepts an upper-case .PDF extension", () => {
    expect(
      codeOf(() => validateUpload(candidate({ name: "INVOICE.PDF" }))),
    ).toBeUndefined();
  });

  it.each(["", "application/octet-stream"])(
    "accepts the lenient type %j when the extension is .pdf (magic bytes decide)",
    (type) => {
      expect(codeOf(() => validateUpload(candidate({ type })))).toBeUndefined();
    },
  );

  it("rejects image/png named x.png with FILE_NOT_PDF", () => {
    expect(
      codeOf(() =>
        validateUpload(
          candidate({
            name: "x.png",
            type: "image/png",
            bytes: NOT_A_PDF_BYTES,
            size: NOT_A_PDF_BYTES.byteLength,
          }),
        ),
      ),
    ).toBe("FILE_NOT_PDF");
  });

  it("rejects a .pdf name whose bytes are not a PDF (magic bytes) with FILE_NOT_PDF", () => {
    expect(
      codeOf(() =>
        validateUpload(
          candidate({
            bytes: NOT_A_PDF_BYTES,
            size: NOT_A_PDF_BYTES.byteLength,
          }),
        ),
      ),
    ).toBe("FILE_NOT_PDF");
  });

  it("rejects empty bytes with FILE_NOT_PDF", () => {
    expect(
      codeOf(() =>
        validateUpload(candidate({ bytes: new Uint8Array(), size: 0 })),
      ),
    ).toBe("FILE_NOT_PDF");
  });

  it('rejects bytes shorter than the magic ("%PD") with FILE_NOT_PDF', () => {
    const bytes = new TextEncoder().encode("%PD");
    expect(
      codeOf(() =>
        validateUpload(candidate({ bytes, size: bytes.byteLength })),
      ),
    ).toBe("FILE_NOT_PDF");
  });

  it("rejects a .txt name carrying PDF bytes with FILE_NOT_PDF", () => {
    expect(
      codeOf(() =>
        validateUpload(candidate({ name: "invoice.txt", type: "text/plain" })),
      ),
    ).toBe("FILE_NOT_PDF");
  });

  it("rejects application/pdf with a non-pdf extension", () => {
    expect(
      codeOf(() => validateUpload(candidate({ name: "invoice.txt" }))),
    ).toBe("FILE_NOT_PDF");
  });

  it("rejects a lenient type with a non-pdf extension", () => {
    expect(
      codeOf(() =>
        validateUpload(
          candidate({ name: "invoice", type: "application/octet-stream" }),
        ),
      ),
    ).toBe("FILE_NOT_PDF");
  });

  it("rejects size maxBytes + 1 with FILE_TOO_LARGE (size is checked, bytes can be small)", () => {
    expect(
      codeOf(() =>
        validateUpload(candidate({ size: uploadConfig.maxBytes + 1 })),
      ),
    ).toBe("FILE_TOO_LARGE");
  });

  it("accepts size exactly maxBytes", () => {
    expect(
      codeOf(() => validateUpload(candidate({ size: uploadConfig.maxBytes }))),
    ).toBeUndefined();
  });

  it("checks type before size: a too-large PNG is FILE_NOT_PDF", () => {
    expect(
      codeOf(() =>
        validateUpload(
          candidate({
            name: "x.png",
            type: "image/png",
            size: uploadConfig.maxBytes + 1,
          }),
        ),
      ),
    ).toBe("FILE_NOT_PDF");
  });

  it("checks size before magic bytes: a too-large non-PDF named .pdf is FILE_TOO_LARGE", () => {
    expect(
      codeOf(() =>
        validateUpload(
          candidate({
            bytes: NOT_A_PDF_BYTES,
            size: uploadConfig.maxBytes + 1,
          }),
        ),
      ),
    ).toBe("FILE_TOO_LARGE");
  });
});

describe("inspectPdf", () => {
  it("returns the page count of a valid 1-page PDF", async () => {
    await expect(inspectPdf(pdfBytes)).resolves.toEqual({ pageCount: 1 });
  });

  it("accepts exactly 20 pages", async () => {
    await expect(inspectPdf(await makePdf({ pages: 20 }))).resolves.toEqual({
      pageCount: 20,
    });
  });

  it("rejects 21 pages with PDF_TOO_MANY_PAGES and details", async () => {
    const error = await asyncError(inspectPdf(await makeManyPagesPdf(21)));
    expect(error?.code).toBe("PDF_TOO_MANY_PAGES");
    expect(error?.details).toEqual({ pageCount: 21, maxPages: 20 });
  });

  it("rejects an encrypted PDF with PDF_UNREADABLE", async () => {
    const error = await asyncError(inspectPdf(await makeEncryptedLikePdf()));
    expect(error?.code).toBe("PDF_UNREADABLE");
  });

  it("rejects garbage behind the magic bytes with PDF_UNREADABLE", async () => {
    const error = await asyncError(inspectPdf(GARBAGE_PDF_BYTES));
    expect(error?.code).toBe("PDF_UNREADABLE");
  });

  it("rejects non-PDF bytes with PDF_UNREADABLE", async () => {
    const error = await asyncError(inspectPdf(NOT_A_PDF_BYTES));
    expect(error?.code).toBe("PDF_UNREADABLE");
  });
});
