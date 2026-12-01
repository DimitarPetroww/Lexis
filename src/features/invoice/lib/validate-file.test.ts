import { describe, expect, it } from "vitest";
import { uploadConfig } from "@/config/upload.config";
import { validateFile } from "@/features/invoice/lib/validate-file";

const file = (name: string, type: string, size = 1234) => ({
  name,
  type,
  size,
});

describe("validateFile", () => {
  it.each([
    ["a PDF", file("invoice.pdf", "application/pdf")],
    ["an upper-case .PDF", file("INVOICE.PDF", "application/pdf")],
    ["a mixed-case .Pdf", file("Invoice.Pdf", "application/pdf")],
    ["an empty type with .pdf", file("invoice.pdf", "")],
    [
      "application/octet-stream with .pdf",
      file("invoice.pdf", "application/octet-stream"),
    ],
    [
      "exactly maxBytes",
      file("invoice.pdf", "application/pdf", uploadConfig.maxBytes),
    ],
  ])("accepts %s", (_label, candidate) => {
    expect(validateFile(candidate)).toEqual({ ok: true });
  });

  it.each([
    ["image/png", file("photo.png", "image/png")],
    [
      ".docx",
      file(
        "invoice.docx",
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      ),
    ],
    ["application/pdf named x.txt", file("x.txt", "application/pdf")],
    ["a .pdf name with an image type", file("invoice.pdf", "image/png")],
    ["no extension", file("invoice", "application/pdf")],
    [
      "a name ending in pdf without the dot",
      file("invoicepdf", "application/pdf"),
    ],
    ["a .pdf.exe name", file("invoice.pdf.exe", "application/octet-stream")],
    ["size 0", file("invoice.pdf", "application/pdf", 0)],
  ])("rejects %s with FILE_NOT_PDF", (_label, candidate) => {
    expect(validateFile(candidate)).toEqual({
      ok: false,
      code: "FILE_NOT_PDF",
    });
  });

  it("rejects maxBytes + 1 with FILE_TOO_LARGE", () => {
    expect(
      validateFile(
        file("invoice.pdf", "application/pdf", uploadConfig.maxBytes + 1),
      ),
    ).toEqual({
      ok: false,
      code: "FILE_TOO_LARGE",
    });
  });

  it("checks the type first: a non-PDF that is also too large is FILE_NOT_PDF", () => {
    expect(
      validateFile(file("photo.png", "image/png", uploadConfig.maxBytes + 1)),
    ).toEqual({
      ok: false,
      code: "FILE_NOT_PDF",
    });
  });

  it("accepts a real File object", () => {
    const real = new File(
      [new Uint8Array([37, 80, 68, 70, 45])],
      "invoice.pdf",
      {
        type: "application/pdf",
      },
    );
    expect(validateFile(real)).toEqual({ ok: true });
  });
});
