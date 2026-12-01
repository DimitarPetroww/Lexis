import { PDFDocument, PDFName, StandardFonts } from "pdf-lib";

/** Builds a real, loadable PDF with `pages` pages (default 1). */
export async function makePdf(
  opts: { pages?: number; lines?: string[] } = {},
): Promise<Uint8Array> {
  const pages = opts.pages ?? 1;
  const lines = opts.lines ?? [];
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 0; i < pages; i += 1) {
    const page = doc.addPage([595, 842]);
    let y = 800;
    for (const line of lines) {
      page.drawText(line, { x: 50, y, size: 12, font });
      y -= 18;
    }
  }
  return doc.save();
}

/** One page with the text "Invoice". */
export async function makeValidPdf(): Promise<Uint8Array> {
  return makePdf({ pages: 1, lines: ["Invoice"] });
}

/** A PDF with `pages` pages (default 21, one over the limit). */
export async function makeManyPagesPdf(pages = 21): Promise<Uint8Array> {
  return makePdf({ pages });
}

/**
 * A 1-page PDF whose trailer declares an /Encrypt dictionary.
 * `PDFDocument.load()` rejects it with `EncryptedPDFError`.
 */
export async function makeEncryptedLikePdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.addPage([595, 842]);
  const encryptRef = doc.context.register(
    doc.context.obj({
      Filter: PDFName.of("Standard"),
      V: 1,
      R: 2,
      O: "0000000000000000000000000000000000000000000000000000000000000000",
      U: "0000000000000000000000000000000000000000000000000000000000000000",
      P: -4,
    }),
  );
  doc.context.trailerInfo.Encrypt = encryptRef;
  return doc.save({ useObjectStreams: false });
}

const encoder = new TextEncoder();

/** Starts with the PDF magic bytes but is not a loadable PDF. */
export const GARBAGE_PDF_BYTES: Uint8Array = encoder.encode(
  "%PDF-1.7\nthis is not a real pdf body, just junk bytes\n@@@@@@@@\n",
);

/** PNG signature followed by junk: not a PDF. */
export const NOT_A_PDF_BYTES: Uint8Array = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49,
  0x48, 0x44, 0x52, 0x01, 0x02, 0x03, 0x04,
]);

/** Wraps bytes in a `File` (copied into a fresh ArrayBuffer). */
export function toFile(
  bytes: Uint8Array,
  name = "invoice.pdf",
  type = "application/pdf",
): File {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return new File([copy], name, { type });
}

/**
 * POST http://localhost/api/invoices/parse with a multipart body.
 * - `file` null or undefined → no "file" field (the body is still multipart).
 * - string → the "file" field is a plain string.
 */
export function makeUploadRequest(
  file?: File | string | null,
  init: { headers?: Record<string, string> } = {},
): Request {
  const form = new FormData();
  if (typeof file === "string") {
    form.append("file", file);
  } else if (file) {
    form.append("file", file, file.name);
  } else {
    form.append("other", "value");
  }
  return new Request("http://localhost/api/invoices/parse", {
    method: "POST",
    body: form,
    headers: init.headers,
  });
}
