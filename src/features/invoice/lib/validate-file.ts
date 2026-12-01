import { uploadConfig, type UploadConfig } from "@/config/upload.config";
import { hasPdfNameAndType } from "@/lib/pdf-file";

export type FileValidationResult =
  { ok: true } | { ok: false; code: "FILE_NOT_PDF" | "FILE_TOO_LARGE" };

/**
 * Client-side pre-check, before any upload: extension + type, then an empty
 * file, then the size limit. The server checks again (incl. magic bytes).
 */
export function validateFile(
  file: Pick<File, "name" | "type" | "size">,
  config: UploadConfig = uploadConfig,
): FileValidationResult {
  if (!hasPdfNameAndType(file, config) || file.size === 0) {
    return { ok: false, code: "FILE_NOT_PDF" };
  }
  if (file.size > config.maxBytes) return { ok: false, code: "FILE_TOO_LARGE" };
  return { ok: true };
}
