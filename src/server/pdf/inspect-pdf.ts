import "server-only";
import { PDFDocument } from "pdf-lib";
import { uploadConfig, type UploadConfig } from "@/config/upload.config";
import { AppError } from "@/lib/errors";
import { hasPdfNameAndType } from "@/lib/pdf-file";

export interface UploadCandidate {
  name: string;
  type: string;
  size: number;
  bytes: Uint8Array;
}

function hasPdfMagic(bytes: Uint8Array, magic: string): boolean {
  if (bytes.byteLength < magic.length) return false;
  for (let i = 0; i < magic.length; i += 1) {
    if (bytes[i] !== magic.charCodeAt(i)) return false;
  }
  return true;
}

/**
 * Server re-validation, in order: MIME/extension → size → magic bytes.
 * Everything happens before any token is spent (design §12).
 */
export function validateUpload(
  file: UploadCandidate,
  config: UploadConfig = uploadConfig,
): void {
  if (!hasPdfNameAndType(file, config)) throw new AppError("FILE_NOT_PDF");
  if (file.size > config.maxBytes) throw new AppError("FILE_TOO_LARGE");
  if (!hasPdfMagic(file.bytes, config.pdfMagic)) {
    throw new AppError("FILE_NOT_PDF");
  }
}

/**
 * Loads the PDF in memory with pdf-lib. Unloadable, encrypted or empty →
 * PDF_UNREADABLE; more than maxPages → PDF_TOO_MANY_PAGES.
 */
export async function inspectPdf(
  bytes: Uint8Array,
  config: UploadConfig = uploadConfig,
): Promise<{ pageCount: number }> {
  let pageCount: number;
  try {
    const doc = await PDFDocument.load(bytes, { updateMetadata: false });
    pageCount = doc.getPageCount();
  } catch (error) {
    // Includes EncryptedPDFError; the cause is kept but never sent to the client.
    throw new AppError("PDF_UNREADABLE", undefined, { cause: error });
  }
  if (pageCount === 0) throw new AppError("PDF_UNREADABLE");
  if (pageCount > config.maxPages) {
    throw new AppError("PDF_TOO_MANY_PAGES", {
      pageCount,
      maxPages: config.maxPages,
    });
  }
  return { pageCount };
}
